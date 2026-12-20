import { LocalizedError, msg, problemOf } from "../i18n/index.mjs";
import { SPEECH_SAMPLE_RATE, wavFromPcm } from "../server/audio/pcm.mjs";
import { dictate } from "../server/tasks/dictate/index.mjs";
import { Action, eventTypeOf, initialState, Phase, transition } from "./machine.mjs";

const MAX_SECONDS = 540;
const PORTAL_HOLD_CANCEL = process.env.SPEAKMORE_PORTAL_HOLD_CANCEL !== "0";

export function createDictation({
  send,
  captureTarget,
  service,
  history,
  delivery,
  vocabulary,
  styles,
  scenes,
  settings,
  t,
  log,
}) {
  let state = initialState;
  let session = null;
  let sceneName, finishingScene;
  let sequence = 0;
  let deadline, hide;
  const bar = (state, message) => send({ cmd: "bar", state, ...(message ? { message: t.text(message) } : {}) });

  function dispatch(type, message, timestamp = performance.now()) {
    const previous = state.phase;
    const next = transition(state, { type, message, timestamp, holdCancel: PORTAL_HOLD_CANCEL });
    state = next.state;
    if (state.phase !== previous) {
      clearTimeout(hide);
      if (state.phase === Phase.FINISHING) finishingScene = sceneName;
      if (type === "RESULT") {
        bar("done", message);
        hide = setTimeout(() => bar("idle"), 800);
      } else if ([Phase.STARTING, Phase.RECORDING, Phase.FINISHING].includes(state.phase)) bar(state.phase, sceneName);
      else bar(state.phase, state.message);
    }
    for (const action of next.actions) {
      switch (action) {
        case Action.START:
          session = { id: ++sequence, audioId: crypto.randomUUID(), chunks: [], bytes: 0 };
          session.target = captureTarget();
          send({ cmd: "record", id: session.id });
          service.prepare().catch((error) => log.warn("prepare_failed", { error: String(error) }));
          deadline = setTimeout(() => fail(new LocalizedError(msg("dictation.startTimeout"))), 10000);
          break;
        case Action.CANCEL:
          clearTimeout(deadline);
          send({ cmd: "cancel", id: session.id });
          session = null;
          break;
        case Action.STOP:
          clearTimeout(deadline);
          send({ cmd: "stop", id: session.id });
          try {
            session.context = currentContext();
          } catch (error) {
            session.configError = error;
          }
          deadline = setTimeout(() => fail(new LocalizedError(msg("dictation.stopTimeout"))), 5000);
          break;
      }
    }
  }

  function fail(error) {
    clearTimeout(deadline);
    dispatch("FAILED", problemOf(error));
    session = null;
  }

  function currentContext() {
    const scene = scenes.active();
    const style = styles.list().items.find((item) => item.id === scene.style);
    return {
      scene: scene.name,
      sceneId: scene.id,
      collection: scene.collection,
      task: dictate.bind({ output_script: settings.outputScript.value, style }),
      dictionaries: scene.dictionaries,
      vocabulary: vocabulary.forDictation(scene.dictionaries),
    };
  }

  async function refine(payload, { task, vocabulary: entries, dictionaries, sceneId, collection }) {
    const { polish: choice, bailianRegion, customPolishUrl } = service.route;
    payload.correction = {
      sceneId,
      collection,
      choice,
      bailianRegion,
      customUrl: choice.vendor === "custom" ? customPolishUrl : null,
    };
    const { text } = await service.refine(payload.audio, {
      audioId: payload.audioId,
      mimeType: payload.mimeType,
      task,
      vocabulary: entries,
      onTranscript: (text) => {
        payload.original = text;
      },
      signal: AbortSignal.timeout(20000),
    });
    payload.text = text;
    // 成品已生成，命中数据写入失败也不能影响投递。
    try {
      vocabulary.recordHits(dictionaries, text);
    } catch {
      log.warn("vocabulary_hits_failed", { audio_id: payload.audioId });
    }
  }

  async function finish(current) {
    clearTimeout(deadline);
    if (current.configError) return fail(current.configError);
    const { audioId, bytes, chunks, context } = current;
    const payload = {
      audioId,
      scene: context.scene,
      original: "",
      durationSeconds: bytes / (2 * SPEECH_SAMPLE_RATE),
      mimeType: "audio/wav",
      audio: wavFromPcm(Buffer.concat(chunks)),
    };
    try {
      await refine(payload, context);
    } catch (error) {
      try {
        delivery.failed({ ...payload, error: t.text(problemOf(error)) });
        return fail(new LocalizedError(msg("dictation.retrySaved")));
      } catch (saveError) {
        log.error("save_failed", { error: String(saveError) });
      }
      return fail(error);
    }
    try {
      const { notice } = await delivery.completed(payload, current.target);
      dispatch("RESULT", notice);
    } catch (error) {
      fail(error);
    }
  }

  const retrying = new Set();
  return {
    async retry(audioId) {
      if (retrying.has(audioId)) throw new LocalizedError(msg("dictation.retrying"));
      const context = currentContext();
      const payload = {
        audioId,
        scene: context.scene,
        original: "",
        mimeType: "audio/wav",
        audio: history.recording(audioId),
      };
      retrying.add(audioId);
      try {
        await refine(payload, context);
        if (!payload.text) throw new LocalizedError(msg("delivery.silent"));
        history.completeRetry(payload);
        return await delivery.copy(payload.text);
      } finally {
        retrying.delete(audioId);
      }
    },
    cancelBarHide() {
      clearTimeout(hide);
    },
    sceneChanged(name, announce) {
      const changed = sceneName !== name;
      sceneName = name;
      const recording = [Phase.STARTING, Phase.RECORDING].includes(state.phase);
      if (!announce) {
        if (changed && recording) {
          clearTimeout(hide);
          bar(state.phase, name);
        }
        return;
      }
      clearTimeout(hide);
      const phase = recording || state.phase === Phase.FINISHING ? state.phase : "done";
      bar(phase, msg("dictation.switched", { name }));
      hide = setTimeout(() => {
        if (phase === "done") bar("idle");
        else bar(phase, phase === Phase.FINISHING ? finishingScene : sceneName);
      }, 1500);
    },
    get phase() {
      return state.phase;
    },
    toggle() {
      dispatch("KEY_DOWN");
      dispatch("KEY_UP");
      return state.phase;
    },
    input(event) {
      const type = eventTypeOf(event);
      if (type) return dispatch(type, undefined, event.timestamp);
      if (!session || event.id !== session.id) return;
      if (event.event === "recordingError") return fail(event.message);
      if (event.event === "recording" && state.phase === Phase.STARTING) {
        clearTimeout(deadline);
        deadline = setTimeout(() => dispatch("MAX_DURATION"), MAX_SECONDS * 1000);
        dispatch("MIC_READY");
      }
      if (
        event.event === "level" &&
        state.phase === Phase.RECORDING &&
        Number.isFinite(event.value) &&
        event.value >= 0 &&
        event.value <= 1
      )
        send({ cmd: "level", value: event.value });
    },
    pcm(id, pcm) {
      if (!session || session.id !== id) return;
      if (pcm.length) {
        service.onActivity();
        session.bytes += pcm.length;
        if (session.bytes > (MAX_SECONDS + 1) * SPEECH_SAMPLE_RATE * 2)
          return fail(new LocalizedError(msg("dictation.tooLong")));
        session.chunks.push(pcm);
      } else if (state.phase === Phase.FINISHING) {
        const current = session;
        session = null;
        if (!current.bytes) return fail(new LocalizedError(msg("bar.noSignal")));
        void finish(current);
      }
    },
    disconnected() {
      // 尚未收齐 PCM 就断开了，丢掉这一段。已交给模型的仍由 finish 收尾。
      if (session) {
        clearTimeout(deadline);
        session = null;
        state = initialState;
      }
      clearTimeout(hide);
    },
    close() {
      clearTimeout(deadline);
      clearTimeout(hide);
    },
  };
}
