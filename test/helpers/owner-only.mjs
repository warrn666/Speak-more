import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { currentUserSid } from "../../src/storage/owner-only.mjs";

// icacls /save 每个目录写两行：路径和 SDDL。读 SID，避免依赖系统语言和 PowerShell 模块。
function aclOf(path, run) {
  const dir = mkdtempSync(join(tmpdir(), "sm-acl-"));
  try {
    const file = join(dir, "acl.txt");
    run("icacls", [path, "/save", file], { windowsHide: true });
    const [, sddl] = readFileSync(file, "utf16le").split(/\r?\n/);
    assert.ok(sddl, `${path} 没有访问控制表`);
    return sddl.split("S:")[0];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function assertOwnerOnlyDir(path, { platform = process.platform, run = execFileSync } = {}) {
  if (platform !== "win32") {
    assert.equal(statSync(path).mode & 0o777, 0o700);
    return;
  }
  const acl = aclOf(path, run);
  assert.match(acl, /^D:P/, `${path} 没有关闭权限继承`);
  const user = currentUserSid(run);
  const aliases = { BA: "S-1-5-32-544", SY: "S-1-5-18" };
  // LA 是本机管理员账户（RID 500），不能把管理员组或普通用户当成它。
  if (/^S-1-5-21-\d+-\d+-\d+-500$/.test(user)) aliases.LA = user;
  const normalized = acl.replace(/;;;([A-Z]{2})\)/g, (ace, sid) => (aliases[sid] ? `;;;${aliases[sid]})` : ace));
  const expected = [`(A;OICI;FA;;;${user})`, "(A;OICI;FA;;;S-1-5-18)"];
  assert.deepEqual(normalized.match(/\([^)]+\)/g)?.sort(), expected.sort(), path);
}
