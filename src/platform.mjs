// 默认使用运行 Node 的系统。平台适配器也接受显式的平台名。
export const hostPlatform = process.platform;

export function browserCommand(url, platform = hostPlatform) {
  if (platform === "win32") return ["cmd.exe", "/d", "/c", "start", "", url];
  return [platform === "darwin" ? "open" : "xdg-open", url];
}

export const supportsFollowMode = (platform = hostPlatform) => platform === "linux";
export const isWindows = (platform = hostPlatform) => platform === "win32";
