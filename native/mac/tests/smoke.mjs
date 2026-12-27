import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import test from "node:test";
import { capabilitiesOf } from "../../../src/app/helper.mjs";

test("首行报告 v1 能力，拒绝无效目标，stdin 关闭后退出", { timeout: 10000 }, async (t) => {
  const child = spawn("build/key-helper", [], { stdio: ["pipe", "pipe", "inherit", "pipe"] });
  t.after(() => child.kill());
  const exit = once(child, "exit");
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const read = async () => JSON.parse((await lines.next()).value);
  const ready = await Promise.race([read(), exit]);
  assert.equal(ready.event, "ready");
  assert.ok(!("followMode" in ready));
  const report = capabilitiesOf(ready);
  assert.ok(report?.targetWindow);
  for (const capability of Object.values(report)) {
    assert.equal(typeof capability.available, "boolean");
    assert.ok(capability.level);
    if (!capability.available) {
      assert.equal(capability.level, "none");
      assert.ok(capability.reason);
    }
  }
  child.stdin.write('{"cmd":"pasteTarget","id":23,"target":"invalid","mode":"shortcut","text":"测试"}\n');
  assert.deepEqual(await read(), { event: "targetPasted", id: 23, ok: false, focusRestored: true, reason: "failed" });
  if (!report.targetWindow.available) {
    child.stdin.write('{"cmd":"captureTarget","id":24}\n');
    assert.deepEqual(await read(), { event: "targetCaptured", id: 24, target: null, reason: "failed" });
  }
  if (!report.recording.available) {
    child.stdin.write('{"cmd":"record","id":7}\n');
    const error = await read();
    assert.equal(error.event, "recordingError");
    assert.equal(error.id, 7);
    assert.ok(error.message);
  }
  if (report.hotkeys.available) {
    child.stdin.write('{"cmd":"bind","bindings":[{"id":"dictate","preferred_trigger":"LOGO+h"},{"id":"correct"}]}\n');
    const bound = await read();
    assert.equal(bound.event, "bound");
    assert.equal(bound.bindings.dictate, "右 Option");
    assert.equal(bound.bindings.correct, "右 Option + 空格");
    assert.deepEqual(bound.rejected, []);
  }
  if (report.bar.available) {
    child.stdin.write('{"cmd":"bar","state":"correction","misheard":"开文","standard":"KWin","timeoutMs":50}\n');
    assert.deepEqual(await read(), { event: "click", id: "record", timeout: true });
    // 下一条命令必须撤销前一条的倒计时，即使两条的状态名相同。
    const show = (timeoutMs) => {
      const command = {
        cmd: "bar",
        state: "correction",
        misheard: "星河",
        standard: "星合",
        timeoutMs,
        review: { title: "下次听写采用新写法？", destination: "收录词典 · 演示" },
      };
      child.stdin.write(`${JSON.stringify(command)}\n`);
    };
    const start = performance.now();
    show(80);
    show(350);
    assert.deepEqual(await read(), { event: "click", id: "record", timeout: true });
    assert.ok(performance.now() - start >= 300);
    show(60);
    child.stdin.write('{"cmd":"bar","state":"idle"}\n');
    await new Promise((resolve) => setTimeout(resolve, 120));
    child.stdin.write('{"cmd":"pasteTarget","id":25,"target":"invalid","mode":"shortcut","text":"测试"}\n');
    assert.equal((await read()).event, "targetPasted");
  }
  child.stdin.end();
  assert.deepEqual(await exit, [0, null]);
});
