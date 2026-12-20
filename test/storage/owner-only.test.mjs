import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { restrictToOwner } from "../../src/storage/owner-only.mjs";
import { assertOwnerOnlyDir } from "../helpers/owner-only.mjs";

test("Windows 权限检查认出本机管理员 LA 和 SYSTEM，仍拒绝管理员组 BA", () => {
  const admin = "S-1-5-21-11-22-33-500";
  const check = (sid, acl) =>
    assertOwnerOnlyDir("C:\\SpeakMore", {
      platform: "win32",
      run(command, args) {
        if (command === "whoami") return `"主机\\用户","${sid}"\r\n`;
        writeFileSync(args[2], `\uFEFFSpeakMore\r\n${acl}\r\n`, "utf16le");
      },
    });
  const grants = "(A;OICI;FA;;;LA)(A;OICI;FA;;;SY)";
  check(admin, `D:PAI${grants}`);
  check(admin, `D:P(A;OICI;FA;;;S-1-5-18)(A;OICI;FA;;;${admin})`);
  assert.throws(
    () => check(admin, `D:P(A;OICI;FA;;;BA)${grants}`),
    (error) => error.actual.includes("(A;OICI;FA;;;S-1-5-32-544)"),
  );
  assert.throws(() => check("S-1-5-21-11-22-33-1001", `D:P${grants}`), assert.AssertionError);
  assert.throws(() => check(admin, `D:AI${grants}`), assert.AssertionError);
});

test("Windows 用本人和 SYSTEM 的两条授权覆盖整个目录权限表，清除已有的显式授权", () => {
  const dir = "C:\\Local Data\\SpeakMore";
  let file;
  const run = (command, args) => {
    if (command === "whoami") return '"主机,用户","S-1-5-21-11-22-33-500"\r\n';
    assert.equal(command, "icacls");
    assert.deepEqual(args.slice(0, 2), [dir, "/restore"]);
    file = args[2];
    assert.equal(
      readFileSync(file, "utf16le"),
      "\uFEFF.\r\nD:P(A;OICI;FA;;;S-1-5-21-11-22-33-500)(A;OICI;FA;;;S-1-5-18)\r\n",
    );
  };
  restrictToOwner(dir, { platform: "win32", run });
  assert.ok(file && !existsSync(file));
});

test("Windows 拒绝异常 SID，不执行授权", () => {
  for (const sid of ["S-1-invalid", 'S-1-5-"21-42', 'S-1-5-21-42"\r\n"其他用户","S-1-5-21-43']) {
    const run = (command) => {
      assert.equal(command, "whoami");
      return `"主机,用户","${sid}"\r\n`;
    };
    assert.throws(() => restrictToOwner("C:\\SpeakMore", { platform: "win32", run }), /SID/);
  }
});
