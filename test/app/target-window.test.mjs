import assert from "node:assert/strict";
import { test } from "node:test";
import { boot } from "./daemon-harness.mjs";

async function dictate(t, target) {
  const app = await boot(t, { variables: { BAILIAN_API_KEY: "bl-good", FAKE_TARGET: target } });
  app.tap();
  await app.until("bar", "recording");
  app.tap();
  await app.until("bar", "done");
  return app.commands.filter((c) =>
    ["captureTarget", "record", "pasteTarget", "paste", "clipboard", "notify"].includes(c.cmd),
  );
}

test("默认在开麦时记下窗口，成品只写回这次听写的目标", async (t) => {
  const commands = await dictate(t, "success");
  assert.deepEqual(
    commands.map((c) => c.cmd),
    ["captureTarget", "record", "pasteTarget"],
  );
  const [, , write] = commands;
  assert.equal(write.target, "window-A");
  assert.equal(write.text, "明天见 👋");
  assert.equal(write.mode, "direct");
});

for (const reason of ["captureFailed", "missing", "failed", "timeout"]) {
  test(`目标窗口 ${reason} 时只复制成品并通知，不贴到当前窗口`, { timeout: 8000 }, async (t) => {
    const commands = await dictate(t, reason);
    assert.deepEqual(
      commands.map((c) => c.cmd),
      ["captureTarget", "record", ...(reason === "captureFailed" ? [] : ["pasteTarget"]), "clipboard", "notify"],
    );
    assert.equal(commands.at(-2).text, "明天见 👋");
    assert.match(commands.at(-1).message, /已复制.*粘贴/);
  });
}

test("小帮手报告不支持锁定窗口时沿用普通贴字", async (t) => {
  const commands = await dictate(t, "unsupported");
  assert.deepEqual(
    commands.map((c) => c.cmd),
    ["record", "paste"],
  );
  assert.equal(commands[1].text, "明天见 👋");
});

test("等待写回回执时小帮手退出，重启后只复制并通知", { timeout: 8000 }, async (t) => {
  const app = await boot(t, { variables: { BAILIAN_API_KEY: "bl-good", FAKE_TARGET: "timeout" } });
  app.tap();
  await app.until("bar", "recording");
  app.tap();
  await app.until("pasteTarget");
  await app.crash();
  await app.until("bar", "done");
  assert.deepEqual(
    app.commands.filter((c) => ["pasteTarget", "paste", "clipboard", "notify"].includes(c.cmd)).map((c) => c.cmd),
    ["pasteTarget", "clipboard", "notify"],
  );
});

test("英文界面写回失败时用英文通知手动粘贴", async (t) => {
  const app = await boot(t, {
    initialSettings: { language: "en" },
    variables: { BAILIAN_API_KEY: "bl-good", FAKE_TARGET: "failed" },
    paste: "shortcut",
  });
  app.tap();
  await app.until("bar", "recording");
  app.tap();
  await app.until("bar", "done");
  assert.equal(app.commands.find((c) => c.cmd === "pasteTarget").mode, "shortcut");
  assert.match(app.commands.find((c) => c.cmd === "notify").message, /copied.*paste/i);
});
