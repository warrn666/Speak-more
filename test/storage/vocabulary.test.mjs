import assert from "node:assert/strict";
import {
  chmodSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { createTranslator } from "../../src/i18n/index.mjs";
import { openVocabulary, readImportFile, replaceFile } from "../../src/storage/vocabulary.mjs";
import { MAX_IMPORT_BYTES, MAX_TERM_LENGTH, MAX_TERMS } from "../../src/vocabulary/terms.mjs";

const zh = createTranslator("zh-CN");
/** 报错里给人看的那句，按中文翻出来对得上 */
const said = (pattern) => (error) => pattern.test(zh.text(error.problem ?? error.message));

let dir;
let file;
let legacy;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "speakmore-vocabulary-"));
  file = join(dir, "dictionaries.json");
  legacy = join(dir, "vocabulary.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const openBooks = () => openVocabulary(file, legacy);
const stored = () => openBooks().list().items[0].entries;

test("没有文件就是空词典，不建文件", () => {
  assert.deepEqual(openBooks().terms(), []);
});

test("加词：规整后加在最前面，存成无听错写法的词条；新开的一份读到的一样", () => {
  const vocabulary = openBooks();
  assert.equal(vocabulary.add("  Runzo "), "Runzo");
  vocabulary.add("Claude   Code");
  assert.deepEqual(vocabulary.terms(), ["Claude Code", "Runzo"]);
  assert.deepEqual(stored(), [
    { standard: "Claude Code", misheard: [] },
    { standard: "Runzo", misheard: [] },
  ]);
  assert.deepEqual(openBooks().terms(), ["Claude Code", "Runzo"]);
});

test("加词：空的、太长的、已经有的（大小写不论）说清楚，不改文件", () => {
  const vocabulary = openBooks();
  vocabulary.add("GitHub");
  assert.throws(() => vocabulary.add("   "), said(/请输入/));
  assert.throws(() => vocabulary.add("x".repeat(MAX_TERM_LENGTH + 1)), said(new RegExp(`${MAX_TERM_LENGTH}`)));
  assert.throws(() => vocabulary.add("github"), said(/GitHub.*已在词典中/));
  assert.deepEqual(stored(), [{ standard: "GitHub", misheard: [] }]);
});

test("加词：满了就不加，说清上限", () => {
  writeFileSync(legacy, JSON.stringify({ terms: Array.from({ length: MAX_TERMS }, (_, i) => `t${i}`) }));
  assert.throws(() => openBooks().add("one more"), said(new RegExp(`${MAX_TERMS}`)));
});

test("改词：位置不变；改成别的已有词算重复；只改大小写可以；原来的词不在了说清楚", () => {
  const vocabulary = openBooks();
  for (const term of ["c", "b", "a"]) vocabulary.add(term);
  assert.equal(vocabulary.update("b", "Bee"), "Bee");
  assert.deepEqual(vocabulary.terms(), ["a", "Bee", "c"]);
  assert.throws(() => vocabulary.update("Bee", "A"), said(/已在词典中/));
  assert.equal(vocabulary.update("Bee", "BEE"), "BEE");
  assert.throws(() => vocabulary.update("zzz", "y"), said(/zzz/));
});

test("删词：一次删几个，按大小写不论认，回删了几个、哪些本来就不在（原样）", () => {
  const vocabulary = openBooks();
  for (const term of ["c", "b", "a"]) vocabulary.add(term);
  assert.deepEqual(vocabulary.remove(["A", "c", "nope"]), { removed: 2, missing: ["nope"] });
  assert.deepEqual(vocabulary.terms(), ["b"]);
});

test("预览不写入，确认后按文件覆盖，标准写法未变的保留命中，重开后可恢复覆盖前的词条和命中", () => {
  const books = openBooks();
  const id = books.createDefault();
  books.add("旧词");
  books.add("Claude");
  books.add("abc");
  books.recordHits([id], "旧词 Claude abc", 1000);
  const before = stored();
  const input = { id, text: "新词\nClaude,克劳的\nABC" };
  const { added, deleted, changed, revision } = books.previewImport(input);
  assert.deepEqual({ added, deleted, changed }, { added: 1, deleted: 1, changed: 2 });
  assert.deepEqual(stored(), before);
  books.importBook(input, revision);
  assert.deepEqual(stored(), [
    { standard: "新词", misheard: [] },
    { standard: "Claude", misheard: ["克劳的"], hitCount: 1, lastHitAt: 1000 },
    { standard: "ABC", misheard: [], hitCount: 1, lastHitAt: 1000 },
  ]);
  assert.equal(openBooks().list().items[0].canRestore, true);
  openBooks().restoreBook(id);
  assert.deepEqual(stored(), before);
  assert.ok(!books.list().items[0].canRestore);
});

test("覆盖只改大小写或全半角时保留命中和原添加时间，不重启 7 天优先期", (t) => {
  const now = Date.UTC(2026, 11, 20);
  t.mock.timers.enable({ apis: ["Date"], now });
  const books = openBooks();
  const id = importTerms(books, ["Claude", "ABC"]);
  books.recordHits([id], "Claude ABC");
  t.mock.timers.tick(7 * 86400000);
  const input = { id, text: "claude\nＡＢＣ\n新词" };
  const { added, deleted, changed, revision } = books.previewImport(input);
  assert.deepEqual({ added, deleted, changed }, { added: 1, deleted: 0, changed: 2 });
  books.importBook(input, revision);
  assert.deepEqual(stored(), [
    { standard: "claude", misheard: [], hitCount: 1, lastHitAt: now },
    { standard: "ＡＢＣ", misheard: [], hitCount: 1, lastHitAt: now },
    { standard: "新词", misheard: [] },
  ]);
  assert.equal(books.forDictation([id])[0].standard, "新词");
});

test("预览忽略听错写法的顺序，仍统计写法变动，导入采用文件顺序", () => {
  const books = openBooks();
  const id = importTerms(books, ["Claude,克劳德,克劳的"]);
  const input = { id, text: "Claude,克劳的,克劳德" };
  const { changed, revision } = books.previewImport(input);
  assert.equal(changed, 0);
  assert.equal(books.previewImport({ id, text: "Claude,克劳德,克劳得" }).changed, 1);
  books.importBook(input, revision);
  assert.deepEqual(stored()[0].misheard, ["克劳的", "克劳德"]);
});

function importTerms(books, terms) {
  const input = { name: "测试", text: terms.join("\n") };
  return books.importBook(input, books.previewImport(input).revision);
}

test("导入新词典：预览不建词典，超限、空名和重名不覆盖，空 JSON 词典可往返", () => {
  const books = openBooks();
  const input = { name: "项目", text: JSON.stringify({ format: "speakmore-dictionary", version: 1, entries: [] }) };
  const preview = books.previewImport(input);
  assert.deepEqual(books.list().items, []);
  const id = books.importBook(input, preview.revision);
  assert.deepEqual(books.exportBook(id), JSON.parse(input.text));
  assert.throws(() => books.previewImport(input), said(/重名/));
  assert.throws(() => books.previewImport({ ...input, name: " " }), said(/名称/));
  assert.throws(
    () =>
      importTerms(
        books,
        Array.from({ length: MAX_TERMS + 1 }, (_, i) => String(i)),
      ),
    said(/5000/),
  );
  assert.equal(books.list().items.length, 1);
});

test("手改的旧词典迁移时照样规整、去重，空的丢掉", () => {
  const vocabulary = openBooks();
  assert.deepEqual(vocabulary.terms(), []);
  writeFileSync(legacy, JSON.stringify({ terms: ["  Runzo ", "runzo", "", "埋点"] }));
  assert.deepEqual(vocabulary.terms(), ["Runzo", "埋点"]);
});

test("文件坏了照实报错，说是哪个文件；不当成空词典、也不覆盖它", () => {
  writeFileSync(legacy, "{ not json");
  const vocabulary = openBooks();
  assert.throws(() => vocabulary.terms(), said(/vocabulary\.json/));
  assert.throws(() => vocabulary.add("a"), said(/vocabulary\.json/));
  assert.equal(readFileSync(legacy, "utf8"), "{ not json");
  writeFileSync(legacy, JSON.stringify({ terms: "a,b" }));
  assert.throws(() => openBooks().terms(), said(/vocabulary\.json/));
});

// ---------- 2026-10-19 对抗审查后补的 ----------

test("写是原子的：先写临时文件再换上去，不留临时文件；只有自己读得了", () => {
  const vocabulary = openBooks();
  vocabulary.add("Runzo");
  assert.deepEqual(readdirSync(dir), ["dictionaries.json"]);
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
});

test("手改的文件开头带 BOM 也认；写坏了的报格式不对，报错里不带文件内容（这句话会进日志）", () => {
  writeFileSync(legacy, `\uFEFF${JSON.stringify({ terms: ["埋点"] })}`);
  assert.deepEqual(openBooks().terms(), ["埋点"]);
  rmSync(file);
  writeFileSync(legacy, '{"terms": ["张三的秘密项目",]}');
  assert.throws(
    () => openBooks().terms(),
    (error) =>
      said(/格式不对/)(error) && !JSON.stringify(error.problem).includes("秘密") && !error.message.includes("秘密"),
  );
});

test("改词典之前重新读文件，不看缓存：别处在同一时刻改了（修改时间、大小都一样）也不会被冲掉", () => {
  const app = openBooks();
  app.add("abc");
  assert.deepEqual(app.terms(), ["abc"]);
  const when = statSync(file).mtime;
  openBooks().update("abc", "abd");
  utimesSync(file, when, when);
  app.add("xyz");
  assert.deepEqual(openBooks().terms(), ["xyz", "abd"]);
});

test("手改到超过上限：还能加的是 0，不是负数；加词照实说满了", () => {
  writeFileSync(legacy, JSON.stringify({ terms: Array.from({ length: MAX_TERMS + 5 }, (_, i) => `t${i}`) }));
  const vocabulary = openBooks();

  assert.throws(() => vocabulary.add("new"), said(/已满/));
});

test("写不进去（没有权限）报成一句人话，说是哪个文件", {
  skip: process.platform === "win32" || process.getuid?.() === 0,
}, () => {
  const vocabulary = openBooks();
  vocabulary.add("a");
  chmodSync(dir, 0o500);
  try {
    assert.throws(() => vocabulary.add("b"), said(/写不进词典文件 .*dictionaries\.json：没有权限/));
  } finally {
    chmodSync(dir, 0o700);
  }
});

test("换上新文件：Windows 上目标正被别的程序开着（EPERM、EACCES、EBUSY）隔一会儿再试；别的错误、别的系统不重试", () => {
  /** 按给的错误代码依次失败，用完了就成功 */
  const failing = (...codes) => {
    const calls = [];
    const rename = (from, to) => {
      calls.push([from, to]);
      const code = codes.shift();
      if (code) throw Object.assign(new Error(code), { code });
    };
    return { calls, rename };
  };
  const waits = [0, 0, 0];

  let attempt = failing("EPERM", "EBUSY");
  replaceFile("tmp", "target", { rename: attempt.rename, platform: "win32", waits });
  assert.deepEqual(attempt.calls, [
    ["tmp", "target"],
    ["tmp", "target"],
    ["tmp", "target"],
  ]);

  // 一直被拒：等完了照原样抛出，交给上面报成"写不进去"
  attempt = failing("EACCES", "EACCES", "EACCES", "EACCES", "EACCES");
  assert.throws(() => replaceFile("tmp", "target", { rename: attempt.rename, platform: "win32", waits }), {
    code: "EACCES",
  });
  assert.equal(attempt.calls.length, waits.length + 1);

  attempt = failing("ENOENT");
  assert.throws(() => replaceFile("tmp", "target", { rename: attempt.rename, platform: "win32", waits }), {
    code: "ENOENT",
  });
  assert.equal(attempt.calls.length, 1);

  // macOS、Linux 上的 EPERM 就是没有权限，等也没用
  attempt = failing("EPERM");
  assert.throws(() => replaceFile("tmp", "target", { rename: attempt.rename, platform: "darwin", waits }), {
    code: "EPERM",
  });
  assert.equal(attempt.calls.length, 1);
});

test("读要导入的文件：UTF-8、带 BOM 的 UTF-16、GBK 都认；不是文本、太大、读不出都说清是哪个文件", async () => {
  const at = (name, bytes) => {
    const path = join(dir, name);
    writeFileSync(path, bytes);
    return path;
  };
  assert.equal(await readImportFile(at("u8.csv", "埋点\n")), "埋点\n");
  assert.equal(
    await readImportFile(at("le.txt", Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("埋点", "utf16le")]))),
    "埋点",
  );
  // "埋点" 的 GBK：C2F1 B5E3
  assert.equal(await readImportFile(at("gbk.csv", Buffer.from([0xc2, 0xf1, 0xb5, 0xe3]))), "埋点");
  await assert.rejects(
    readImportFile(at("bin.csv", Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0, 1]))),
    said(/不是文本文件/),
  );
  await assert.rejects(readImportFile(at("big.csv", Buffer.alloc(MAX_IMPORT_BYTES + 1, 0x61))), said(/文件过大/));
  await assert.rejects(readImportFile(join(dir, "nope.csv")), said(/读不出 .*nope\.csv：文件不存在/));
});

test("每本专有词典可收 5000 条，再加一条提示已满", () => {
  const vocabulary = openBooks();
  importTerms(
    vocabulary,
    Array.from({ length: 4999 }, (_, i) => `词${i}`),
  );
  vocabulary.add("末条");
  assert.equal(openBooks().terms().length, 5000);
  assert.throws(() => vocabulary.add("超额"), said(/5000/));
});

test("旧词条按成品的标准写法命中，每次听写只记一次，更新听错写法保留累计和最近时间", () => {
  const entries = [
    { standard: "Claude", misheard: ["克劳的"] },
    { standard: "KDE", misheard: ["桌面"] },
  ];
  writeFileSync(file, JSON.stringify({ items: [{ id: "book", name: "开发", entries }] }));
  const vocabulary = openBooks();
  vocabulary.recordHits(["book"], "Claude 和 Claude，桌面", 1000);
  openBooks().recordHits(["book"], "Claude", 2000);
  vocabulary.addCorrection("book", { standard: "Claude", misheard: "克劳德" });
  assert.deepEqual(stored(), [
    { standard: "Claude", misheard: ["克劳的", "克劳德"], hitCount: 2, lastHitAt: 2000 },
    entries[1],
  ]);
  assert.deepEqual(vocabulary.forDictation(["book"])[0], { standard: "Claude", misheard: ["克劳的", "克劳德"] });
});

test("转写先看近 30 天命中次数，同次数最近命中的在前，过期后仍有累计次数", () => {
  const day = 86400000;
  const now = 100 * day;
  writeFileSync(legacy, JSON.stringify(["甲", "乙", "丙", "丁"]));
  const vocabulary = openBooks();
  const [{ id }] = vocabulary.list().items;
  const hit = (text, ago) => vocabulary.recordHits([id], text, now - ago);
  hit("甲", 31 * day);
  hit("甲", 30 * day + 1);
  hit("丁", 30 * day);
  hit("丁", 20 * day);
  hit("乙", day);
  hit("丙", 1);
  assert.deepEqual(
    openBooks()
      .forDictation([id], now)
      .map((entry) => entry.standard),
    ["丁", "丙", "乙", "甲"],
  );
  assert.equal(stored()[0].hitCount, 2);
});

test("新词条在添加后 7 天内优先，之后按命中排序，词典本身仍按添加时间", (t) => {
  const now = Date.UTC(2026, 11, 20);
  t.mock.timers.enable({ apis: ["Date"], now });
  writeFileSync(legacy, JSON.stringify(["旧词"]));
  const vocabulary = openBooks();
  const [{ id }] = vocabulary.list().items;
  vocabulary.recordHits([id], "旧词");
  vocabulary.add("新词");
  const first = () => openBooks().forDictation([id])[0].standard;
  t.mock.timers.tick(7 * 86400000 - 1);
  assert.equal(first(), "新词");
  t.mock.timers.tick(1);
  assert.equal(first(), "旧词");
  assert.deepEqual(vocabulary.terms(), ["新词", "旧词"]);
});

test("含拉丁字母的标准写法忽略大小写，整段两侧不能有拉丁字母或数字，中文词条仍按出现命中", () => {
  const vocabulary = openBooks();
  importTerms(vocabulary, ["AI", "Claude", "Claude Code", "GitHub Actions", "C++", "Café", "飞书"]);
  const [{ id }] = vocabulary.list().items;
  const counts = () => stored().map((entry) => entry.hitCount ?? 0);
  vocabulary.recordHits(
    [id],
    "PAID AI2 3AI xClaude Code Claude Code9 GitHub ActionsX 2GitHub Actions C++7 ÉCafé 我用飞书开会",
  );
  assert.deepEqual(counts(), [0, 1, 0, 0, 0, 0, 1]);
  vocabulary.recordHits([id], "PAID (ai) claude、CLAUDE CODE，github actions、c++、CAFÉ，飞书飞书");
  assert.deepEqual(counts(), [1, 2, 1, 1, 1, 1, 2]);
});

test("英文词条紧贴汉字或假名仍命中，紧贴拉丁字母或数字不命中", () => {
  const vocabulary = openBooks();
  importTerms(vocabulary, ["Claude", "AI", "v2"]);
  const [{ id }] = vocabulary.list().items;
  const counts = () => stored().map((entry) => entry.hitCount ?? 0);
  vocabulary.recordHits([id], "ClaudeCode PAID ÉClaude Claudeü 3v2 v20");
  assert.deepEqual(counts(), [0, 0, 0]);
  vocabulary.recordHits([id], "用Claude写代码");
  assert.deepEqual(counts(), [1, 0, 0]);
  vocabulary.recordHits([id], "カAIの版本是v2");
  assert.deepEqual(counts(), [1, 1, 1]);
});

test("Windows 主进程已保护配置目录时，词典首次写入不重复授权，目录重建后必须重新授权", () => {
  const vocabulary = openVocabulary(file, legacy, {
    platform: "win32",
    aclReady: true,
    run() {
      throw new Error("权限命令不可用");
    },
  });
  vocabulary.add("SpeakMore");
  assert.deepEqual(vocabulary.terms(), ["SpeakMore"]);
  rmSync(dir, { recursive: true });
  assert.throws(() => vocabulary.add("KDE"));
  assert.deepEqual(readdirSync(dir), []);
});

test("Windows 离线新建专有词典时，目录访问权限设置失败就不写入，修复后可重试", () => {
  const folder = join(dir, "SpeakMore");
  const target = join(folder, "dictionaries.json");
  let denied = true;
  const vocabulary = openVocabulary(target, undefined, {
    platform: "win32",
    run(command) {
      if (command === "whoami") return '"本机用户","S-1-5-21-42"';
      if (denied) throw new Error("访问被拒绝");
    },
  });
  assert.throws(() => vocabulary.add("SpeakMore"));
  assert.deepEqual(readdirSync(folder), []);
  denied = false;
  vocabulary.add("SpeakMore");
  assert.deepEqual(vocabulary.terms(), ["SpeakMore"]);
});

test("导入多列 CSV：跳过模板表头、空行和重复词，保留引号里的分隔符，按原文件行号报告无效行", () => {
  const csv = [
    "\uFEFF标准写法,常被听成 1,常被听成 2",
    '"Hello, World","say ""Hi""","甲,乙"',
    "",
    ",无标准写法",
    "GitHub;吉特;吉特;",
    "github",
    '坏行,"未闭合',
    `过长,${"A".repeat(51)}`,
    "旧单列",
  ].join("\r\n");
  const result = openBooks().previewImport({ text: csv, name: "测试" });
  assert.deepEqual(result.invalid, [4, 7, 8]);
  assert.equal(result.duplicates, 1);
  assert.equal(result.added, 3);
  assert.deepEqual(result.entries, [
    { standard: "Hello, World", misheard: ['say "Hi"', "甲,乙"] },
    { standard: "GitHub", misheard: ["吉特"] },
    { standard: "旧单列", misheard: [] },
  ]);
});

test("一本专有词典往返 JSON，导出只含格式、版本和词条，命中数据留在本机", () => {
  const books = openBooks();
  const id = books.createDefault();
  const entry = { standard: "SpeakMore", misheard: ["斯皮克莫", "Speak More"] };
  books.change({ action: "saveEntry", id, ...entry });
  books.recordHits([id], "SpeakMore");
  books.change({ action: "save", name: "其他" });
  const data = books.exportBook(id);
  assert.deepEqual(data, { format: "speakmore-dictionary", version: 1, entries: [entry] });
  data.entries.push({ standard: "错误", misheard: [1] }, null);
  data.entries[0].hitCount = 8;
  const preview = books.previewImport({ name: "团队", text: JSON.stringify(data) });
  assert.deepEqual(preview.entries, [entry]);
  assert.deepEqual(preview.invalid, [2, 3]);
  for (const text of [
    "{",
    "不是 JSON",
    "[]",
    JSON.stringify({ ...data, version: 2 }),
    JSON.stringify({ ...data, format: "other" }),
  ]) {
    assert.throws(() => books.previewImport({ name: "团队", text, filename: "test.json" }), said(/JSON/));
  }
});

test("空文本、全无效、目标或文件变更均不能误清词典，确认期间的命中仍保留", () => {
  const books = openBooks();
  const id = books.createDefault();
  books.add("原词");
  for (const text of ["", ",没有标准写法"]) {
    const input = { id, text };
    assert.throws(() => books.importBook(input, books.previewImport(input).revision), said(/有效词条/));
  }
  const input = { id, text: "原词,园词" };
  const { revision } = books.previewImport(input);
  assert.throws(() => books.importBook({ ...input, text: "别的词" }, revision), said(/重新预览/));
  books.add("新词");
  assert.throws(() => books.importBook(input, revision), said(/重新预览/));
  assert.deepEqual(books.terms(), ["新词", "原词"]);
  const next = books.previewImport(input);
  books.recordHits([id], "原词", 50);
  books.importBook(input, next.revision);
  assert.equal(stored()[0].lastHitAt, 50);
});
