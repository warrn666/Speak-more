// 从安装目录调用随包的命令。预置一项设置，避免在 CI 上打开引导或注册登录启动项。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import manifest from "../../package.json" with { type: "json" };
import { resolvePaths } from "../../src/storage/paths.mjs";

const cwd = resolve(process.argv[2]);
const windows = process.platform === "win32";
const home = mkdtempSync(join(tmpdir(), "sm-"));
const env = {
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  APPDATA: join(home, "Roaming"),
  LOCALAPPDATA: join(home, "Local"),
  XDG_CONFIG_HOME: "",
  XDG_DATA_HOME: "",
};
delete env.SPEAKMORE_HELPER;
const paths = resolvePaths(env);

function cli(...args) {
  const result = windows
    ? spawnSync("cmd.exe", ["/d", "/c", "speakmore.cmd", ...args], { cwd, env, encoding: "utf8", timeout: 120000 })
    : spawnSync(join(cwd, "speakmore"), args, { cwd, env, encoding: "utf8", timeout: 120000 });
  if (result.error) throw result.error;
  return result;
}

try {
  mkdirSync(paths.configDir, { recursive: true });
  writeFileSync(paths.settingsFile, JSON.stringify({ language: "en" }));
  const version = cli("--version");
  assert.equal(version.status, 0, version.stderr);
  assert.equal(version.stdout.trim(), manifest.version);
  try {
    const start = cli("--desktop");
    assert.equal(start.status, 0, start.stderr);
    const result = cli("status", "--json");
    const { running, status } = JSON.parse(result.stdout);
    assert.equal(running, true);
    assert.equal(status.version, manifest.version);
    assert.equal(status.helper, "running");
    assert.equal(status.starting, false);
    // CI 没有模型提供方的 key，进程运行正常也可能尚不能听写。
    assert.equal(result.status, status.summary.ready ? 0 : 1, result.stderr);
  } finally {
    const stop = cli("stop");
    assert.equal(stop.status, 0, stop.stderr);
  }
} finally {
  rmSync(home, { recursive: true, force: true });
}
