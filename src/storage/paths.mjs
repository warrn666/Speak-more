import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { posix, win32 } from "node:path";
import manifest from "../../package.json" with { type: "json" };
import { LocalizedError, msg } from "../i18n/index.mjs";
import { hostPlatform } from "../platform.mjs";
import { restrictToOwner } from "./owner-only.mjs";

function controlEndpoint(runDir, platform) {
  if (platform === "win32") {
    const id = createHash("sha256").update(runDir.toLowerCase()).digest("hex").slice(0, 16);
    return `\\\\.\\pipe\\${manifest.name}-${id}`;
  }
  // Unix 套接字的地址有字节上限，不能让不同目录共用截断后的地址。
  const socket = posix.join(runDir, "control.sock");
  const maxBytes = platform === "linux" ? 107 : 103;
  if (Buffer.byteLength(socket) > maxBytes) throw new LocalizedError(msg("paths.socketTooLong", { socket }));
  return socket;
}

function directories(env, userHome, platform, { join, isAbsolute }) {
  const appDir = (base, fallback, name) => join(base && isAbsolute(base) ? base : join(userHome, fallback), name);
  if (platform === "win32") {
    const configDir = appDir(env.APPDATA, "AppData/Roaming", manifest.productName);
    const dataDir = appDir(env.LOCALAPPDATA, "AppData/Local", manifest.productName);
    return { configDir, dataDir };
  }
  if (platform === "darwin") {
    const dataDir = join(userHome, "Library/Application Support", manifest.productName);
    return { configDir: dataDir, dataDir, externalLogs: join(userHome, "Library/Logs", manifest.productName) };
  }
  // XDG 变量必须是绝对路径。忽略空值和相对路径，避免从不同工作目录操作不同的数据。
  const configDir = appDir(env.XDG_CONFIG_HOME, ".config", manifest.name);
  const dataDir = appDir(env.XDG_DATA_HOME, ".local/share", manifest.name);
  return { configDir, dataDir };
}

export function resolvePaths(env = process.env, userHome, platform = hostPlatform) {
  const path = platform === "win32" ? win32 : posix;
  const { join, isAbsolute } = path;
  const home = userHome ?? ((platform === "win32" && env.USERPROFILE) || env.HOME || homedir());
  const { configDir, dataDir, externalLogs } = directories(env, home, platform, path);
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
    logFile: join(externalLogs ?? join(dataDir, "logs"), "main.log"),
    storageDirs: [...new Set([configDir, dataDir, externalLogs].filter(Boolean))],
    runDir,
    controlSocket: controlEndpoint(runDir, platform),
    pidFile: join(runDir, "daemon.pid"),
  };
}

export function ensureStorage(paths) {
  for (const dir of paths.storageDirs) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    restrictToOwner(dir);
  }
  mkdirSync(paths.runDir, { recursive: true });
}
