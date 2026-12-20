import { LocalizedError, msg } from "../../i18n/index.mjs";
import { bailianUrls } from "../providers/dashscope.mjs";
import { findVendor } from "../vendors.mjs";

// 润色这一跳（本地转写出的原文 → 成品文字）用的纯文字大模型，一家一项。每家写清：走哪种接口协议、默认地址、
// 默认模型、为了快要多带哪些参数。
//
// 协议是策略（PROTOCOLS）。现在只有 OpenAI 的 Chat Completions 一种：DeepSeek、通义、OpenRouter、
// Ollama、LM Studio 都支持它。要接只支持别的协议的服务（比如 Anthropic Messages），就写一个协议适配器、在 PROTOCOLS 登记。
//
// 每一家的 models 是给人挑的清单，一项一个模型：id 是发请求用的名字，name 是给人看的，maker 是谁做的（界面按它配图标，
// 同一个平台上可能有好几家的模型，比如百炼上有通义、DeepSeek），request 是这个模型在 vendor.request 之外
// 还要多带、或者要改掉的参数（同一家的模型关思考的写法不一定一样）。清单外的模型名照样发，只带 vendor.request。
// 清单里没有的服务不用等我们登记：选 custom，自己填地址、模型和 key（GitHub issue #2 要的就是这个）。
//
// 这个文件只放说明，不加载协议的代码：命令行列模型时也要读这份清单。加一家 = 在 CHAT_VENDORS 里登记一项。

export const PROTOCOLS = Object.freeze({
  "openai-chat": Object.freeze({ name: "OpenAI Chat Completions", load: () => import("./openai-chat.mjs") }),
});

/** 清单里的模型逐项冻上：模块之外谁也改不了 */
const models = (entries) => Object.freeze(entries.map((entry) => Object.freeze({ ...entry })));

export const CHAT_VENDORS = Object.freeze([
  Object.freeze({
    ...findVendor("deepseek"),
    protocol: "openai-chat",
    baseUrl: "https://api.deepseek.com",
    // deepseek-flash 就是 DeepSeek-V4.1-Flash（官方 GET /models，2026-10-16）
    defaultModel: "deepseek-flash",
    /** 官方 GET /models 列出的（2026-10-16） */
    models: models([
      // 两个都跑过润色提示词的评测（scripts/dev/eval-prompt.mjs，60 条真实录音，docs/implementation-notes.md）
      { id: "deepseek-flash", name: "DeepSeek V4.1 Flash", maker: "deepseek", tested: true },
      { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro", maker: "deepseek", tested: true },
    ]),
    // 它默认开着思考（档位 high）。2026-10-16 实测同一句话：开着要 1.5 秒、多出 185 个 token，关掉 0.7 秒，
    // 成品一样。润色用不着思考，所以关掉
    request: Object.freeze({ thinking: Object.freeze({ type: "disabled" }) }),
  }),
  Object.freeze({
    ...findVendor("bailian"),
    protocol: "openai-chat",
    // 国内站的 OpenAI 兼容地址。不用带业务空间 id：2026-10-16 拿业务空间级的 key 实测，GET /models 和对话都通
    baseUrl: bailianUrls().chat,
    defaultModel: "deepseek-v4.1-flash",
    // 百炼上的模型关思考都认 enable_thinking: false（2026-10-16 逐个实测，回话里没有推理内容）。
    request: Object.freeze({ enable_thinking: false }),
    models: models([
      { id: "qwen3.8-max", name: "Qwen3.8 Max", maker: "qwen" },
      { id: "qwen3.8-flash", name: "Qwen3.8 Flash", maker: "qwen" },
      { id: "qwen3.7-plus", name: "Qwen3.7 Plus", maker: "qwen" },
      { id: "qwen3.8-27b", name: "Qwen3.8 27B", maker: "qwen" },
      { id: "deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", maker: "deepseek" },
      { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro", maker: "deepseek" },
    ]),
  }),
  Object.freeze({
    ...findVendor("openai"),
    protocol: "openai-chat",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: null,
    models: models([]),
  }),
  Object.freeze({
    ...findVendor("openrouter"),
    protocol: "openai-chat",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: null,
    models: models([]),
  }),
  Object.freeze({
    ...findVendor("custom"),
    protocol: "openai-chat",
    /** 用户填（设置里的 customUrl） */
    baseUrl: null,
    /** 用户填，没有默认的 */
    defaultModel: null,
    models: models([]),
    // 不知道对面是谁，不多带任何参数：多带了不认识的参数，有的服务会回 400。
    // 对面要什么参数由用户自己填（设置里的 customParams，GitHub issue #8），见 requestFor
    request: Object.freeze({}),
  }),
]);

/** @returns {(typeof CHAT_VENDORS)[number] | null} 大小写不论；不认识的是 null */
export function findChatVendor(id) {
  const wanted = String(id).toLowerCase();
  return CHAT_VENDORS.find((vendor) => vendor.id === wanted) ?? null;
}

/**
 * 发给这一家的这个模型要多带的参数：这一家都带的，加上清单里这个模型自己的（同名的以模型的为准）。
 * 自定义服务再加上用户填的额外参数（同名的以用户的为准）。清单里的厂商不加：它们的参数逐个实测调过
 * @param {{ customParams?: Record<string, unknown> | null }} [settings]
 */
export function requestFor(vendor, model, { customParams = null } = {}) {
  const entry = vendor.models.find(({ id }) => id === model);
  const extra = vendor.id === "custom" ? customParams : null;
  return { ...vendor.request, ...entry?.request, ...extra };
}

/**
 * 额外参数里不许写的几项：模型名、提示词由 SpeakMore 发，回话按整段 JSON 读（openai-chat.mjs），
 * 改了它们成品就乱了，不如当场说清
 */
const RESERVED_PARAMS = Object.freeze(["model", "messages", "stream"]);

/**
 * 用户写的额外参数（一段 JSON 对象）→ 对象。空的当作没填，是 {}。写错了就抛 LocalizedError，说清哪里不对
 * @returns {Record<string, unknown>}
 */
export function parseCustomParams(value) {
  const text = String(value ?? "").trim();
  if (text === "") return {};
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new LocalizedError(msg("chat.paramsNotJson"));
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new LocalizedError(msg("chat.paramsNotObject"));
  }
  const reserved = RESERVED_PARAMS.find((name) => Object.hasOwn(parsed, name));
  if (reserved) {
    throw new LocalizedError(msg("chat.paramsReserved", { name: reserved, names: RESERVED_PARAMS.join(" / ") }));
  }
  return parsed;
}

/** 存进设置里的样子：去掉空白的一行 JSON；没有参数时是空字符串（和没填一样） */
export const formatCustomParams = (params) => (Object.keys(params).length === 0 ? "" : JSON.stringify(params));

/**
 * 模型名。别家的模型名常带斜杠（OpenRouter 的 deepseek/deepseek-chat、
 * SiliconFlow 的 Qwen/Qwen3-8B）、冒号（Ollama 的 qwen3:8b）、@（Workers AI 的 @cf/…）
 */
const MODEL_NAME = /^[A-Za-z0-9@][A-Za-z0-9._:/@+-]{0,199}$/;

/**
 * 用户写的润色模型 → { vendor, model }。写法：
 *   deepseek                  有默认型号时可以只写模型提供方
 *   deepseek/deepseek-v4-pro  厂商/模型。只按第一个斜杠分，后面整段都是模型名
 *   custom/Qwen/Qwen3-8B      custom、openai 和 openrouter 必须写模型名
 * 写错了就抛 LocalizedError，说清哪里不对。
 */
export function parseChatChoice(value) {
  const text = String(value ?? "").trim();
  if (text === "") throw new LocalizedError(msg("models.empty"));
  const slash = text.indexOf("/");
  const name = slash === -1 ? text : text.slice(0, slash);
  const vendor = findChatVendor(name);
  if (!vendor) {
    throw new LocalizedError(
      msg("models.unknownProvider", { name, providers: CHAT_VENDORS.map(({ id }) => id).join(" / ") }),
    );
  }
  const model = slash === -1 ? vendor.defaultModel : text.slice(slash + 1);
  if (!model && vendor.defaultModel === null)
    throw new LocalizedError(msg("chat.modelRequired", { vendor: vendor.id }));
  if (!MODEL_NAME.test(model)) throw new LocalizedError(msg("chat.badModelName", { model: JSON.stringify(model) }));
  return { vendor: vendor.id, model };
}

export const formatChatChoice = ({ vendor, model }) => `${vendor}/${model}`;

/**
 * 用户填的接口地址 → 规整后的样子（不带结尾的斜杠）。贴的是完整的 …/chat/completions 也认，去掉那一截。
 * 不许在地址里带账号密码：地址会进日志和设置文件。
 */
export function normalizeBaseUrl(value) {
  const text = String(value ?? "").trim();
  if (text === "") throw new LocalizedError(msg("chat.urlEmpty"));
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new LocalizedError(msg("chat.urlNotHttp", { url: JSON.stringify(text) }));
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new LocalizedError(msg("chat.urlNotHttp", { url: JSON.stringify(text) }));
  }
  if (url.username || url.password) throw new LocalizedError(msg("chat.urlCredentials"));
  if (url.search || url.hash) throw new LocalizedError(msg("chat.urlQuery"));
  return `${url.origin}${url.pathname}`
    .replace(/\/+$/, "")
    .replace(/\/(?:chat\/completions|audio\/transcriptions)$/, "");
}

/**
 * 这一家实际要连的地址，和报错时怎么称呼它。自定义的用用户填的地址，称呼是它的主机名：
 * 报"api.siliconflow.cn 拒绝了请求"比报"Custom 拒绝了请求"有用
 * @param {{ customUrl?: string | null }} settings
 * @returns {{ baseUrl: string, name: string }}
 */
export function chatEndpoint(vendor, { bailianRegion, customUrl = null } = {}) {
  if (vendor.id === "bailian") return { baseUrl: bailianUrls(bailianRegion).chat, name: vendor.name };
  if (vendor.baseUrl !== null) return { baseUrl: vendor.baseUrl, name: vendor.name };
  if (!customUrl) throw new LocalizedError(msg("chat.urlMissing"));
  const baseUrl = normalizeBaseUrl(customUrl);
  return { baseUrl, name: new URL(baseUrl).host };
}
