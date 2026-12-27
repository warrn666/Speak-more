import { rmSync, writeFileSync } from "node:fs";
import manifest from "../../package.json" with { type: "json" };
import { ALREADY_RUNNING_EXIT_CODE, startControlServer } from "../control.mjs";
import { ACTIONS, actionName, portalBindings } from "../hotkeys/actions.mjs";
import { createTranslator, problemOf, resolveLocale, terminalLocales } from "../i18n/index.mjs";
import { log } from "../log.mjs";
import { createLocalModels } from "../models/library.mjs";
import { localAsrInstallCommand } from "../models/runtime.mjs";
import { formatChatChoice } from "../server/chat/vendors.mjs";
import { keyVendorOf } from "../server/modes.mjs";
import { VENDORS } from "../server/vendors.mjs";
import { openCorrections } from "../storage/corrections.mjs";
import { openHistory } from "../storage/history.mjs";
import { ensureStorage, resolvePaths } from "../storage/paths.mjs";
import { openScenes } from "../storage/scenes.mjs";
import {
  readLockTargetWindow,
  resolveSettings,
  routeOf,
  saveLockTargetWindow,
  saveWelcomeStep,
  welcomeStep,
} from "../storage/settings.mjs";
import { openStyles } from "../storage/styles.mjs";
import { openVocabulary } from "../storage/vocabulary.mjs";
import { createAutostart } from "./autostart.mjs";
import { createCorrections } from "./correction.mjs";
import { createCorrectionHotkey } from "./correction-hotkey.mjs";
import { createDelivery } from "./delivery.mjs";
import { createDictation } from "./dictation.mjs";
import { createFollowMode } from "./follow-mode.mjs";
import { capabilitiesOf, launchHelper } from "./helper.mjs";
import { createKeyManager } from "./keys/key-manager.mjs";
import { createKeyStores, purgeKeys } from "./keys/key-store.mjs";
import { createModeSwitch } from "./modes.mjs";
import { startService } from "./service.mjs";
import { startSettingsServer } from "./settings-server.mjs";
import { summarizeSetup, summaryAsText } from "./setup-state.mjs";

const env = process.env;
const paths = resolvePaths(env);
ensureStorage(paths);
const settings = resolveSettings({ file: paths.settingsFile, env });
const t = createTranslator(resolveLocale(settings.language.value, terminalLocales(env)));
let lockTargetWindow = readLockTargetWindow(paths.settingsFile);
const followMode = createFollowMode(paths.settingsFile, send, t);
const history = openHistory(paths.historyDb, { recordingsDir: paths.recordingsDir });
const vocabulary = openVocabulary(paths.dictionariesFile, paths.vocabularyFile, { aclReady: true });
const styles = openStyles(paths.stylesFile, (id) =>
  scenes
    .list()
    .items.filter((scene) => scene.style === id)
    .map((scene) => scene.name),
);
const scenes = openScenes(paths.scenesFile, styles, vocabulary, publishScenes);
const models = createLocalModels({
  dir: paths.modelsDir,
  source: settings.modelSource.value,
  log,
  onChange: () => service.modelsChanged(),
});
const service = await startService({
  listen: false,
  log,
  route: routeOf(settings),
  modelsDir: paths.modelsDir,
  models,
  acceleration: settings.acceleration.value,
  localModelMemory: settings.localModelMemory.value,
  onModelCall: (call) => history.addCall(call),
});
const keyStores = createKeyStores(VENDORS, () => (capabilities?.secrets.available ? helper : null));
const keys = createKeyManager({
  service,
  provider: keyVendorOf(service.route),
  keyStores,
  env,
  log,
  onChange() {},
  routeFor: (id) => modes.routeForVendor(id),
});
const modes = createModeSwitch({ service, keys, models, settingsFile: paths.settingsFile, env, log });
const startedAt = new Date().toISOString();
let starting = true;
let capabilities = null;
let helperState = "starting";

/** 命令行说了它用哪种语言就按它的翻，没说（0.5 及以前的命令行）就按界面的 */
const translatorFor = (wanted) => (wanted ? createTranslator(wanted) : t);
/** 回给命令行的结果里那句 problem 翻成字：命令行（含旧版本的）和 --json 的读者都只认字 */
const withProblemText = (result, say) => {
  if (!result) return result;
  const translated = { ...result };
  if (result.problem) translated.problem = say.text(result.problem);
  if (result.note) translated.note = say.text(result.note);
  return translated;
};

function effectiveCapabilities() {
  if (!capabilities || !followMode.state.active) return capabilities;
  const hotkeys = { ...capabilities.hotkeys, available: true, level: "global", label: followMode.state.label };
  delete hotkeys.reason;
  return { ...capabilities, hotkeys };
}

function setup() {
  const localModel = service.localModel;
  const install = localModel.state !== "off" && localAsrInstallCommand();
  return {
    key: keys.current,
    providerName: keys.current.vendor?.name ?? keys.provider.name,
    localModel: install ? { state: "failed", model: localModel.model, problem: install } : localModel,
    helper: helperState,
    permissions: {
      microphone: capabilities?.recording.available ? "granted" : "denied",
      listen: effectiveCapabilities()?.hotkeys.available ?? null,
      trusted: capabilities ? capabilities.paste.available && capabilities.paste.level !== "clipboard" : null,
    },
  };
}

function status({ locale }) {
  const say = translatorFor(locale);
  const current = setup();
  return {
    pid: process.pid,
    version: manifest.version,
    startedAt,
    starting: starting || helperState === "starting",
    phase: dictation.phase,
    capabilities: effectiveCapabilities(),
    ...current,
    key: withProblemText(current.key, say),
    provider: keys.provider.id,
    keys: keys.sources(),
    mode: service.route.mode,
    transcriber: service.route.transcriber,
    polish: formatChatChoice(service.route.polish),
    localModel: withProblemText(current.localModel, say),
    localModels: models.list().map((model) => withProblemText(model, say)),
    summary: summaryAsText(summarizeSetup(current), say),
    hotkeyLabel: effectiveCapabilities()?.hotkeys.label ?? "—",
    language: settings.language.value,
    locale: t.locale,
    theme: settings.theme.value,
    acceleration: settings.acceleration.value,
    localModelMemory: settings.localModelMemory.value,
  };
}

function startBlocker() {
  if (!["idle", "error"].includes(dictation.phase)) return null;
  correctionHotkey.interrupt();
  return summarizeSetup(setup()).blocker;
}

const handlers = {
  status,
  settings: async () => (await settingsPage).open(),
  toggle() {
    if (!capabilities) throw new Error("小帮手未就绪");
    const blocker = startBlocker();
    if (blocker) throw new Error(t.text(blocker));
    return { phase: dictation.toggle() };
  },
  quit: () => void setImmediate(shutdown),
  // provider 不给就是正在用的那一家（0.3 的命令行不给）。changes：要一起换成的设置（先存 key 再
  // 换模型时给），拿它们验证；自定义服务没有默认模型，不给就验证不了
  "set-key": async ({ key, provider, changes, locale: wanted }) => {
    const say = translatorFor(wanted);
    if (!capabilities?.secrets.available) return { ok: false, problem: say("key.keychainUnavailable") };
    let route;
    try {
      route = provider && changes ? modes.routeForVendor(provider, changes) : undefined;
    } catch (error) {
      return { ok: false, problem: say.text(problemOf(error)) };
    }
    return withProblemText(await keys.save(key, { provider, route }), say);
  },
  // 模式这一层，和各模式里的模型。都是当场换，不用重启
  "set-transcriber": async ({ transcriber, customTranscriberUrl, locale: wanted }) =>
    withProblemText(await modes.setTranscriber(transcriber, customTranscriberUrl), translatorFor(wanted)),
  "set-polish": async ({ polish, customPolishUrl, customParams, locale: wanted }) =>
    withProblemText(await modes.setPolish(polish, { customPolishUrl, customParams }), translatorFor(wanted)),
  async "purge-keys"() {
    if (!capabilities?.secrets.available) return { ok: false };
    return purgeKeys(helper);
  },
  // 切换前仅查询即将使用的那一家，控制通道不返回密钥。
  "key-source": ({ provider }) => keys.sourceFor(provider),
  "forget-key": ({ provider } = {}) => keys.forget({ provider }),
  "check-mode": async ({ changes, locale: wanted }) =>
    withProblemText(await modes.check(changes ?? {}), translatorFor(wanted)),
  "check-polish": async ({ polish, customPolishUrl, customParams, locale: wanted }) =>
    withProblemText(await modes.checkPolish(polish, { customPolishUrl, customParams }), translatorFor(wanted)),
  // 本机模型：下载在后台下，进度看 status 的 localModels
  "download-model": async ({ id, locale: wanted }) => withProblemText(await models.download(id), translatorFor(wanted)),
  "cancel-download": ({ id }) => {
    models.cancel(id);
    return { ok: true };
  },
  "delete-model": async ({ id, locale: wanted }) => withProblemText(await modes.removeModel(id), translatorFor(wanted)),
  "check-transcriber": async ({ id, locale: wanted }) =>
    withProblemText(await modes.checkTranscriber(id), translatorFor(wanted)),

  "reload-model-source"() {
    const modelSource = resolveSettings({ file: paths.settingsFile, env }).modelSource.value;
    models.setSource(modelSource);
    return { modelSource };
  },
};
const control = await startControlServer({ socketPath: paths.controlSocket, handlers, log }).catch((error) => {
  if (error.code === "EADDRINUSE") process.exit(ALREADY_RUNNING_EXIT_CODE);
  throw error;
});
writeFileSync(paths.pidFile, String(process.pid));
let helper;
let restartTimer;
let retryDelay = 250;
let quitting = false;

function publishScenes({ items, current }, announce) {
  const active = items.find((scene) => scene.id === current);
  if (capabilities?.tray.available)
    send({
      cmd: "tray",
      tooltip: active ? `当前场景：${active.name}` : manifest.productName,
      items: [
        { id: "toggle", label: t("actions.dictate.name") },
        ...items.map(({ id, name }) => ({ id: `scene:${id}`, label: name, group: "scene", checked: id === current })),
        { id: "open-settings", label: t("tray.settings") },
        { id: "quit", label: t("tray.quit") },
      ],
    });
  if (active) dictation.sceneChanged(active.name, announce && !correctionHotkey.active);
}

async function configureShortcuts() {
  if (!capabilities?.hotkeys.configurable) return { error: "系统不支持打开热键设置" };
  const result = await helper.configureShortcuts().catch(() => null);
  return result?.ok ? { ok: true } : { error: "无法打开系统热键设置" };
}

async function authorize(name) {
  if (!["paste", "recording"].includes(name)) return { error: "无效的授权请求" };
  if (!capabilities) return { error: "小帮手未就绪，请稍后重试" };
  const active = helper;
  const result = await active.authorize(name).catch(() => null);
  const update = result?.capability;
  if (active !== helper || !capabilities || typeof update?.available !== "boolean" || typeof update.level !== "string")
    return { error: "未能获取授权结果，请重试" };
  capabilities[name] = update;
  return { capabilities: effectiveCapabilities() };
}

let unboundNotified = "";

function bound(event) {
  const { bindings, configurable } = event;
  if (!bindings) return;
  const label = bindings.dictate?.trim();
  capabilities.hotkeys = label
    ? { available: true, level: "global", label, bindings, configurable }
    : { available: false, level: "none", reason: event.reason ?? "unbound", bindings, configurable };
  checkUnbound();
}

function checkUnbound() {
  const { bindings, reason, configurable } = capabilities.hotkeys;
  const follow = followMode.state;
  if (!bindings || follow.active || (reason && reason !== "unbound")) {
    unboundNotified = "";
    return;
  }
  if (follow.reason === "starting" || !followMode.accepts("portal")) return;
  const missing = ACTIONS.filter(({ id, preferred_trigger }) => preferred_trigger && !bindings[id]?.trim());
  const ids = missing.map(({ id }) => id).join(",");
  if (ids === unboundNotified) return;
  unboundNotified = ids;
  if (!missing.length) return;
  send({
    ...(capabilities.bar.available && !correctionHotkey.active ? { cmd: "bar", state: "notice" } : { cmd: "notify" }),
    message: t("portal.unbound", { actions: t.list(missing.map(actionName)) }),
    ...(configurable ? { action: "configureShortcuts" } : {}),
  });
}

function launch() {
  helper = launchHelper(env, {
    log,
    onEvent(event) {
      if (quitting) return;
      if (event.event === "exit") {
        log.warn("helper_exit", { code: event.code, signal: event.signal });
        capabilities = null;
        followMode.ready(null);
        helperState = "stopped";
        correctionHotkey.interrupt();
        dictation.disconnected();
        restartTimer = setTimeout(launch, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 10000);
      } else if (event.event === "ready") {
        const report = capabilitiesOf(event);
        if (!report) {
          log.warn("helper_bad_report");
          helper.stop();
          return;
        }
        capabilities = report;
        unboundNotified = "";
        followMode.ready(event.followMode);
        if (report.hotkeys.available) helper.bind(portalBindings(t));
        clearTimeout(deadline);
        firstReport.resolve();
        delivery.resumeCopies();
        if (keys.current.state !== "ready") {
          starting = true;
          const active = helper;
          keys.loadAtStartup().finally(() => {
            if (helper === active) starting = false;
          });
        }
        helperState = "running";
        retryDelay = 250;
        try {
          publishScenes(scenes.list());
        } catch {
          // 配置损坏时保留基础菜单，设置页和听写按原路径报告读取错误。
          log.warn("scenes_unavailable");
          publishScenes({ items: [] });
        }
      } else if (capabilities) {
        if (event.event === "followMode") {
          followMode.update(event);
          return checkUnbound();
        }
        if (event.event === "binding" || event.event === "interrupted") {
          if (!followMode.accepts(event.source)) return;
        }
        if (event.event === "bound") return bound(event);
        if (event.event === "click" && event.id === "configureShortcuts") {
          return void configureShortcuts().then(({ error }) => {
            if (error) log.warn("configure_shortcuts_failed");
          });
        }
        if (event.event === "binding" && event.action === "correct") {
          if (event.down && ["idle", "error"].includes(dictation.phase)) void correctionHotkey.start(helper);
          return;
        }
        if (event.event === "click") correctionHotkey.click(event.id, event.timeout === true);
        const menu = event.event === "menu" || event.event === "click";
        if (menu && (event.id === "open-pending" || event.id === "open-recent")) {
          const page = event.id === "open-pending" ? "pending" : "recent";
          return void settingsPage.then((server) => server.open(page)).catch(() => log.warn("settings_browser_failed"));
        }
        if (menu && event.id === "open-settings")
          return void handlers.settings().catch(() => log.warn("settings_browser_failed"));
        if (menu && event.id === "quit") return void shutdown();
        const cycle = event.event === "binding" && event.action === "switchScene" && event.down;
        if (cycle || (menu && typeof event.id === "string" && event.id.startsWith("scene:"))) {
          try {
            if (cycle) scenes.cycle();
            else scenes.change({ action: "select", id: event.id.slice(6) });
          } catch {
            log.warn("scene_switch_failed");
          }
          return;
        }
        const toggle = menu && event.id === "toggle";
        if (toggle || (event.event === "binding" && event.action === "dictate" && event.down)) {
          const blocker = startBlocker();
          if (blocker) return send({ cmd: "bar", state: "error", message: t.text(blocker) });
        }
        if (toggle) dictation.toggle();
        else dictation.input(event);
      }
    },
    onPcm: (id, pcm) => dictation.pcm(id, pcm),
  });
}

function send(command) {
  if (!capabilities) return;
  if ((command.cmd === "bar" || command.cmd === "level") && !capabilities.bar.available) return;
  helper.send(command);
}
const delivery = createDelivery({
  history,
  recordingsDir: paths.recordingsDir,
  log,
  isHelperReady: () => !!capabilities,
  async paste(text, target) {
    if (!capabilities) return { ok: false };
    const { available, level } = capabilities.paste;
    if (!available || level === "clipboard") return { ok: false, reason: "clipboard" };
    if (target) {
      if (target.source !== helper) return { ok: false, reason: "expired_target" };
      const result = await helper.pasteTarget(text, level, target.token);
      if (result.focusRestored === false) log.warn("target_focus_not_restored");
      return result;
    }
    const result = await helper.paste(text, level);
    if (result.ok === false && level === "direct") return helper.paste(text, "shortcut");
    return result;
  },
  async writeClipboard(text, locked = false) {
    const result = capabilities?.paste.available
      ? await helper.clipboard(text).catch(() => ({ ok: false }))
      : { ok: false };
    const message = locked
      ? t(result.ok ? "targetWindow.copied" : "targetWindow.copyFailed")
      : t(result.ok ? "clipboard.copied" : "clipboard.copyFailed");
    if (capabilities?.notifications.available) helper.send({ cmd: "notify", message });
    return message;
  },
});
async function captureTarget() {
  if (!lockTargetWindow || capabilities?.targetWindow?.available !== true) return;
  const source = helper;
  try {
    const { target, reason } = await source.captureTarget();
    if (typeof target === "string" && target) return { source, token: target };
    log.warn("target_capture_failed", { reason: reason ?? "invalid_target" });
  } catch (error) {
    log.warn("target_capture_failed", { reason: error.cause === "timeout" ? "timeout" : "unavailable" });
  }
}
const dictation = createDictation({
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
});
const corrections = createCorrections({
  store: openCorrections(paths.correctionsFile),
  history,
  keys,
  service,
  log,
  scenes,
  vocabulary,
});
const correctionHotkey = createCorrectionHotkey({
  t,
  history,
  corrections,
  send,
  dictation,
  hasBar: () => capabilities?.bar.available,
});
// 首次迁移和修复中断的词典删除都在设置页接受写入之前完成。
try {
  scenes.reconcile();
} catch {
  log.warn("scene_setup_failed");
}
let step = welcomeStep(paths.settingsFile);
const autostart = createAutostart(paths.settingsFile, step === "key");
// 浏览器可能早于小帮手就绪。只等首次报告，启动失败时仍可查看设置。
const firstReport = Promise.withResolvers();
const deadline = setTimeout(firstReport.resolve, 2500).unref();
const settingsPage = startSettingsServer({
  settingsFile: paths.settingsFile,
  say: t,
  corrections,
  firstReport: firstReport.promise,
  theme: settings.theme.value,
  log,
  autostart,
  styles,
  scenes,
  dictation,
  history,
  outputScript: settings.outputScript.value,
  vocabulary,
  service,
  keys,
  modes,
  models,
  capabilities: effectiveCapabilities,
  lockTargetWindow(enabled) {
    if (enabled !== undefined) {
      saveLockTargetWindow(paths.settingsFile, enabled);
      lockTargetWindow = enabled;
    }
    return lockTargetWindow;
  },
  welcomeStep(next) {
    if (next) {
      saveWelcomeStep(paths.settingsFile, next);
      step = next;
    }
    return step;
  },
  authorize,
  configureShortcuts,
  followMode,
});
const page = await settingsPage;
if (step !== "done") page.open("welcome").catch(() => log.warn("settings_browser_failed"));
launch();
async function shutdown() {
  if (quitting) return;
  quitting = true;
  rmSync(paths.pidFile, { force: true });
  clearTimeout(restartTimer);
  page.close();
  correctionHotkey.interrupt();
  models.close();
  dictation.close();
  helper.stop();
  await service.close();
  await control.close();
  history.close();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
