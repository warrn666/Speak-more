import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { promisify } from "node:util";
import { startControlServer } from "../../src/control.mjs";
import { resolvePaths } from "../../src/storage/paths.mjs";
import { desktopEnv, driverAddress } from "../helpers/desktop-env.mjs";

test("主进程没启动时 purge 启动小帮手，删除所有 key 并关闭通道", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "purge-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const commands = [];
  let closed = false;
  const driver = createServer((socket) => {
    createInterface({ input: socket }).on("line", (line) => commands.push(JSON.parse(line)));
    socket.on("end", () => {
      closed = true;
    });
  });
  const socket = driverAddress(desktopEnv(home));
  driver.listen(socket);
  await once(driver, "listening");
  t.after(() => driver.close());
  const { stderr } = await promisify(execFile)(process.execPath, [resolve("bin/speakmore.mjs"), "purge"], {
    timeout: 10000,
    env: {
      ...desktopEnv(home),
      SPEAKMORE_HELPER: resolve("test/fixtures/daemon/helper.mjs"),
      DRIVER: socket,
      FAKE_SECRETS: "{}",
      FAKE_PASTE: "direct",
    },
  });
  assert.equal(stderr, "");
  assert.ok(closed);
  assert.ok(commands.every(({ cmd }) => cmd === "secretDelete"));
  assert.deepEqual(commands.map(({ provider }) => provider).sort(), [
    "bailian",
    "custom",
    "custom-polish",
    "custom-transcriber",
    "deepseek",
    "groq",
    "openai",
    "openrouter",
    "siliconflow",
  ]);
});

test("主进程没启动且小帮手无法启动时 purge 只删本程序的配置、数据和日志，提示手动清理钥匙串", (t) => {
  const home = mkdtempSync(join(tmpdir(), "purge-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const { storageDirs, settingsFile, modelsDir } = resolvePaths(desktopEnv(home));
  for (const dir of storageDirs) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dirname(dir), "other"), "keep");
  }
  writeFileSync(settingsFile, "{");
  mkdirSync(modelsDir);
  writeFileSync(join(modelsDir, "weights"), "model");
  const result = spawnSync(process.execPath, [resolve("bin/speakmore.mjs"), "purge"], {
    encoding: "utf8",
    env: { ...desktopEnv(home), SPEAKMORE_HELPER: join(home, "missing") },
  });
  assert.equal(result.status, 0, result.stderr);
  for (const dir of storageDirs) assert.deepEqual(readdirSync(dirname(dir)), ["other"]);
  assert.match(result.stdout, /已删除.*数据/);
  assert.match(result.stderr, /钥匙串.*key.*未删除.*手动/);
});

test("控制通道拒绝退出时 purge 报错，保留配置和数据", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "purge-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const { settingsFile: configFile, historyDb: db, runDir, controlSocket } = resolvePaths(desktopEnv(home));
  mkdirSync(dirname(configFile), { recursive: true });
  mkdirSync(runDir, { recursive: true });
  writeFileSync(configFile, "{}");
  writeFileSync(db, "keep");
  const control = await startControlServer({
    socketPath: controlSocket,
    handlers: {
      status: () => ({ running: true }),
      quit() {
        throw new Error("拒绝退出");
      },
    },
    log: { warn() {} },
  });
  try {
    await assert.rejects(
      promisify(execFile)(process.execPath, [resolve("bin/speakmore.mjs"), "purge"], {
        env: { ...desktopEnv(home), SPEAKMORE_HELPER: join(home, "missing") },
      }),
      { code: 1, stderr: /拒绝退出/ },
    );
    assert.equal(readFileSync(configFile, "utf8"), "{}");
    assert.equal(readFileSync(db, "utf8"), "keep");
  } finally {
    await control.close();
  }
});

test("HOME 是相对路径时 purge 拒绝删除当前工作目录里的同名文件", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "purge-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { configDir } = resolvePaths(desktopEnv(dir));
  mkdirSync(configDir, { recursive: true });
  const result = spawnSync(process.execPath, [resolve("bin/speakmore.mjs"), "purge"], {
    encoding: "utf8",
    cwd: dir,
    env: desktopEnv("."),
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /绝对路径/);
  assert.deepEqual(readdirSync(configDir), []);
});

test("控制套接字路径过长时拒绝 purge，避免连接到被截断的地址", {
  skip: process.platform === "win32" && "Windows 使用命名管道，没有 Unix 套接字路径上限",
}, (t) => {
  const home = mkdtempSync(join(tmpdir(), "purge-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const data = join(home, "长".repeat(40));
  mkdirSync(data);
  writeFileSync(join(data, "other"), "keep");
  const result = spawnSync(process.execPath, [resolve("bin/speakmore.mjs"), "purge"], {
    encoding: "utf8",
    env: desktopEnv(data),
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /控制.*路径太长/);
  assert.deepEqual(readdirSync(data), ["other"]);
});
