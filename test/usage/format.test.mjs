import assert from "node:assert/strict";
import { test } from "node:test";
import { createTranslator } from "../../src/i18n/index.mjs";
import { formatSeconds } from "../../src/usage/format.mjs";

const zh = createTranslator("zh-CN");
const en = createTranslator("en");

test("等待时间写成秒，一位小数，单位跟着界面语言", () => {
  assert.equal(formatSeconds(1700, zh), "1.7 秒");
  assert.equal(formatSeconds(640, zh), "0.6 秒");
  assert.equal(formatSeconds(12_000, zh), "12.0 秒");
  assert.equal(formatSeconds(1700, en), "1.7s");
});
