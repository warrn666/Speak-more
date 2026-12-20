import assert from "node:assert/strict";
import { test } from "node:test";
import { restrictToOwner } from "../../src/storage/owner-only.mjs";

test("Windows 按当前用户和 SYSTEM 的 SID 赋予目录、子目录及文件权限，拒绝异常 SID", () => {
  const dir = "C:\\Local Data\\SpeakMore";
  const grants = [];
  let sid = "S-1-5-21-42";
  const run = (command, args) => {
    if (command === "whoami") return `"主机,用户","${sid}"\r\n`;
    grants.push([command, ...args]);
  };
  restrictToOwner(dir, { platform: "win32", run });
  assert.deepEqual(grants, [
    ["icacls", dir, "/inheritance:r", "/grant:r", "*S-1-5-21-42:(OI)(CI)F", "*S-1-5-18:(OI)(CI)F"],
  ]);
  for (sid of ["S-1-invalid", 'S-1-5-"21-42', 'S-1-5-21-42"\r\n"其他用户","S-1-5-21-43']) {
    assert.throws(() => restrictToOwner(dir, { platform: "win32", run }), /SID/);
  }
  assert.equal(grants.length, 1);
});
