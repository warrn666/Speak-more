// 云端转写的清单：本地转写链路（local 模式）的第一跳除了本机模型，也可以交给云端的语音识别模型。
// 和本机的运行库（../engines）是同一个位置上的两种策略，上面的人只认 transcribe(samples) → { text }。
// 每家一个适配器（同目录下的 bailian.mjs），各自管请求怎么拼、回话怎么拆、报错怎么认；
// 录音统一成 16 kHz 单声道（transcriber.mjs 编成 wav 再交给适配器），适配器不用管格式。
// 一次吃不下的长录音：模型项写上 maxSeconds（一段最多几秒），transcriber.mjs 照本机模型的规矩切开（../segment.mjs），
// 适配器只管一段。
//
// 只收同步的接口：一次请求交一整段录音、回一整段原文。要先上传文件再轮询的（百炼的 filetrans、fun-asr、
// paraformer-v2）和走 WebSocket 的实时识别都不收：听写说完就要出字，等不起轮询，也不必为一整段录音开流。
//
// 这里只放说明，不加载适配器：命令行列模型时也要读这份清单。加一家 = 写一个适配器、在下面登记一项。
// 设置里的写法是 厂商/模型（bailian/qwen3-asr-flash），和本机模型的 id（不带斜杠）区分开。
//
// 用户词典：每个型号收不收、怎么收、收多少写在 vocabulary 里（做法和挑词见 ../../../vocabulary/support.mjs），
// 不收的不写；放进请求的哪里由各家的适配器按做法管。2026-10-19 拿真 key 和真实录音逐个试过，带上词表后
// 专有名词认对得更多（Runzo、multica、AE Sparky Brainstorm）。

import { vocabularySupport } from "../../../vocabulary/support.mjs";
import { findVendor } from "../../vendors.mjs";

/**
 * 百炼的热词怎么才收（"提升识别准确率"文档）：含中文等非 ASCII 字符的，连英文一起不超过 15 个字；
 * 纯 ASCII 的按空格分不超过 7 段
 */
const BAILIAN_HOTWORDS = vocabularySupport("hotwords", { maxTerms: 2000, maxTermWords: 7, maxTermChars: 15 });

function audioProvider(id, baseUrl, defaultModel) {
  return Object.freeze({
    ...findVendor(id),
    baseUrl,
    defaultModel,
    models: Object.freeze(defaultModel ? [Object.freeze({ id: defaultModel, name: defaultModel })] : []),
    load: () => import("./openai-audio.mjs"),
  });
}

export const CLOUD_TRANSCRIBERS = Object.freeze([
  Object.freeze({
    ...findVendor("bailian"),
    defaultModel: "qwen3-asr-flash",
    // 两个同步模型都限 5 分钟。180 秒的 16 kHz 单声道 WAV 编成 base64 约 7.7 MB，低于 qwen3-asr-flash 的 10 MB 上限。
    // wire 是走哪套接口（适配器按它拼请求）：chat 是 OpenAI 兼容的 Chat Completions，dashscope 是百炼自己的
    // multimodal-generation。qwen-audio、fun-asr 在兼容接口上回 404 或 400 "format is empty"，只能走后者
    models: Object.freeze(
      [
        // 词表作为背景文本：文档没写上限，限在 1000 字以内，免得把识别带偏
        {
          id: "qwen3-asr-flash",
          name: "Qwen3 ASR Flash",
          wire: "chat",
          maxSeconds: 180,
          vocabulary: vocabularySupport("context", { maxChars: 1000 }),
        },
        // 即时热词：一次最多 2000 个
        {
          id: "qwen-audio-3.1-asr-flash",
          name: "Qwen Audio 3.1 ASR Flash",
          wire: "dashscope",
          maxSeconds: 180,
          vocabulary: BAILIAN_HOTWORDS,
        },
      ].map((model) => Object.freeze({ ...model, maker: "qwen" })),
    ),
    load: () => import("./bailian.mjs"),
  }),
  audioProvider("custom-transcriber", null, null),
  audioProvider("openai", "https://api.openai.com/v1", "gpt-transcribe"),
  audioProvider("groq", "https://api.groq.com/openai/v1", "whisper-large-v3-turbo"),
  audioProvider("siliconflow", "https://api.siliconflow.cn/v1", "SenseVoiceSmall"),
]);

/** @returns {(typeof CLOUD_TRANSCRIBERS)[number] | null} 大小写不论；不认识的是 null */
export function findCloudTranscriber(id) {
  const wanted = String(id).toLowerCase();
  return CLOUD_TRANSCRIBERS.find((vendor) => vendor.id === wanted) ?? null;
}

/**
 * 设置里写的第一跳 → 云端的 { vendor, model }；写的是本机模型（不带斜杠）时是 null。
 * 只写厂商（bailian）用它的默认模型。厂商不认识时也是 null，由调用方按本机模型的规矩报错
 * @param {string} value
 * @returns {{ vendor: string, model: string } | null}
 */
export function cloudTranscriberOf(value) {
  const text = String(value ?? "").trim();
  const slash = text.indexOf("/");
  const id = slash === -1 ? text : text.slice(0, slash);
  const vendor = findCloudTranscriber(id.toLowerCase() === "custom" ? "custom-transcriber" : id);
  if (!vendor) return null;
  const model = slash === -1 ? vendor.defaultModel : text.slice(slash + 1);
  return model ? { vendor: vendor.id, model } : null;
}

/** 某个云端模型在清单里的那一项；清单外的是 null（照样能发，按这一家的默认接口） */
export const cloudModelOf = (vendor, model) => vendor.models.find(({ id }) => id === model) ?? null;
