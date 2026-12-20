import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, test } from "node:test";
import { createTranslator } from "../../src/i18n/index.mjs";
import { openHistory } from "../../src/storage/history.mjs";

const zh = createTranslator("zh-CN");
/** 报错里给人看的那句，按中文翻出来对得上 */
const said = (pattern) => (error) => pattern.test(zh.text(error.problem ?? error.message));

let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "speakmore-history-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const entry = (overrides = {}) => ({
  id: "a1",
  kind: "dictate",
  status: "completed",
  refinedText: "我们后天开会。",
  error: null,
  duration: 4.2,
  audioFile: null,
  original: "我们后天开会",
  scene: "默认场景",
  createdAt: "2026-10-13T08:00:00.000Z",
  ...overrides,
});

test("存进去的记录能原样读出来，新的在前；目录不存在会自己建", () => {
  const history = openHistory(join(dir, "nested", "history.db"));
  history.add(entry());
  history.add(
    entry({
      id: "a2",
      status: "failed",
      refinedText: "",
      error: "服务端没有回应",
      createdAt: "2026-10-13T09:00:00.000Z",
    }),
  );
  // 没记过账的（还没调到模型就失败了，或者是记账之前的版本存的）用量是 null
  assert.deepEqual(history.list(), [
    {
      ...entry({
        id: "a2",
        status: "failed",
        refinedText: "",
        error: "服务端没有回应",
        createdAt: "2026-10-13T09:00:00.000Z",
      }),
      usage: null,
    },
    { ...entry(), usage: null },
  ]);
  assert.equal(history.list({ limit: 1 }).length, 1);
  history.close();
});

test("新建 recent.db 即 v1，用量记录成败且只接受四种用途，不存花费", () => {
  const path = join(dir, "recent.db");
  const history = openHistory(path);
  let db;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    assert.equal(db.prepare("PRAGMA user_version").get().user_version, 1);
    const columns = db
      .prepare("PRAGMA table_info(model_calls)")
      .all()
      .map(({ name }) => name);
    assert.ok(columns.includes("succeeded"));
    assert.ok(!columns.includes("cost_usd"));
    for (const purpose of ["transcribe", "polish", "correct", "try"]) history.addCall(call({ purpose }));
    for (const purpose of ["dictation", "lookup", "check", "cache"]) {
      assert.throws(() => history.addCall(call({ purpose })), /CHECK/);
    }
  } finally {
    db?.close();
    history.close();
  }
});

test("常驻空闲时失败录音满七天自动删除，保留失败记录", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: Date.parse(entry().createdAt) });
  const history = openHistory(join(dir, "recent.db"), { recordingsDir: dir });
  try {
    const audioFile = "12345678-1234-1234-1234-123456789abc.wav";
    const path = join(dir, audioFile);
    writeFileSync(path, "audio");
    history.add(entry({ status: "failed", audioFile }));
    t.mock.timers.tick(7 * 86400000 - 1);
    assert.ok(existsSync(path));
    t.mock.timers.tick(1);
    assert.equal(existsSync(path), false);
    assert.equal(history.get("a1").status, "failed");
    assert.equal(history.get("a1").audioFile, null);
  } finally {
    history.close();
  }
});

test("按 id 取一条：和列表里的那一项一样，带上用量和用到的型号；没有的是 null", () => {
  const history = openHistory(join(dir, "history.db"));
  history.add(entry());
  history.addCall({
    purpose: "transcribe",
    audioId: "a1",
    provider: "local",
    model: "qwen3-asr-0.6b-q8",
    inputTokens: 0,
    audioTokens: 0,
    cachedTokens: 0,
    outputTokens: 0,
    thinkingTokens: 0,
    latencyMs: 120,
    createdAt: "2026-10-13T08:00:01.000Z",
  });
  assert.deepEqual(history.get("a1"), {
    ...entry(),
    usage: { calls: 1, inputTokens: 0, outputTokens: 0, latencyMs: 120, models: ["qwen3-asr-0.6b-q8"] },
  });
  assert.equal(history.get("nope"), null);
  history.close();
});

test("关掉再打开，记录还在，不会重复建表", () => {
  const path = join(dir, "history.db");
  const first = openHistory(path);
  first.add(entry());
  first.close();
  const second = openHistory(path);
  assert.equal(second.list().length, 1);
  second.close();
});

test("同一个录音不能存两次；状态只能是完成或失败", () => {
  const history = openHistory(join(dir, "history.db"));
  history.add(entry());
  assert.throws(() => history.add(entry()), /UNIQUE|constraint/i);
  assert.throws(() => history.add(entry({ id: "a3", status: "pending" })), /CHECK|constraint/i);
  history.close();
});

test("库的版本比程序新时拒绝打开，不去动它", () => {
  const path = join(dir, "history.db");
  const db = new DatabaseSync(path);
  db.exec("PRAGMA user_version = 99");
  db.close();
  assert.throws(() => openHistory(path), said(/版本是 99/));
});

test("统计：只数完成的听写，可以只看某个时刻之后的", () => {
  const history = openHistory(join(dir, "history.db"));
  history.add(entry({ id: "a", createdAt: "2026-10-12T08:00:00.000Z", refinedText: "昨天说的话", duration: 6 }));
  history.add(entry({ id: "b", createdAt: "2026-10-13T08:00:00.000Z", refinedText: "今天第一句", duration: 4 }));
  history.add(entry({ id: "c", createdAt: "2026-10-13T09:00:00.000Z", refinedText: "今天第二句话", duration: 5.5 }));
  history.add(
    entry({
      id: "d",
      createdAt: "2026-10-13T10:00:00.000Z",
      status: "failed",
      refinedText: "",
      error: "连不上",
      duration: 9,
    }),
  );

  assert.deepEqual(history.stats(), {
    entries: 4,
    dictations: 3,
    characters: 16,
    seconds: 15.5,
    failed: 1,
  });
  assert.deepEqual(history.stats({ since: "2026-10-13T00:00:00.000Z" }), {
    entries: 3,
    dictations: 2,
    characters: 11,
    seconds: 9.5,
    failed: 1,
  });
  history.close();
});

test("空的历史库统计出来全是 0", () => {
  const history = openHistory(join(dir, "history.db"));
  assert.deepEqual(history.stats(), {
    entries: 0,
    dictations: 0,
    characters: 0,
    seconds: 0,
    failed: 0,
  });
  history.close();
});

test("只读打开：能看不能写，库不存在时不会凭空建一个", () => {
  const dbPath = join(dir, "history.db");
  assert.equal(openHistory(dbPath, { readOnly: true }), null);
  assert.equal(existsSync(dbPath), false);

  const writable = openHistory(dbPath);
  writable.add(entry());
  writable.close();

  const readOnly = openHistory(dbPath, { readOnly: true });
  assert.equal(readOnly.list().length, 1);
  assert.throws(() => readOnly.add(entry({ id: "b" })), /readonly/);
  readOnly.close();
});

test("只读打开时发现库的版本和程序对不上，就不读", () => {
  const dbPath = join(dir, "history.db");
  openHistory(dbPath).close();
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA user_version = 99");
  db.close();
  assert.throws(() => openHistory(dbPath, { readOnly: true }), said(/版本/));
});

// ---------- 记账：每次调模型一笔（src/server/refine/local.mjs 的 onCall 给的那个样子） ----------

const call = (overrides = {}) => ({
  purpose: "polish",
  audioId: "a1",
  provider: "gemini",
  model: "gemini-3.6-flash",
  inputTokens: 1390,
  audioTokens: 25,
  cachedTokens: 0,
  outputTokens: 4,
  thinkingTokens: 0,
  latencyMs: 1700,
  createdAt: "2026-10-13T08:00:00.000Z",
  ...overrides,
});

test("历史里每一条带上它的用量：重来过的几次调用加在一起", () => {
  const history = openHistory(join(dir, "history.db"));
  // 账先到：模型回了话就记，成品贴出去之后才存历史
  history.addCall(call({ latencyMs: 1500 }));
  history.addCall(call({ latencyMs: 1200, outputTokens: 6 }));
  history.add(entry());
  const [row] = history.list();
  assert.deepEqual(
    { ...row.usage },
    {
      calls: 2,
      inputTokens: 2780,
      outputTokens: 10,
      latencyMs: 2700,
      models: ["gemini-3.6-flash"],
    },
  );
  history.close();
});

test("记账只取表里有的那几项：适配器以后多带一项用量也记得进去", () => {
  const history = openHistory(join(dir, "history.db"));
  history.addCall({ ...call(), reasoningSummary: "多出来的一项" });
  history.add(entry());
  assert.equal(history.get("a1").usage.calls, 1);
  history.close();
});

test("账的用途不接受未知值", () => {
  const history = openHistory(join(dir, "history.db"));
  assert.throws(() => history.addCall(call({ purpose: "other" })), /CHECK|constraint/i);
  history.close();
});
