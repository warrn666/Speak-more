import assert from "node:assert/strict";
import { test } from "node:test";
import { renderStatus } from "../../../src/cli/render/status.mjs";
import { createTranslator } from "../../../src/i18n/index.mjs";
import { hotkey, hotkeyZh, namesZh, noStats, plain, ready, settings } from "./fixtures.mjs";

test("没有在运行时只说一句怎么启动", () => {
  const text = renderStatus({ status: null, version: "0.1.1", settings, stats: noStats }, plain);
  assert.match(text, /SpeakMore 0\.1\.1 · 没有运行/);
  assert.match(text, /speakmore/);
  assert.doesNotMatch(text, /权限/);
});

test("一切就绪时说怎么用，并列出 key、热键、模型和小帮手的八项能力", () => {
  const text = renderStatus({ status: ready, version: "0.1.1", settings, stats: noStats }, plain);
  assert.match(text, /SpeakMore 0\.1\.1 · 运行中/);
  assert.match(text, new RegExp(`按一下${hotkeyZh}开始说话`));
  assert.match(text, /key\s+已保存，验证通过/);
  assert.match(text, /全局热键\s+✓ global/);
  assert.match(text, /贴字\s+✓ direct/);
  assert.match(text, /取选区\s+✓ primary/);
  assert.match(text, /录音\s+✓ pcm/);
  assert.match(text, /悬浮条\s+✓ overlay/);
  assert.match(text, /托盘\s+✓ menu/);
  assert.match(text, /密钥存储\s+✓ keychain/);
  assert.match(text, /系统通知\s+✓ system/);
  assert.match(text, new RegExp(`热键\\s+${hotkeyZh}`));
});

test("status 的录音诊断按平台给出麦克风排查步骤，保留小帮手的原因码", () => {
  for (const [platform, locale, reason, hint] of [
    ["linux", "zh-CN", "no_pipewire", "检查麦克风和 PipeWire"],
    ["darwin", "en", "permission_denied", "System Settings → Privacy & Security → Microphone"],
    ["win32", "zh-TW", "no_microphone", "設定 → 隱私權和安全性 → 麥克風"],
  ]) {
    const recording = { available: false, level: "none", reason };
    const status = {
      ...ready,
      capabilities: { ...ready.capabilities, recording },
      summary: { ready: false, missing: ["recording"] },
    };
    const text = renderStatus(
      { status, settings, stats: noStats },
      { color: false, t: createTranslator(locale, platform), platform },
    );
    assert.ok(text.includes(reason));
    assert.ok(text.includes(hint), platform);
  }
});

test("听写热键按平台和语言显示单键与组合，KDE 保留系统给的键名", () => {
  const { "hotkey.dictate": _, ...base } = ready;
  for (const [platform, locale, expected] of [
    ["win32", "zh-CN", "右 Alt 键、左 Win+空格"],
    ["win32", "zh-TW", "右 Alt 鍵、左 Win+空格"],
    ["win32", "en", "Right Alt or Left Win+Space"],
    ["darwin", "zh-CN", "右 Option 键、左 Command+空格"],
    ["darwin", "zh-TW", "右 Option 鍵、左 Command+空格"],
    ["darwin", "en", "Right Option or Left Command+Space"],
    ["linux", "zh-CN", "Meta+H"],
    ["linux", "zh-TW", "Meta+H"],
    ["linux", "en", "Meta+H"],
  ]) {
    const binding =
      platform === "linux"
        ? { hotkeyLabel: "Meta+H" }
        : { hotkeysInEffect: { dictate: '["AltRight","MetaLeft+Space"]' } };
    const text = renderStatus(
      { status: { ...base, ...binding }, settings, stats: noStats },
      { color: false, t: createTranslator(locale, platform) },
    );
    assert.equal(text.split(expected).length - 1, 2, `${platform} ${locale} 的提示和热键栏应显示 ${expected}\n${text}`);
  }
});

test("后台是 0.13 以前的版本（只报旧 id）：照样叫得出名字；更新的版本报了认不出的，用它自己的说法", () => {
  const { "hotkey.dictate": _dictate, "hotkey.cancel": _cancel, ...old } = ready;
  const before = renderStatus(
    { status: { ...old, hotkey: "right_command" }, version: "0.1.1", settings, stats: noStats },
    plain,
  );
  assert.match(before, new RegExp(`热键\\s+${namesZh("MetaRight")}`));
  const newer = renderStatus(
    {
      status: { ...old, "hotkey.dictate": "MouseX", hotkey: null, hotkeyLabel: "鼠标侧键" },
      version: "0.1.1",
      settings,
      stats: noStats,
    },
    plain,
  );
  assert.match(newer, /热键\s+鼠标侧键/);
});

test("绑了几个组合：任一个都行，并列着说", () => {
  const status = { ...ready, "hotkey.dictate": '["Fn","MetaRight"]' };
  const text = renderStatus({ status, version: "0.1.1", settings, stats: noStats }, plain);
  assert.match(text, new RegExp(`按一下${namesZh("Fn", "MetaRight").replace(/[()（）]/g, ".")}开始说话`));
});

test("设置里写的装不上、退回了默认键：说的是实际装上的那个（hotkeysInEffect），不是设置里写的", () => {
  const status = { ...ready, "hotkey.dictate": '["Fn"]', hotkeysInEffect: { dictate: hotkey } };
  const text = renderStatus({ status, version: "0.1.1", settings, stats: noStats }, plain);
  assert.match(text, new RegExp(`按一下${hotkeyZh}开始说话`));
  assert.match(text, new RegExp(`热键\\s+${hotkeyZh}`));
  assert.doesNotMatch(text, /地球仪/);
});

test("能用、但有个热键组合装不上：照样说怎么用，再说还差什么", () => {
  const status = {
    ...ready,
    summary: { ...ready.summary, missing: ["「语音输入」的 fn 用不了：这个系统上没有地球仪（fn）键"] },
  };
  const text = renderStatus({ status, version: "0.1.1", settings, stats: noStats }, plain);
  assert.match(text, /运行中/);
  assert.match(text, /开始说话/);
  assert.match(text, /「语音输入」的 fn 用不了/);
});

test("能力降级时列出实际等级和不可用原因", () => {
  const status = {
    ...ready,
    capabilities: {
      ...ready.capabilities,
      paste: { available: true, level: "clipboard" },
      secrets: { available: false, level: "none", reason: "locked" },
    },
    permissions: { microphone: "granted", listen: true, trusted: false },
    key: { state: "missing", source: null, problem: null },
    summary: { ready: false, missing: ["DeepSeek API key"], blocker: "还没有填 DeepSeek API key", degraded: null },
  };
  const text = renderStatus({ status, version: "0.1.1", settings, stats: noStats }, plain);
  assert.match(text, /运行中，还差 1 样/);
  assert.match(text, /key\s+还没有填：运行 speakmore key/);
  assert.match(text, /贴字\s+✓ clipboard/);
  assert.match(text, /密钥存储\s+✗ .*locked/);
  assert.doesNotMatch(text, /输入监控|辅助功能|终端|Terminal|iTerm/);
});

test("key 的各种状态各有一句话", () => {
  const withKey = (key) =>
    renderStatus({ status: { ...ready, key }, version: "0.1.1", settings, stats: noStats }, plain);
  assert.match(withKey({ state: "ready", source: "env", problem: null, verified: true }), /环境变量 DEEPSEEK_API_KEY/);
  assert.match(withKey({ state: "checking", source: "stored", problem: null }), /正在验证/);
  assert.match(withKey({ state: "unreadable", source: "stored", problem: "读不出来了" }), /读不出来了/);
  // 启动时没连上网：先用着，如实说还没验证
  assert.match(withKey({ state: "ready", source: "stored", problem: null, verified: false }), /已保存.*还没验证/);
});

test("key 不能用时，按原因说该怎么办：换 key、改环境变量、还是去看模型设置", () => {
  const rejected = (key) =>
    renderStatus(
      { status: { ...ready, key: { state: "rejected", ...key } }, version: "0.1.1", settings, stats: noStats },
      plain,
    );
  const revoked = rejected({ source: "stored", cause: "key", problem: "这把 key 无效" });
  assert.match(revoked, /不能用：这把 key 无效。运行 speakmore key 换一把/);

  // 环境变量里的那把不对：存一把新的没用，下次启动用的还是环境变量
  const badEnv = rejected({ source: "env", cause: "key", problem: "这把 key 无效" });
  assert.match(badEnv, /环境变量 DEEPSEEK_API_KEY 里的 key 不能用：这把 key 无效/);
  assert.doesNotMatch(badEnv, /换一把/);

  // DeepSeek 拒绝了请求：多半是模型名或档位，不该让人去换 key
  const wrongModel = rejected({
    source: "stored",
    cause: "other",
    problem: "DeepSeek 拒绝了请求：models/x is not found",
  });
  assert.match(wrongModel, /验证没通过：DeepSeek 拒绝了请求：models\/x is not found/);
  assert.match(wrongModel, /speakmore config/);
  assert.doesNotMatch(wrongModel, /换一把/);
});

test("模型和热键写的是后台应用正在用的；设置改过还没生效时提醒重启", () => {
  // 后台应用是带着别的设置启动的（比如启动它的那条命令上有环境变量），和现在的设置不一样
  const status = { ...ready, polish: "deepseek/deepseek-v4-pro" };
  const stale = renderStatus({ status, version: "0.1.1", settings, stats: noStats }, plain);
  assert.match(stale, /polish.*speakmore restart/);

  const same = renderStatus({ status: ready, version: "0.1.1", settings, stats: noStats }, plain);
  assert.doesNotMatch(same, /speakmore restart/);
  const external = {
    ...ready,
    provider: null,
    transcriber: null,
    polish: null,
    key: { state: "ready", source: "external", problem: null },
  };
  assert.match(
    renderStatus({ status: external, version: "0.1.1", settings, stats: noStats }, plain),
    /模型\s+由单独启动的服务端决定/,
  );
});
test("按键监听的小程序停了：明说热键不会生效，以及怎么办", () => {
  const status = {
    ...ready,
    helper: "stopped",
    permissions: { microphone: "granted", listen: null, trusted: null },
    summary: { ready: false, missing: ["按键监听"], blocker: null, degraded: null },
  };
  const text = renderStatus({ status, version: "0.1.1", settings, stats: noStats }, plain);
  assert.match(text, /还差 1 样/);
  assert.match(text, /热键不会生效/);
  assert.match(text, /speakmore restart/);
});

test("还在启动时如实说，不提前报就绪", () => {
  const status = { ...ready, starting: true, summary: { ...ready.summary, ready: false } };
  const text = renderStatus({ status, version: "0.1.1", settings, stats: noStats }, plain);
  assert.match(text, /正在启动/);
  assert.doesNotMatch(text, /开始说话/);
});

test("最近听写中今天的次数、字数与时长", () => {
  const stats = {
    today: { dictations: 3, characters: 420, seconds: 95, failed: 0 },
  };
  const text = renderStatus({ status: ready, version: "0.1.1", settings, stats }, plain);
  assert.match(text, /今天（最近 20 条）\s+3 次 · 420 字 · 1 分 35 秒/);
  assert.doesNotMatch(text, /累计/);
});

test("一次都没说过时不列统计", () => {
  const stats = {
    today: { dictations: 0, characters: 0, seconds: 0, failed: 0 },
  };
  const text = renderStatus({ status: ready, version: "0.1.1", settings, stats }, plain);
  assert.doesNotMatch(text, /累计/);
});

test("面板：后台应用报了主题就写上，叫得出名字的写名字；旧版本不报就不写", () => {
  const withTheme = (theme) =>
    renderStatus({ status: { ...ready, theme }, version: "0.1.1", settings, stats: noStats }, plain);
  assert.match(withTheme("indigo"), /主题\s+靛青（indigo）/);
  assert.match(withTheme("neon"), /主题\s+neon\n/);
  assert.doesNotMatch(renderStatus({ status: ready, version: "0.1.1", settings, stats: noStats }, plain), /主题/);
  // 设置里写的和正在用的不一样（手改了文件，或者启动它的环境里带着环境变量）
  const pending = renderStatus(
    {
      status: { ...ready, theme: "ink" },
      version: "0.1.1",
      settings: { ...settings, theme: { value: "indigo", source: "file" } },
      stats: noStats,
    },
    plain,
  );
  assert.match(pending, /设置里的 theme 和正在用的不一样/);
});

test("开了颜色时对勾和叉带颜色，关了就是纯文字", () => {
  const view = { status: ready, version: "0.1.1", settings, stats: noStats };
  assert.ok(renderStatus(view, { ...plain, color: true }).includes("\x1b[32m✓\x1b[0m"));
  assert.ok(!renderStatus(view, plain).includes("\x1b["));
});

test("两跳各用什么（key 说的是润色那家），本地模型下到哪了", () => {
  const status = {
    ...ready,
    provider: "deepseek",
    mode: "local",
    transcriber: "qwen3-asr-0.6b-q8",
    polish: "deepseek/deepseek-flash",
    key: { state: "ready", source: "env", problem: null, verified: true },
    localModel: { state: "downloading", model: "qwen3-asr-0.6b-q8", received: 425_000_000, total: 850_000_000 },
  };
  const localSettings = { ...settings, mode: { value: "local", source: "file" } };
  const text = renderStatus({ status, version: "0.1.1", settings: localSettings, stats: noStats }, plain);
  assert.match(text, /模型\s+qwen3-asr-0\.6b-q8 → DeepSeek 的 deepseek-flash/);
  assert.match(text, /本地模型\s+下载中 50%（425 \/ 850 MB）/);
  assert.match(text, /环境变量 DEEPSEEK_API_KEY/);
  assert.doesNotMatch(text, /speakmore restart/);

  const readyText = renderStatus(
    {
      status: { ...status, localModel: { state: "ready", model: "qwen3-asr-0.6b-q8", backend: "MTL0" } },
      version: "0.1.1",
      settings: localSettings,
      stats: noStats,
    },
    plain,
  );
  assert.match(readyText, /本地模型\s+就绪 · Metal/);

  // 0.7.1 起不自己下：还没下载的说怎么下；用户正在下它时说下到哪了
  const missing = (localModel) =>
    renderStatus(
      { status: { ...status, localModel }, version: "0.1.1", settings: localSettings, stats: noStats },
      plain,
    );
  assert.match(
    missing({ state: "missing", model: "qwen3-asr-0.6b-q8" }),
    /本地模型\s+还没下载：speakmore transcriber download qwen3-asr-0\.6b-q8/,
  );
  assert.match(
    missing({ state: "missing", model: "qwen3-asr-0.6b-q8", received: 425_000_000, total: 850_000_000 }),
    /本地模型\s+下载中 50%（425 \/ 850 MB）/,
  );
});
