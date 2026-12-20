import { execFileSync } from "node:child_process";
import manifest from "../../package.json" with { type: "json" };

// 登录自启由主进程管理，点菜单只启动当前会话。
export function startFromMenu() {
  execFileSync("systemctl", ["--user", "start", `${manifest.name}.service`], { stdio: "inherit" });
}
