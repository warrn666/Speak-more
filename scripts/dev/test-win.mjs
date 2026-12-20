// Linux 也能验证协议、热键轨迹与 x64 交叉编译。在 Windows 上再跑实际子进程。
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { CAPABILITY_NAMES, capabilitiesOf, helperPaths } from "../../src/app/helper.mjs";

const { source: cwd, binary } = helperPaths(resolve(import.meta.dirname, "../.."), "win32");
const env = { ...process.env, CGO_ENABLED: "0", GOOS: "windows", GOARCH: "amd64" };
mkdirSync(dirname(binary), { recursive: true });
execFileSync("go", ["test", "./..."], { cwd, stdio: "inherit" });
execFileSync("go", ["vet", "./..."], { cwd, env, stdio: "inherit" });
execFileSync("go", ["build", "-o", binary, "."], { cwd, env, stdio: "inherit" });

test("Windows 小帮手通过 Node 的管道报告八项能力，响应命令并在 EOF 退出", {
  skip: process.platform !== "win32",
  timeout: 15000,
}, async (t) => {
  const child = spawn(binary, { windowsHide: true, stdio: ["pipe", "pipe", "inherit", "pipe"] });
  t.after(() => child.kill());
  const exit = once(child, "exit");
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const read = async () => JSON.parse((await lines.next()).value);
  const report = await read();
  assert.equal(report.event, "ready");
  assert.equal("followMode" in report, false);
  const caps = capabilitiesOf(report);
  assert.deepEqual(Object.keys(caps).sort(), [...CAPABILITY_NAMES, "targetWindow"].sort());
  for (const cap of Object.values(caps)) {
    if (!cap.available) {
      assert.equal(cap.level, "none");
      assert.ok(cap.reason);
    } else assert.notEqual(cap.level, "none");
  }
  assert.notEqual(caps.recording.reason, "no_pcm_pipe");
  child.stdin.write('{"cmd":"configureShortcuts","id":42}\n');
  assert.deepEqual(await read(), { event: "configured", id: 42, ok: false, reason: "unsupported" });
  child.stdin.write('{"cmd":"bind","bindings":[{"id":"dictate"},{"id":"correct"}]}\n');
  const bound = await read();
  assert.equal(bound.event, "bound");
  if (caps.hotkeys.available) {
    assert.deepEqual(bound.bindings, { dictate: "右 Alt", correct: "右 Alt+空格" });
    assert.deepEqual(bound.rejected, []);
  } else {
    assert.equal(bound.reason, "unavailable");
    assert.deepEqual(bound.rejected, ["dictate", "correct"]);
  }
  child.stdin.end();
  assert.deepEqual(await exit, [0, null]);
});
