import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { assertOwnerOnlyDir } from "../helpers/owner-only.mjs";

function checkStorage(t, overrides, config, data) {
  const home = mkdtempSync(join(tmpdir(), "xdg-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { HOME: home, ...overrides(home) };
  const cli = (...args) => execFileSync(process.execPath, [resolve("bin/speakmore.mjs"), ...args], { env });
  cli("config", "set", "theme", "indigo");
  cli("dict", "add", "GitHub");
  const configDir = join(home, config, "speakmore");
  const dataDir = join(home, data, "speakmore");
  assert.ok(existsSync(join(configDir, "settings.json")));
  assert.ok(existsSync(join(configDir, "dictionaries.json")));
  assertOwnerOnlyDir(configDir);
  assertOwnerOnlyDir(dataDir);
  assert.ok(existsSync(join(dataDir, "run")));
}

test("两个 XDG 目录均未设置时，配置和数据分别写入 ~/.config 和 ~/.local/share", (t) => {
  checkStorage(t, () => ({}), ".config", ".local/share");
});

test("两个 XDG 目录分别指定时，设置和专有词典跟随配置目录，运行文件跟随数据目录", (t) => {
  checkStorage(t, (home) => ({ XDG_CONFIG_HOME: join(home, "cfg"), XDG_DATA_HOME: join(home, "data") }), "cfg", "data");
});
