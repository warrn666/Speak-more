import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { createDelivery } from "../../src/app/delivery.mjs";
import { createTranslator } from "../../src/i18n/index.mjs";

const zh = createTranslator("zh-CN");

const AUDIO_ID = "0b6f1c1e-5a44-4f0e-9d0b-2f9f3a1c7e55";
const audio = () => Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 7]).buffer;

let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "speakmore-delivery-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function setup(paste = async () => ({ ok: true, reason: null }), isHelperReady) {
  const rows = [];
  const pasted = [];
  const clipboard = [];
  const delivery = createDelivery({
    recordingsDir: join(dir, "Recordings"),
    history: { add: (row) => rows.push(row) },
    isHelperReady,
    paste: (text) => {
      pasted.push(text);
      return paste(text);
    },
    writeClipboard: (text) => {
      clipboard.push(text);
      return "文字已复制，请手动粘贴";
    },
    log: { warn() {}, error() {} },
    now: () => new Date("2026-10-13T08:00:00.000Z"),
  });
  return { delivery, rows, pasted, clipboard };
}

const payload = (overrides = {}) => ({
  audioId: AUDIO_ID,
  text: "我们后天开会。",
  durationSeconds: 4.2,
  audio: audio(),
  ...overrides,
});

test("成品：只记文字、贴出去", async () => {
  const { delivery, rows, pasted } = setup();
  assert.deepEqual(await delivery.completed(payload()), { notice: null });

  assert.deepEqual(rows, [
    {
      id: AUDIO_ID,
      kind: "dictate",
      status: "completed",
      refinedText: "我们后天开会。",
      error: null,
      duration: 4.2,
      audioFile: null,
      original: "",
      scene: "",
      createdAt: "2026-10-13T08:00:00.000Z",
    },
  ]);
  assert.deepEqual(pasted, ["我们后天开会。"]);
});

test("没有听到声音：记历史但不去贴", async () => {
  const { delivery, rows, pasted } = setup();
  const { notice: silent } = await delivery.completed(payload({ text: "" }));
  assert.equal(zh.text(silent), "没有听到声音");
  assert.equal(rows.length, 1);
  assert.deepEqual(pasted, []);
});

test("贴字未成功时统一交给剪贴板，显示实际复制结果", async () => {
  const { delivery, clipboard } = setup(async () => ({ ok: false, reason: "not_trusted" }));
  const { notice } = await delivery.completed(payload());
  assert.equal(notice, "文字已复制，请手动粘贴");
  assert.deepEqual(clipboard, ["我们后天开会。"]);
});

test("粘贴出错：文字放进剪贴板，历史照样记上", async () => {
  const { delivery, rows, clipboard } = setup(async () => {
    throw new Error("原生小帮手退出了");
  });
  const { notice } = await delivery.completed(payload());
  assert.equal(notice, "文字已复制，请手动粘贴");
  assert.deepEqual(clipboard, ["我们后天开会。"]);
  assert.equal(rows.length, 1);
});

test("未提供重启等待机制时，目标窗口关闭仍会立即复制", async () => {
  const { delivery, clipboard } = setup(async () => ({ ok: false, reason: "missing" }));
  await delivery.completed(payload(), { token: "A" });
  assert.deepEqual(clipboard, ["我们后天开会。"]);
});

test("两次锁定写回都在等待重启时，小帮手一次就绪就补复制两份成品", async () => {
  let ready = false;
  const { delivery, clipboard } = setup(
    async () => {
      throw new Error("原生小帮手退出了");
    },
    () => ready,
  );
  const pending = Promise.all([
    delivery.completed(payload({ text: "第一份" }), { token: "A" }),
    delivery.completed(payload({ text: "第二份", audioId: crypto.randomUUID() }), { token: "B" }),
  ]);
  await setImmediate();
  assert.deepEqual(clipboard, []);
  ready = true;
  delivery.resumeCopies();
  await setImmediate();
  assert.deepEqual(clipboard, ["第一份", "第二份"]);
  await pending;
});

test("失败的听写：录音和原因都留下", () => {
  const { delivery, rows, pasted } = setup();
  delivery.failed({ audioId: AUDIO_ID, error: "等了 20 秒没有等到成品", durationSeconds: 9, audio: audio() });
  assert.equal(rows[0].status, "failed");
  assert.equal(rows[0].refinedText, "");
  assert.equal(rows[0].error, "等了 20 秒没有等到成品");
  assert.ok(existsSync(join(dir, "Recordings", rows[0].audioFile)));
  assert.deepEqual(pasted, []);
});

test("录音是某个缓冲区里的一段时，只存那一段", async () => {
  const { delivery, rows } = setup();
  const whole = Uint8Array.from([9, 9, 0x1a, 0x45, 9]);
  delivery.failed(payload({ error: "超时", audio: whole.subarray(2, 4) }));
  assert.deepEqual([...readFileSync(join(dir, "Recordings", rows[0].audioFile))], [0x1a, 0x45]);
});

test("来自页面的参数不合格时拒绝，不落任何文件", async () => {
  const { delivery, rows } = setup();
  const bad = [
    payload({ audioId: "../../etc/passwd" }),
    payload({ audioId: `${AUDIO_ID}/x` }),
    payload({ durationSeconds: Number.NaN }),
    payload({ audio: "不是二进制" }),
    payload({ text: 42 }),
    // 不是说话的功能、不认识的语言、原文不是字
    payload({ kind: "cancel" }),
    payload({ kind: "nope" }),
  ];
  for (const item of bad) await assert.rejects(delivery.completed(item), TypeError);
  assert.throws(() => delivery.failed(payload({ error: undefined })), TypeError);
  assert.deepEqual(rows, []);
  assert.equal(existsSync(join(dir, "Recordings")) ? readdirSync(join(dir, "Recordings")).length : 0, 0);
});
