import { CAPABILITY_NAMES } from "../../app/helper.mjs";
import { microphoneProblem } from "../../app/setup-state.mjs";
import { chordName, chordsName } from "../../hotkeys/chord.mjs";
import { legacyChord } from "../../hotkeys/legacy.mjs";
import { chordsOf } from "../../hotkeys/settings.mjs";
import { findLocale, msg, SYSTEM_LOCALE } from "../../i18n/index.mjs";
import { backendText } from "../../models/describe.mjs";
import { parseChatChoice } from "../../server/chat/vendors.mjs";
import { findVendor } from "../../server/vendors.mjs";
import { SETTINGS } from "../../storage/settings.mjs";
import { routeTitle } from "./modes.mjs";
import { themeTitle } from "./settings.mjs";
import { duration, INDENT, paint, rows } from "./text.mjs";

// 状态面板（speakmore、speakmore status）。和别的画面一样是"数据进、一段文字出"，不碰终端也不读文件。

function keyLine(key, provider, t) {
  // 启动时够不着的话先用着，如实说还没验证
  const unverified = key.verified === false;
  const named = { variable: provider.keyEnv, provider: provider.name, problem: key.problem };
  switch (key.state) {
    case "ready":
      if (key.source === "env") return t(unverified ? "cli.status.keyEnvUnverified" : "cli.status.keyEnv", named);
      return t(unverified ? "cli.status.keySavedUnverified" : "cli.status.keySaved", named);
    case "checking":
      return t("cli.status.keyChecking");
    case "rejected":
      // 三种情况要做的事不一样，不能都说成"换一把"
      if (key.cause === "other") {
        const what = msg("cli.status.modelOnly");
        return t("cli.status.keyCheckFailed", { ...named, what });
      }
      if (key.source === "env") return t("cli.status.keyEnvRejected", named);
      return t("cli.status.keyRejected", named);
    case "unreadable":
      return t("cli.status.keyUnreadable", named);
    default:
      // 缺的是路线里另一家的（第一跳交给云端）：点名它，给它的命令
      return key.vendor
        ? t("cli.status.keyMissingFor", { provider: t(`providers.${key.vendor.id}.name`), id: key.vendor.id })
        : t("cli.status.keyMissing");
  }
}

/** 下到哪了：用户正在下的（0.7.1 起是 missing 带着进度），或者 0.7.0 的后台自己在下的（downloading） */
const downloadingLine = (localModel, t) =>
  t("cli.status.localDownloading", {
    percent: Math.floor((localModel.received / localModel.total) * 100),
    received: Math.round(localModel.received / 1_000_000),
    total: Math.round(localModel.total / 1_000_000),
  });

/** 本地模型（local 模式的第一跳）现在怎样 */
function localModelLine(localModel, t) {
  switch (localModel?.state) {
    case "ready":
      return t("cli.status.localReady", { backend: backendText(localModel.backend) });
    case "missing":
      return localModel.total ? downloadingLine(localModel, t) : t("cli.status.localMissing", { id: localModel.model });
    case "downloading":
      return downloadingLine(localModel, t);
    case "loading":
      return t("cli.status.localLoading");
    // 按需装载的（设置里的 localModelMemory）空闲后释放了
    case "idle":
      return t("cli.status.localIdle");
    case "failed":
      return t.text(localModel.problem);
    default:
      return null;
  }
}

/**
 * 听写的热键叫什么：后台实际装上的（hotkeysInEffect.dictate；设置里写的装不上时它退回了默认键），没报这一项的后台
 * 用设置里的 hotkey.dictate。升级途中连着的旧后台：0.13 以前的只报旧 id（hotkey），在这里换成组合；
 * 都认不出时用 0.14 及以前的后台报的说法 hotkeyLabel
 */
function hotkeyTitle(status, t) {
  try {
    const value = SETTINGS["hotkey.dictate"].parse(String(status.hotkeysInEffect?.dictate ?? status["hotkey.dictate"]));
    return t.text(chordsName(chordsOf(value)));
  } catch {
    const legacy = legacyChord(status.hotkey);
    return legacy ? t.text(chordName([legacy])) : (status.hotkeyLabel ?? status.hotkey);
  }
}

/** 界面语言：跟随系统时带上实际用的那种（"System · English"） */
function languageTitle({ language, locale }, t) {
  const name = (id) => findLocale(id)?.name ?? id;
  return language === SYSTEM_LOCALE ? `${t("language.system")} · ${name(locale)}` : name(language);
}

/** 设置里现在写的，和后台应用启动时带着的不一样的那几项 */
function pendingSettings(status, settings) {
  // 后台应用没报的项（连着单独启动的服务端时的模型）不比；
  const same = (name, reported) => {
    try {
      return SETTINGS[name].parse(String(reported)) === settings[name].value;
    } catch {
      return false;
    }
  };
  return Object.keys(SETTINGS).filter((name) => status[name] != null && !same(name, status[name]));
}

/** local 模式：key（润色那家的）、两跳各用什么、本地模型下好了没有 */
function localEntries(status, settings, t) {
  if (status.key.source === "external")
    return [
      [t("cli.status.key"), t("cli.status.keyExternal")],
      [t("cli.status.model"), t("cli.status.modelExternal")],
    ];
  const provider = findVendor(status.provider) ?? findVendor(parseChatChoice(settings.polish.value).vendor);
  // 后台没报的项照设置里的写
  const route = {
    mode: "local",
    transcriber: status.transcriber ?? settings.transcriber.value,
    polish: parseChatChoice(status.polish ?? settings.polish.value),
    customTranscriberUrl: settings.customTranscriberUrl.value || null,
    customPolishUrl: settings.customPolishUrl.value || null,
  };
  const entries = [
    [t("cli.status.key"), keyLine(status.key, provider, t)],
    [t("cli.status.model"), t.text(routeTitle(route))],
  ];
  const localModel = localModelLine(status.localModel, t);
  if (localModel) entries.push([t("cli.status.localModel"), localModel]);
  return entries;
}

function statsLine({ dictations, characters, seconds }, t) {
  return [
    t("cli.status.dictations", { count: dictations }),
    t("cli.status.characters", { count: characters }),
    duration(seconds, t),
  ].join(" · ");
}

/**
 * @param {object} view
 * @param {object | null} view.status 后台应用报的状态（src/app/main.mjs 的 describeStatus）；没有在运行时是 null
 * @param {string} view.version 这个命令自己的版本，没有在运行时用它
 * @param {Record<string, { value: string }>} view.settings 现在的设置。面板上写的是后台应用正在用的，
 *   这一份只用来看两边一不一样
 * @param {{ today: object | null }} view.stats 只统计最近听写
 * @param {{ color: boolean, t: Function, platform?: NodeJS.Platform }} options t：界面语言的翻译函数。后台报上来的话（msg）也按它翻
 */
export function renderStatus({ status, version, settings, stats }, { color, t, platform }) {
  const c = paint(color);
  if (status === null) {
    return [
      `${c.bold(`SpeakMore ${version}`)} · ${t("cli.status.notRunning")}`,
      "",
      `${INDENT}${t("cli.status.runToStart", { command: c.bold("speakmore") })}`,
      "",
    ].join("\n");
  }

  const { summary, capabilities } = status;
  const state = status.starting
    ? t("cli.status.starting")
    : summary.ready
      ? c.green(t("cli.status.running"))
      : summary.missing.length > 0
        ? c.yellow(t("cli.status.missingCount", { count: summary.missing.length }))
        : t("cli.status.preparing");
  const lines = [`${c.bold(`SpeakMore ${status.version}`)} · ${state}`, ""];

  if (summary.ready) {
    lines.push(`${INDENT}${t("cli.status.ready", { hotkey: hotkeyTitle(status, t) })}`, "");
    // 能用，但还差点什么（有个热键组合装不上）
    if (summary.missing.length > 0)
      lines.push(`${INDENT}${t("cli.status.missing", { items: t.list(summary.missing) })}`, "");
  } else if (!status.starting && summary.missing.length > 0) {
    lines.push(`${INDENT}${t("cli.status.missing", { items: t.list(summary.missing) })}`, "");
  }

  const entries = localEntries(status, settings, t);
  entries.splice(1, 0, [t("cli.status.hotkey"), hotkeyTitle(status, t)]);
  // 旧版本的后台应用不报这两项
  if (status.theme != null) entries.push([t("cli.status.theme"), themeTitle(t, status.theme)]);
  if (status.language != null) entries.push([t("cli.status.language"), languageTitle(status, t)]);
  if (stats.today?.dictations) entries.push([t("cli.status.today"), statsLine(stats.today, t)]);
  if (capabilities) {
    for (const name of CAPABILITY_NAMES) {
      const capability = capabilities[name];
      if (!capability) continue;
      const { available, level, reason } = capability;
      const mark = available ? c.green("✓") : c.red("✗");
      const hint = name === "recording" && !available ? t.text(microphoneProblem(platform)) : null;
      const detail = [`${mark} ${level}`, reason, hint].filter(Boolean).join(" · ");
      entries.push([t(`cli.status.capabilities.${name}`), detail]);
    }
  }
  lines.push(...rows(entries));

  const relaunch = msg(status.packaged ? "cli.packagedRelaunch" : "cli.runRestart");
  const notes = [];
  const pending = pendingSettings(status, settings);
  // 设置的名字是英文的标识，用斜线隔开，不按语言并列
  if (pending.length > 0) notes.push(t("cli.status.pending", { names: pending.join(" / "), relaunch }));
  if (status.helper === "stopped") notes.push(t("cli.status.helperStopped", { relaunch }));
  if (notes.length > 0) lines.push("", ...notes.map((note) => `${INDENT}${note}`));

  lines.push(
    "",
    ...t("cli.status.footer")
      .split("\n")
      .map((line) => c.dim(`${INDENT}${line}`)),
    "",
  );
  return lines.join("\n");
}
