import { portalBindings } from "../hotkeys/actions.mjs";
import { problemOf } from "../i18n/index.mjs";
import { DEFAULT_TRANSCRIBER, downloadSize, findModel, MODELS } from "../models/catalog.mjs";
import { localAsrInstallation, probeTranscriber } from "../models/runtime.mjs";
import { supportsFollowMode } from "../platform.mjs";
import { privacy } from "../renderer/settings/privacy.mjs";
import {
  CLOUD_TRANSCRIBERS,
  cloudModelOf,
  cloudTranscriberOf,
  findCloudTranscriber,
} from "../server/asr/cloud/vendors.mjs";
import { CHAT_VENDORS, formatChatChoice } from "../server/chat/vendors.mjs";
import { dictate } from "../server/tasks/dictate/index.mjs";
import { styleDraft } from "../server/tasks/dictate/styles.mjs";
import { recordingExpiresAt } from "../storage/history.mjs";
import { readVocabularySort, saveVocabularySort } from "../storage/settings.mjs";
import { decodeImportFile } from "../storage/vocabulary.mjs";
import { usageReport } from "../usage/report.mjs";
import { fitPromptTerms } from "../vocabulary/support.mjs";

const object = (value) => value && typeof value === "object" && !Array.isArray(value);

export function createSettingsApi({
  settingsFile,
  say,
  corrections,
  firstReport,
  autostart,
  styles,
  scenes,
  dictation,
  history,
  outputScript,
  vocabulary,
  service,
  keys,
  modes,
  models,
  capabilities,
  welcomeStep,
  authorize,
  configureShortcuts,
  followMode,
  lockTargetWindow,
  platform,
  packageDir,
  arch,
}) {
  const follow = supportsFollowMode(platform) ? followMode : null;
  const option = ({ id, name, defaultModel, models }) => ({
    id,
    name: id === "local" ? name : say(`providers.${id}.name`),
    defaultModel,
    models: models.map((m) => m.id),
  });
  const audio = [
    ...CLOUD_TRANSCRIBERS.map(option),
    option({ id: "local", name: "本机转写", defaultModel: DEFAULT_TRANSCRIBER, models: MODELS }),
  ];
  const text = CHAT_VENDORS.map(option);

  async function read() {
    await Promise.all([firstReport, autostart.ready]);
    const target = capabilities()?.targetWindow;
    const { transcriber, polish, bailianRegion, customTranscriberUrl, customPolishUrl } = service.route;
    const first = cloudTranscriberOf(transcriber)?.vendor ?? "local";
    return {
      autostart: autostart.state.autostart,
      autostartError: say.text(autostart.state.autostartError),
      welcomeStep: welcomeStep(),
      audio,
      text,
      privacy: privacy(
        audio.find((p) => p.id === first),
        text.find((p) => p.id === polish.vendor),
        customTranscriberUrl,
        customPolishUrl,
      ),
      settings: {
        transcriber,
        polish: formatChatChoice(polish),
        bailianRegion,
        customTranscriberUrl: customTranscriberUrl ?? "",
        customPolishUrl: customPolishUrl ?? "",
      },
      sources: keys.sources(),
      capabilities: capabilities(),
      levelNames: { primary: say("levels.primary") },
      lockTargetWindow: {
        enabled: lockTargetWindow(),
        available: target?.available === true,
        message:
          target?.available === true
            ? ""
            : say(target?.reason === "no_kwin" ? "targetWindow.noKwin" : "targetWindow.unsupported"),
        label: say("targetWindow.label"),
      },
      followMode: follow?.state,
      hotkeys: portalBindings(say).map(({ id, description }) => ({
        id,
        description,
        trigger: capabilities()?.hotkeys.bindings?.[id]?.trim() ?? "",
      })),
    };
  }

  let recommendation;
  async function localModels({ action, id }) {
    const installation = localAsrInstallation(packageDir, { platform, arch });
    const { install } = installation;
    if (install) {
      const hint = say.text(install);
      return action === "list" ? { ...installation, install: hint } : { error: hint };
    }
    if (action !== "list" && !findModel(id)) return { error: "请选择本机转写模型" };
    if (action === "download") {
      const result = await models.download(id);
      if (!result.ok) return { error: say.text(result.problem) };
    } else if (action === "cancel") models.cancel(id);
    else if (action !== "list") return { error: "无效的本机转写操作" };

    recommendation ??= probeTranscriber();
    return {
      install,
      recommended: await recommendation,
      items: MODELS.map((model) => {
        const status = models.status(model.id);
        return {
          ...status,
          name: model.name,
          bytes: downloadSize(model),
          problem: status.problem && say.text(status.problem),
        };
      }),
    };
  }

  async function save(body) {
    if (object(body?.local)) return localModels(body.local);
    if (object(body?.correction)) {
      try {
        const { action, id, text } = body.correction;
        if (["list", "clearIgnored", "unignore", "accept", "delete"].includes(action))
          return corrections.manage(body.correction);
        const result =
          action === "submit"
            ? await corrections.submit(history.get(id), text)
            : corrections.confirm(history.get(id), action, body.correction.pair);
        return result.notice ? { ...result, notice: say.text(result.notice) } : result;
      } catch (error) {
        return { error: say.text(problemOf(error)) };
      }
    }
    if (object(body?.usage)) {
      if (body.usage.action === "clear" && body.usage.confirmed === true) history.clearUsage();
      else if (body.usage.action !== "list") return { error: "无效的用量操作" };
      return usageReport(history);
    }
    if (typeof body?.lockTargetWindow === "boolean") {
      lockTargetWindow(body.lockTargetWindow);
      return read();
    }
    if (object(body?.followMode)) return follow ? follow.change(body.followMode) : { error: say("follow.unavailable") };
    if (["hotkeys", "permissions", "done"].includes(body?.welcomeStep))
      return { welcomeStep: welcomeStep(body.welcomeStep) };
    if (body?.permissions?.action === "request") return authorize(body.permissions.name);
    if (body?.hotkeys?.action === "configure") return configureShortcuts();
    if (object(body?.recent)) {
      try {
        const { action, id } = body.recent;
        let notice;
        if (action === "retry") notice = await dictation.retry(id);
        else if (action === "clear" && body.recent.confirmed === true) history.clearRecent();
        else if (action !== "list") return { error: "无效的最近听写操作" };
        const items = history
          .list()
          .map(({ id, createdAt, scene, duration, status, original, refinedText, audioFile }) => ({
            id,
            createdAt,
            scene,
            duration,
            status,
            original,
            refinedText,
            canRetry: Boolean(audioFile),
            retryUntil: audioFile ? recordingExpiresAt(createdAt) : null,
          }));
        return { items, notice };
      } catch (error) {
        return { error: say.text(problemOf(error)) };
      }
    }
    if (object(body?.scene)) {
      try {
        const result = body.scene.action === "list" ? scenes.list() : scenes.change(body.scene);
        return {
          ...result,
          styles: styles.list().items.map(({ id, name, preset }) => ({ id, name, preset })),
          dictionaries: vocabulary.list().items.map(({ id, name }) => ({ id, name })),
        };
      } catch (error) {
        return { error: say.text(problemOf(error)) };
      }
    }
    if (object(body?.vocabulary)) {
      try {
        if (body.vocabulary.action === "sort") {
          saveVocabularySort(settingsFile, body.vocabulary.sort);
          return { sort: body.vocabulary.sort };
        }
        const { action, id, name, filename, file, revision } = body.vocabulary;
        if (action === "export") return vocabulary.exportBook(id);
        if (action === "previewImport" || action === "import") {
          const text = decodeImportFile(Buffer.from(file, "base64"), filename);
          const input = { id, name, filename, text };
          if (action === "previewImport") {
            const { entries, ...preview } = vocabulary.previewImport(input);
            return { ...preview, count: entries.length };
          }
          vocabulary.importBook(input, revision);
        } else if (action === "restore") vocabulary.restoreBook(id);
        else if (action !== "list") {
          const result = vocabulary.change(body.vocabulary);
          if (body.vocabulary.action === "delete") scenes.reconcile(result.items);
        }
        const { transcriber } = service.route;
        const cloud = cloudTranscriberOf(transcriber);
        const model = cloud ? cloudModelOf(findCloudTranscriber(cloud.vendor), cloud.model) : findModel(transcriber);
        const result = vocabulary.forSettings(scenes.active().dictionaries, model?.vocabulary);
        result.transcriptionHint = model?.vocabulary ? "" : say("vocabulary.noTranscription");
        result.sort = readVocabularySort(settingsFile);
        for (const book of result.items) book.countLabel = say("vocabulary.entryCount", { count: book.entries.length });
        return result;
      } catch (error) {
        return { error: say.text(problemOf(error)) };
      }
    }
    if (object(body?.style)) {
      try {
        if (body.style.action === "list") return styles.list();
        if (["try", "prompt"].includes(body.style.action)) {
          const task = dictate.bind({ output_script: outputScript, style: styleDraft(body.style) });
          const terms = vocabulary.forDictation(scenes.active().dictionaries);
          const recent = history.list({ limit: 1 })[0]?.original ?? "";
          const original = recent.trim() ? recent : "嗯那个我们明天，不对，后天下午开会，然后记得带上报价单";
          if (body.style.action === "prompt") return { prompt: task.polish.system(fitPromptTerms(terms, original)) };
          const { text } = await service.tryStyle(original, { task, vocabulary: terms });
          return { original, text, example: !recent.trim() };
        }
        return styles.change(body.style);
      } catch (error) {
        return { error: say.text(problemOf(error)) };
      }
    }
    if (typeof body?.autostart === "boolean") {
      await autostart.ready;
      const error = await autostart.set(body.autostart);
      return error ? { error: say.text(error) } : read();
    }
    const { settings, keys: secrets = {} } = body ?? {};
    if (
      !object(settings) ||
      !object(secrets) ||
      Object.keys(settings).some(
        (name) => !["transcriber", "polish", "bailianRegion", "customTranscriberUrl", "customPolishUrl"].includes(name),
      )
    ) {
      return { error: "无效的设置" };
    }
    if (Object.keys(secrets).length && !capabilities()?.secrets.available) return { error: "系统钥匙串不可用" };
    try {
      const result = await modes.setProviders(settings, secrets);
      if (!result.ok) return { error: say.text(result.problem) };
      return read();
    } catch (error) {
      return { error: say.text(problemOf(error)) };
    }
  }
  return { read, save };
}
