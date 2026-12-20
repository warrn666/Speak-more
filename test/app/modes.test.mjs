import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { createModeSwitch } from "../../src/app/modes.mjs";
import { createTranslator, msg } from "../../src/i18n/index.mjs";
import { resolveSettings, routeOf, saveSetting } from "../../src/storage/settings.mjs";

const zh = createTranslator("zh-CN");

let dir;
let file;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "speakmore-modes-"));
  file = join(dir, "settings.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const saved = (name) => resolveSettings({ file, env: {} })[name].value;

/**
 * 假的服务和 key 管理：keys.switchRoute 当场换上那条路线（和真的一样不验证）；verdict 只用来模拟换不了的时候
 * （连着单独启动的服务端）。calls 记下内核对它们做了什么
 */
function setup({
  verdict = () => ({ ok: true }),
  env = {},
  installed = ["qwen3-asr-0.6b-q8", "sensevoice-small-q8"],
  transcribe = async () => ({ text: "今天下午三点开会。", transcribeMs: 300, loadMs: null, backend: "metal" }),
  speech = async (locale) => ({ samples: new Float32Array(16), said: `念的是 ${locale}` }),
} = {}) {
  saveSetting(file, "transcriber", "qwen3-asr-0.6b-q8");
  const calls = [];
  const models = {
    installed: new Set(installed),
    isInstalled: (id) => models.installed.has(id),
    remove(id) {
      calls.push({ remove: id });
      models.installed.delete(id);
      return { ok: true };
    },
  };
  const service = {
    route: routeOf(resolveSettings({ file, env })),
    switchTranscriber(model) {
      calls.push({ switchTranscriber: model });
      service.route = { ...service.route, transcriber: model };
    },
  };
  service.checkTranscriber = async (model, samples) => {
    calls.push({ checkTranscriber: model, samples: samples.length });
    return transcribe(model, samples);
  };
  const keys = {
    switchRoute(route) {
      calls.push({ switchRoute: route });
      const result = verdict(route);
      if (!result.ok) return result;
      service.route = route;
      return { ok: true, settled: keys.settled };
    },
    /** 找 key、验 key 的结论什么时候有：默认马上有 */
    settled: Promise.resolve(),
    async check(route) {
      calls.push({ check: route });
      return { ok: true, source: "stored", ms: 5 };
    },
  };
  const log = { info() {}, warn() {} };
  const modes = createModeSwitch({ service, keys, models, settingsFile: file, env, log, speech });
  return { modes, service, calls, models, keys };
}

// ---------- 模式这一层 ----------

test("local 第一跳换本地模型：不验证 key，只让服务换模型（后台装载）", async () => {
  const { modes, calls } = setup();
  assert.deepEqual(await modes.setTranscriber("sensevoice-small-q8"), { ok: true });
  assert.deepEqual(calls, [{ switchTranscriber: "sensevoice-small-q8" }]);
  assert.equal(saved("transcriber"), "sensevoice-small-q8");
});

test("local 第二跳换润色：当场换上；自定义服务连地址一起换、一起存", async () => {
  const { modes, service } = setup();
  const result = await modes.setPolish("custom/qwen3:8b", {
    customPolishUrl: "http://127.0.0.1:11434/v1/chat/completions",
  });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(service.route.polish, { vendor: "custom", model: "qwen3:8b" });
  assert.equal(service.route.customPolishUrl, "http://127.0.0.1:11434/v1");
  assert.equal(saved("polish"), "custom/qwen3:8b");
  assert.equal(saved("customPolishUrl"), "http://127.0.0.1:11434/v1");
});

test("local 第二跳换成自定义服务：额外参数和地址一起换、一起存；写错了不换不存，说哪里不对", async () => {
  const { modes, service } = setup();
  const result = await modes.setPolish("custom/gpt-5-mini", {
    customPolishUrl: "https://router.example/v1",
    customParams: '{ "max_completion_tokens": 1024 }',
  });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(service.route.customParams, { max_completion_tokens: 1024 });
  assert.equal(saved("customParams"), '{"max_completion_tokens":1024}');

  const wrong = await modes.setPolish("custom/gpt-5-mini", { customParams: '{"stream": true}' });
  assert.equal(wrong.ok, false);
  assert.match(zh.text(wrong.problem), /stream/);
  assert.deepEqual(service.route.customParams, { max_completion_tokens: 1024 });
  assert.equal(saved("customParams"), '{"max_completion_tokens":1024}');
});

test("local 第二跳换不了（连着单独启动的服务端）：润色和地址都不存", async () => {
  const { modes } = setup({ verdict: () => ({ ok: false, problem: msg("key.externalModel") }) });
  const result = await modes.setPolish("custom/m", { customPolishUrl: "http://x.example/v1" });
  assert.equal(result.ok, false);
  assert.equal(saved("polish"), "bailian/deepseek-v4.1-flash");
  assert.equal(saved("customPolishUrl"), "");
});

test("local 的两跳只认各自的东西：第一跳不收未知模型，第二跳不收只做转写的模型提供方", async () => {
  const { modes } = setup();
  assert.match(zh.text((await modes.setTranscriber("gemini")).problem), /qwen3-asr-0\.6b-q8/);
  assert.match(zh.text((await modes.setPolish("groq/whisper-large-v3-turbo")).problem), /deepseek/);
});

test("在 local 里换成没下载的本机模型：照样换、存进设置，只让服务换模型", async () => {
  const { modes, calls } = setup({ installed: ["qwen3-asr-0.6b-q8"] });
  assert.deepEqual(await modes.setTranscriber("sensevoice-small-q8"), { ok: true });
  assert.deepEqual(calls, [{ switchTranscriber: "sensevoice-small-q8" }]);
  assert.equal(saved("transcriber"), "sensevoice-small-q8");
});

test("删本机模型：正在用的不让删，说先换一个；没在用的照删", async () => {
  const { modes, calls } = setup();
  const refused = await modes.removeModel("qwen3-asr-0.6b-q8");
  assert.equal(refused.ok, false);
  assert.match(zh.text(refused.problem), /Qwen3-ASR 0\.6B \(Q8_0\) 正在用，删不了/);
  assert.deepEqual(await modes.removeModel("sensevoice-small-q8"), { ok: true });
  assert.deepEqual(calls, [{ remove: "sensevoice-small-q8" }]);
});

// ---------- 存设置 ----------

test("给某一家存 key 前拿哪条路线验证：润色的走 local；要换成的模型可以一起给", () => {
  const { modes } = setup();
  assert.deepEqual(modes.routeForVendor("deepseek").polish, { vendor: "deepseek", model: "deepseek-flash" });
  const custom = modes.routeForVendor("custom", { polish: "custom/m", customPolishUrl: "http://x.example/v1" });
  assert.deepEqual([custom.mode, custom.polish.model, custom.customPolishUrl], ["local", "m", "http://x.example/v1"]);
  // 自定义服务没有默认模型
  assert.throws(
    () => modes.routeForVendor("custom"),
    (error) => /custom\/模型名/.test(zh.text(error.problem)),
  );
});

test("检查：按那一层拼出路线交给 key 管理去试，不换掉正在用的", async () => {
  const { modes, calls } = setup();
  assert.equal((await modes.check({ polish: "deepseek/deepseek-v4-pro" })).ok, true);
  assert.deepEqual(calls[0].check.polish, { vendor: "deepseek", model: "deepseek-v4-pro" });
  const wrong = await modes.check({ polish: "nobody/x" });
  assert.deepEqual([wrong.ok, wrong.cause], [false, "other"]);
});

// ---------- 检查本机模型 ----------

test("检查本机模型：按界面语言念一句交给它转，说念的是什么、转出了什么；哪种模式里都能查", async () => {
  const { modes, calls } = setup();
  const result = await modes.checkTranscriber("sensevoice-small-q8", { locale: "en" });
  assert.deepEqual(result, {
    ok: true,
    said: "念的是 en",
    text: "今天下午三点开会。",
    transcribeMs: 300,
    loadMs: null,
    backend: "metal",
  });
  assert.deepEqual(calls, [{ checkTranscriber: "sensevoice-small-q8", samples: 16 }]);
});

test("检查本机模型：不认识的、没下载的不去转，说先下载", async () => {
  const { modes, calls } = setup({ installed: ["qwen3-asr-0.6b-q8"] });
  assert.match(zh.text((await modes.checkTranscriber("nope", { locale: "zh-CN" })).problem), /没有 nope/);
  const missing = await modes.checkTranscriber("sensevoice-small-q8", { locale: "zh-CN" });
  assert.equal(missing.ok, false);
  assert.match(zh.text(missing.problem), /SenseVoice Small \(Q8_0\) 还没下载/);
  assert.deepEqual(calls, []);
});

test("检查本机模型：念不出来、转写出错、一个字都没转出来，各说各的", async () => {
  const noVoice = setup({
    speech: async () => {
      throw new Error("say: command not found");
    },
  });
  const spoken = await noVoice.modes.checkTranscriber("qwen3-asr-0.6b-q8", { locale: "zh-CN" });
  assert.equal(spoken.ok, false);
  assert.match(zh.text(spoken.problem), /念不出.*say: command not found/);

  const broken = setup({
    transcribe: async () => {
      throw new Error("转写进程退出了");
    },
  });
  const failed = await broken.modes.checkTranscriber("qwen3-asr-0.6b-q8", { locale: "zh-CN" });
  assert.match(zh.text(failed.problem), /Qwen3-ASR 0\.6B \(Q8_0\) 转文字出错：转写进程退出了/);

  const silent = setup({ transcribe: async () => ({ text: "  ", transcribeMs: 1, loadMs: 9, backend: "cpu" }) });
  const empty = await silent.modes.checkTranscriber("qwen3-asr-0.6b-q8", { locale: "zh-CN" });
  assert.match(zh.text(empty.problem), /一个字都没转出来/);
});
