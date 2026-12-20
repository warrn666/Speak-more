import { spawn as nodeSpawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ALREADY_RUNNING_EXIT_CODE } from "../control.mjs";
import { LocalizedError, msg } from "../i18n/index.mjs";
import { createInstance } from "../instance.mjs";
import { rotateIfLarge } from "../log.mjs";
import { ensureStorage } from "../storage/paths.mjs";

// 后台应用（src/app，跑在 Node 里）的起停。它脱离终端运行：关掉终端窗口它还在，
// 要靠控制通道才知道它在不在、状态如何。途中要说的话和出错的原因都是还没定语言的（msg），由命令行按它的语言翻。

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 日志的最后几行；还没有日志时是一句话（msg） */
function logTail(file, lines = 8) {
  try {
    return readFileSync(file, "utf8").trimEnd().split("\n").slice(-lines).join("\n");
  } catch (error) {
    if (error.code === "ENOENT") return msg("cli.daemon.emptyLog");
    throw error;
  }
}

/**
 * @param {object} options
 * @param {ReturnType<import("../storage/paths.mjs").resolvePaths>} options.paths
 * @param {string} options.packageDir 这个包装在哪
 * @param {Record<string, string | undefined>} options.env 传给后台应用的环境
 * @param {string} [options.locale] 命令行用的语言。每条命令都带上它，后台按它把要给人看的话翻好再回
 *   （0.5 及以前的命令行不带，后台就按自己的语言翻：它们和 status --json 的读者都只认字）
 */
export function createDaemon({
  paths,
  packageDir,
  env,
  locale,
  spawn = nodeSpawn,
  // 这两样没给就用 instance.mjs 里真的那一套
  kill,
  commandOf,
  pollMs = 150,
  statusTimeoutMs = 5_000,
  connectTimeoutMs = 30_000,
  readyTimeoutMs = 90_000,
  quitTimeoutMs = 5_000,
}) {
  // 问状态、请它退出是这个数据目录里正在运行的那个的事，命令行使用（src/instance.mjs）
  const entry = join(packageDir, "src/app/main.mjs");
  const instance = createInstance({ entry, paths, locale, kill, commandOf, pollMs, statusTimeoutMs, quitTimeoutMs });
  const { status } = instance;

  return {
    status,
    request: instance.request,
    stop: instance.stop,

    /**
     * 启动后台应用，等它准备好。调用前要确认它没有在运行。
     * @param {{ onProgress: (message: object) => void }} options 途中要让用户知道的事（msg）
     * @returns {Promise<object>} 启动后的状态；等得太久时 starting 仍是 true
     */
    async start({ onProgress }) {
      // 日志要写进数据目录。先按规矩把它建出来：顺着日志的路径一路建的话，目录的权限会是默认的那种
      ensureStorage(paths);
      rotateIfLarge(paths.logFile);
      const logFd = openSync(paths.logFile, "a");
      /** 我们启动的那个进程是怎么结束的；还在运行时是 null */
      let ended = null;
      const child = spawn(process.execPath, [entry], {
        detached: true,
        cwd: paths.dataDir,
        windowsHide: true,
        stdio: ["ignore", logFd, logFd],
        env,
      });
      child.on("exit", (code, signal) => {
        ended = { code, reason: signal ? msg("cli.daemon.signal", { signal }) : msg("cli.daemon.exitCode", { code }) };
      });
      child.on("error", (error) => {
        ended = { code: null, reason: String(error.message) };
      });
      child.unref();
      closeSync(logFd);

      // 另一条 speakmore 命令抢先启动了一个，我们这个发现后自己退出：不算失败，接着等抢先的那个
      const lostRace = () => ended?.code === ALREADY_RUNNING_EXIT_CODE;
      const failed = () =>
        new LocalizedError(
          msg("cli.daemon.failed", {
            reason: ended && !lostRace() ? ended.reason : msg("cli.daemon.exitedEarly"),
            file: paths.logFile,
            tail: logTail(paths.logFile),
          }),
        );

      let current = null;
      for (const deadline = Date.now() + connectTimeoutMs; current === null; await sleep(pollMs)) {
        current = await status();
        if (current !== null) break;
        if (ended && !lostRace()) throw failed();
        if (Date.now() > deadline) {
          throw new LocalizedError(
            msg("cli.daemon.noAnswer", { seconds: connectTimeoutMs / 1000, file: paths.logFile }),
          );
        }
      }

      let verifying = false;
      for (const deadline = Date.now() + readyTimeoutMs; current.starting && Date.now() < deadline; ) {
        if (current.key?.state === "checking" && !verifying) {
          verifying = true;
          onProgress(msg("cli.daemon.verifying"));
        }
        await sleep(pollMs);
        current = await status();
        if (current === null) throw failed();
      }
      return current;
    },
  };
}
