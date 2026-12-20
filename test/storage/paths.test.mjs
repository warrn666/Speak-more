import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { ensureStorage, resolvePaths } from "../../src/storage/paths.mjs";
import { desktopEnv } from "../helpers/desktop-env.mjs";
import { assertOwnerOnlyDir } from "../helpers/owner-only.mjs";

function checkStorage(t, overrides, config, data) {
  const home = mkdtempSync(join(tmpdir(), "xdg-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { ...desktopEnv(home), ...overrides(home) };
  const cli = (...args) => execFileSync(process.execPath, [resolve("bin/speakmore.mjs"), ...args], { env });
  cli("config", "set", "theme", "indigo");
  cli("dict", "add", "GitHub");
  const configDir = join(home, config);
  const dataDir = join(home, data);
  assert.ok(existsSync(join(configDir, "settings.json")));
  assert.ok(existsSync(join(configDir, "dictionaries.json")));
  assertOwnerOnlyDir(configDir);
  assertOwnerOnlyDir(dataDir);
  assert.ok(existsSync(join(dataDir, "run")));
}

test("没有指定目录时，CLI 使用系统默认位置保存配置和数据", (t) => {
  const support = "Library/Application Support/SpeakMore";
  const [config, data] = {
    linux: [".config/speakmore", ".local/share/speakmore"],
    darwin: [support, support],
    win32: ["AppData/Roaming/SpeakMore", "AppData/Local/SpeakMore"],
  }[process.platform];
  checkStorage(t, () => ({}), config, data);
});

test("两个 XDG 目录分别指定时，设置和专有词典跟随配置目录，运行文件跟随数据目录", {
  skip: process.platform !== "linux" && "只有 Linux 使用 XDG 目录",
}, (t) => {
  checkStorage(
    t,
    (home) => ({ XDG_CONFIG_HOME: join(home, "cfg"), XDG_DATA_HOME: join(home, "data") }),
    "cfg/speakmore",
    "data/speakmore",
  );
});

test("macOS 配置和数据共用应用支持目录，日志目录仅本人可读", {
  skip: process.platform === "win32" && "Windows 临时目录不是 POSIX 绝对路径",
}, (t) => {
  const home = mkdtempSync(join(tmpdir(), "sm-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const paths = resolvePaths({ XDG_DATA_HOME: "/wrong" }, home, "darwin");
  const support = join(home, "Library/Application Support/SpeakMore");
  assert.equal(paths.settingsFile, join(support, "settings.json"));
  assert.equal(paths.historyDb, join(support, "recent.db"));
  assert.equal(paths.controlSocket, join(support, "run/control.sock"));
  assert.equal(paths.logFile, join(home, "Library/Logs/SpeakMore/main.log"));
  ensureStorage(paths);
  assertOwnerOnlyDir(join(home, "Library/Logs/SpeakMore"));
});

test("Windows 配置随漫游目录，数据和日志留在本机，控制管道按目录区分", () => {
  const env = { APPDATA: "D:\\Roaming", LOCALAPPDATA: "E:\\Local" };
  const paths = resolvePaths(env, "C:\\Users\\Lin", "win32");
  assert.equal(paths.settingsFile, "D:\\Roaming\\SpeakMore\\settings.json");
  assert.equal(paths.historyDb, "E:\\Local\\SpeakMore\\recent.db");
  assert.equal(paths.logFile, "E:\\Local\\SpeakMore\\logs\\main.log");
  assert.ok(paths.controlSocket.startsWith("\\\\.\\pipe\\speakmore-"));
  const fallback = resolvePaths({ USERPROFILE: "C:\\Users\\Lin" }, undefined, "win32");
  assert.equal(fallback.configDir, "C:\\Users\\Lin\\AppData\\Roaming\\SpeakMore");
  assert.equal(fallback.dataDir, "C:\\Users\\Lin\\AppData\\Local\\SpeakMore");
  assert.notEqual(paths.controlSocket, fallback.controlSocket);
});
