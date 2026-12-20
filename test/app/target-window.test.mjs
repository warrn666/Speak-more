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

test("写入成功但焦点未还回时只记日志，不重贴、复制或通知", async (t) => {
  const app = await boot(t, { variables: { BAILIAN_API_KEY: "bl-good", FAKE_TARGET: "focusLost" } });
  app.tap();
  await app.until("bar", "recording");
  app.tap();
  await app.until("bar", "done");
  assert.deepEqual(
    app.commands.filter((c) => ["pasteTarget", "paste", "clipboard", "notify"].includes(c.cmd)).map((c) => c.cmd),
    ["pasteTarget"],
  );
  app.send({ event: "menu", id: "quit" });
  await app.waitForExit();
  assert.match(app.logs(), /"event":"target_focus_not_restored"/);
});

test("记窗失败时记录原因，按普通贴字从直接写入降到模拟粘贴，不通知", async (t) => {
  const app = await boot(t, {
    variables: { BAILIAN_API_KEY: "bl-good", FAKE_TARGET: "captureFailed" },
    rejectDirect: true,
  });
  app.tap();
  await app.until("bar", "recording");
  app.tap();
  await app.until("bar", "done");
  assert.deepEqual(
    app.commands
      .filter((c) => ["pasteTarget", "paste", "clipboard", "notify"].includes(c.cmd))
      .map((c) => [c.cmd, c.mode, c.text]),
    [
      ["paste", "direct", "明天见 👋"],
      ["paste", "shortcut", "明天见 👋"],
    ],
  );
  app.send({ event: "menu", id: "quit" });
  await app.waitForExit();
  assert.match(app.logs(), /"event":"target_capture_failed","reason":"failed"/);
});

test("记窗超时后仍向当前焦点贴字，不复制或通知", { timeout: 8000 }, async (t) => {
  const commands = await dictate(t, "captureTimeout");
  assert.deepEqual(
    commands.map((c) => c.cmd),
    ["captureTarget", "record", "paste"],
  );
  assert.equal(commands.at(-1).mode, "direct");
  assert.equal(commands.at(-1).text, "明天见 👋");
});

test("记窗未取得令牌且只能复制时沿用普通贴字的提示", async (t) => {
  const app = await boot(t, {
    variables: { BAILIAN_API_KEY: "bl-good", FAKE_TARGET: "invalidTarget" },
    paste: "clipboard",
  });
  app.tap();
  await app.until("bar", "recording");
  app.tap();
  await app.until("bar", "done");
  assert.equal(app.commands.find((c) => c.cmd === "notify").message, "文字已复制，请手动粘贴");
});

for (const reason of ["missing", "failed", "timeout"]) {
  test(`目标窗口 ${reason} 时只复制成品并通知，不贴到当前窗口`, { timeout: 8000 }, async (t) => {
    const commands = await dictate(t, reason);
    assert.deepEqual(
      commands.map((c) => c.cmd),
      ["captureTarget", "record", "pasteTarget", "clipboard", "notify"],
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
