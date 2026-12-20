import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { join } from "node:path";
import { test } from "node:test";
import { launchHelper, startHelper } from "../../src/app/helper.mjs";

// 用一小段 Node 脚本冒充原生小帮手：启动时报 ready 和一次绑定按下，收到 paste 就按文字内容决定怎么回；
const FAKE_HELPER = `
const emit = (o) => console.log(JSON.stringify(o));
emit({ event: "ready", listen: true, trusted: true });
emit({ event: "binding", action: "dictate", down: true });
console.log("这一行不是 JSON");
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const command = JSON.parse(line);
  if (command.cmd === "bind") return emit({ event: "bound", rejected: [], got: command.bindings });
  if (command.cmd === "selection") {
    if (command.id === 2) return;
    return emit({ event: "selection", id: command.id, text: "picked",
      rect: { x: 10, y: 20, width: 300, height: 18 }, via: "ax", ms: 9 });
  }
  const { id, text } = command;
  if (text === "不回") return;
  if (text === "退出") process.exit(3);
  emit({ event: "pasted", id, ok: text !== "没权限", ...(text === "没权限" ? { reason: "not_trusted" } : {}) });
}).on("close", () => process.exit(0));
`;

function start() {
  const events = new EventEmitter();
  const seen = [];
  const warnings = [];
  const helper = startHelper(process.execPath, {
    args: ["-e", FAKE_HELPER],
    onEvent: (event) => {
      seen.push(event);
      events.emit(event.event, event);
    },
    log: { warn: (name) => warnings.push(name), error: (name) => warnings.push(name) },
  });
  return { helper, events, seen, warnings };
}

test("转发按键事件；不是 JSON 的行记一条警告，不影响后面", async () => {
  const { helper, events, seen, warnings } = start();
  await once(events, "binding");
  assert.deepEqual(seen, [
    { event: "ready", listen: true, trusted: true },
    { event: "binding", action: "dictate", down: true },
  ]);
  assert.deepEqual(await helper.paste("你好"), { ok: true, reason: null });
  assert.deepEqual(warnings, ["helper_bad_line"]);
  helper.stop();
  const [exit] = await once(events, "exit");
  assert.equal(exit.code, 0);
});

test("没有辅助功能权限时，paste 返回 ok 为 false 和原因", async () => {
  const { helper } = start();
  assert.deepEqual(await helper.paste("没权限"), { ok: false, reason: "not_trusted" });
  helper.stop();
});

test("说了停以后再发命令：不往关掉的标准输入里写，不抛错", async () => {
  const { helper, events } = start();
  await once(events, "ready");
  helper.stop();
  helper.send({ cmd: "cancel", id: 1 });
  helper.bind([]);
  const [exit] = await once(events, "exit");
  assert.equal(exit.code, 0);
});

test("两次粘贴各回各的", async () => {
  const { helper } = start();
  const results = await Promise.all([helper.paste("甲"), helper.paste("没权限")]);
  assert.deepEqual(
    results.map((result) => result.ok),
    [true, false],
  );
  helper.stop();
});

test("下发绑定表：命令原样送到，回执往上转", async () => {
  const { helper, events } = start();
  const table = [{ id: "dictate" }, { id: "cancel" }];
  const bound = once(events, "bound");
  helper.bind(table);
  assert.deepEqual((await bound)[0], { event: "bound", rejected: [], got: table });
  helper.stop();
});

test("小帮手中途退出：等着的粘贴失败，之后的粘贴直接失败", async () => {
  const { helper, events } = start();
  const exited = once(events, "exit");
  await assert.rejects(helper.paste("退出"), /退出了/);
  const [exit] = await exited;
  assert.equal(exit.code, 3);
  await assert.rejects(helper.paste("再来"), /没有在运行/);
});

test("可执行文件不存在时，粘贴失败而不是一直等；并且照样报一次“退出了”，上面才知道它没在", async () => {
  const errors = [];
  const seen = [];
  const helper = startHelper("/不存在/的/程序", {
    onEvent: (event) => seen.push(event),
    log: { warn() {}, error: (name) => errors.push(name) },
  });
  await assert.rejects(helper.paste("x"));
  assert.ok(errors.includes("helper_spawn_failed"));
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(
    seen.map((event) => event.event),
    ["exit"],
  );
  await assert.rejects(helper.paste("再来"), /没有在运行/);
});

test("取选区：按 id 认回各自的回执，不往上转；回执不来时按没取到算，不一直等", async () => {
  const { helper, seen } = start();
  assert.deepEqual(await helper.selection(), {
    text: "picked",
    rect: { x: 10, y: 20, width: 300, height: 18 },
    via: "ax",
    reason: null,
    ms: 9,
  });
  assert.deepEqual(await helper.selection(), {
    text: "",
    rect: null,
    via: null,
    reason: "timeout",
    ms: null,
  });
  assert.ok(!seen.some((event) => event.event === "selection"));
  helper.stop();
});

test("小帮手不在了：取选区立即返回 gone", async () => {
  const { helper, events } = start();
  const exited = once(events, "exit");
  helper.stop();
  await exited;
  assert.equal((await helper.selection()).reason, "gone");
});

test("取选区与粘贴共用请求编号，小帮手退出时未完成的选区返回 gone", async () => {
  const { helper } = start();
  await helper.paste("甲");
  const pending = helper.selection();
  await assert.rejects(helper.paste("退出"));
  assert.equal((await pending).reason, "gone");
});

test("Windows 启动随包小帮手时隐藏控制台，保留独立的 PCM 通道", async (t) => {
  const started = [];
  const helper = launchHelper(
    {},
    {
      platform: "win32",
      packageDir: "Speak More",
      spawn(command, args, options) {
        started.push({ command, args, hide: options.windowsHide, stdio: options.stdio });
        return spawn(process.execPath, ["-e", FAKE_HELPER], options);
      },
      log: { warn() {}, error() {} },
      onEvent() {},
    },
  );
  t.after(() => helper.stop());
  assert.deepEqual(started, [
    {
      command: join("Speak More", "build", "key-helper.exe"),
      args: [],
      hide: true,
      stdio: ["pipe", "pipe", "pipe", "pipe"],
    },
  ]);
});
