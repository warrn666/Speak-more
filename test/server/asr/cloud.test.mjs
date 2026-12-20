import assert from "node:assert/strict";
import { test } from "node:test";
import { createTranslator } from "../../../src/i18n/index.mjs";
import { createClient } from "../../../src/server/asr/cloud/bailian.mjs";
import { createCloudTranscriber } from "../../../src/server/asr/cloud/transcriber.mjs";
import { CLOUD_TRANSCRIBERS, cloudModelOf, cloudTranscriberOf } from "../../../src/server/asr/cloud/vendors.mjs";
import { decodeWav, encodeWav } from "../../../src/server/audio/pcm.mjs";
import { fitTerms, VOCABULARY_KINDS } from "../../../src/vocabulary/support.mjs";

const zh = createTranslator("zh-CN");
const log = { info() {}, warn() {}, error() {} };

function fakeFetch(status, body) {
  const requests = [];
  const fetch = async (url, init) => {
    requests.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return new Response(JSON.stringify(body), { status });
  };
  return { fetch, requests };
}

test("设置里的第一跳：厂商/模型是云端的，只写厂商用默认模型；本机模型的 id 不算", () => {
  assert.deepEqual(cloudTranscriberOf("bailian/qwen-audio-3.1-asr-flash"), {
    vendor: "bailian",
    model: "qwen-audio-3.1-asr-flash",
  });
  assert.deepEqual(cloudTranscriberOf("Bailian"), { vendor: "bailian", model: "qwen3-asr-flash" });
  assert.equal(cloudTranscriberOf("qwen3-asr-0.6b-q8"), null);
  assert.equal(cloudTranscriberOf("nobody/x"), null);
});

test("清单：默认模型在清单里，一段有上限的写成正的秒数；百炼的每个模型说清走哪套接口", () => {
  for (const vendor of CLOUD_TRANSCRIBERS) {
    if (vendor.id === "custom-transcriber") {
      assert.equal(vendor.defaultModel, null);
      continue;
    }
    assert.ok(
      vendor.models.some(({ id }) => id === vendor.defaultModel),
      vendor.id,
    );
    for (const model of vendor.models) {
      if (model.maxSeconds !== undefined) assert.ok(model.maxSeconds > 0, model.id);
    }
  }
  const bailian = CLOUD_TRANSCRIBERS.find(({ id }) => id === "bailian");
  for (const model of bailian.models) assert.ok(["chat", "dashscope"].includes(model.wire), model.id);
});

test("qwen3-asr-flash 走兼容接口：原文在 message.content", async () => {
  const { fetch, requests } = fakeFetch(200, {
    choices: [{ finish_reason: "stop", message: { content: "我现在有几件事要做" } }],
    model: "qwen3-asr-flash",
    usage: { completion_tokens: 60, prompt_tokens: 585, prompt_tokens_details: { audio_tokens: 585 }, seconds: 23 },
  });
  const reply = await createClient({ apiKey: "k", model: "qwen3-asr-flash", fetch }).transcribe({
    wav: Buffer.from("RIFF"),
  });
  assert.equal(reply.text, "我现在有几件事要做");
  assert.equal(reply.usage.audioTokens, 585);
  assert.equal(requests[0].url, "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions");
  assert.match(requests[0].body.messages[0].content[0].input_audio.data, /^data:audio\/wav;base64,/);
});

test("qwen-audio 走百炼自己的接口：写明格式和采样率、关掉流式，原文在 output.text", async () => {
  const { fetch, requests } = fakeFetch(200, {
    output: { text: "整段原文", output: { text: "整段原文", sentence: { text: "整段原文" } } },
    usage: { duration: 55, input_tokens: 740, output_tokens: 94 },
  });
  const reply = await createClient({ apiKey: "k", model: "qwen-audio-3.1-asr-flash", fetch }).transcribe({
    wav: Buffer.from("RIFF"),
  });
  assert.equal(reply.text, "整段原文");
  const [{ url, headers, body }] = requests;
  assert.equal(url, "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation");
  assert.equal(headers["X-DashScope-SSE"], "disable");
  assert.deepEqual(body.parameters, { format: "wav", sample_rate: "16000" });
});

test("百炼回 400 说没认出字：当成原文是空的，检测照样通过，录音交出空文字（上面报“没有听到声音”）", async () => {
  for (const model of ["qwen-audio-3.1-asr-flash"]) {
    for (const body of [
      { code: "CLIENT_ERROR", message: "ASR_RESPONSE_HAVE_NO_WORDS" },
      { code: "ASR_RESPONSE_HAVE_NO_WORDS", message: "没有识别文字" },
    ]) {
      const { fetch } = fakeFetch(400, body);
      const transcriber = await createCloudTranscriber({
        choice: { vendor: "bailian", model },
        apiKey: "k",
        log,
        fetch,
      });
      await transcriber.warmUp();
      assert.deepEqual(await transcriber.transcribe(new Float32Array(16_000).fill(0.1)), { text: "" });
    }
  }
});

test("百炼的其他报错：密钥、权限、欠费、模型、限流、别的 400，检测和录音都照常往上抛", async () => {
  for (const [status, code, message] of [
    [401, "InvalidApiKey", "invalid key"],
    [403, "Forbidden", "forbidden"],
    [400, "Arrearage", "no quota"],
    [404, "ModelNotFound", "missing model"],
    [429, "Throttling", "rate limit"],
    [500, "InternalError", "server error"],
    [400, "CLIENT_ERROR", "other error"],
    [401, "ASR_RESPONSE_HAVE_NO_WORDS", "unauthorized"],
  ]) {
    const { fetch } = fakeFetch(status, { code, message });
    const client = createClient({ apiKey: "k", model: "qwen-audio-3.1-asr-flash", fetch });
    await assert.rejects(client.ping({}), { status, code });
    await assert.rejects(client.transcribe({ wav: encodeWav(new Float32Array(16_000).fill(0.1), 16_000) }), {
      status,
      code,
    });
  }
  const client = createClient({
    apiKey: "k",
    model: "qwen-audio-3.1-asr-flash",
    fetch: async () => {
      throw new Error("network unavailable");
    },
  });
  await assert.rejects(client.ping({}), /network unavailable/);
});

test("转写器：录音编成 wav 交出去、记一笔账；报错分好类往上交", async () => {
  const calls = [];
  const ok = fakeFetch(200, { output: { text: "  好的  " }, usage: { duration: 1 } });
  const transcriber = await createCloudTranscriber({
    choice: { vendor: "bailian", model: "qwen-audio-3.1-asr-flash" },
    apiKey: "k",
    log,
    onCall: (call) => calls.push(call),
    fetch: ok.fetch,
  });
  assert.deepEqual(await transcriber.transcribe(new Float32Array(16_000).fill(0.1), { audioId: "a1" }), {
    text: "好的",
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].provider, "bailian");
  assert.equal(calls[0].audioId, "a1");
  assert.equal(calls[0].purpose, "transcribe");

  const bad = fakeFetch(401, { error: { message: "Invalid API-key provided.", code: "invalid_api_key" } });
  const failing = await createCloudTranscriber({
    choice: { vendor: "bailian", model: "qwen3-asr-flash" },
    apiKey: "k",
    log,
    fetch: bad.fetch,
  });
  const error = await failing.warmUp().catch((caught) => caught);
  assert.equal(error.kind, "key");
  assert.match(zh.text(error.problem), /无效/);
});

async function transcribeBailian(model, samples) {
  const durations = [];
  const billed = [];
  const transcriber = await createCloudTranscriber({
    choice: { vendor: "bailian", model },
    apiKey: "k",
    log,
    onCall: ({ audioSeconds }) => billed.push(audioSeconds),
    async fetch(_url, init) {
      const body = JSON.parse(init.body);
      const { data } = (body.input ?? body).messages.at(-1).content[0].input_audio;
      const wav = decodeWav(Buffer.from(data.split(",")[1], "base64"));
      const index = durations.length;
      durations.push(wav.samples.length / wav.sampleRate);
      // 第一段最后返回，验证原文按录音顺序拼接。
      if (index === 0) await new Promise((resolve) => setImmediate(resolve));
      const text = "甲乙丙丁"[index];
      return Response.json(body.input ? { output: { text } } : { choices: [{ message: { content: text } }] });
    },
  });
  const { text } = await transcriber.transcribe(samples);
  return { durations, billed, text };
}

for (const model of ["qwen3-asr-flash", "qwen-audio-3.1-asr-flash"]) {
  test(`百炼 ${model}：180 秒整段转写，超过 180 秒按停顿切段、逐段记用量，原文按顺序拼接`, async () => {
    const rate = 16_000;
    const samples = new Float32Array(540 * rate).fill(0.1);
    const pauses = [120, 250, 400];
    for (const start of pauses) samples.fill(0, start * rate, (start + 1) * rate);

    const short = await transcribeBailian(model, samples.subarray(0, 180 * rate));
    assert.deepEqual(short.durations, [180]);
    const over = await transcribeBailian(model, samples.subarray(0, 180 * rate + 1));
    assert.equal(over.durations.length, 2);

    const { durations, billed, text } = await transcribeBailian(model, samples);
    assert.equal(durations.length, 4);
    let end = 0;
    for (const [i, seconds] of durations.entries()) {
      assert.ok(seconds > 0 && seconds <= 180, `第 ${i + 1} 段长 ${seconds} 秒`);
      end += seconds;
      if (i < pauses.length) assert.ok(end >= pauses[i] && end <= pauses[i] + 1, `切在 ${end} 秒`);
    }
    assert.equal(end, 540);
    assert.equal(text, "甲乙丙丁");
    assert.deepEqual(
      billed.toSorted((a, b) => a - b),
      durations.toSorted((a, b) => a - b),
    );
  });
}

test("百炼：回了 2xx 却找不到原文，说明接口和这里对不上，照实报错，不当成没听到声音", async () => {
  for (const [model, body] of [
    ["qwen3-asr-flash", { choices: [{ message: {} }], usage: {} }],
    ["qwen-audio-3.1-asr-flash", { output: { choices: [] }, usage: { duration: 1 } }],
  ]) {
    const { fetch } = fakeFetch(200, body);
    await assert.rejects(createClient({ apiKey: "k", model, fetch }).transcribe({ wav: Buffer.from("RIFF") }), /原文/);
  }
});

// ---------- 用户词典：每个型号收不收、怎么收写在清单里，放进请求的哪里由各家的适配器管 ----------

const bailianModel = (id) =>
  cloudModelOf(
    CLOUD_TRANSCRIBERS.find((vendor) => vendor.id === "bailian"),
    id,
  );

test("词典：清单里每个型号写明收法（不收的不写），2026-10-19 拿真 key 逐个试过", () => {
  const kinds = Object.fromEntries(
    CLOUD_TRANSCRIBERS.flatMap((vendor) =>
      vendor.models.map((model) => [`${vendor.id}/${model.id}`, model.vocabulary?.kind ?? null]),
    ),
  );
  assert.deepEqual(kinds, {
    "openai/gpt-transcribe": null,
    "groq/whisper-large-v3-turbo": null,
    "siliconflow/SenseVoiceSmall": null,
    "bailian/qwen3-asr-flash": "context",
    "bailian/qwen-audio-3.1-asr-flash": "hotwords",
  });
  for (const kind of Object.values(kinds)) assert.ok(kind === null || VOCABULARY_KINDS.includes(kind));
});

test("词典：百炼的热词照它的规矩挑（含中文的不超过 15 个字，纯英文不超过 7 个词）", () => {
  const { vocabulary } = bailianModel("qwen-audio-3.1-asr-flash");
  const kept = (term) => fitTerms([term], vocabulary).length === 1;
  assert.equal(kept("喜马拉雅式"), true);
  assert.equal(kept("一二三四五六七八九十一二三四五"), true);
  assert.equal(kept("一二三四五六七八九十一二三四五六"), false);
  assert.equal(kept("AE Sparky Brainstorm"), true);
  assert.equal(kept("one two three four five six seven eight"), false);
});

test("词典：qwen3-asr-flash 放在最前面的 system 消息里（content 写成数组，写成字符串回 400）；没有词就不加这条", async () => {
  const reply = { choices: [{ message: { content: "好" } }], usage: { seconds: 1 } };
  const { fetch, requests } = fakeFetch(200, reply);
  const client = createClient({ apiKey: "k", model: "qwen3-asr-flash", fetch });
  await client.transcribe({ wav: Buffer.from("RIFF"), vocabulary: ["Runzo", "埋点"] });
  const [system, audio] = requests[0].body.messages;
  assert.deepEqual(system, { role: "system", content: [{ type: "text", text: "Runzo，埋点" }] });
  assert.equal(audio.content[0].type, "input_audio");
  await client.transcribe({ wav: Buffer.from("RIFF"), vocabulary: [] });
  assert.equal(requests[1].body.messages.length, 1);
});

test("词典：qwen-audio 交热词（parameters.vocabulary，权重照文档建议的 4）", async () => {
  const reply = { output: { text: "好" }, usage: { duration: 1 } };
  const audio = fakeFetch(200, reply);
  await createClient({ apiKey: "k", model: "qwen-audio-3.1-asr-flash", fetch: audio.fetch }).transcribe({
    wav: Buffer.from("RIFF"),
    vocabulary: ["Runzo", "埋点"],
  });
  assert.deepEqual(audio.requests[0].body.parameters, {
    format: "wav",
    sample_rate: "16000",
    vocabulary: { Runzo: 4, 埋点: 4 },
  });
  assert.equal(audio.requests[0].body.input.messages.length, 1);
});
