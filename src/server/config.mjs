import { LocalizedError } from "../i18n/index.mjs";
import { DEFAULT_SOURCE, findModel, findSource, MODELS, SOURCES } from "../models/catalog.mjs";
import { cloudTranscriberOf } from "./asr/cloud/vendors.mjs";
import { normalizeBaseUrl, parseChatChoice, parseCustomParams } from "./chat/vendors.mjs";
import { DEFAULT_POLISH, DEFAULT_TRANSCRIBER, keyVendorOf, keyVendorsOf } from "./modes.mjs";
import { BAILIAN_REGIONS } from "./providers/dashscope.mjs";
import { apiKeyProblem } from "./providers/index.mjs";
import { environmentKey } from "./vendors.mjs";

// 单独启动服务端时（node src/server/main.mjs）从环境变量读配置。平时服务跑在后台应用里，设置走 src/storage/settings.mjs。

/** 环境变量里的这一项：空的当作没设（0.3 单独启动服务端时就是这样） */
const given = (env, name) => (env[name]?.trim() ? env[name].trim() : null);

/** 按 parse 读一项，写错了报错时说清是哪个环境变量 */
function read(env, name, parse) {
  try {
    return parse(env[name]);
  } catch (error) {
    throw new Error(`${name} 写的是 ${JSON.stringify(env[name])}，${error.message}`, { cause: error });
  }
}

/** 单独运行服务端时的转写和润色组合。 */
function localRouteFrom(env) {
  const written = given(env, "SPEAKMORE_TRANSCRIBER") ?? DEFAULT_TRANSCRIBER;
  const cloud = cloudTranscriberOf(written);
  const transcriber = cloud ? `${cloud.vendor}/${cloud.model}` : written;
  if (!cloud && !findModel(transcriber)) {
    throw new Error(
      `SPEAKMORE_TRANSCRIBER 写的是 ${JSON.stringify(transcriber)}，能填的有 ${MODELS.map(({ id }) => id).join(" / ")}`,
    );
  }
  const polish = given(env, "SPEAKMORE_POLISH")
    ? read(env, "SPEAKMORE_POLISH", parseChatChoice)
    : parseChatChoice(DEFAULT_POLISH);
  function customAddress(name, required) {
    const variable = env[name] === undefined ? "SPEAKMORE_CUSTOM_URL" : name;
    if (given(env, variable)) return read(env, variable, normalizeBaseUrl);
    if (required) throw new Error(`Missing ${name}`);
    return null;
  }
  const customTranscriberUrl = customAddress(
    "SPEAKMORE_CUSTOM_TRANSCRIBER_URL",
    cloud?.vendor === "custom-transcriber",
  );
  const customPolishUrl = customAddress("SPEAKMORE_CUSTOM_POLISH_URL", polish.vendor === "custom");
  const params = given(env, "SPEAKMORE_CUSTOM_PARAMS") ? read(env, "SPEAKMORE_CUSTOM_PARAMS", parseCustomParams) : {};
  const customParams = Object.keys(params).length > 0 ? params : null;
  const bailianRegion = given(env, "SPEAKMORE_BAILIAN_REGION")?.toLowerCase() ?? "beijing";
  if (!BAILIAN_REGIONS.includes(bailianRegion))
    throw new Error(`SPEAKMORE_BAILIAN_REGION: ${BAILIAN_REGIONS.join(" / ")}`);
  return { mode: "local", bailianRegion, transcriber, polish, customTranscriberUrl, customPolishUrl, customParams };
}

/** 本地模型没下载过时先从哪个源下（models/catalog.mjs 的 SOURCES） */
function modelSourceFrom(env) {
  const source = given(env, "SPEAKMORE_MODEL_SOURCE") ?? DEFAULT_SOURCE;
  if (!findSource(source)) {
    throw new Error(
      `SPEAKMORE_MODEL_SOURCE 写的是 ${JSON.stringify(source)}，能填的有 ${SOURCES.map(({ id }) => id).join(" / ")}`,
    );
  }
  return source;
}

/** 从环境变量读配置。写错了就报错退出，不悄悄换成默认值。 */
export function loadConfig(env) {
  const route = localRouteFrom(env);
  const modelSource = modelSourceFrom(env);

  // 路线要的每一家都要有 key（第一跳交给云端、润色交给另一家时是两家）
  const keys = {};
  for (const { id, keyEnv } of keyVendorsOf(route)) {
    const key = environmentKey(env, { id, keyEnv });
    if (!key) throw new Error(`缺少环境变量 ${keyEnv}`);
    const keyProblem = apiKeyProblem(key);
    // 单独启动服务端是调试用的，报错照日志的习惯用英文
    if (keyProblem) throw new Error(`${keyEnv}: ${new LocalizedError(keyProblem).message}`);
    keys[id] = key;
  }
  const apiKey = keys[keyVendorOf(route).id];

  const port = env.PORT === undefined ? 8790 : Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT 要是 1–65535 的整数，现在是 ${JSON.stringify(env.PORT)}`);
  }

  // 只监听本机：这个服务没有登录，不该被局域网里的其他机器连到
  return { host: "127.0.0.1", port, route, apiKey, keys, modelSource };
}
