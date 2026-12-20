import { execFile, execFileSync } from "node:child_process";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve, win32 } from "node:path";
import { promisify } from "node:util";
import manifest from "../../package.json" with { type: "json" };
import { msg } from "../i18n/index.mjs";
import { hostPlatform } from "../platform.mjs";
import { resolvePaths } from "../storage/paths.mjs";

const unit = `${manifest.name}.service`;
const label = "io.github.warrn666.VoiceInput";
const xml = (value) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function launchAgent(home, execPath, packageDir) {
  const dir = join(home, "Library/LaunchAgents");
  const file = join(dir, `${label}.plist`);
  const log = xml(resolvePaths({}, home, "darwin").logFile);
  // 只改下次登录的启动项，不在切换设置时重启或卸载当前会话。
  return {
    failure: msg("autostart.launchAgent"),
    async read() {
      try {
        return (await stat(file)).isFile();
      } catch (error) {
        if (error.code === "ENOENT") return false;
        throw error;
      }
    },
    async set(enabled) {
      if (!enabled) return rm(file, { force: true });
      await mkdir(dir, { recursive: true });
      await writeFile(
        file,
        `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key><array>
    <string>${xml(execPath)}</string>
    <string>${xml(join(packageDir, manifest.main))}</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>${log}</string>
  <key>StandardErrorPath</key><string>${log}</string>
</dict></plist>
`,
        { mode: 0o600 },
      );
    },
  };
}

function windowsRun(execPath, packageDir, run) {
  const key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
  const entry = win32.join(packageDir, manifest.bin.speakmore);
  const command = `"${execPath}" "${entry}" --desktop`;
  const options = { timeout: 3000, windowsHide: true };
  const reg = (action, ...args) => run("reg.exe", [action, key, "/v", manifest.productName, ...args], options);
  return {
    failure: msg("autostart.windows"),
    async read() {
      try {
        await reg("query");
        return true;
      } catch (error) {
        // 值不存在与访问被拒都返回 1，确认 Run 本身可读再视为关闭。
        if (error.code !== 1) throw error;
        await run("reg.exe", ["query", key], options);
        return false;
      }
    },
    set: (enabled) => (enabled ? reg("add", "/t", "REG_SZ", "/d", command, "/f") : reg("delete", "/f")),
  };
}

export function loginService({
  platform = hostPlatform,
  home = homedir(),
  execPath = process.execPath,
  packageDir = resolve(import.meta.dirname, "../.."),
  run = promisify(execFile),
} = {}) {
  if (platform === "darwin") return launchAgent(home, execPath, packageDir);
  if (platform === "win32") return windowsRun(execPath, packageDir, run);
  const systemctl = (action) => run("systemctl", ["--user", action, unit], { timeout: 3000 });
  return {
    failure: msg("autostart.systemd"),
    async read() {
      try {
        await systemctl("is-enabled");
        return true;
      } catch (error) {
        if (error.stdout?.trim() === "disabled") return false;
        throw error;
      }
    },
    set: (enabled) => systemctl(enabled ? "enable" : "disable"),
  };
}

// macOS 和 Windows 沿用 CLI 的单实例检查、日志重定向和脱离终端启动。
export function startFromMenu({ platform = hostPlatform, run = execFileSync, start }) {
  if (platform !== "linux") return start();
  run("systemctl", ["--user", "start", unit], { stdio: "inherit" });
  return 0;
}
