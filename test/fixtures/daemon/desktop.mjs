// 只替换主进程请求的桌面命令，不打开浏览器或改动真实登录启动项。
// macOS 的 LaunchAgent 可以直接写入临时 HOME。
import childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import { appendFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";

const { spawn, execFile } = childProcess;
const browser = { linux: "xdg-open", darwin: "open", win32: "cmd.exe" }[process.platform];
childProcess.spawn = (command, args, options) => {
  if (command !== browser) return spawn(command, args, options);
  appendFileSync(join(process.env.HOME, "opened"), `${args.at(-1)}\n`);
  const child = new EventEmitter();
  child.unref = () => {};
  queueMicrotask(() => child.emit("spawn"));
  return child;
};

let enabled = false;
childProcess.execFile = (command, args, options, callback) => {
  if (command !== "reg.exe" && command !== "systemctl") return execFile(command, args, options, callback);
  if (command === "systemctl") appendFileSync(join(process.env.HOME, "systemctl.log"), `${args.join(" ")}\n`);
  const action = command === "systemctl" ? args[1] : args[0];
  if (action === "enable" || action === "add") enabled = true;
  if (action === "disable" || action === "delete") enabled = false;
  const missing = !enabled && (action === "is-enabled" || (action === "query" && args.includes("/v")));
  callback(missing ? Object.assign(new Error("disabled"), { code: 1, stdout: "disabled" }) : null, "");
};
syncBuiltinESMExports();
