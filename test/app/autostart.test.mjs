import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createAutostart } from "../../src/app/autostart.mjs";
import { startFromMenu } from "../../src/app/desktop-service.mjs";
import { createTranslator } from "../../src/i18n/index.mjs";

function homeFor(t) {
  const home = mkdtempSync(join(tmpdir(), "sm-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return home;
}

test("macOS 首次启动注册 LaunchAgent，回读和关闭以当前用户的 plist 为准", {
  skip: process.platform === "win32" && "LaunchAgent 需要 POSIX 主目录",
}, async (t) => {
  const home = homeFor(t);
  const file = join(home, "settings.json");
  const plist = join(home, "Library/LaunchAgents/io.github.warrn666.VoiceInput.plist");
  const options = { platform: "darwin", home, execPath: "/A & B/node", packageDir: "/A & B/app" };
  const first = createAutostart(file, true, options);
  await first.ready;
  assert.deepEqual(first.state, { autostart: true, autostartError: "" });
  const xml = readFileSync(plist, "utf8");
  assert.match(xml, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.ok(xml.includes("<string>/A &amp; B/node</string>"));
  assert.ok(xml.includes("<string>/A &amp; B/app/src/app/main.mjs</string>"));
  assert.ok(xml.includes(join(home, "Library/Logs/SpeakMore/main.log")));
  const next = createAutostart(file, false, options);
  await next.ready;
  assert.equal(next.state.autostart, true);
  assert.equal(await next.set(false), "");
  assert.equal(existsSync(plist), false);
  const off = createAutostart(file, false, options);
  await off.ready;
  assert.deepEqual(off.state, { autostart: false, autostartError: "" });
});

test("Windows 登录启动项仅改当前用户的 SpeakMore，路径中的空格保留", async (t) => {
  const file = join(homeFor(t), "settings.json");
  const key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
  const commands = [];
  const options = {
    platform: "win32",
    execPath: "C:\\Speak More\\node.exe",
    packageDir: "C:\\Speak More\\app",
    async run(command, args) {
      commands.push([command, ...args]);
      return { stdout: "    SpeakMore    REG_SZ    command\r\n" };
    },
  };
  const first = createAutostart(file, true, options);
  await first.ready;
  assert.equal(first.state.autostart, true);
  const next = createAutostart(file, false, options);
  await next.ready;
  assert.equal(next.state.autostart, true);
  assert.equal(await next.set(false), "");
  assert.deepEqual(commands, [
    [
      "reg.exe",
      "add",
      key,
      "/v",
      "SpeakMore",
      "/t",
      "REG_SZ",
      "/d",
      '"C:\\Speak More\\node.exe" "C:\\Speak More\\app\\bin\\speakmore.mjs" --desktop',
      "/f",
    ],
    ["reg.exe", "query", key, "/v", "SpeakMore"],
    ["reg.exe", "delete", key, "/v", "SpeakMore", "/f"],
  ]);
});

test("Windows 未注册启动项时显示关闭，写入失败时不保存错误状态", async (t) => {
  const file = join(homeFor(t), "settings.json");
  const service = createAutostart(file, false, {
    platform: "win32",
    async run(_command, args) {
      if (args[0] === "query" && !args.includes("/v")) return { stdout: "" };
      throw Object.assign(new Error("reg failed"), { code: 1 });
    },
  });
  await service.ready;
  assert.deepEqual(service.state, { autostart: false, autostartError: "" });
  const problem = await service.set(true);
  assert.match(createTranslator("en").text(problem), /Windows startup/i);
  assert.match(createTranslator("zh-CN").text(service.state.autostartError), /Windows 登录启动项/);
  assert.equal(service.state.autostart, false);
  assert.equal(existsSync(file), false);
});

test("登录启动状态读取失败和设置失败可以按界面语言显示", async (t) => {
  const service = createAutostart(join(homeFor(t), "settings.json"), false, {
    platform: "linux",
    async run() {
      throw new Error("systemctl failed");
    },
  });
  const en = createTranslator("en");
  await service.ready;
  assert.match(en.text(service.state.autostartError), /read.*login/i);
  assert.match(en.text(await service.set(true)), /systemd user service/);
});

test("从菜单启动仅拉起当前会话，Linux 使用用户单元，其他平台启动常驻进程", async () => {
  const actions = [];
  for (const platform of ["linux", "darwin", "win32"]) {
    await startFromMenu({
      platform,
      run: (name, args) => actions.push([name, ...args]),
      start: () => actions.push(platform),
    });
  }
  assert.deepEqual(actions, [["systemctl", "--user", "start", "speakmore.service"], "darwin", "win32"]);
});
