import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { promisify } from "node:util";
import { startControlServer } from "../../src/control.mjs";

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
  const socket = join(home, "driver.sock");
  driver.listen(socket);
  await once(driver, "listening");
  t.after(() => driver.close());
  const { stderr } = await promisify(execFile)(process.execPath, [resolve("bin/speakmore.mjs"), "purge"], {
    timeout: 10000,
    env: {
      HOME: home,
      LANG: "zh_CN.UTF-8",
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

test("主进程没启动且小帮手无法启动时 purge 只删两个 XDG 目录里的本程序数据，提示手动清理钥匙串", (t) => {
  const home = mkdtempSync(join(tmpdir(), "purge-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const config = join(home, ".config");
  const data = join(home, ".local/share");
  for (const dir of [config, data]) {
    mkdirSync(join(dir, "speakmore"), { recursive: true });
    writeFileSync(join(dir, "other"), "keep");
  }
  writeFileSync(join(config, "speakmore/settings.json"), "{");
  mkdirSync(join(data, "speakmore/models"));
  writeFileSync(join(data, "speakmore/models/weights"), "model");
  const result = spawnSync(process.execPath, [resolve("bin/speakmore.mjs"), "purge"], {
    encoding: "utf8",
    env: { HOME: home, LANG: "zh_CN.UTF-8", SPEAKMORE_HELPER: join(home, "missing") },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readdirSync(config), ["other"]);
  assert.deepEqual(readdirSync(data), ["other"]);
  assert.match(result.stdout, /已删除.*数据/);
  assert.match(result.stderr, /钥匙串.*key.*未删除.*手动/);
});

test("控制通道拒绝退出时 purge 报错，保留配置和数据", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "purge-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const configFile = join(home, ".config/speakmore/settings.json");
  const db = join(home, ".local/share/speakmore/history.db");
  const runDir = join(home, ".local/share/speakmore/run");
  mkdirSync(join(home, ".config/speakmore"), { recursive: true });
  mkdirSync(runDir, { recursive: true });
  writeFileSync(configFile, "{}");
  writeFileSync(db, "keep");
  const control = await startControlServer({
    socketPath: join(runDir, "control.sock"),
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
        env: { HOME: home, LANG: "zh_CN.UTF-8", SPEAKMORE_HELPER: join(home, "missing") },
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
  mkdirSync(join(dir, ".config/speakmore"), { recursive: true });
  const result = spawnSync(process.execPath, [resolve("bin/speakmore.mjs"), "purge"], {
    encoding: "utf8",
    cwd: dir,
    env: { HOME: ".", LANG: "zh_CN.UTF-8" },
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /绝对路径/);
  assert.deepEqual(readdirSync(join(dir, ".config")), ["speakmore"]);
});

test("控制套接字路径过长时拒绝 purge，避免连接到被截断的地址", (t) => {
  const home = mkdtempSync(join(tmpdir(), "purge-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const data = join(home, "长".repeat(40));
  mkdirSync(join(data, "speakmore"), { recursive: true });
  const result = spawnSync(process.execPath, [resolve("bin/speakmore.mjs"), "purge"], {
    encoding: "utf8",
    env: { HOME: home, XDG_DATA_HOME: data, LANG: "zh_CN.UTF-8" },
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /控制.*路径太长/);
  assert.deepEqual(readdirSync(data), ["speakmore"]);
});
