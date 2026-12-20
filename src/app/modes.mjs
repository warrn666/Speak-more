import { LocalizedError, msg, problemOf } from "../i18n/index.mjs";
import { DEFAULT_TRANSCRIBER, downloadSize, findModel } from "../models/catalog.mjs";
import { sizeText } from "../models/describe.mjs";
import { localAsrInstallCommand } from "../models/runtime.mjs";
import { cloudTranscriberOf, findCloudTranscriber } from "../server/asr/cloud/vendors.mjs";
import { speechSample } from "../server/asr/probe.mjs";
import { findChatVendor } from "../server/chat/vendors.mjs";
import { describeRoute, keyVendorsOf, usesLocalModel } from "../server/modes.mjs";
import {
  overridingEnv,
  patchSettings,
  resolveSettings,
  routeOf,
  saveModelSettings,
  saveSetting,
} from "../storage/settings.mjs";

/** 换润色时一起给的自定义服务的两项（地址、额外参数）：没给的不算改，照设置里的 */
const polishChanges = (polish, { customPolishUrl, customParams } = {}) => ({
  polish,
  ...(customPolishUrl === undefined ? {} : { customPolishUrl }),
  ...(customParams === undefined ? {} : { customParams }),
});

/**
 * @param {object} options
 * @param {{ route: object, switchTranscriber(model: string): void, checkTranscriber: Function }} options.service
 *   内置的听写服务（service.mjs）
 * @param {{ switchRoute: Function, check: Function }} options.keys key 管理（keys/key-manager.mjs）
 * @param {{ isInstalled(id: string): boolean, remove(id: string): object }} options.models 本机的模型库（models/library.mjs）
 * @param {string} options.settingsFile
 * @param {Record<string, string | undefined>} options.env
 * @param {{ info: Function, warn: Function }} options.log
 * @param {typeof speechSample} [options.speech] 检查本机模型时念的那句（asr/probe.mjs）；测试时换成假的
 */
export function createModeSwitch({ service, keys, models, settingsFile, env, log, speech = speechSample }) {
  /** 一件一件来：前一件还在验证时又来一件，后一件要看到前一件换好的模式和存好的设置 */
  let queue = Promise.resolve();
  const serial = (task) => {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  };

  const read = () => resolveSettings({ file: settingsFile, env });

  /**
   * 写进设置文件。写不下去时这次运行照样换了，如实说下次启动不会记得；
   * 被环境变量盖着时说下次启动会被盖掉
   * @returns {{ note?: object }}
   */
  function save(changes) {
    for (const [name, value] of Object.entries(changes)) {
      try {
        saveSetting(settingsFile, name, value);
      } catch (error) {
        return { note: msg("notes.settingNotSaved", { name, reason: problemOf(error) }) };
      }
    }
    const variable = Object.keys(changes)
      .map((name) => overridingEnv(name, env))
      .find((found) => found !== null);
    return variable ? { note: msg("notes.envNextLaunch", { variable }) } : {};
  }

  function within(changes, apply) {
    return serial(async () => {
      let route;
      try {
        route = routeOf(patchSettings(read(), changes));
      } catch (error) {
        return { ok: false, problem: problemOf(error) };
      }
      const result = apply(route);
      if (!result.ok) return result;
      log.info("route_changed", { route: describeRoute(route), settings: Object.keys(changes) });
      // 换上了就先存：等 key 的结论时界面来问状态，路线和设置是一致的
      const note = save(changes);
      await result.settled;
      return { ok: true, ...note };
    });
  }

  /** 换成这条路线：当场换上，要的 key 由 key 管理去找（settled 是找完、验完） */
  const useRoute = (route) => keys.switchRoute(route);

  /**
   * 只验润色那一家时用的第一跳：设置里是本机模型就用它，是云端模型就换成默认的本机模型。
   * 第一跳交给另一家云端时，不换的话会把那一家拉进来：它没 key 或 key 不对，都会算到正在验的这家头上
   */
  const localFirstHop = (settings) =>
    usesLocalModel(routeOf(settings)) ? settings.transcriber.value : DEFAULT_TRANSCRIBER;

  return {
    setProviders(changes, secrets) {
      return serial(async () => {
        const settings = patchSettings(read(), changes);
        const route = routeOf(settings);
        if (usesLocalModel(route)) {
          const install = localAsrInstallCommand();
          if (install) throw new Error(install);
          if (!models.isInstalled(route.transcriber)) throw new Error("请先下载所选的本机转写模型");
        }
        const selected = keyVendorsOf(route).map(({ id }) => id);
        if (selected.includes("custom-transcriber") && !route.customTranscriberUrl)
          throw new LocalizedError(msg("customService.transcriberAddress"));
        if (selected.includes("custom") && !route.customPolishUrl)
          throw new LocalizedError(msg("customService.polishAddress"));
        if (Object.keys(secrets).some((id) => !selected.includes(id))) throw new Error("密钥与模型提供方不匹配");
        for (const [id, value] of Object.entries(secrets)) {
          // 只验证目标接口，另一家密钥尚未保存时也可以配置。
          const probe =
            cloudTranscriberOf(route.transcriber)?.vendor === id
              ? route
              : { ...route, transcriber: localFirstHop(settings) };
          const result = await keys.saveForRoute(id, value, probe);
          if (!result.ok) return result;
        }
        saveModelSettings(settingsFile, settings);
        await useRoute(route).settled;
        return { ok: true };
      });
    },

    setTranscriber(transcriber, customTranscriberUrl) {
      const apply = (route) => {
        if (!usesLocalModel(route) || !usesLocalModel(service.route)) return useRoute(route);
        service.switchTranscriber(route.transcriber);
        return { ok: true };
      };
      return within({ transcriber, ...(customTranscriberUrl === undefined ? {} : { customTranscriberUrl }) }, apply);
    },

    /** 删一个本机模型：正在用的不让删，说先换一个 */
    removeModel(id) {
      return serial(async () => {
        const model = findModel(id);
        if (!model) return { ok: false, problem: msg("localModels.unknown", { id }) };
        if (usesLocalModel(service.route) && service.route.transcriber === id) {
          return { ok: false, problem: msg("localModels.inUse", { model: model.name }) };
        }
        return models.remove(id);
      });
    },

    /**
     * local 第二跳：润色的厂商和模型，写法同设置里的 polish（厂商、厂商/模型、custom/模型名）
     * @param {string} polish
     * @param {{ customPolishUrl?: string, customParams?: string }} [options] 自定义服务的地址和额外参数（一段 JSON），
     *   和模型一起验证、一起存；没给的照设置里的
     */
    setPolish(polish, { customPolishUrl, customParams } = {}) {
      return within(polishChanges(polish, { customPolishUrl, customParams }), useRoute);
    },

    /**
     * 第二跳的某个润色模型能不能用，写法同 setPolish：只是试一下，不换掉正在用的（见 check）
     * @param {string} polish
     * @param {{ customPolishUrl?: string, customParams?: string }} [options]
     */
    checkPolish(polish, options = {}) {
      return this.check(polishChanges(polish, options));
    },

    /**
     * 检查一个本机模型能不能正常转写：用系统朗读念一句，交给它转。哪种模式里都能查，不换掉正在用的。
     * 不排队：它不改设置，也不换路线
     * @param {string} id
     * @param {{ locale: string }} options 按界面语言念
     * @returns {Promise<{ ok: true, said: string, text: string, transcribeMs: number, loadMs: number | null, backend: string }
     *   | { ok: false, problem: object }>}
     */
    async checkTranscriber(id, { locale }) {
      const model = findModel(id);
      if (!model) return { ok: false, problem: msg("localModels.unknown", { id }) };
      if (!models.isInstalled(id)) {
        return {
          ok: false,
          problem: msg("modes.notDownloaded", { model: model.name, size: sizeText(downloadSize(model)) }),
        };
      }
      let sample;
      try {
        sample = await speech(locale);
      } catch (error) {
        log.warn("probe_speech_failed", { error: String(error?.message ?? error) });
        return { ok: false, problem: msg("localModels.checkNoSpeech", { reason: problemOf(error) }) };
      }
      let result;
      try {
        result = await service.checkTranscriber(id, sample.samples);
      } catch (error) {
        log.warn("transcriber_check_failed", { model: id, error: String(error?.message ?? error) });
        return { ok: false, problem: msg("localModels.checkFailed", { model: model.name, reason: problemOf(error) }) };
      }
      if (result.text.trim() === "") {
        return { ok: false, problem: msg("localModels.checkEmpty", { model: model.name }) };
      }
      return { ok: true, said: sample.said, ...result };
    },

    /**
     * 某一种模式按改后的设置能不能用：拼出路线交给 key 管理去试，不换掉正在用的。
     * 只是试一下，在哪种模式里都能查（切过去之前先看看）
     * @returns {Promise<object>} 同 key-manager 的 check
     */
    async check(changes) {
      let route;
      try {
        const settings = read();
        // 查的是一个润色模型（或一家润色厂商的 key）：只验它，第一跳不拉上别家
        const isolated =
          "polish" in changes && !("transcriber" in changes) ? { transcriber: localFirstHop(settings) } : {};
        route = routeOf(patchSettings(settings, { ...changes, ...isolated }));
      } catch (error) {
        return { ok: false, cause: "other", problem: problemOf(error) };
      }
      return keys.check(route);
    },

    /**
     * 单独保存某家模型提供方的 key 时，只验证这一家的转写或润色接口。
     * 设置里已经选了这家就用设置里的模型，否则用它的默认模型；changes 是要一起换成的（还没存的）设置。
     * 润色那家只验它自己：第一跳用本机模型（见 localFirstHop）。
     * 没有默认型号的润色模型提供方需要在当前设置或 changes 中指定型号。
     */
    routeForVendor(id, changes = {}) {
      const settings = read();
      const cloud = cloudTranscriberOf(settings.transcriber.value);
      if (changes.transcriber || (!changes.polish && (cloud?.vendor === id || !findChatVendor(id)))) {
        const transcriber = changes.transcriber ?? (cloud?.vendor === id ? settings.transcriber.value : id);
        if (!findCloudTranscriber(id) || cloudTranscriberOf(transcriber)?.vendor !== id) {
          throw new Error(`转写模型与模型提供方不匹配：${id}`);
        }
        return routeOf(patchSettings(settings, { ...changes, transcriber }));
      }
      const chosen = routeOf(settings).polish.vendor === id;
      const polish = chosen ? settings.polish.value : id;
      return routeOf(patchSettings(settings, { polish, transcriber: localFirstHop(settings), ...changes }));
    },
  };
}
