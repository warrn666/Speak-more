import { spawn as nodeSpawn } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { hostPlatform } from "../platform.mjs";

const REQUEST_TIMEOUT_MS = 3_000;
const SELECTION_TIMEOUT_MS = 3_500;
/** 取选区没有回执时的样子：reason 说为什么（timeout 到点了、gone 小帮手不在） */
const noSelection = (reason) => ({ text: "", rect: null, via: null, reason, ms: null });

/** 小帮手随包放在 build 下，只有 Linux 支持按源码指纹重新编译。 */
export function helperPaths(packageDir, platform = hostPlatform) {
  const binary = join(packageDir, "build", platform === "win32" ? "key-helper.exe" : "key-helper");
  if (platform !== "linux") {
    return { source: join(packageDir, "native", platform === "darwin" ? "mac" : "win"), binary };
  }
  return {
    source: join(packageDir, "native", "linux"),
    binary,
    /** 可执行文件是从哪份源码编出来的：那份源码的 SHA-256 */
    stamp: `${binary}.source-sha256`,
  };
}

export const CAPABILITY_NAMES = [
  "hotkeys",
  "paste",
  "selection",
  "recording",
  "bar",
  "tray",
  "secrets",
  "notifications",
];

export function capabilitiesOf({ version, capabilities }) {
  if (
    version !== 1 ||
    !CAPABILITY_NAMES.every(
      (name) => typeof capabilities?.[name]?.available === "boolean" && typeof capabilities[name].level === "string",
    )
  )
    return null;
  return capabilities;
}

export function launchHelper(env, options) {
  const { packageDir = join(import.meta.dirname, "../.."), platform } = options;
  const binary = env.SPEAKMORE_HELPER || helperPaths(packageDir, platform).binary;
  const script = binary.endsWith(".mjs");
  return startHelper(script ? process.execPath : binary, { ...options, env, args: script ? [binary] : [] });
}

// fd 3 的分块边界由管道决定，不能假设一次 data 正好是一帧。
function readPcm(stream, onFrame, invalid) {
  let rest = Buffer.alloc(0);
  stream.on("data", (chunk) => {
    rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    while (rest.length >= 8) {
      const id = rest.readUInt32LE(0);
      const size = rest.readUInt32LE(4);
      if (size > 65536 || size % 2) return invalid();
      if (rest.length < 8 + size) break;
      onFrame(id, rest.subarray(8, 8 + size));
      rest = rest.subarray(8 + size);
    }
  });
  stream.on("error", invalid);
  stream.on("end", invalid);
}

/**
 * 一行一个 JSON，录音另走 fd 3，见 docs/helper-protocol.md。
 * @param {string} command 可执行文件
 * @param {object} options
 * @param {NodeJS.ProcessEnv} [options.env]
 * @param {string[]} [options.args]
 * @param {(event: object) => void} options.onEvent 回执以外的事件，退出或启动失败时只报一次 exit
 * @param {(id: number, pcm: Buffer) => void} [options.onPcm] 空帧表示该次录音结束
 * @param {{ warn: Function, error: Function }} options.log
 */
export function startHelper(command, { args = [], env, onEvent, onPcm, log, spawn = nodeSpawn }) {
  const child = spawn(command, args, { env, windowsHide: true, stdio: ["pipe", "pipe", "pipe", "pipe"] });
  /** 等待回执的请求：id → { reply, resolve, reject, timer } */
  const pending = new Map();
  let nextId = 1;
  let exited = false;
  const exit = Promise.withResolvers();

  const rejectAll = (error) => {
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    pending.clear();
  };

  createInterface({ input: child.stdout })
    .on("error", () => broken())
    .on("line", (line) => {
      if (exited) return;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        log.warn("helper_bad_line");
        return;
      }
      if (typeof event?.event !== "string" || event.event === "exit") return;
      if (
        event.event === "selection" ||
        event.event === "pasted" ||
        event.event === "targetCaptured" ||
        event.event === "targetPasted" ||
        event.event === "copied" ||
        event.event === "authorized" ||
        event.event === "configured" ||
        event.event === "secret"
      ) {
        const request = pending.get(event.id);
        if (!request || request.reply !== event.event) return;
        pending.delete(event.id);
        clearTimeout(request.timer);
        request.resolve(event);
      } else if (event.event === "error") {
        log.error("helper_error", { message: event.message });
      } else {
        onEvent(event);
      }
    });
  createInterface({ input: child.stderr })
    .on("error", () => broken())
    .on("line", (line) => log.warn("helper_stderr", { line }));

  /** 它不在了：等着的粘贴全部失败，并往上报一次。启动不起来和中途退出都走这里 */
  const gone = (reason, code = null, signal = null) => {
    if (exited) return;
    exited = true;
    exit.resolve();
    rejectAll(reason);
    onEvent({ event: "exit", code, signal });
  };

  const broken = () => {
    if (!exited && !stopping) child.kill();
  };
  child.stdin.on("error", broken);

  if (onPcm)
    readPcm(
      child.stdio[3],
      (id, pcm) => {
        if (!exited) onPcm(id, pcm);
      },
      broken,
    );

  child.on("error", (error) => {
    // 可执行文件不存在或没有执行权限时只有这个事件，不会再有 exit
    log.error("helper_spawn_failed", { command, error: String(error) });
    gone(error);
  });
  child.on("exit", (code, signal) => gone(new Error("原生小帮手退出了"), code, signal));

  /** stdin 关闭后不再写入。 */
  let stopping = false;
  /** 写一行命令。小帮手不在了、正在退就什么也不做：那时热键本身也不灵，exit 已经往上报过了 */
  const send = (command) => {
    if (!exited && !stopping) child.stdin.write(`${JSON.stringify(command)}\n`);
  };

  function request(command, reply, timeout = REQUEST_TIMEOUT_MS) {
    if (exited || stopping) return Promise.reject(new Error("原生小帮手没有在运行"));
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`小帮手命令 ${command.cmd} 超时`, { cause: "timeout" }));
      }, timeout);
      pending.set(id, { reply, resolve, reject, timer });
      send({ ...command, id });
    }).then((event) => {
      if (reply === "selection" || reply === "authorized" || reply === "targetCaptured") return event;
      return { ok: event.ok, reason: event.reason ?? null, ...(reply === "secret" ? { value: event.value } : {}) };
    });
  }
  return {
    send,
    /**
     * 整表替换，小帮手回 bound，报告哪些动作没绑上。
     * @param {Array<{ id: string }>} bindings
     */
    bind(bindings) {
      send({ cmd: "bind", bindings });
    },
    authorize(name) {
      // Start 最多等待用户两分钟，另留出建会话、选设备和 libei 发现时间。
      return request({ cmd: "authorize", name }, "authorized", name === "paste" ? 155_000 : REQUEST_TIMEOUT_MS);
    },
    configureShortcuts() {
      return request({ cmd: "configureShortcuts" }, "configured");
    },
    /**
     * 把文字贴进当前输入框。
     * @returns {Promise<{ ok: boolean, reason: string | null }>} ok 为 false 时由 Node 决定降级方式
     */
    paste(text, mode) {
      return request({ cmd: "paste", text, mode }, "pasted");
    },
    async captureTarget() {
      const { target } = await request({ cmd: "captureTarget" }, "targetCaptured");
      return target;
    },
    pasteTarget(text, mode, target) {
      return request({ cmd: "pasteTarget", text, mode, target }, "targetPasted");
    },
    getSecret(provider) {
      return request({ cmd: "secretGet", provider }, "secret");
    },
    setSecret(provider, value) {
      return request({ cmd: "secretSet", provider, value }, "secret");
    },
    deleteSecret(provider) {
      return request({ cmd: "secretDelete", provider }, "secret");
    },
    clipboard(text) {
      return request({ cmd: "clipboard", text }, "copied");
    },
    /**
     * 取前台应用里选中的字。回执不来（超时、小帮手不在）时按没取到算，reason 写 timeout 或 gone
     * @returns {Promise<{ text: string, rect: { x: number, y: number, width: number, height: number } | null,
     *   via: string | null, reason: string | null, ms: number | null }>}
     *   Linux 取不到选区时返回 none 或 unavailable。
     */
    async selection() {
      let event;
      try {
        event = await request({ cmd: "selection" }, "selection", SELECTION_TIMEOUT_MS);
      } catch (error) {
        return noSelection(error.cause === "timeout" ? "timeout" : "gone");
      }
      const text = typeof event.text === "string" ? event.text : "";
      const rect = event.rect;
      const valid = rect && ["x", "y", "width", "height"].every((key) => Number.isFinite(rect[key]));
      return {
        text,
        rect: text !== "" && valid ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null,
        via: typeof event.via === "string" ? event.via : null,
        reason: text === "" ? (event.reason ?? "none") : null,
        ms: Number.isFinite(event.ms) ? event.ms : null,
      };
    },
    /** 关掉标准输入，小帮手会自己退出 */
    async stop() {
      if (exited) return;
      stopping = true;
      child.stdin.end();
      const timeout = setTimeout(() => child.kill("SIGKILL"), 1000).unref();
      await exit.promise;
      clearTimeout(timeout);
    },
  };
}
