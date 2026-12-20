import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hostPlatform, isWindows } from "../platform.mjs";

// 让一个目录只有自己进得去：里面有录音和 key。目录里新建的文件跟着目录走，不用一个个设。
//   Linux、macOS：权限位 700。
//   Windows：权限位没有意义（chmod 只管只读属性），改的是目录的访问控制表：去掉从上层继承来的条目，
//     只留自己和 SYSTEM，往下的文件和子目录都继承这两条。账户名会按系统语言变，所以按 SID 给，不按名字。
/** SYSTEM 账户。系统服务（备份、杀毒）照常要能读，去掉它反而出怪问题 */
const SYSTEM_SID = "S-1-5-18";
let processSid;

/** 当前用户的 SID：whoami /user 的 CSV 输出是 "机器名\用户名","S-1-5-21-…" */
export function currentUserSid(run = execFileSync) {
  // 同一进程的配置和数据目录共用一次 whoami 结果。注入的命令不共享身份。
  if (run === execFileSync && processSid) return processSid;
  const line = run("whoami", ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", windowsHide: true });
  const sid = /^"(?:[^"\r\n]|"")+","(S-1-\d+(?:-\d+)+)"$/.exec(line.trim())?.[1];
  if (!sid) throw new Error("whoami /user 没给出有效的 SID");
  if (run === execFileSync) processSid = sid;
  return sid;
}

/**
 * @param {string} dir 已经建好的目录
 * @param {object} [options]
 * @param {NodeJS.Platform} [options.platform]
 * @param {typeof execFileSync} [options.run] 测试时换掉
 */
export function restrictToOwner(dir, { platform = hostPlatform, run = execFileSync } = {}) {
  if (!isWindows(platform)) {
    chmodSync(dir, 0o700);
    return;
  }
  // /inheritance:r 只清继承项，/grant:r 会保留其他 SID 的显式授权（例如管理员组 BA）。
  // 按 icacls /save 的格式整表替换。相对路径 . 指目录本身，D:P 阻止从父目录继承。
  const acl = `D:P(A;OICI;FA;;;${currentUserSid(run)})(A;OICI;FA;;;${SYSTEM_SID})`;
  const temp = mkdtempSync(join(tmpdir(), "sm-acl-"));
  try {
    const file = join(temp, "acl.txt");
    writeFileSync(file, `\uFEFF.\r\n${acl}\r\n`, { encoding: "utf16le", flag: "wx" });
    run("icacls", [dir, "/restore", file], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
