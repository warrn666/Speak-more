import { msg } from "../i18n/index.mjs";

const MIN_SIMILARITY = 0.55;

// 同时计单字和相邻字对，短句里只改一个字也能留下匹配线索。
function grams(text) {
  const counts = new Map();
  let size = 0;
  let previous = "";
  for (const char of text.replace(/[\p{P}\s]/gu, "")) {
    for (const key of previous ? [char, previous + char] : [char]) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
      size++;
    }
    previous = char;
  }
  return { counts, size };
}

function closest(entries, text) {
  const target = grams(text);
  let best;
  let score = 0;
  for (const entry of entries) {
    if (entry.status !== "completed" || !entry.refinedText) continue;
    const candidate = grams(entry.refinedText);
    let shared = 0;
    for (const [key, count] of candidate.counts) shared += Math.min(count, target.counts.get(key) ?? 0);
    const dice = (2 * shared) / (target.size + candidate.size);
    if (dice > score) {
      best = entry;
      score = dice;
    }
  }
  return score >= MIN_SIMILARITY ? best : null;
}

export function createCorrectionHotkey({ history, corrections, send, dictation, hasBar, t }) {
  let current;

  function recordAll({ id, pairs }) {
    if (!pairs.length) return;
    const entry = history.get(id);
    for (const pair of pairs) corrections.confirm(entry, "record", pair);
  }

  function show() {
    send({ cmd: "bar", state: "correction", ...current.pairs[0] });
  }

  function finish(notice) {
    const message = t.text(notice);
    current = null;
    dictation.cancelBarHide();
    send(hasBar() ? { cmd: "bar", state: "notice", message } : { cmd: "notify", message });
  }

  return {
    get active() {
      return !!current;
    },
    interrupt() {
      const session = current;
      current = null;
      if (!session) return;
      try {
        recordAll(session);
      } catch {
        send({ cmd: "notify", message: t("correction.recordFailed") });
      }
    },
    async start(helper) {
      if (current) return;
      const session = { pairs: [] };
      current = session;
      try {
        const { text } = await helper.selection();
        if (session !== current) return;
        if (!text.trim()) return finish(msg("correction.select"));
        const entry = closest(history.list(), text);
        if (!entry) return finish(msg("correction.noMatch"));
        const result = await corrections.submit(entry, text);
        if (session !== current) return;
        if (!result.pairs.length) return finish(result.notice);
        session.id = entry.id;
        session.pairs = result.pairs;
        if (!hasBar()) {
          recordAll(session);
          return finish(msg("correction.pending"));
        }
        dictation.cancelBarHide();
        show();
      } catch {
        if (session === current) finish(msg("correction.failed"));
      }
    },
    click(action) {
      if (!current?.pairs.length || !["add", "record", "ignore"].includes(action)) return;
      try {
        const { notice } = corrections.confirm(history.get(current.id), action, current.pairs.shift());
        if (current.pairs.length) show();
        else finish(notice);
      } catch {
        finish(msg("correction.saveFailed"));
      }
    },
  };
}
