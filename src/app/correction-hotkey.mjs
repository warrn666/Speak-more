import { msg } from "../i18n/index.mjs";

const MIN_SIMILARITY = 0.55;
const REVIEW_MS = 12_000;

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
    const { collection, total, pairs } = current;
    const position = total - pairs.length + 1;
    const question = t("correction.question");
    send({
      cmd: "bar",
      state: "correction",
      ...pairs[0],
      timeoutMs: REVIEW_MS,
      review: {
        title: total > 1 ? `${question}  ${position}/${total}` : question,
        destination: t("correction.destination", { name: collection }),
        add: t("correction.add"),
        record: t("correction.later"),
        ignore: t("correction.ignore"),
        countdown: t("correction.countdown", { seconds: "{seconds}" }),
      },
    });
  }

  function finish(notice, page) {
    const message = t.text(notice);
    current = null;
    dictation.cancelBarHide();
    if (!hasBar()) return send({ cmd: "notify", message });
    const bar = { cmd: "bar", state: "notice", message };
    if (page === "recent") send({ ...bar, action: "open-recent", actionLabel: t("correction.openRecent") });
    else if (page === "pending") send({ ...bar, action: "open-pending", actionLabel: t("correction.openPending") });
    else send(bar);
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
      const session = { pairs: [], counts: { add: 0, record: 0, ignore: 0 } };
      current = session;
      try {
        const { text, reason } = await helper.selection();
        if (session !== current) return;
        if (!text.trim()) {
          if (reason === "unavailable") return finish(msg("correction.noAccess"), "recent");
          if (reason === "timeout" || reason === "gone") return finish(msg("correction.readFailed"), "recent");
          return finish(msg("correction.select"), "recent");
        }
        const entry = closest(history.list(), text);
        if (!entry) return finish(msg("correction.noMatch"), "recent");
        const result = await corrections.submit(entry, text);
        if (session !== current) return;
        if (result.notice?.key === "correction.alreadyAdded") return finish(result.notice);
        if (!result.pairs.length)
          return finish(result.notice, result.notice.key === "correction.previouslyIgnored" ? "pending" : "recent");
        session.id = entry.id;
        session.pairs = result.pairs;
        session.total = result.pairs.length;
        session.collection = result.collection;
        if (!hasBar()) {
          recordAll(session);
          return finish(msg("correction.pending"));
        }
        dictation.cancelBarHide();
        show();
      } catch {
        if (session === current) finish(msg("correction.failed"), "recent");
      }
    },
    click(action, timeout = false) {
      if (!current?.pairs.length || !["add", "record", "ignore"].includes(action)) return;
      try {
        const { notice } = corrections.confirm(history.get(current.id), action, current.pairs.shift());
        const { counts, total } = current;
        counts[action]++;
        if (current.pairs.length) return show();
        if (total > 1)
          return finish(msg("correction.summary", counts), counts.record || counts.ignore ? "pending" : null);
        if (action === "record") return finish(timeout ? msg("correction.timedOut") : notice, "pending");
        finish(notice, action === "ignore" ? "pending" : null);
      } catch {
        finish(msg("correction.saveFailed"), "recent");
      }
    },
  };
}
