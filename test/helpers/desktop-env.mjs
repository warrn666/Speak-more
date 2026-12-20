import { join } from "node:path";
import { resolvePaths } from "../../src/storage/paths.mjs";

// 子进程只看临时用户的目录。Windows 的 whoami 和 icacls 仍从系统目录运行。
export function desktopEnv(home) {
  const env = { HOME: home, LANG: "zh_CN.UTF-8" };
  if (process.platform === "win32") {
    env.USERPROFILE = home;
    env.PATH = join(process.env.SystemRoot, "System32");
  }
  return env;
}

export function driverAddress(env) {
  return process.platform === "win32" ? `${resolvePaths(env).controlSocket}-driver` : join(env.HOME, "driver.sock");
}
