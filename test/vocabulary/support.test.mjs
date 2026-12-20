import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fitPromptTerms,
  fitTerms,
  PROMPT_VOCABULARY,
  VOCABULARY_KINDS,
  vocabularySupport,
} from "../../src/vocabulary/support.mjs";

test("做法只有三种：写进提示词、作为上下文、热词；写错了当场报错", () => {
  assert.deepEqual(VOCABULARY_KINDS, ["prompt", "context", "hotwords"]);
  assert.throws(() => vocabularySupport("magic"), /magic/);
  assert.equal(vocabularySupport("hotwords", { maxTerms: 100 }).kind, "hotwords");
});

test("挑词：按词典的先后挑，超过个数就停", () => {
  const support = vocabularySupport("hotwords", { maxTerms: 2 });
  assert.deepEqual(fitTerms(["a", "b", "c"], support), ["a", "b"]);
});

test("挑词：总字数（词之间算一个分隔）放不下的跳过，后面短的还能放就放", () => {
  const support = vocabularySupport("context", { maxChars: 7 });
  // "abc" 3 + 分隔 1 + "defgh" 5 = 9 放不下；"abc" + "de" = 6 放得下
  assert.deepEqual(fitTerms(["abc", "defgh", "de"], support), ["abc", "de"]);
});

test("挑词：单个词超了这一家的上限（纯英文按词数、含中文的按字数）就跳过，不占个数", () => {
  const support = vocabularySupport("hotwords", { maxTerms: 2, maxTermWords: 2, maxTermChars: 3 });
  assert.deepEqual(fitTerms(["one two three", "一二三四", "a b", "一二三", "c"], support), ["a b", "一二三"]);
});

test("收法是纯数据：能原样复制给别的进程（装本机模型时整项配置交给转写进程）", () => {
  const support = vocabularySupport("hotwords", { maxTerms: 2, maxTermWords: 7, maxTermChars: 15 });
  assert.deepEqual(structuredClone(support), support);
  assert.deepEqual(structuredClone(PROMPT_VOCABULARY), PROMPT_VOCABULARY);
});

test("挑词：词典是空的、或者模型不收词表（support 是 null）时一个都不送", () => {
  assert.deepEqual(fitTerms([], PROMPT_VOCABULARY), []);
  assert.deepEqual(fitTerms(["a"], null), []);
});

test("大模型的提示词有上限，免得每次听写的提示词无限变长", () => {
  assert.equal(PROMPT_VOCABULARY.kind, "prompt");
  assert.ok(Number.isFinite(PROMPT_VOCABULARY.maxTerms));
  assert.ok(Number.isFinite(PROMPT_VOCABULARY.maxChars));
  const many = Array.from({ length: 2000 }, (_, i) => `term${i}`);
  assert.equal(fitTerms(many, PROMPT_VOCABULARY).length, PROMPT_VOCABULARY.maxTerms);
});

test("挑词：表情、扩展区汉字一个按 4 个字算（本机 Qwen3 的上限其实是 token，它们一个要切成好几个）", () => {
  const support = vocabularySupport("hotwords", { maxChars: 9 });
  // "𠮷野" 算 5，"😀" 算 4：5 + 分隔 1 + 4 = 10 放不下；"ab" 2 → 5 + 1 + 2 = 8 放得下
  assert.deepEqual(fitTerms(["𠮷野", "😀", "ab"], support), ["𠮷野", "ab"]);
});

test("润色优先字面相符的词条，再按无声调拼音匹配标准写法和听错写法，排除无关词", () => {
  const entries = [
    "飞书",
    "飞行",
    "北京",
    { standard: "Claude", misheard: ["克劳德"] },
    { standard: "GitHub", misheard: ["吉哈布"] },
    "SpeakMore",
  ];
  assert.deepEqual(fitPromptTerms(entries, "用飞输和克劳的看看吉哈布里的 Speak More"), [
    "GitHub（常被听成：吉哈布）",
    "SpeakMore",
    "飞书",
    "Claude（常被听成：克劳德）",
  ]);
});

test("没有听错写法也可从中文音译找到 Claude，不拿短缩写或隔开的读音凑词", () => {
  assert.deepEqual(fitPromptTerms(["AI", "KDE", "Claude", "Runzo"], "克劳的和润，佐"), ["Claude"]);
});

test("润色在 emoji、连续拉丁字母和汉字混排时对齐音译，不跨非汉字拼接", () => {
  assert.deepEqual(fitPromptTerms(["Claude"], "👩‍💻ABC用克劳的检查 PR🚀"), ["Claude"]);
  assert.deepEqual(fitPromptTerms(["Claude"], "用克🚀ABC劳的检查"), []);
});

test("润色优先保留字面匹配，300 条内再选相差一字的长词，不把相近短词一并送出", () => {
  const exact = Array.from({ length: 299 }, (_, i) => `T${i}`);
  const selected = fitPromptTerms(["专属卡", "专有词典", "专用词典", ...exact], `专属词典 ${exact.join(" ")}`);
  assert.equal(selected.length, 300);
  assert.equal(selected.at(-1), "专有词典");
});
