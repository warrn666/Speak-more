import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { actionOf } from "../hotkeys/actions.mjs";
import { msg } from "../i18n/index.mjs";

// 一次听写结束后主进程要做的事：存录音、记历史、把文字贴出去。

/** audio_id 会拼进文件名，只接受主进程用 crypto.randomUUID() 生成的那种格式 */
const AUDIO_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function checkRecording({ audioId, durationSeconds, audio }) {
  if (typeof audioId !== "string" || !AUDIO_ID.test(audioId)) throw new TypeError("audioId 不是 UUID");
  if (!Number.isFinite(durationSeconds) || durationSeconds < 0) throw new TypeError("durationSeconds 不是有效的时长");
  if (!(audio instanceof ArrayBuffer) && !ArrayBuffer.isView(audio)) throw new TypeError("audio 不是二进制数据");
}

function featureOf({ kind = "dictate" }) {
  if (actionOf(kind)?.handler !== "session") throw new TypeError(`kind 不是说话的功能：${JSON.stringify(kind)}`);
  return { kind };
}

/**
 * @param {object} deps
 * @param {string} deps.recordingsDir
 * @param {{ add: Function }} deps.history
 * @param {(text: string, target?: object) => Promise<{ ok: boolean }>} deps.paste
 * @param {() => boolean} [deps.isHelperReady]
 * @param {(text: string, locked?: boolean) => Promise<string>} deps.writeClipboard
 * @param {{ warn: Function, error: Function }} deps.log
 */
export function createDelivery({
  recordingsDir,
  history,
  paste,
  writeClipboard,
  isHelperReady = () => true,
  log,
  now = () => new Date(),
}) {
  const record = (payload, fields) => {
    checkRecording(payload);
    const feature = featureOf(payload);
    let audioFile = null;
    if (fields.status === "failed") {
      mkdirSync(recordingsDir, { recursive: true, mode: 0o700 });
      // 历史里只记文件名，完整路径由读取方根据当前数据目录拼出
      audioFile = `${payload.audioId}.${payload.mimeType === "audio/wav" ? "wav" : "webm"}`;
      const { audio } = payload;
      // 视图可能只是底层缓冲区的一段，只写它自己那一段
      const bytes = ArrayBuffer.isView(audio)
        ? new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength)
        : new Uint8Array(audio);
      writeFileSync(join(recordingsDir, audioFile), bytes, { mode: 0o600 });
    }
    history.add({
      id: payload.audioId,
      ...feature,
      ...(payload.correction && { correction: payload.correction }),
      original: payload.original ?? "",
      scene: payload.scene ?? "",
      duration: payload.durationSeconds,
      audioFile,
      createdAt: now().toISOString(),
      ...fields,
    });
  };

  const pendingCopies = new Set();
  return {
    copy: writeClipboard,
    resumeCopies() {
      for (const resume of pendingCopies) resume();
    },
    /**
     * 成品回来了：先落盘，再贴。贴不进去时把文字放进剪贴板，用户不会丢字。
     * @returns {Promise<{ notice: object | string | null }>} notice 是要在悬浮条上告诉用户的话（msg，悬浮条按界面语言翻）
     */
    async completed(payload, pendingTarget) {
      if (typeof payload.text !== "string") throw new TypeError("text 不是字符串");
      record(payload, { status: "completed", refinedText: payload.text, error: null });
      if (payload.text === "") return { notice: msg("delivery.silent") };
      const target = await pendingTarget;
      try {
        const result = await paste(payload.text, target);
        if (result.ok) return { notice: null };
        log.warn("paste_not_permitted", { audio_id: payload.audioId, reason: result.reason });
      } catch (error) {
        log.error("paste_failed", { audio_id: payload.audioId, error: String(error?.message ?? error) });
      }
      // 写回中途小帮手退出，每份成品独立等候重启，仅补复制，不重发写回。
      if (target && !isHelperReady()) {
        const ready = Promise.withResolvers();
        pendingCopies.add(ready.resolve);
        const timeout = setTimeout(ready.resolve, 3000);
        await ready.promise;
        clearTimeout(timeout);
        pendingCopies.delete(ready.resolve);
      }
      return { notice: await writeClipboard(payload.text, !!target) };
    },

    /** 这次听写失败了：录音和原因记进历史 */
    failed(payload) {
      if (typeof payload.error !== "string") throw new TypeError("error 不是字符串");
      record(payload, { status: "failed", refinedText: "", error: payload.error });
    },
  };
}
