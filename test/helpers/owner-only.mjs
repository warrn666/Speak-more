import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { currentUserSid } from "../../src/storage/owner-only.mjs";

// icacls /save 每个目录写两行：路径和 SDDL。读 SID，避免依赖系统语言和 PowerShell 模块。
function aclOf(path) {
  const dir = mkdtempSync(join(tmpdir(), "sm-acl-"));
  try {
    const file = join(dir, "acl.txt");
    execFileSync("icacls", [path, "/save", file], { windowsHide: true });
    const [, sddl] = readFileSync(file, "utf16le").split(/\r?\n/);
    assert.ok(sddl, `${path} 没有访问控制表`);
    return sddl.split("S:")[0];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function assertOwnerOnlyDir(path) {
  if (process.platform !== "win32") {
    assert.equal(statSync(path).mode & 0o777, 0o700);
    return;
  }
  const acl = aclOf(path);
  assert.match(acl, /^D:P/, `${path} 没有关闭权限继承`);
  // 仅当前用户和 SYSTEM（SY）两条显式允许，文件和子目录都继承完全控制。
  const expected = [`(A;OICI;FA;;;${currentUserSid()})`, "(A;OICI;FA;;;SY)"];
  assert.deepEqual(acl.match(/\([^)]+\)/g)?.sort(), expected.sort(), path);
}
