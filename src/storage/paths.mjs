import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import manifest from "../../package.json" with { type: "json" };
import { LocalizedError, msg } from "../i18n/index.mjs";
import { restrictToOwner } from "./owner-only.mjs";

function controlEndpoint(runDir) {
  if (process.platform === "win32") {
    const id = createHash("sha256").update(runDir.toLowerCase()).digest("hex").slice(0, 16);
    return `\\\\.\\pipe\\${manifest.name}-${id}`;
  }
  // Unix 套接字的地址有字节上限，不能让不同目录共用截断后的地址。
  const socket = join(runDir, "control.sock");
  const maxBytes = process.platform === "linux" ? 107 : 103;
  if (Buffer.byteLength(socket) > maxBytes) throw new LocalizedError(msg("paths.socketTooLong", { socket }));
  return socket;
}

export function resolvePaths(env = process.env, userHome = env.HOME || homedir()) {
  // XDG 变量必须是绝对路径。忽略空值和相对路径，避免从不同工作目录操作不同的数据。
  const appDir = (base, fallback) => join(base && isAbsolute(base) ? base : join(userHome, fallback), manifest.name);
  const configDir = appDir(env.XDG_CONFIG_HOME, ".config");
  const dataDir = appDir(env.XDG_DATA_HOME, ".local/share");
  if (!isAbsolute(configDir) || !isAbsolute(dataDir)) throw new LocalizedError(msg("paths.invalidHome"));
  const runDir = join(dataDir, "run");
  return {
    configDir,
    settingsFile: join(configDir, "settings.json"),
    scenesFile: join(configDir, "scenes.json"),
    stylesFile: join(configDir, "styles.json"),
    vocabularyFile: join(configDir, "vocabulary.json"),
    dictionariesFile: join(configDir, "dictionaries.json"),
    correctionsFile: join(configDir, "corrections.json"),
    dataDir,
    historyDb: join(dataDir, "recent.db"),
    recordingsDir: join(dataDir, "failed-recordings"),
    modelsDir: join(dataDir, "models"),
    logFile: join(dataDir, "logs", "main.log"),
    runDir,
    controlSocket: controlEndpoint(runDir),
    pidFile: join(runDir, "daemon.pid"),
  };
}

export function ensureStorage(paths) {
  for (const dir of [paths.configDir, paths.dataDir]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    restrictToOwner(dir);
  }
  mkdirSync(paths.runDir, { recursive: true });
}
