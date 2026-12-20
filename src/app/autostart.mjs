import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { saveAutostart } from "../storage/settings.mjs";

// 与 RPM 用户单元对齐时只改这里。
const unit = "speakmore.service";
const run = (action) => promisify(execFile)("systemctl", ["--user", action, unit], { timeout: 3000 });

export function createAutostart(file, firstRun) {
  let enabled = false;
  let error = "";
  async function apply(value) {
    try {
      await run(value ? "enable" : "disable");
      enabled = value;
      error = "";
    } catch {
      error = "登录时启动设置失败，请检查 systemd 用户服务";
    }
  }

  async function initialize() {
    if (firstRun) return apply(true);
    try {
      await run("is-enabled");
      enabled = true;
    } catch (cause) {
      if (cause.stdout?.trim() !== "disabled") error = "无法读取登录时启动状态";
    }
  }

  const ready = initialize();
  return {
    get state() {
      return { autostart: enabled, autostartError: error };
    },
    ready,
    async set(value) {
      await apply(value);
      if (!error) saveAutostart(file, value);
      return error;
    },
  };
}
