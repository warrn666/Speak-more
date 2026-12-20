import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { hotkeySettings } from "../hotkeys/settings.mjs";
import { findLocale, LOCALES, LocalizedError, msg, problemOf, SYSTEM_LOCALE } from "../i18n/index.mjs";
import { DEFAULT_SOURCE, MODELS, SOURCES } from "../models/catalog.mjs";
import { hostPlatform } from "../platform.mjs";
import { CLOUD_TRANSCRIBERS, cloudTranscriberOf } from "../server/asr/cloud/vendors.mjs";
import {
  formatChatChoice,
  formatCustomParams,
  normalizeBaseUrl,
  parseChatChoice,
  parseCustomParams,
} from "../server/chat/vendors.mjs";
import { DEFAULT_POLISH, DEFAULT_TRANSCRIBER } from "../server/modes.mjs";
import { BAILIAN_REGIONS } from "../server/providers/dashscope.mjs";
import { OUTPUT_SCRIPTS } from "../server/tasks/dictate/index.mjs";
import { DEFAULT_THEME, findTheme, THEMES } from "../themes/index.mjs";

// 用户能改的几项设置，存在数据目录的 settings.json 里。
// 取值的顺序：环境变量（只管这一次运行）优先于文件，文件优先于默认值。key 只从环境变量或小帮手取得。

const THEME_IDS = THEMES.map((theme) => theme.id);
const TRANSCRIBER_IDS = MODELS.map((model) => model.id);
/** 第一跳能填的：本机模型的 id，和云端清单里的 厂商/模型（清单外的云端模型名也认，见 transcriber.parse） */
const TRANSCRIBER_CHOICES = [
  ...TRANSCRIBER_IDS,
  ...CLOUD_TRANSCRIBERS.flatMap((vendor) => vendor.models.map((model) => `${vendor.id}/${model.id}`)),
];
/** 云端模型名里只出现这些字符（qwen3-asr-flash、fun-asr-flash-2026-06-15） */
const CLOUD_MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,99}$/;
const SOURCE_IDS = SOURCES.map((source) => source.id);
/** 本机模型用不用显卡：auto 有显卡就用、在显卡上没装起来就退回 CPU（asr/start.mjs）；cpu 只用 CPU */
export const ACCELERATIONS = Object.freeze(["auto", "cpu"]);
/** 本机模型常驻内存，还是开口时装载、空闲这么久后释放（app/service.mjs）。内存紧的电脑选后几种，代价是隔久了第一句慢一两秒 */
export const LOCAL_MODEL_MEMORY = Object.freeze(["resident", "1m", "5m", "10m", "30m"]);
const LANGUAGES = [SYSTEM_LOCALE, ...LOCALES.map(({ id }) => id)];

const oneOf = (choices) => new LocalizedError(msg("settings.oneOf", { choices: choices.join(" / ") }));

/**
 * 每一项：对应的环境变量、默认值、能填的值（不限时为 null）、把写法规整并校验的函数。
 * 这一项是做什么的写在文案里（settings.describe.<名字>），按界面语言写；describe 可有可无：设置项自带的说明（一句 msg），
 *   按别的表生成的项（热键，src/hotkeys/settings.mjs）用它。
 * label 可有可无：值本身不好懂时（["AltRight"]、cinnabar）给出它叫什么，是一句话（msg）或者一个名字。
 * legacyEnv 可有可无：改名之前的环境变量，env 没设时照样认（README 里写过，用的人可能还在用）。
 * check 可有可无：check(值, 整份设置) 写入前看这一项和别的项合不合，saveSetting、patchSettings 调它，读的时候不调。
 *   不合就抛出原因；合的话返回要提醒的话（几句 msg，没有是空的）。
 * store 可有可无：规整后的值写进文件时换成什么样子（默认原样）。
 * json 可有可无：值本身是一段 JSON，设置文件里直接写成对象、数组也认（先变回字符串再规整）。
 */
const customAddress = (env) => ({
  env,
  legacyEnv: "SPEAKMORE_CUSTOM_URL",
  default: "",
  choices: null,
  parse: (value) => (value.trim() === "" ? "" : normalizeBaseUrl(value)),
});

export const SETTINGS = {
  // 每个动作一项 hotkey.<动作>：按动作目录生成
  ...hotkeySettings(hostPlatform),
  bailianRegion: {
    env: "SPEAKMORE_BAILIAN_REGION",
    default: "beijing",
    choices: BAILIAN_REGIONS,
    parse(value) {
      const region = value.trim().toLowerCase();
      if (!BAILIAN_REGIONS.includes(region)) throw oneOf(BAILIAN_REGIONS);
      return region;
    },
  },
  transcriber: {
    env: "SPEAKMORE_TRANSCRIBER",
    default: DEFAULT_TRANSCRIBER,
    choices: TRANSCRIBER_CHOICES,
    // 本机模型写 id；云端模型写 厂商/模型（只写厂商用它的默认模型），存下来的统一是 厂商/模型
    parse(value) {
      const id = value.trim();
      const cloud = cloudTranscriberOf(id);
      if (cloud) {
        if (!CLOUD_MODEL_NAME.test(cloud.model))
          throw new LocalizedError(msg("chat.badModelName", { model: JSON.stringify(cloud.model) }));
        return `${cloud.vendor}/${cloud.model}`;
      }
      if (!TRANSCRIBER_IDS.includes(id)) throw oneOf(TRANSCRIBER_CHOICES);
      return id;
    },
  },
  polish: {
    env: "SPEAKMORE_POLISH",
    default: formatChatChoice(parseChatChoice(DEFAULT_POLISH)),
    choices: null,
    // 存下来的统一是 厂商/模型
    parse: (value) => formatChatChoice(parseChatChoice(value)),
  },
  customTranscriberUrl: customAddress("SPEAKMORE_CUSTOM_TRANSCRIBER_URL"),
  customPolishUrl: customAddress("SPEAKMORE_CUSTOM_POLISH_URL"),
  customParams: {
    env: "SPEAKMORE_CUSTOM_PARAMS",
    // 发给自定义服务的额外参数，一段 JSON 对象（GitHub issue #8）。设置都存成字符串，存的是去掉空白的那一行；空的是没填。
    // 手改 settings.json 的人多半直接写成对象，也认（json）：不认的话 App 一启动就因为设置读不出来退出
    json: true,
    default: "",
    choices: null,
    parse: (value) => formatCustomParams(parseCustomParams(value)),
  },
  modelSource: {
    // 本地模型没下载过时先从哪下，哪种模式里都能改（切到 local 之前先选好）。选的那个下不动会换另一个，只影响快慢
    env: "SPEAKMORE_MODEL_SOURCE",
    default: DEFAULT_SOURCE,
    choices: SOURCE_IDS,
    parse(value) {
      const id = value.trim().toLowerCase();
      if (!SOURCE_IDS.includes(id)) throw oneOf(SOURCE_IDS);
      return id;
    },
    label: (value) => msg(`modelSources.${value}`),
  },
  acceleration: {
    // 显卡驱动有问题、或者想把显卡让给游戏时选 cpu。换了要重新装一次模型，App 里当场换
    env: "SPEAKMORE_ACCELERATION",
    default: "auto",
    choices: ACCELERATIONS,
    parse(value) {
      const id = value.trim().toLowerCase();
      if (!ACCELERATIONS.includes(id)) throw oneOf(ACCELERATIONS);
      return id;
    },
    label: (value) => msg(`accelerations.${value}`),
  },
  localModelMemory: {
    // 沿用上游按需装载测试的五分钟档，待 #39 宿主机测量后定值。
    env: "SPEAKMORE_LOCAL_MODEL_MEMORY",
    default: "5m",
    choices: LOCAL_MODEL_MEMORY,
    parse(value) {
      const id = value.trim().toLowerCase();
      if (!LOCAL_MODEL_MEMORY.includes(id)) throw oneOf(LOCAL_MODEL_MEMORY);
      return id;
    },
    label: (value) => msg(`localModelMemories.${value}`),
  },
  theme: {
    env: "SPEAKMORE_THEME",
    default: DEFAULT_THEME,
    choices: THEME_IDS,
    parse(value) {
      // 写 id 或写名字都认（cinnabar、朱砂、Cinnabar），存下来的统一是 id
      const theme = findTheme(value.trim());
      if (theme === null) throw oneOf(THEME_IDS);
      return theme.id;
    },
    label: (value) => msg(`themes.${value}.name`),
  },
  language: {
    env: "SPEAKMORE_LANGUAGE",
    // 跟随系统，认不出系统的语言时用英文（src/i18n）
    default: SYSTEM_LOCALE,
    choices: LANGUAGES,
    parse(value) {
      const wanted = value.trim();
      if (wanted.toLowerCase() === SYSTEM_LOCALE) return SYSTEM_LOCALE;
      const locale = findLocale(wanted);
      if (locale === null) throw oneOf(LANGUAGES);
      return locale.id;
    },
    // 语言的名字用它自己的语言写（English、简体中文），不翻
    label: (value) => (value === SYSTEM_LOCALE ? msg("language.system") : findLocale(value).name),
  },
  outputScript: {
    // 听写成品的中文字形。本机模型只会写简体，要繁体的人在这里选；悬浮条每次开口现读，下一次听写就按新的（server/tasks/dictate）
    env: "SPEAKMORE_OUTPUT_SCRIPT",
    default: "simplified",
    choices: OUTPUT_SCRIPTS,
    parse(value) {
      const id = value.trim().toLowerCase();
      if (!OUTPUT_SCRIPTS.includes(id)) throw oneOf(OUTPUT_SCRIPTS);
      return id;
    },
    label: (value) => msg(`outputScripts.${value}`),
  },
};

export function settingName(name) {
  if (Object.hasOwn(SETTINGS, name)) return name;
  throw new LocalizedError(
    msg("settings.unknown", { name: JSON.stringify(name), names: Object.keys(SETTINGS).join(" / ") }),
  );
}

/** @param {string | object} where 哪里写的：设置的名字，或者一句话（msg） */
function parseValue(name, value, where) {
  try {
    const text = SETTINGS[name].json && value !== null && typeof value === "object" ? JSON.stringify(value) : value;
    if (typeof text !== "string") throw new LocalizedError(msg("settings.notText"));
    return SETTINGS[name].parse(text);
  } catch (error) {
    throw new LocalizedError(
      msg("settings.invalid", { where, value: JSON.stringify(value), reason: problemOf(error) }),
      {
        cause: error,
      },
    );
  }
}

function readFile(file) {
  if (!existsSync(file)) return {};
  let stored;
  try {
    // 开头的 BOM 去掉再读：Windows PowerShell 5.1 的 Set-Content -Encoding utf8、老版记事本存出来的都带，JSON.parse 不认
    stored = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new LocalizedError(msg("settings.unreadable", { file, reason: error.message }), { cause: error });
  }
  if (stored === null || typeof stored !== "object" || Array.isArray(stored)) {
    throw new LocalizedError(msg("settings.notObject", { file }));
  }
  // 旧版只有一个自建地址。下次写入时落成两项，已分开配置的值优先。
  if (Object.hasOwn(stored, "customUrl")) {
    stored.customTranscriberUrl ??= stored.customUrl;
    stored.customPolishUrl ??= stored.customUrl;
    delete stored.customUrl;
  }
  return stored;
}

function writeFile(file, stored) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(stored, null, 2)}\n`);
}

/** 这一项现在被哪个环境变量盖着（新名字优先于改名前的）；没有就是 null */
export function overridingEnv(name, env) {
  const setting = SETTINGS[settingName(name)];
  for (const variable of [setting.env, setting.legacyEnv]) {
    if (variable && env[variable] !== undefined) return variable;
  }
  return null;
}

/**
 * 现在生效的设置，以及每一项是从哪来的。
 * @returns {Record<keyof typeof SETTINGS, { value: string, source: "env" | "file" | "default", env?: string }>}
 *   来自改名前的环境变量时，env 写着是哪一个
 */
export function resolveSettings({ file, env }) {
  return resolveFrom(readFile(file), { file, env });
}

/** 按读出来的设置文件内容（stored）算，file 只用在报错里 */
function resolveFrom(stored, { file, env }) {
  const resolved = {};
  for (const [name, setting] of Object.entries(SETTINGS)) {
    const variable = overridingEnv(name, env);
    if (variable !== null) {
      const value = parseValue(name, env[variable], msg("settings.whereEnv", { variable }));
      resolved[name] = variable === setting.env ? { value, source: "env" } : { value, source: "env", env: variable };
    } else if (stored[name] !== undefined) {
      resolved[name] = {
        value: parseValue(name, stored[name], msg("settings.whereFile", { file, name })),
        source: "file",
      };
    } else {
      resolved[name] = { value: setting.default, source: "default" };
    }
  }
  return resolved;
}

/** 写入前的检查（check）。不合的照 parse 的规矩报错，说是哪一项、写的什么 */
function checkValue(name, value, settings) {
  const { check } = SETTINGS[name];
  if (!check) return [];
  try {
    return check(value, settings);
  } catch (error) {
    throw new LocalizedError(
      msg("settings.invalid", { where: name, value: JSON.stringify(value), reason: problemOf(error) }),
      {
        cause: error,
      },
    );
  }
}

/**
 * 校验并保存一项设置。和别的项合不合（check）按文件里存的比，不看环境变量：
 * 环境变量只管这一次运行
 * @returns {{ value: string, warnings: object[] }} 规整后的值，和能存但要提醒的话
 */
export function saveSetting(file, name, value) {
  const current = settingName(name);
  const parsed = parseValue(current, value, current);
  // 和别的项比的那份设置是换上新值以后的：文件里这一项原来写坏了，正是要用这一下改回来
  const next = { ...readFile(file), [current]: SETTINGS[current].store?.(parsed) ?? parsed };
  const warnings = SETTINGS[current].check ? checkValue(current, parsed, resolveFrom(next, { file, env: {} })) : [];
  writeFile(file, next);
  return { value: parsed, warnings };
}

/** 取消一项设置，让它回到默认值。 */
export function unsetSetting(file, name) {
  const current = settingName(name);
  const { [current]: _removed, ...rest } = readFile(file);
  writeFile(file, rest);
}

/**
 * 按要改的几项拼出改后的设置，不写文件：先看改了之后走哪条路线、验证过了再存的时候用。
 * 写错了照 saveSetting 的规矩报错
 * @param {ReturnType<typeof resolveSettings>} settings
 * @param {Record<string, string>} changes
 */
export function patchSettings(settings, changes) {
  const patched = { ...settings };
  for (const [name, value] of Object.entries(changes)) {
    const current = settingName(name);
    const parsed = parseValue(current, value, current);
    checkValue(current, parsed, patched);
    patched[current] = { value: parsed, source: "file" };
  }
  return patched;
}

// 一次写入整组已校验的模型设置，保留文件中的其他项。
export function saveModelSettings(file, settings) {
  const stored = readFile(file);
  for (const name of ["transcriber", "polish", "bailianRegion", "customTranscriberUrl", "customPolishUrl"]) {
    if (settings[name].source === "file") stored[name] = settings[name].value;
  }
  writeFile(file, stored);
}

export function routeOf(settings) {
  return {
    mode: "local",
    bailianRegion: settings.bailianRegion.value,
    transcriber: settings.transcriber.value,
    polish: parseChatChoice(settings.polish.value),
    customTranscriberUrl: settings.customTranscriberUrl.value || null,
    customPolishUrl: settings.customPolishUrl.value || null,
    customParams: settings.customParams.value ? parseCustomParams(settings.customParams.value) : null,
  };
}

// 登录启动项的实际状态以系统为准，记录显式选择以免下次启动重复引导和启用。
export function saveAutostart(file, enabled) {
  writeFile(file, { ...readFile(file), autostart: enabled });
}

export function welcomeStep(file) {
  const stored = readFile(file);
  if (["hotkeys", "permissions"].includes(stored.welcomeStep)) return stored.welcomeStep;
  return Object.keys(stored).length ? "done" : "key";
}

export function saveWelcomeStep(file, step) {
  writeFile(file, { ...readFile(file), welcomeStep: step });
}

export function readFollowMode(file) {
  return readFile(file).followMode;
}

export function saveFollowMode(file, followMode) {
  writeFile(file, { ...readFile(file), followMode });
}

export function readVocabularySort(file) {
  return readFile(file).vocabularySort === "hits" ? "hits" : "added";
}

export function saveVocabularySort(file, sort) {
  if (sort !== "added" && sort !== "hits") throw new LocalizedError(msg("vocabulary.invalidSort"));
  writeFile(file, { ...readFile(file), vocabularySort: sort });
}

export function readLockTargetWindow(file) {
  return readFile(file).lockTargetWindow !== false;
}

export function saveLockTargetWindow(file, enabled) {
  writeFile(file, { ...readFile(file), lockTargetWindow: enabled });
}
