import { NotRunningError } from "../../control.mjs";
import { LocalizedError, msg } from "../../i18n/index.mjs";
import { cloudTranscriberOf, findCloudTranscriber } from "../../server/asr/cloud/vendors.mjs";
import { keyVendorOf } from "../../server/modes.mjs";
import { apiKeyProblem } from "../../server/providers/index.mjs";
import { environmentKey, findVendor, VENDORS } from "../../server/vendors.mjs";
import { routeOf } from "../../storage/settings.mjs";
import { Cancelled } from "../ask-secret.mjs";
import { currentSettings, PACKAGED_RELAUNCH, parse, UsageError } from "../common.mjs";

// speakmore key：问 key、交给后台应用验证并保存、删掉。每家模型一把，不写厂商就是设置里正在用的那家
// 默认选择当前润色模型提供方。
// 启动时（speakmore start）、换润色模型时缺 key 也从这里问。

const MAX_KEY_ATTEMPTS = 3;

/** 存 key 时后台应用要拿它去问一次那一家，那边的超时是 30 秒 */
const SAVE_KEY_TIMEOUT_MS = 45_000;

/**
 * 问 key 之前的那几句说明。它不单独打印，而是和提示一起交给 askSecret：
 * 那一步会先关掉终端的回显再显示文字。否则手快的人看到"要 key 了"就粘贴，
 * 而回显还没关，key 会被终端原样显示出来（在伪终端里实测到过）。
 */
const keyPreamble = (t, provider, skippable) =>
  [
    "",
    t("cli.key.needText", { provider: provider.name }),
    // 自定义服务没有申请的页面
    ...(provider.keyPage ? [t("cli.key.getOne", { url: provider.keyPage })] : []),
    t("cli.key.storage"),
    ...(skippable ? [t("cli.key.skip")] : []),
    t("cli.key.prompt"),
  ].join("\n");

/**
 * 在终端里一把一把地问某一家的 key：每调一次给出一把样子没问题的，样子不对的当场说、当场再问。
 * 前后一共最多问 MAX_KEY_ATTEMPTS 次。
 * @returns {() => Promise<string | null>} null：没填、按了 Ctrl-C，或者已经问够了次数
 */
export function keyPrompter(io, provider) {
  let asked = 0;
  return async function nextKey() {
    while (asked < MAX_KEY_ATTEMPTS) {
      let value;
      try {
        value = await io.askSecret(asked++ === 0 ? keyPreamble(io.t, provider, true) : io.t("cli.key.prompt"));
      } catch (error) {
        if (error instanceof Cancelled) return null;
        throw error;
      }
      if (value === "") return null;
      const problem = apiKeyProblem(value);
      if (problem === null) return value;
      io.err(io.t("common.sentence", { text: problem }));
    }
    return null;
  };
}

/**
 * 升级之前启动的后台应用不认得的那家，先拦下，说要重启：
 */
export async function refuseLegacyDaemon(io, provider) {
  const status = await io.daemon.status();
  if (status === null) return;
  const unknown = !("provider" in status);
  if (!unknown) return;
  const restart = status.packaged ? PACKAGED_RELAUNCH : msg("cli.runRestart");
  throw new LocalizedError(msg("cli.key.legacyDaemon", { provider: provider.name, restart }));
}

/**
 * 把某一家的一把 key 交给后台应用验证并保存。
 * @param {Record<string, string>} [changes] 要一起换成的设置（换模型前先存 key 时给），拿它们验证
 * @returns {Promise<boolean>} 通过了没有
 */
export async function submitKey(io, value, provider, changes) {
  await refuseLegacyDaemon(io, provider);
  io.out(io.t("cli.key.verifying"));
  const result = await io.daemon.request(
    "set-key",
    changes ? { key: value, provider: provider.id, changes } : { key: value, provider: provider.id },
    { timeoutMs: SAVE_KEY_TIMEOUT_MS },
  );
  if (result.ok) io.out(io.t("cli.key.saved"));
  else io.err(io.t("cli.key.rejected", { problem: result.problem }));
  return result.ok;
}

/** 设置里选用的润色模型提供方 */
export const currentProvider = (io) => keyVendorOf(routeOf(currentSettings(io)));

function switchCommand(provider) {
  if (findCloudTranscriber(provider.id)?.defaultModel) return `speakmore transcriber ${provider.id}`;
  const polish = provider.id === "custom" ? "custom/<model> --url <url>" : provider.id;
  return `speakmore polish ${polish}`;
}

// 未启动主进程时只能确认环境变量，不读取钥匙串。
const keySource = (io, provider) => (environmentKey(io.env, provider) ? "env" : null);

export function keySourceFor(io, provider, status) {
  if (status?.keys) return status.keys[provider.id] ?? null;
  return keySource(io, provider);
}

/**
 * 这种状态是不是填一把新的 key 就能解决。有两种不是：模型拒绝了请求，
 * 和环境变量里的那把不对（存一把新的也没用，下次启动用的还是环境变量）。
 */
export const needsNewKey = (key) =>
  key.state === "missing" ||
  key.state === "unreadable" ||
  (key.state === "rejected" && key.cause !== "other" && key.source !== "env");

export async function key(args, io) {
  const { values, positionals } = parse(args, { forget: { type: "boolean", default: false } });
  // 后面可以写一个厂商名。别的东西多半就是一把 key：不照做，也不把它再打一遍
  const named = positionals.length === 1 ? findVendor(positionals[0]) : null;
  if (positionals.length > 0 && named === null) {
    throw new UsageError(msg("cli.key.notInline", { providers: VENDORS.map(({ id }) => id).join(" / ") }));
  }
  const status = await io.daemon.status();
  if (status === null) throw new NotRunningError();
  const provider = named ?? findVendor(status.provider) ?? currentProvider(io);
  if (!values.forget && status.capabilities?.secrets?.available === false) {
    throw new LocalizedError(msg("key.keychainUnavailable"));
  }
  await refuseLegacyDaemon(io, provider);

  if (values.forget) {
    await io.daemon.request("forget-key", { provider: provider.id });
    io.out(io.t("cli.key.forgotten", { provider: provider.name }));
    return 0;
  }

  // 自定义服务没有默认模型，单给一把 key 验证不了：跟着模型名和地址一起填
  const transcriber = cloudTranscriberOf(currentSettings(io).transcriber.value);
  if (provider.id === "custom-transcriber" && transcriber?.vendor !== provider.id) {
    io.err(io.t("cli.local.transcriberCustom"));
    return 1;
  }
  if (provider.id === "custom" && provider.id !== currentProvider(io)?.id && transcriber?.vendor !== provider.id) {
    io.err(io.t("cli.key.customWithModel"));
    return 1;
  }
  let value;
  try {
    value = await io.askSecret(keyPreamble(io.t, provider, false));
  } catch (error) {
    if (!(error instanceof Cancelled)) throw error;
    io.err(io.t("cli.key.cancelled"));
    return 1;
  }
  if (value === "") {
    io.err(io.t("cli.key.nothingRead"));
    return 1;
  }
  const problem = apiKeyProblem(value);
  if (problem !== null) {
    io.err(io.t("cli.key.badShapeUnchanged", { problem }));
    return 1;
  }
  if (!(await submitKey(io, value, provider))) return 1;
  if (provider.id !== currentProvider(io)?.id && transcriber?.vendor !== provider.id) {
    io.out(io.t("cli.key.switchHint", { command: switchCommand(provider) }));
  }
  return 0;
}
