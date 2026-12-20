import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { LocalizedError, msg } from "../i18n/index.mjs";
import { log } from "../log.mjs";

const RETENTION_MS = 7 * 86400000;
export const recordingExpiresAt = (createdAt) => Date.parse(createdAt) + RETENTION_MS;
const RECORDING = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.wav$/;

// 主进程写入，命令行只读。最近听写和用量共用新库，不打开上游的 history.db。
const VERSION = 1;
const SCHEMA = `CREATE TABLE history (
     id            TEXT PRIMARY KEY,
     kind          TEXT NOT NULL,
     status        TEXT NOT NULL CHECK (status IN ('completed', 'failed')),
     original      TEXT NOT NULL,
     refined_text  TEXT NOT NULL,
     scene         TEXT NOT NULL,
     error         TEXT,
     duration      REAL NOT NULL,
     audio_file    TEXT CHECK (status = 'failed' OR audio_file IS NULL),
     created_at    TEXT NOT NULL,
     correction    TEXT
   );
   CREATE TABLE model_calls (
     id            INTEGER PRIMARY KEY,
     audio_id      TEXT,
     purpose       TEXT NOT NULL CHECK (purpose IN ('transcribe', 'polish', 'correct', 'try')),
     provider      TEXT NOT NULL,
     model         TEXT NOT NULL,
     input_tokens  INTEGER NOT NULL,
     output_tokens INTEGER NOT NULL,
     audio_seconds REAL NOT NULL,
     latency_ms    INTEGER NOT NULL,
     created_at    TEXT NOT NULL,
     succeeded     INTEGER NOT NULL DEFAULT 1 CHECK (succeeded IN (0, 1))
   );
   CREATE INDEX model_calls_created_at ON model_calls (created_at);
   CREATE INDEX model_calls_audio_id ON model_calls (audio_id);`;

function initialize(db) {
  const { user_version: current } = db.prepare("PRAGMA user_version").get();
  if (current === VERSION) return;
  if (current > VERSION) {
    throw new LocalizedError(msg("storage.historyTooNew", { found: current, known: VERSION }));
  }
  db.exec(`BEGIN; ${SCHEMA} PRAGMA user_version = ${VERSION}; COMMIT;`);
}

/** 只读着看的那一方不能替库升级，版本对不上时列可能不一样，所以不读 */
function openReadOnly(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const { user_version: version } = db.prepare("PRAGMA user_version").get();
  if (version !== VERSION) {
    db.close();
    throw new LocalizedError(msg("storage.historyTooOld", { found: version, known: VERSION }));
  }
  return db;
}

/**
 * 打开最近听写库，默认没有就新建。
 * @param {string} dbPath
 * @param {{ readOnly?: boolean, recordingsDir?: string }} [options] 只读时不新建也不升级；库还不存在就返回 null
 */
export function openHistory(dbPath, { readOnly = false, recordingsDir } = {}) {
  let db;
  if (readOnly) {
    if (!existsSync(dbPath)) return null;
    db = openReadOnly(dbPath);
  } else {
    mkdirSync(dirname(dbPath), { recursive: true });
    db = new DatabaseSync(dbPath);
    try {
      initialize(db);
    } catch (error) {
      db.close();
      throw error;
    }
  }
  // 另一个进程正好在写的时候等一下，不立刻报"库被锁住"
  db.exec("PRAGMA busy_timeout = 2000");
  // 删除时把原内容抹成零：清除最近听写要真删掉文字。Fedora 的系统 SQLite 默认就开，Node 自带的 SQLite 默认关。
  db.exec("PRAGMA secure_delete = ON");

  // 独立的失败录音目录只保留仍有关联的文件，也能回收写文件后进程中断留下的录音。
  const expire = db.prepare("UPDATE history SET audio_file = NULL WHERE audio_file IS NOT NULL AND created_at <= ?");
  const expireRecordings = () => expire.run(new Date(Date.now() - RETENTION_MS).toISOString());
  let cleanupTimer;
  function onExpiry() {
    try {
      expireRecordings();
      cleanRecordings();
    } catch (error) {
      log.warn("recording_cleanup_failed", { code: error.code });
      cleanupTimer = setTimeout(onExpiry, 60_000).unref();
    }
  }

  function cleanRecordings() {
    if (readOnly || !recordingsDir) return;
    clearTimeout(cleanupTimer);
    const files = db
      .prepare("SELECT audio_file, created_at FROM history WHERE audio_file IS NOT NULL ORDER BY created_at")
      .all();
    if (existsSync(recordingsDir)) {
      const kept = new Set(files.map((row) => row.audio_file));
      for (const file of readdirSync(recordingsDir)) {
        if (RECORDING.test(file) && !kept.has(file)) rmSync(join(recordingsDir, file), { force: true });
      }
    }
    // 只为最早到期的录音设闹钟，清理后再安排下一次。
    if (files.length) {
      const remaining = recordingExpiresAt(files[0].created_at) - Date.now();
      cleanupTimer = setTimeout(onExpiry, Math.min(remaining, RETENTION_MS)).unref();
    }
  }

  if (!readOnly && recordingsDir) {
    expireRecordings();
    cleanRecordings();
  }

  const trim = db.prepare(
    "DELETE FROM history WHERE rowid IN (SELECT rowid FROM history ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET 20)",
  );
  const insert = db.prepare(
    `INSERT INTO history (id, kind, original, scene, status, refined_text, error, duration,
                         audio_file, created_at, correction)
     VALUES (:id, :kind, :original, :scene, :status, :refinedText, :error, :duration, :audioFile,
             :createdAt, :correction)`,
  );
  const insertCall = db.prepare(
    `INSERT INTO model_calls (audio_id, purpose, provider, model, input_tokens, output_tokens,
                              audio_seconds, latency_ms, created_at, succeeded)
     VALUES (:audioId, :purpose, :provider, :model, :inputTokens, :outputTokens, :audioSeconds, :latencyMs, :createdAt, :succeeded)`,
  );
  // 先取最近的几条再去对账，账再多也只按 audio_id 的索引查这几条的。
  const select = db.prepare(
    `WITH recent AS (
       SELECT rowid AS sequence, * FROM history
       WHERE (:id IS NULL OR id = :id)
       ORDER BY created_at DESC, sequence DESC LIMIT :limit
     )
     SELECT recent.id, recent.kind, recent.original, recent.scene, recent.status, recent.refined_text AS refinedText,
            recent.error, recent.duration,
            recent.audio_file AS audioFile, recent.created_at AS createdAt,
            group_concat(DISTINCT call.model) AS models,
            count(call.id) AS calls,
            sum(call.input_tokens) AS inputTokens,
            sum(call.output_tokens) AS outputTokens,
            sum(call.latency_ms) AS latencyMs
     FROM recent LEFT JOIN model_calls AS call ON call.audio_id = recent.id
     GROUP BY recent.id
     ORDER BY recent.created_at DESC, recent.sequence DESC`,
  );
  const summarize = db.prepare(
    `SELECT count(*) AS entries,
            count(*) FILTER (WHERE status = 'completed') AS dictations,
            coalesce(sum(length(refined_text)) FILTER (WHERE status = 'completed'), 0) AS characters,
            coalesce(sum(duration) FILTER (WHERE status = 'completed'), 0) AS seconds,
            count(*) FILTER (WHERE status = 'failed') AS failed
     FROM history WHERE created_at >= :since`,
  );
  // 本月按成败分开排名，次数统计全部调用，中位数只取成功组的中间一项或两项。
  const measures = `count(*) FILTER (WHERE purpose = 'transcribe') AS transcriptions,
    sum(audio_seconds) AS audioSeconds,
    count(*) FILTER (WHERE purpose != 'transcribe') AS polishes,
    sum(CASE WHEN purpose != 'transcribe' THEN input_tokens ELSE 0 END) AS inputTokens,
    sum(CASE WHEN purpose != 'transcribe' THEN output_tokens ELSE 0 END) AS outputTokens`;
  const usageByModel = db.prepare(
    `WITH ranked AS (
       SELECT *, row_number() OVER (PARTITION BY provider, model, succeeded ORDER BY latency_ms) AS position,
                 count(*) OVER (PARTITION BY provider, model, succeeded) AS n
       FROM model_calls WHERE created_at >= :start AND created_at < :end
     )
     SELECT provider, model, 'total' AS period, ${measures}, NULL AS medianMs
     FROM model_calls GROUP BY provider, model
     UNION ALL
     SELECT provider, model, 'month' AS period, ${measures},
            avg(latency_ms) FILTER (WHERE succeeded = 1 AND position IN ((n + 1) / 2, (n + 2) / 2)) AS medianMs
     FROM ranked GROUP BY provider, model
     ORDER BY provider, model, period DESC`,
  );

  function availableRecording(file) {
    return RECORDING.test(file) && lstatSync(join(recordingsDir, file), { throwIfNoEntry: false })?.isFile();
  }

  /** 一行记录 → 对外的样子：录音只留文件名；用量没记账是 null，有就几项加在一起，models 是用到的型号 */
  const rowOf = ({ models, calls, inputTokens, outputTokens, latencyMs, ...row }) => ({
    ...row,
    audioFile:
      !recordingsDir || (recordingExpiresAt(row.createdAt) > Date.now() && availableRecording(row.audioFile))
        ? row.audioFile
        : null,
    usage: calls === 0 ? null : { calls, inputTokens, outputTokens, latencyMs, models: models.split(",") },
  });

  return {
    /**
     * @param {{ id: string, kind?: string, original: string, scene: string, status: "completed" | "failed", refinedText: string,
     *   error: string | null, duration: number, audioFile: string | null,
     *   createdAt: string }} entry
     */
    add({ kind = "dictate", correction = null, ...entry }) {
      db.exec("BEGIN");
      try {
        insert.run({ original: "", scene: "", ...entry, kind, correction: JSON.stringify(correction) });
        trim.run();
        if (recordingsDir) expireRecordings();
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      } finally {
        cleanRecordings();
      }
    },
    correctionContext(id) {
      const row = db.prepare("SELECT correction FROM history WHERE id = ?").get(id);
      return JSON.parse(row?.correction ?? "null");
    },
    clearUsage() {
      db.exec("DELETE FROM model_calls");
    },
    clearRecent() {
      db.exec("DELETE FROM history");
      cleanRecordings();
    },
    recording(id) {
      if (typeof id !== "string") throw new Error("无效的听写");
      expireRecordings();
      cleanRecordings();
      const row = db.prepare("SELECT audio_file FROM history WHERE id = ? AND status = 'failed'").get(id);
      if (!availableRecording(row?.audio_file)) throw new Error("录音已不可用");
      return readFileSync(join(recordingsDir, row.audio_file));
    },
    completeRetry({ audioId, original, scene, text, correction }) {
      // 等模型时，另一页可能已经清除最近听写，或这条已被新听写挤出。
      const result = db
        .prepare(`UPDATE history SET status = 'completed', original = ?, scene = ?,
          refined_text = ?, correction = ?, error = NULL, audio_file = NULL WHERE id = ? AND status = 'failed'`)
        .run(original, scene, text, JSON.stringify(correction), audioId);
      if (!result.changes) throw new Error("这条听写已不可用");
      cleanRecordings();
    },
    /**
     * 最近的记录，新的在前。每一条带上它的用量 usage：{ calls, inputTokens, outputTokens, latencyMs, models }，
     * 夹着时间戳重来过的几次加在一起；没记过账的（没调到模型就失败了，或者记账之前的版本存的）是 null。
     * 录音是 audioFile：录音目录里的文件名
     * @param {{ limit?: number | null }} [options] limit 为 null 时取全部
     */
    list({ limit = 20 } = {}) {
      return select.all({ id: null, limit: limit ?? -1 }).map(rowOf);
    },
    /**
     * 按 id 取一条，形同 list() 的一项；没有是 null
     * @param {string} id
     */
    get(id) {
      return select.all({ id: String(id), limit: 1 }).map(rowOf)[0] ?? null;
    },
    /**
     * 说了多少次、多少字、多长时间（只数完成的），失败了几次。
     * @param {{ since?: string }} [range] 只统计这个时刻（ISO 8601）之后的记录
     */
    stats({ since = "" } = {}) {
      return { ...summarize.get({ since }) };
    },
    /** 每次调用只存用途、型号和数字，原文与成品只在最近听写中保留。 */
    addCall(call) {
      // 只取表里有的几项：多给一项的话 SQLite 会报"未知参数"，适配器多带一项用量不该让账记不上
      insertCall.run({
        audioId: call.audioId,
        purpose: call.purpose,
        provider: call.provider,
        model: call.model,
        inputTokens: call.inputTokens,
        outputTokens: call.outputTokens,
        audioSeconds: call.audioSeconds ?? 0,
        succeeded: Number(call.succeeded ?? true),
        latencyMs: call.latencyMs,
        createdAt: call.createdAt,
      });
      if (recordingsDir && expireRecordings().changes) cleanRecordings();
    },
    usage({ start, end }) {
      return usageByModel.all({ start, end });
    },
    close() {
      clearTimeout(cleanupTimer);
      db.close();
    },
  };
}
