import assert from "node:assert/strict";
import { test } from "node:test";
import { createTranslator } from "../../../src/i18n/index.mjs";
import { apiKeyProblem } from "../../../src/server/providers/index.mjs";

const zh = createTranslator("zh-CN");
test("key 的样子：只该有看得见的英文字符；不对时说哪里不对，句子里不带 key 本身", () => {
  assert.equal(apiKeyProblem("AIzaSy-not_a.real-key"), null);
  assert.equal(apiKeyProblem("sk-proj-Abc_123-xyz"), null);
  // 管道喂进多行内容、复制时带上了别的字，都是这一类
  for (const bad of [
    "line-one-SECRET\nline-two-SECRET",
    "has SECRET space",
    "tab\tSECRET",
    "钥匙SECRET",
    "x-SECRET\u0007",
  ]) {
    const problem = apiKeyProblem(bad);
    assert.equal(typeof problem.key, "string");
    assert.doesNotMatch(zh.text(problem), /SECRET/);
    assert.doesNotMatch(JSON.stringify(problem), /SECRET/);
  }
  assert.match(zh.text(apiKeyProblem("a b")), /空格或换行/);
  assert.match(zh.text(apiKeyProblem("k".repeat(600))), /太长/);
});
