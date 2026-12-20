// 几个画面的测试共用的：固定的时区和"现在"、一个就绪的状态、默认设置。
// 画面按中文画（原来的断言都是中文的）；要看英文的另给 english。

import { createTranslator, msg } from "../../../src/i18n/index.mjs";

export const zh = createTranslator("zh-CN");
export const en = createTranslator("en");

// 旧后台上报的组合用各平台同名的功能键。实际默认键由各小帮手的冒烟测试检查。
export const hotkey = '["F13"]';
export const hotkeyZh = "F13 键";
export const keycapsZh = (...codes) => codes.map((code) => zh.text(msg(`keys.${code}.keycap`))).join("、");
export const namesZh = (...codes) => codes.map((code) => zh.text(msg(`keys.${code}.name`))).join("、");

export const timeZone = "Asia/Shanghai";
// 上海时间 2026-10-13 15:00
export const now = new Date("2026-10-13T07:00:00.000Z");
export const plain = { color: false, timeZone, now, t: zh, platform: "darwin" };
export const english = { ...plain, t: en };

export const ready = {
  pid: 4321,
  version: "0.1.0",
  starting: false,
  "hotkey.dictate": hotkey,
  "hotkey.cancel": '["Escape"]',
  provider: "deepseek",
  transcriber: "qwen3-asr-0.6b-q8",
  polish: "deepseek/deepseek-flash",
  packaged: false,
  helper: "running",
  capabilities: {
    hotkeys: { available: true, level: "global" },
    paste: { available: true, level: "direct" },
    selection: { available: true, level: "primary" },
    recording: { available: true, level: "pcm" },
    bar: { available: true, level: "overlay" },
    tray: { available: true, level: "menu" },
    secrets: { available: true, level: "keychain" },
    notifications: { available: true, level: "system" },
  },
  key: { state: "ready", source: "stored", problem: null, verified: true },
  permissions: { microphone: "granted", listen: true, trusted: true },
  summary: { ready: true, missing: [], blocker: null, degraded: null },
};
export const settings = {
  "hotkey.dictate": { value: hotkey, source: "default" },
  "hotkey.cancel": { value: '["Escape"]', source: "default" },
  "hotkey.correct": { value: "[]", source: "default" },
  "hotkey.switchScene": { value: "[]", source: "default" },
  bailianRegion: { value: "beijing", source: "default" },
  transcriber: { value: "qwen3-asr-0.6b-q8", source: "default" },
  polish: { value: "deepseek/deepseek-flash", source: "default" },
  customTranscriberUrl: { value: "", source: "default" },
  customPolishUrl: { value: "", source: "default" },
  customParams: { value: "", source: "default" },
  modelSource: { value: "cn", source: "default" },
  acceleration: { value: "auto", source: "default" },
  localModelMemory: { value: "resident", source: "default" },
  outputScript: { value: "simplified", source: "default" },
  theme: { value: "ink", source: "default" },
  language: { value: "system", source: "default" },
};
export const noStats = { today: null, total: null };
