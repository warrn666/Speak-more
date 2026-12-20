import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { Cancelled } from "../../src/cli/ask-secret.mjs";
import { run } from "../../src/cli/main.mjs";
import { NotRunningError, TimeoutError } from "../../src/control.mjs";
import { ACTIONS } from "../../src/hotkeys/actions.mjs";
import { settingNameOf } from "../../src/hotkeys/settings.mjs";
import { createTranslator, msg } from "../../src/i18n/index.mjs";
import { downloadSize, findModel } from "../../src/models/catalog.mjs";
import { CHAT_VENDORS } from "../../src/server/chat/vendors.mjs";
import { openHistory } from "../../src/storage/history.mjs";
import { resolvePaths } from "../../src/storage/paths.mjs";
import { resolveSettings, SETTINGS } from "../../src/storage/settings.mjs";
import { assertOwnerOnlyDir } from "../helpers/owner-only.mjs";

// portal 建议键不写入本地组合。
const DEFAULT_HOTKEY = "[]";
const OTHER_HOTKEY = "ControlRight";
const WINDOWS = process.platform === "win32";
/** fn、⌘ 只有 Mac 有：写着它们的断言在 Windows 上不跑 */
const macOnly = { skip: WINDOWS && "fn、⌘ 只有 Mac 有" };

const READY = {
  pid: 4321,
  version: "0.1.1",
  starting: false,
  hotkeyLabel: "Meta+H",
  provider: "deepseek",
  mode: "local",
  transcriber: "qwen3-asr-0.6b-q8",
  polish: "deepseek/deepseek-flash",
  packaged: false,
  helper: "running",
  key: { state: "ready", source: "stored", problem: null, verified: true },
  capabilities: { recording: { available: true, level: "pcm" } },
  permissions: { microphone: "granted", listen: true, trusted: true },
  summary: { ready: true, missing: [], blocker: null, degraded: null },
};
/** 存着的那把被撤销了 */
const REVOKED_KEY = {
  ...READY,
  key: { state: "rejected", source: "stored", cause: "key", problem: "这把 key 无效，检查有没有复制完整" },
  summary: { ready: false, missing: ["DeepSeek API key"], blocker: "API key 不能用", degraded: null },
};
/** 模型名写错：DeepSeek 拒绝了请求，key 本身没问题 */
const WRONG_MODEL = {
  ...READY,
  polish: "deepseek/deepseek-nope",
  key: {
    state: "rejected",
    source: "stored",
    cause: "other",
    problem: "DeepSeek 拒绝了请求：models/deepseek-nope is not found",
  },
  summary: { ready: false, missing: ["DeepSeek 验证"], blocker: "DeepSeek 验证没通过", degraded: null },
};
const NO_KEY = {
  ...READY,
  key: { state: "missing", source: null, problem: null },
  summary: { ready: false, missing: ["DeepSeek API key"], blocker: "还没有填 DeepSeek API key", degraded: null },
};
const NO_PERMISSIONS = {
  ...READY,
  permissions: { microphone: "denied", listen: false, trusted: true },
  summary: { ready: false, missing: ["录音", "全局热键"], blocker: "录音不可用", degraded: null },
};

let dir;
let paths;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "sm-"));
  paths = resolvePaths({}, dir);
  mkdirSync(paths.configDir, { recursive: true });
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/**
 * 假的后台应用。running 是它现在的状态（null 表示没在运行），afterStart 是启动之后的状态，
 * saveKey 决定存 key 的结果，stopped 是停止时的说法，hung 为 true 表示它卡住了不答话。
 * reloadTheme、reloadLanguage 是让它重新读主题、语言时的回答，默认和真的一样：照设置文件里现在写的换。
 * changeRoute 是模型（set-transcriber、set-polish）时的回答。
 * calls 记下命令行对它做过什么。
 */
function fakeDaemon({
  running = null,
  afterStart = READY,
  saveKey = () => ({ ok: true }),
  checkModel = () => ({ ok: true, source: "stored", ms: 812 }),
  changeRoute = () => ({ ok: true }),
  stopped = "quit",
  hung = false,
  reloadTheme = () => ({ theme: resolveSettings({ file: paths.settingsFile, env: {} }).theme.value }),
  reloadLanguage = () => ({ language: resolveSettings({ file: paths.settingsFile, env: {} }).language.value }),
  reloadHotkeys = () => {
    const settings = resolveSettings({ file: paths.settingsFile, env: {} });
    return Object.fromEntries(ACTIONS.map((action) => [settingNameOf(action), settings[settingNameOf(action)].value]));
  },
} = {}) {
  const daemon = {
    calls: [],
    /** 每条命令带的参数 */
    requests: [],
    current: running,
    hung,
    async status(params = {}) {
      if (daemon.hung) throw new TimeoutError("status", 5_000);
      if (params.recheck) daemon.calls.push("recheck");
      return daemon.current;
    },
    async start({ onProgress }) {
      daemon.calls.push("start");
      onProgress("正在验证 key…");
      if (afterStart instanceof Error) throw afterStart;
      daemon.current = afterStart;
      return afterStart;
    },
    async stop() {
      daemon.calls.push("stop");
      const was = daemon.current !== null || daemon.hung;
      daemon.current = null;
      daemon.hung = false;
      return was ? stopped : "not-running";
    },
    async request(cmd, params) {
      if (daemon.hung) throw new TimeoutError(cmd, 5_000);
      daemon.calls.push(cmd);
      daemon.requests.push({ cmd, params });
      if (daemon.current === null) throw new NotRunningError();
      if (cmd === "check-polish") return checkModel(params.polish);
      if (cmd === "check-mode") return checkModel(params.changes?.transcriber ?? params.mode);
      if (["set-transcriber", "set-polish"].includes(cmd)) return changeRoute(cmd, params);
      if (cmd === "set-key") {
        const result = saveKey(params.key, params.provider);
        // 存 key 只改 key 的状态，用的是哪一家不变
        if (result.ok) daemon.current = { ...daemon.current, key: READY.key, summary: READY.summary };
        return result;
      }
      if (cmd === "forget-key") daemon.current = NO_KEY;
      if (cmd === "reload-theme") return reloadTheme();
      if (cmd === "reload-language") return reloadLanguage();
      if (cmd === "reload-hotkeys") return reloadHotkeys();
      return null;
    },
  };
  return daemon;
}

/** secrets：每次问 key 时依次给出的回答。可以是文字、要抛的错误，或者一个现算的函数 */
function harness({
  daemon = fakeDaemon(),
  interactive = true,
  env = {},
  secrets = [],
  answers = [],
  confirms = [],
  locale = "zh-CN",
  modelDownload = "finish",
} = {}) {
  const output = { out: "", err: "" };
  const asked = [];
  /** 普通提问（会回显的，比如选用哪一家）问过的话 */
  const questions = [];
  const tails = [];
  const confirmed = [];
  /** 后台没在运行时命令行自己下载、删除的本机模型（假的模型库：下载一报进度就下完，或者没下下来） */
  const local = { downloads: [], removed: [], sources: [] };
  const io = {
    out: (text) => {
      output.out += `${text}\n`;
    },
    err: (text) => {
      output.err += `${text}\n`;
    },
    env,
    interactive,
    color: false,
    version: "0.1.1",
    // 原来的断言都是中文的：这些测试按中文跑，英文的另有几条
    t: createTranslator(locale),
    paths,
    daemon,
    now: () => new Date("2026-10-13T07:00:00.000Z"),
    sleep: async () => {},
    localModels: ({ source, onChange = () => {} }) => {
      local.sources.push(source);
      const state = new Map();
      const models = {
        status: (id) => state.get(id) ?? { id, installed: false, download: null, problem: null },
        async download(id) {
          local.downloads.push(id);
          const total = downloadSize(findModel(id));
          state.set(id, { id, installed: false, download: { received: total / 2, total }, problem: null });
          onChange(id);
          if (modelDownload === "finish") {
            haveModel(id);
            state.set(id, { id, installed: true, download: null, problem: null });
          } else {
            state.set(id, {
              id,
              installed: false,
              download: null,
              problem: msg("localModels.downloadFailed", { model: id, reason: modelDownload }),
            });
          }
          onChange(id);
          return { ok: true };
        },
        remove(id) {
          local.removed.push(id);
          rmSync(join(paths.modelsDir, id), { recursive: true, force: true });
          return { ok: true };
        },
      };
      return models;
    },
    timeZone: "Asia/Shanghai",
    openHistory,
    async askSecret(prompt) {
      asked.push(prompt);
      const next = secrets.shift();
      const answer = typeof next === "function" ? next() : next;
      if (answer instanceof Error) throw answer;
      return answer ?? "";
    },
    async ask(question) {
      questions.push(question);
      const next = answers.shift();
      const answer = typeof next === "function" ? next() : next;
      if (answer instanceof Error) throw answer;
      return answer ?? "";
    },
    async tail(args) {
      tails.push(args);
      return 0;
    },
    async confirm(question) {
      confirmed.push(question);
      return confirms.shift() ?? false;
    },
    cwd: () => "/work",
  };
  return {
    io,
    output,
    asked,
    questions,
    tails,
    confirmed,
    daemon,
    local,
    speakmore: (...argv) => run(argv, io),
  };
}

/** 本机模型下好了：照模型仓的收据写一份（命令行只看收据，不读模型文件） */
function haveModel(id = "qwen3-asr-0.6b-q8") {
  const model = findModel(id);
  const where = join(paths.modelsDir, id);
  mkdirSync(where, { recursive: true });
  const files = Object.fromEntries(Object.values(model.files).map((file) => [file.path, file.sha256]));
  writeFileSync(join(where, ".complete.json"), JSON.stringify({ id, revision: model.origin.revision, files }));
}

// ---------- 启动 ----------

test("不带参数：没在运行就启动，然后给出状态面板", async () => {
  const { speakmore, output, daemon } = harness();
  assert.equal(await speakmore(), 0);
  assert.deepEqual(daemon.calls, ["start", "recheck"]);
  assert.match(output.out, /正在启动/);
  assert.match(output.out, /SpeakMore 0\.1\.1 · 运行中/);
  assert.match(output.out, /按一下Meta\+H开始说话/);
});

test("已经在运行时不再启动一次，只给面板；start 和不带参数是一回事", async () => {
  for (const argv of [[], ["start"]]) {
    const { speakmore, output, daemon } = harness({ daemon: fakeDaemon({ running: READY }) });
    assert.equal(await speakmore(...argv), 0);
    assert.ok(!daemon.calls.includes("start"));
    assert.match(output.out, /运行中/);
  }
});

test("第一次用：启动后根据钥匙串状态问百炼 key；存好了直接能用；key 不出现在任何输出里", async () => {
  const saved = [];
  const daemon = fakeDaemon({
    afterStart: { ...NO_KEY, provider: "bailian" },
    saveKey: (key) => {
      saved.push(key);
      return { ok: true };
    },
  });
  const { speakmore, output, asked } = harness({ daemon, secrets: ["AIza-my-secret"] });
  assert.equal(await speakmore(), 0);
  assert.deepEqual(daemon.calls, ["start", "set-key", "recheck"]);
  assert.deepEqual(saved, ["AIza-my-secret"]);
  assert.equal(asked.length, 1);
  // 去哪申请、存在哪，是和提示一起交给"不回显地问"的那一步的：要先关掉回显再让人看到"要 key 了"
  assert.match(asked[0], /bailian\.console\.aliyun\.com/);
  assert.doesNotMatch(output.out, /bailian.console/);
  assert.match(output.out, /已保存，验证通过/);
  assert.match(output.out, /运行中/);
  assert.ok(!(output.out + output.err).includes("AIza-my-secret"));
});

test("系统钥匙串不可用时启动不索取 key，给出提示", async () => {
  const daemon = fakeDaemon({ afterStart: { ...NO_KEY, capabilities: { secrets: { available: false } } } });
  const { speakmore, asked, output } = harness({ daemon });
  assert.equal(await speakmore(), 0);
  assert.equal(asked.length, 0);
  assert.match(output.err, /钥匙串不可用/);
});

test("已经有 key（存着的，或者环境变量给的）时直接启动，不问", async () => {
  const stored = harness();
  assert.equal(await stored.speakmore(), 0);
  assert.equal(stored.asked.length, 0);

  const fromEnv = harness({ env: { BAILIAN_API_KEY: "AIza-env" } });
  assert.equal(await fromEnv.speakmore(), 0);
  assert.equal(fromEnv.asked.length, 0);
});

test("问到的 key 样子不对（带换行、空格）：当场说、当场再问，不发给后台，内容不出现在输出里", async () => {
  const saved = [];
  const daemon = fakeDaemon({
    afterStart: { ...NO_KEY, provider: "bailian" },
    saveKey: (key) => {
      saved.push(key);
      return { ok: true };
    },
  });
  const { speakmore, output, asked } = harness({ daemon, secrets: ["two\nlines-SECRET", "AIza-good"] });
  assert.equal(await speakmore(), 0);
  assert.equal(asked.length, 2);
  assert.deepEqual(saved, ["AIza-good"]);
  assert.match(output.err, /这把 key 里有空格或换行/);
  assert.doesNotMatch(output.out + output.err, /SECRET/);
});

test("存着的 key 启动后发现已经不能用了：这时再问一把", async () => {
  const daemon = fakeDaemon({ afterStart: REVOKED_KEY });
  const { speakmore, asked, output } = harness({ daemon, secrets: ["AIza-new"] });
  assert.equal(await speakmore(), 0);
  assert.deepEqual(daemon.calls, ["start", "set-key", "recheck"]);
  assert.equal(asked.length, 1);
  assert.match(output.out, /运行中/);
});

test("不是 key 的问题时不问 key：模型名写错、环境变量里的 key 不对，都只在面板里说", async () => {
  const wrongModel = harness({ daemon: fakeDaemon({ afterStart: WRONG_MODEL }) });
  assert.equal(await wrongModel.speakmore(), 0);
  assert.equal(wrongModel.asked.length, 0);
  assert.match(wrongModel.output.out, /deepseek-nope is not found/);
  assert.match(wrongModel.output.out, /speakmore config/);

  const badEnv = { ...REVOKED_KEY, key: { ...REVOKED_KEY.key, source: "env" } };
  const fromEnv = harness({ daemon: fakeDaemon({ afterStart: badEnv }), env: { DEEPSEEK_API_KEY: "AIza-env" } });
  assert.equal(await fromEnv.speakmore(), 0);
  assert.equal(fromEnv.asked.length, 0);
  assert.match(fromEnv.output.out, /环境变量 DEEPSEEK_API_KEY/);
});

test("key 不对时说明原因再问一次", async () => {
  const answers = [{ ok: false, problem: "这把 key 无效，检查有没有复制完整" }, { ok: true }];
  const daemon = fakeDaemon({ afterStart: NO_KEY, saveKey: () => answers.shift() });
  const { speakmore, output, asked } = harness({ daemon, secrets: ["wrong", "right"] });
  assert.equal(await speakmore(), 0);
  assert.equal(asked.length, 2);
  assert.match(output.err, /这把 key 无效/);
  assert.match(output.out, /运行中/);
});

test("问 key 时什么都没填或者按了 Ctrl-C：不纠缠，面板里说还差 key", async () => {
  for (const secret of ["", new Cancelled()]) {
    const daemon = fakeDaemon({ afterStart: NO_KEY });
    const { speakmore, output, asked } = harness({ daemon, secrets: [secret] });
    assert.equal(await speakmore(), 0);
    assert.equal(asked.length, 1);
    assert.ok(!daemon.calls.includes("set-key"));
    assert.match(output.out, /还差 1 样/);
    assert.match(output.out, /speakmore key/);
  }
});

test("不是在终端里运行（脚本、管道）时不问 key，也不弹窗口", async () => {
  const daemon = fakeDaemon({ afterStart: { ...NO_KEY, ...{ permissions: NO_PERMISSIONS.permissions } } });
  const { speakmore, asked, questions } = harness({ daemon, interactive: false });
  assert.equal(await speakmore(), 0);
  assert.equal(asked.length, 0);
  assert.equal(questions.length, 0);
  assert.ok(!daemon.calls.includes("show-settings"));
});

test("启动不起来时把原因说出来，以非零退出", async () => {
  const daemon = fakeDaemon({ afterStart: new Error("SpeakMore 没能启动（退出码 2）") });
  const { speakmore, output } = harness({ daemon });
  assert.equal(await speakmore(), 1);
  assert.match(output.err, /没能启动（退出码 2）/);
});

// ---------- 停止、重启、状态 ----------

test("stop：在运行就停掉，没在运行就照实说，是强行结束的也照实说", async () => {
  const running = harness({ daemon: fakeDaemon({ running: READY }) });
  assert.equal(await running.speakmore("stop"), 0);
  assert.match(running.output.out, /已经停掉/);
  const idle = harness();
  assert.equal(await idle.speakmore("stop"), 0);
  assert.match(idle.output.out, /没有在运行/);
  const stuck = harness({ daemon: fakeDaemon({ hung: true, stopped: "killed" }) });
  assert.equal(await stuck.speakmore("stop"), 0);
  assert.match(stuck.output.out, /强行结束/);
});

test("restart：先停再起", async () => {
  const { speakmore, daemon, output } = harness({ daemon: fakeDaemon({ running: READY }) });
  assert.equal(await speakmore("restart"), 0);
  assert.deepEqual(daemon.calls.slice(0, 2), ["stop", "start"]);
  assert.match(output.out, /运行中/);
});

test("restart：它卡住不答话时照样能重启", async () => {
  const { speakmore, daemon, output } = harness({ daemon: fakeDaemon({ hung: true, stopped: "killed" }) });
  assert.equal(await speakmore("restart"), 0);
  assert.deepEqual(daemon.calls.slice(0, 2), ["stop", "start"]);
  assert.match(output.out, /运行中/);
});

test("正在运行的是装成应用的那一个：不代它重启（会被换成终端启动的，权限和 key 是另一套），说怎么办", async () => {
  const packaged = { ...READY, packaged: true };
  const restarting = harness({ daemon: fakeDaemon({ running: packaged }) });
  assert.equal(await restarting.speakmore("restart"), 1);
  assert.deepEqual(restarting.daemon.calls, []);
  assert.match(restarting.output.err, /SpeakMore\.app/);
  assert.match(restarting.output.err, /退出/);

  const configuring = harness({ daemon: fakeDaemon({ running: packaged }) });
  assert.equal(await configuring.speakmore("config", "set", "acceleration", "cpu"), 0);
  assert.deepEqual(JSON.parse(readFileSync(paths.settingsFile, "utf8")), { acceleration: "cpu" });
  assert.deepEqual(configuring.daemon.calls, []);
  assert.match(configuring.output.out, /SpeakMore\.app/);
  assert.doesNotMatch(configuring.output.out, /已经生效/);
});

test("它卡住不答话时，别的命令说清楚是卡住了、怎么停，不甩一屏调用栈", async () => {
  for (const argv of [[], ["status"], ["toggle"]]) {
    const { speakmore, output } = harness({ daemon: fakeDaemon({ hung: true }) });
    assert.equal(await speakmore(...argv), 1);
    assert.match(output.err, /没有在 5 秒内回话/);
    assert.match(output.err, /speakmore stop/);
  }
});

test("命令做到一半它没了：照实说没有在运行", async () => {
  const daemon = fakeDaemon({ running: READY });
  daemon.request = async () => {
    throw new NotRunningError();
  };
  const { speakmore, output } = harness({ daemon });
  assert.equal(await speakmore("toggle"), 1);
  assert.match(output.err, /没有在运行/);
});

test("status：只看不动；能用是 0，没在运行或还差东西是 1", async () => {
  const idle = harness();
  assert.equal(await idle.speakmore("status"), 1);
  // 只会让它重新查一遍系统权限，不会把它启动起来
  assert.deepEqual(idle.daemon.calls, ["recheck"]);
  assert.match(idle.output.out, /没有运行/);

  const ready = harness({ daemon: fakeDaemon({ running: READY }) });
  assert.equal(await ready.speakmore("status"), 0);
  assert.ok(!ready.daemon.calls.includes("show-settings"));

  const incomplete = harness({ daemon: fakeDaemon({ running: NO_KEY }) });
  assert.equal(await incomplete.speakmore("status"), 1);
});

test("status --json：给程序读的，一行 JSON，带运行状态、设置和统计", async () => {
  const { speakmore, output } = harness({ daemon: fakeDaemon({ running: READY }) });
  await speakmore("status", "--json");
  const parsed = JSON.parse(output.out);
  assert.equal(parsed.running, true);
  assert.equal(parsed.status.pid, 4321);
  assert.equal(parsed.settings["hotkey.dictate"].value, DEFAULT_HOTKEY);
  assert.deepEqual(parsed.stats, { today: null });
});

test("status --json：0.13 以前的旧字段 settings.hotkey 留过一个版本（D13），0.15 起没有了，快捷键只看 hotkey.<动作>", async () => {
  const { speakmore, output } = harness({ daemon: fakeDaemon({ running: READY }) });
  await speakmore("status", "--json");
  const { settings } = JSON.parse(output.out);
  assert.equal(Object.hasOwn(settings, "hotkey"), false);
  assert.deepEqual(settings["hotkey.dictate"], { value: DEFAULT_HOTKEY, source: "default" });
});

// ---------- key ----------

test("主进程没运行时 key 和 key --forget 如实报错，不问 key 也不启动", async () => {
  for (const args of [[], ["--forget"]]) {
    const { speakmore, output, daemon, asked } = harness();
    assert.equal(await speakmore("key", ...args), 1);
    assert.deepEqual(daemon.calls, []);
    assert.deepEqual(asked, []);
    assert.match(output.err, /没有在运行/);
  }
});

test("key：验证不过时说明原因，以非零退出，不反复问", async () => {
  const daemon = fakeDaemon({
    running: READY,
    saveKey: () => ({ ok: false, problem: "连不上 DeepSeek，检查网络后再试" }),
  });
  const { speakmore, output, asked } = harness({ daemon, secrets: ["AIza-new"] });
  assert.equal(await speakmore("key"), 1);
  assert.equal(asked.length, 1);
  assert.match(output.err, /连不上 DeepSeek/);
});

test("key：什么都没读到时不去打扰后台应用", async () => {
  const daemon = fakeDaemon({ running: READY });
  const { speakmore, output } = harness({ daemon, secrets: [""] });
  assert.equal(await speakmore("key"), 1);
  assert.deepEqual(daemon.calls, []);
  assert.match(output.err, /没有读到 key/);
});

test("key：从管道喂进来的内容样子不对（比如多行）：不启动、不发给后台，内容不出现在输出里", async () => {
  const { speakmore, output, daemon } = harness({
    daemon: fakeDaemon({ running: READY }),
    secrets: ["line-one-SECRET\nline-two-SECRET"],
  });
  assert.equal(await speakmore("key"), 1);
  assert.deepEqual(daemon.calls, []);
  assert.match(output.err, /这把 key 里有空格或换行/);
  assert.doesNotMatch(output.out + output.err, /SECRET/);
});

test("key 后面直接跟着一把 key：不照做，也不把它再打一遍，提醒这样写会进 shell 历史", async () => {
  const { speakmore, output, daemon, asked } = harness({ daemon: fakeDaemon({ running: READY }) });
  assert.equal(await speakmore("key", "AIza-typed-SECRET"), 2);
  assert.deepEqual(daemon.calls, []);
  assert.equal(asked.length, 0);
  assert.match(output.err, /历史/);
  assert.doesNotMatch(output.out + output.err, /SECRET/);
});

test("key --forget：由正在运行的主进程删除指定的 key", async () => {
  const { speakmore, daemon, output } = harness({ daemon: fakeDaemon({ running: READY }) });
  assert.equal(await speakmore("key", "deepseek", "--forget"), 0);
  assert.deepEqual(daemon.requests, [{ cmd: "forget-key", params: { provider: "deepseek" } }]);
  assert.match(output.out, /已经删掉/);
});

// ---------- 设置 ----------

test("config：列出每一项和文件位置", async () => {
  const { speakmore, output } = harness();
  assert.equal(await speakmore("config"), 0);
  assert.match(output.out, /hotkey\.dictate\s+\[\]\s+默认/);
  assert.match(output.out, /hotkey\.correct\s+\[\]\s+默认/);
  assert.match(output.out, /「听写」的快捷键：两键以内的任意组合，写法见 README/);
  assert.ok(output.out.includes(paths.settingsFile), output.out);
});

test("config set：存进文件；在运行的话重启让它生效", async () => {
  const { speakmore, output, daemon } = harness({ daemon: fakeDaemon({ running: READY }) });
  assert.equal(await speakmore("config", "set", "acceleration", "cpu"), 0);
  assert.deepEqual(JSON.parse(readFileSync(paths.settingsFile, "utf8")), { acceleration: "cpu" });
  assert.deepEqual(daemon.calls.slice(0, 2), ["stop", "start"]);
  assert.match(output.out, /acceleration 改成了 cpu/);
  assert.match(output.out, /已经生效/);

  const idle = harness();
  assert.equal(await idle.speakmore("config", "set", "acceleration", "cpu"), 0);
  assert.deepEqual(idle.daemon.calls, []);
  assert.match(idle.output.out, /下次启动生效/);
});

test("config set：还没启动过时先建目录", async () => {
  rmSync(dir, { recursive: true });
  const { speakmore } = harness();
  assert.equal(await speakmore("config", "set", "hotkey.dictate", OTHER_HOTKEY), 0);
  assertOwnerOnlyDir(paths.configDir);
});

test("config set：填错时说哪里不对，不动文件，以 2 退出", async () => {
  const { speakmore, output } = harness();
  assert.equal(await speakmore("config", "set", "hotkey.dictate", "caps_lock"), 2);
  assert.match(output.err, /hotkey\.dictate 写的是 "caps_lock"，不认识的键 "caps_lock"/);
  assert.equal(existsSync(paths.settingsFile), false);
  // 写法对、这个系统上不让绑的（check）：同样不存
  assert.equal(await speakmore("config", "set", "hotkey.dictate", "ControlRight+KeyC"), 2);
  // Mac 上写"右⌃ C"，Windows 上写"右 Ctrl+C"
  assert.match(output.err, /右(⌃ | Ctrl\+)C：(⌃|Ctrl) 加打字的键/);
  assert.equal(existsSync(paths.settingsFile), false);
  assert.equal(await speakmore("config", "set", "hotkey"), 2);
  assert.equal(await speakmore("config", "dance"), 2);
});

test("config set：这一项正被环境变量盖着时提醒一句", async () => {
  const { speakmore, output } = harness({ env: { SPEAKMORE_HOTKEY_DICTATE: "right_option" } });
  assert.equal(await speakmore("config", "set", "hotkey.dictate", OTHER_HOTKEY), 0);
  assert.match(output.out, /环境变量 SPEAKMORE_HOTKEY_DICTATE 现在设着/);
});

test("热键：config set hotkey.<动作> 存成列表，后台当场换（reload-hotkeys），不重启", macOnly, async () => {
  const { speakmore, output, daemon } = harness({ daemon: fakeDaemon({ running: READY }) });
  assert.equal(await speakmore("config", "set", "hotkey.dictate", '["Fn","ControlRight+F13"]'), 0);
  assert.deepEqual(JSON.parse(readFileSync(paths.settingsFile, "utf8")), {
    "hotkey.dictate": ["Fn", "ControlRight+F13"],
  });
  assert.deepEqual(daemon.calls, ["reload-hotkeys"]);
  assert.match(output.out, /hotkey\.dictate 改成了 \["Fn","ControlRight\+F13"\]。\n注意：/);
  assert.match(output.out, /已经生效，不用重启/);
  // 能存但要提醒的照存，把提醒说出来
  assert.match(output.out, /注意：fn：地球仪键在系统设置里/);
  assert.equal(await speakmore("config", "set", "hotkey.cancel", "F14"), 0);
  assert.deepEqual(JSON.parse(readFileSync(paths.settingsFile, "utf8"))["hotkey.cancel"], ["F14"]);
});

test("按动作目录逐个动作：config set hotkey.<动作> 都是当场换（LIVE 表里有它），不重启", async () => {
  for (const action of ACTIONS) {
    const name = settingNameOf(action);
    const { speakmore, daemon } = harness({ daemon: fakeDaemon({ running: READY }) });
    assert.equal(await speakmore("config", "set", name, SETTINGS[name].default), 0, name);
    assert.deepEqual(daemon.calls, ["reload-hotkeys"], name);
  }
});

test("热键：旧按键 id 照样认（0.13 以前的写法），回话里写的是新名字和新写法", async () => {
  const { speakmore, output } = harness();
  assert.equal(await speakmore("config", "set", "hotkey.dictate", "right_control"), 0);
  assert.deepEqual(JSON.parse(readFileSync(paths.settingsFile, "utf8")), { "hotkey.dictate": ["ControlRight"] });
  assert.match(output.out, /hotkey\.dictate 改成了 \["ControlRight"\]/);
  assert.equal(await speakmore("config", "unset", "hotkey.dictate"), 0);
  assert.match(output.out, /hotkey\.dictate 回到了默认值 \[\]/);
  assert.deepEqual(JSON.parse(readFileSync(paths.settingsFile, "utf8")), {});
});

test("热键当场换的时候：后台被环境变量盖着就说清楚；旧版本的后台不认这条命令时说要重启", async () => {
  const overridden = harness({
    daemon: fakeDaemon({
      running: READY,
      reloadHotkeys: () => ({ "hotkey.dictate": '["F13"]', env: { "hotkey.dictate": "SPEAKMORE_HOTKEY" } }),
    }),
  });
  assert.equal(await overridden.speakmore("config", "set", "hotkey.dictate", "ControlRight"), 0);
  assert.match(overridden.output.out, /正在运行的 SpeakMore 用的还是F13：启动它的环境里设着 SPEAKMORE_HOTKEY/);

  const old = harness({
    daemon: fakeDaemon({
      running: READY,
      reloadHotkeys: () => {
        throw new Error("不认识的命令：reload-hotkeys");
      },
    }),
  });
  assert.equal(await old.speakmore("config", "set", "hotkey.dictate", "ControlRight"), 0);
  assert.match(old.output.out, /旧版本，不会当场换：运行 speakmore restart/);
});

test("config set 是不检查的后门：模式那一层管的几项照写，说平时用哪个命令换", async () => {
  const { speakmore, output } = harness();
  assert.equal(await speakmore("config", "set", "transcriber", "sensevoice-small-q8"), 0);
  assert.equal(saved("transcriber"), "sensevoice-small-q8");
  assert.match(output.out, /平时用 speakmore transcriber 换.*config set 不检查/);
  // 只有 config set 能改的几项不提别的命令
  const plain = harness();
  assert.equal(await plain.speakmore("config", "set", "acceleration", "cpu"), 0);
  assert.doesNotMatch(plain.output.out, /平时用|才用上/);
  assert.equal(await plain.speakmore("config", "set", "hotkey.dictate", OTHER_HOTKEY), 0);
  assert.doesNotMatch(plain.output.out, /平时用|才用上/);
});

test("config set 把 local 的第一跳改成没下载的：重启后说还没下载、怎么下，不替用户下", async () => {
  const missing = { ...LOCAL_READY, localModel: { state: "missing", model: "qwen3-asr-0.6b-q8" } };
  const { speakmore, output, daemon } = harness({ daemon: fakeDaemon({ running: LOCAL_READY, afterStart: missing }) });
  assert.equal(await speakmore("config", "set", "transcriber", "qwen3-asr-0.6b-q8"), 0);
  assert.match(
    output.out,
    /Qwen3-ASR 0\.6B \(Q8_0\) 还没下载：先运行 speakmore transcriber download qwen3-asr-0\.6b-q8/,
  );
  assert.ok(!daemon.calls.includes("download-model"));
});

test("config unset：回到默认值", async () => {
  const { speakmore, output } = harness();
  await speakmore("config", "set", "acceleration", "cpu");
  assert.equal(await speakmore("config", "unset", "acceleration"), 0);
  assert.deepEqual(JSON.parse(readFileSync(paths.settingsFile, "utf8")), {});
  assert.match(output.out, /acceleration 回到了默认值 auto/);
});

// ---------- 主题 ----------

test("theme：列出有哪几套，标出现在用的是哪套、怎么换", async () => {
  const { speakmore, output, daemon } = harness();
  assert.equal(await speakmore("theme"), 0);
  assert.match(output.out, /● ink\s+墨/);
  assert.match(output.out, / {4}cinnabar\s+朱砂/);
  assert.match(output.out, / {4}indigo\s+靛青/);
  assert.match(output.out, /现在用的是墨（ink）.*默认/);
  assert.match(output.out, /speakmore theme cinnabar/);
  assert.deepEqual(daemon.calls, []);
});

test("theme <名字>：存进设置；在运行的话让它当场换，不重启；写 id 或写中文名都行", async () => {
  const { speakmore, output, daemon } = harness({ daemon: fakeDaemon({ running: READY }) });
  assert.equal(await speakmore("theme", "朱砂"), 0);
  assert.deepEqual(JSON.parse(readFileSync(paths.settingsFile, "utf8")), { theme: "cinnabar" });
  assert.deepEqual(daemon.calls, ["reload-theme"]);
  assert.match(output.out, /主题换成了朱砂（cinnabar）/);
  assert.match(output.out, /已经生效/);

  assert.equal(await speakmore("theme"), 0);
  assert.match(output.out, /● cinnabar\s+朱砂/);
  assert.match(output.out, /现在用的是朱砂（cinnabar）.*存在设置文件里/);

  const idle = harness();
  assert.equal(await idle.speakmore("theme", "indigo"), 0);
  assert.deepEqual(idle.daemon.calls, []);
  assert.match(idle.output.out, /下次启动生效/);
});

test("theme：没有的那一套不存，说有哪几套，以 2 退出；多写了参数也是", async () => {
  const { speakmore, output, daemon } = harness({ daemon: fakeDaemon({ running: READY }) });
  assert.equal(await speakmore("theme", "neon"), 2);
  assert.match(output.err, /ink \/ cinnabar \/ indigo/);
  assert.equal(existsSync(paths.settingsFile), false);
  assert.equal(await speakmore("theme", "ink", "cinnabar"), 2);
  assert.deepEqual(daemon.calls, []);
});

test("theme：环境变量盖着时提醒；正在运行的那个带着环境变量启动的话，照实说它用的还是哪套", async () => {
  const daemon = fakeDaemon({ running: READY, reloadTheme: () => ({ theme: "indigo" }) });
  const { speakmore, output } = harness({ daemon, env: { SPEAKMORE_THEME: "indigo" } });
  assert.equal(await speakmore("theme", "cinnabar"), 0);
  assert.match(output.out, /环境变量 SPEAKMORE_THEME 现在设着/);
  assert.doesNotMatch(output.out, /已经生效/);
  assert.match(output.out, /用的还是靛青（indigo）.*SPEAKMORE_THEME/);
});

test("theme：正在运行的是不认识这条命令的旧版本：设置照存，说重启之后才换", async () => {
  const daemon = fakeDaemon({
    running: READY,
    reloadTheme: () => {
      throw new Error('不认识的命令："reload-theme"');
    },
  });
  const { speakmore, output } = harness({ daemon });
  assert.equal(await speakmore("theme", "cinnabar"), 0);
  assert.deepEqual(JSON.parse(readFileSync(paths.settingsFile, "utf8")), { theme: "cinnabar" });
  assert.doesNotMatch(output.out, /已经生效/);
  assert.match(output.out, /旧版本.*speakmore restart/);
});

test("config set theme / config unset theme：和 theme 命令一样当场换，不重启", async () => {
  const { speakmore, output, daemon } = harness({ daemon: fakeDaemon({ running: READY }) });
  assert.equal(await speakmore("config", "set", "theme", "indigo"), 0);
  assert.deepEqual(daemon.calls, ["reload-theme"]);
  assert.match(output.out, /theme 改成了 indigo/);
  assert.match(output.out, /已经生效/);
  assert.equal(await speakmore("config", "unset", "theme"), 0);
  assert.deepEqual(daemon.calls, ["reload-theme", "reload-theme"]);
  assert.match(output.out, /theme 回到了默认值 ink/);
});

// ---------- 界面语言 ----------

test("英文：帮助、面板、用错了时的说法都是英文的", async () => {
  const { speakmore, output } = harness({ daemon: fakeDaemon({ running: READY }), locale: "en" });
  assert.equal(await speakmore("help"), 0);
  assert.match(output.out, /^SpeakMore: press a hotkey, speak/);
  assert.match(output.out, /speakmore theme <name> +Switch theme \(ink Ink \/ cinnabar Cinnabar \/ indigo Indigo\)/);
  assert.match(output.out, /latest 20 by default/);

  assert.equal(await speakmore("status"), 0);
  assert.match(output.out, /SpeakMore 0\.1\.1 · running/);
  assert.match(output.out, /press Meta\+H to start talking/);
  assert.match(output.out, /Recording +✓ pcm/);
  assert.doesNotMatch(output.out, /Input Monitoring|Accessibility|iTerm/);

  assert.equal(await speakmore("frobnicate"), 2);
  assert.match(output.err, /There's no command called frobnicate\.\nRun speakmore help to see all commands\./);
  assert.doesNotMatch(output.out + output.err, /[\u4e00-\u9fff]/);
});

test("英文：后台报上来的原因（msg）按命令行的语言翻；0.5 以前的后台报的中文原话照原样", async () => {
  const problem = {
    key: "model.rejected",
    params: { provider: "DeepSeek", said: "models/deepseek-nope is not found" },
  };
  const fresh = {
    ...READY,
    key: { state: "rejected", source: "stored", cause: "other", problem },
    summary: {
      ready: false,
      missing: [{ key: "setup.missing.check", params: { provider: "DeepSeek" } }],
      blocker: null,
      degraded: null,
    },
  };
  const { speakmore, output } = harness({ daemon: fakeDaemon({ running: fresh }), locale: "en" });
  assert.equal(await speakmore("status"), 1);
  assert.match(output.out, /Missing: DeepSeek check\./);
  assert.match(output.out, /Check failed: DeepSeek rejected the request: models\/deepseek-nope is not found\./);

  const old = harness({ daemon: fakeDaemon({ running: WRONG_MODEL }), locale: "en" });
  assert.equal(await old.speakmore("status"), 1);
  assert.match(old.output.out, /Missing: DeepSeek 验证\./);
});

test("config set language：存进设置；在运行的话让它当场换，不重启；没在运行就下次启动生效", async () => {
  const { speakmore, output, daemon } = harness({ daemon: fakeDaemon({ running: READY }) });
  assert.equal(await speakmore("config", "set", "language", "zh_cn"), 0);
  assert.deepEqual(JSON.parse(readFileSync(paths.settingsFile, "utf8")), { language: "zh-CN" });
  assert.deepEqual(daemon.calls, ["reload-language"]);
  assert.match(output.out, /language 改成了 zh-CN。\n已经生效，不用重启/);
  assert.equal(await speakmore("config", "unset", "language"), 0);
  assert.deepEqual(daemon.calls, ["reload-language", "reload-language"]);
  assert.match(output.out, /language 回到了默认值 system/);

  const idle = harness();
  assert.equal(await idle.speakmore("config", "set", "language", "en"), 0);
  assert.deepEqual(idle.daemon.calls, []);
  assert.match(idle.output.out, /下次启动生效/);

  assert.equal(await idle.speakmore("config", "set", "language", "fr"), 2);
  assert.match(idle.output.err, /system \/ en \/ zh-CN \/ zh-TW/);
});

test("config set language：环境变量盖着时照实说它用的还是哪种；旧版本的后台说要重启", async () => {
  const pinned = fakeDaemon({ running: READY, reloadLanguage: () => ({ language: "en" }) });
  const { speakmore, output } = harness({ daemon: pinned, env: { SPEAKMORE_LANGUAGE: "en" } });
  assert.equal(await speakmore("config", "set", "language", "zh-CN"), 0);
  assert.match(output.out, /环境变量 SPEAKMORE_LANGUAGE 现在设着/);
  assert.match(output.out, /用的还是English：.*SPEAKMORE_LANGUAGE/);

  const legacy = fakeDaemon({
    running: READY,
    reloadLanguage: () => {
      throw new Error('不认识的命令："reload-language"');
    },
  });
  const old = harness({ daemon: legacy });
  assert.equal(await old.speakmore("config", "set", "language", "en"), 0);
  assert.match(old.output.out, /旧版本.*speakmore restart/);
});

test("面板里写着界面语言：跟随系统时带上实际用的那种", async () => {
  const running = { ...READY, language: "system", locale: "en" };
  const { speakmore, output } = harness({ daemon: fakeDaemon({ running }) });
  assert.equal(await speakmore("status"), 0);
  assert.match(output.out, /语言 +跟随系统 · English/);
  const english = harness({
    daemon: fakeDaemon({ running: { ...READY, language: "zh-CN", locale: "zh-CN" } }),
    locale: "en",
  });
  assert.equal(await english.speakmore("status"), 0);
  assert.match(english.output.out, /Language +简体中文/);
});

test("面板里写着正在用的主题", async () => {
  const { speakmore, output } = harness({ daemon: fakeDaemon({ running: { ...READY, theme: "cinnabar" } }) });
  assert.equal(await speakmore("status"), 0);
  assert.match(output.out, /主题\s+朱砂（cinnabar）/);
});

test("设置文件被改坏时，任何命令都先把这件事说清楚", async () => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(paths.settingsFile, "{ 坏了");
  const { speakmore, output, daemon } = harness();
  assert.equal(await speakmore(), 2);
  assert.match(output.err, /settings\.json/);
  assert.deepEqual(daemon.calls, []);
});

// ---------- 历史 ----------

function seedHistory() {
  const history = openHistory(paths.historyDb);
  const entry = (id, createdAt, refinedText) => ({
    id,
    status: "completed",
    refinedText,
    error: null,
    duration: 4,
    audioFile: null,
    createdAt,
  });
  history.add(entry("a", "2026-10-12T01:05:00.000Z", "昨天说的"));
  history.add(entry("b", "2026-10-13T06:32:00.000Z", "今天说的"));
  history.close();
}

test("history：一次都没用过时说一句，不凭空建库", async () => {
  const { speakmore, output } = harness();
  assert.equal(await speakmore("history"), 0);
  assert.match(output.out, /还没有听写内容/);
  assert.equal(existsSync(paths.historyDb), false);
});

test("history：按天分组列出来；-n 限制条数；后台应用在不在运行都能看", async () => {
  seedHistory();
  const all = harness();
  assert.equal(await all.speakmore("history"), 0);
  assert.match(all.output.out, /今天 · 10月13日\n {2}14:32 .*今天说的\n\n昨天 · 10月12日\n {2}09:05 .*昨天说的/s);
  assert.deepEqual(all.daemon.calls, []);

  const one = harness();
  assert.equal(await one.speakmore("history", "-n", "1"), 0);
  assert.doesNotMatch(one.output.out, /昨天说的/);
  assert.match(one.output.out, /显示最近 1 条，共 2 条/);
});

test("history --json：原样给出记录", async () => {
  seedHistory();
  const { speakmore, output } = harness();
  await speakmore("history", "--json");
  assert.deepEqual(
    JSON.parse(output.out).map((entry) => entry.refinedText),
    ["今天说的", "昨天说的"],
  );
});

test("history --json：录音给完整路径，满七天后即使文件仍在也不提供路径", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-13T06:32:00.000Z") });
  const audioFile = "0b6f1c1e-5a44-4f0e-9d0b-2f9f3a1c7e55.wav";
  mkdirSync(paths.recordingsDir, { recursive: true });
  writeFileSync(join(paths.recordingsDir, audioFile), "wav");
  const history = openHistory(paths.historyDb);
  history.add({
    id: "a",
    status: "failed",
    refinedText: "",
    error: "超时",
    duration: 3,
    audioFile,
    createdAt: "2026-10-13T06:32:00.000Z",
  });
  history.close();
  const { speakmore, output } = harness();
  await speakmore("history", "--json");
  const [row] = JSON.parse(output.out);
  assert.equal(row.audioLocalPath, join(paths.recordingsDir, audioFile));
  assert.equal("audioFile" in row, false);
  t.mock.timers.tick(7 * 86400000);
  const expired = harness();
  await expired.speakmore("history", "--json");
  assert.equal(JSON.parse(expired.output.out)[0].audioLocalPath, null);
});

test("history -n 要是正整数", async () => {
  const { speakmore, output } = harness();
  assert.equal(await speakmore("history", "-n", "abc"), 2);
  assert.match(output.err, /-n/);
});

test("status 不再把最近听写当作累计，今天只计最近 20 条", async () => {
  seedHistory();
  const before = harness({ daemon: fakeDaemon({ running: READY }) });
  await before.speakmore("status");
  assert.doesNotMatch(before.output.out, /累计/);
  assert.match(before.output.out, /今天（最近 20 条）/);
  const json = harness({ daemon: fakeDaemon({ running: READY }) });
  await json.speakmore("status", "--json");
  assert.ok(!("total" in JSON.parse(json.output.out).stats));
});

// ---------- 用量 ----------

/** 记一笔账：今天那句话调了一次 DeepSeek */
function seedCall() {
  const history = openHistory(paths.historyDb);
  history.addCall({
    purpose: "polish",
    audioId: "b",
    provider: "deepseek",
    model: "deepseek-flash",
    inputTokens: 1390,
    audioTokens: 25,
    cachedTokens: 0,
    outputTokens: 4,
    thinkingTokens: 0,
    latencyMs: 1700,
    createdAt: "2026-10-13T06:32:00.000Z",
  });
  history.close();
}

test("usage：一次都没用过时说一句，不凭空建库", async () => {
  const { speakmore, output } = harness();
  assert.equal(await speakmore("usage"), 0);
  assert.match(output.out, /还没有用量记录/);
  assert.equal(existsSync(paths.historyDb), false);
});

test("usage：列出多少 token、模型多久回话；后台应用不在运行也能看", async () => {
  seedHistory();
  seedCall();
  const { speakmore, output, daemon } = harness();
  assert.equal(await speakmore("usage"), 0);
  assert.deepEqual(
    output.out
      .trim()
      .split("\n")
      .map((line) => line.trim().replace(/\s+/g, " ")),
    [
      "模型提供方 / 型号 本月 累计 本月等待时间中位数",
      "DeepSeek deepseek-flash 润色 1 次 · 1390 / 4 润色 1 次 · 1390 / 4 1700 ms",
      "润色包含纠正和试一试，token 按输入 / 输出列出。",
      "次数含失败的调用，等待时间中位数只算成功的。",
    ],
  );
  assert.deepEqual(daemon.calls, []);
});

test("usage --json：原样给出报表；还没有历史库时列表为空", async () => {
  const empty = harness();
  await empty.speakmore("usage", "--json");
  assert.deepEqual(JSON.parse(empty.output.out), { models: [] });

  seedHistory();
  seedCall();
  const { speakmore, output } = harness();
  await speakmore("usage", "--json");
  const report = JSON.parse(output.out);
  assert.deepEqual(report.models[0].total, {
    transcriptions: 0,
    audioSeconds: 0,
    polishes: 1,
    inputTokens: 1390,
    outputTokens: 4,
  });
  assert.equal(report.models[0].medianMs, 1700);
  assert.equal(report.models[0].model, "deepseek-flash");
});

test("usage 不收别的参数", async () => {
  const { speakmore, output } = harness();
  assert.equal(await speakmore("usage", "today"), 2);
  assert.match(output.err, /speakmore usage/);
});

// ---------- 其余 ----------

test("logs：把日志文件的最后几行打出来，-f 一直跟着；还没有日志时照实说", async () => {
  const empty = harness();
  assert.equal(await empty.speakmore("logs"), 0);
  assert.match(empty.output.out, /还没有日志/);

  mkdirSync(dirname(paths.logFile), { recursive: true });
  writeFileSync(paths.logFile, "{}\n");
  const { speakmore, tails } = harness();
  await speakmore("logs");
  await speakmore("logs", "-n", "5", "-f");
  assert.deepEqual(tails, [
    { file: paths.logFile, lines: 40, follow: false },
    { file: paths.logFile, lines: 5, follow: true },
  ]);
});

test("help 和 --help 列出全部命令；--version 给版本号", async () => {
  for (const argv of [["help"], ["--help"], ["-h"]]) {
    const { speakmore, output } = harness();
    assert.equal(await speakmore(...argv), 0);
    for (const command of [
      "start",
      "stop",
      "restart",
      "status",
      "key",
      "config",
      "history",
      "usage",
      "logs",
      "toggle",
      "theme",
      "purge",
    ]) {
      assert.match(output.out, new RegExp(`speakmore ${command}`));
    }
  }
  const { speakmore, output } = harness();
  assert.equal(await speakmore("--version"), 0);
  assert.equal(output.out.trim(), "0.1.1");
});

test("不认识的命令和不认识的选项：说一声并指向 help，以 2 退出", async () => {
  const { speakmore, output, daemon } = harness();
  assert.equal(await speakmore("dance"), 2);
  assert.match(output.err, /dance/);
  assert.match(output.err, /speakmore help/);
  assert.equal(await speakmore("status", "--loud"), 2);
  assert.deepEqual(daemon.calls, []);
});

// ---------- 模型 ----------

test("英文时每个命令的输出里都没有漏翻的中文（用户自己说的话除外）", async () => {
  const history = openHistory(paths.historyDb);
  history.add({
    id: "a",
    status: "completed",
    refinedText: "Let's meet at 9:30.",
    error: null,
    duration: 4,
    audioFile: null,
    createdAt: "2026-10-13T06:32:00.000Z",
  });
  history.add({
    id: "b",
    status: "failed",
    refinedText: "",
    error: null,
    duration: 75,
    audioFile: null,
    createdAt: "2026-10-12T06:32:00.000Z",
  });
  history.addCall({
    purpose: "polish",
    audioId: "a",
    provider: "deepseek",
    model: "deepseek-flash",
    inputTokens: 1390,
    audioTokens: 25,
    cachedTokens: 0,
    outputTokens: 4,
    thinkingTokens: 0,
    latencyMs: 1700,
    createdAt: "2026-10-13T06:32:00.000Z",
  });
  history.addCall({
    purpose: "try",
    audioId: null,
    provider: "openai",
    model: "gpt-unknown",
    inputTokens: 10,
    audioTokens: 0,
    cachedTokens: 0,
    outputTokens: 1,
    thinkingTokens: 0,
    latencyMs: 900,
    createdAt: "2026-10-13T06:33:00.000Z",
  });
  history.close();
  const missing = { ...NO_PERMISSIONS, summary: { ...NO_PERMISSIONS.summary, missing: [], blocker: null } };
  const commands = [
    [["status"], READY],
    [["status"], missing],
    [["status"], null],
    [["config"], READY],
    [["theme"], READY],
    [["usage"], null],
    [["history"], null],
    [["logs"], null],
    [["stop"], READY],
    [["settings"], null],
    [["key", "--forget", "bailian"], READY],
    [["purge"], null],
    [["transcriber"], READY],
    [["polish"], READY],
    [["polish", "custom/m"], READY],
    [["history", "extra"], null],
  ];
  for (const [argv, running] of commands) {
    const { speakmore, output } = harness({ daemon: fakeDaemon({ running }), locale: "en", interactive: false });
    await speakmore(...argv);
    assert.doesNotMatch(output.out + output.err, /[一-鿿]/, argv.join(" "));
  }
});

// ---------- 模式，和各模式里的模型 ----------

const saved = (name) => resolveSettings({ file: paths.settingsFile, env: {} })[name].value;
/** 正在 local 模式的后台 */
const LOCAL_READY = {
  ...READY,
  keys: { deepseek: "stored" },
  provider: "deepseek",
  mode: "local",
  transcriber: "qwen3-asr-0.6b-q8",
  polish: "deepseek/deepseek-flash",
  localModel: { state: "ready", model: "qwen3-asr-0.6b-q8", backend: "MTL0" },
};

test("transcriber：列出本机转写模型（第一跳），大小、下载过没有、在下的进度，现在用的打一个点；最后说本机下了几个、怎么下载删除", async () => {
  haveModel("sensevoice-small-q8");
  const { speakmore, output } = harness({ env: { SPEAKMORE_TRANSCRIBER: "qwen3-asr-0.6b-q8" } });
  assert.equal(await speakmore("transcriber"), 0);

  assert.match(output.out, /● qwen3-asr-0\.6b-q8\s+Qwen3-ASR 0\.6B \(Q8_0\)\s+850 MB\s+还没下载/);
  assert.match(output.out, /sensevoice-small-q8\s+SenseVoice Small \(Q8_0\)\s+253 MB\s+已下载/);
  assert.match(output.out, /本机已下载 1 \/ 2 个，共 253 MB · 磁盘剩余 /);
  assert.match(output.out, /换一个：speakmore transcriber sensevoice-small-q8/);
  assert.match(output.out, /下载：speakmore transcriber download qwen3-asr-0\.6b-q8 · 停下：cancel · 删除：delete/);

  // 后台在运行：以它报的为准（正在下的进度、上次没下下来的）
  const total = downloadSize(findModel("qwen3-asr-0.6b-q8"));
  const running = {
    ...LOCAL_READY,
    localModels: [
      {
        id: "qwen3-asr-0.6b-q8",
        installed: false,
        download: { received: total / 4, total },
        partial: 0,
        problem: null,
      },
      {
        id: "sensevoice-small-q8",
        installed: false,
        download: null,
        partial: 0,
        problem: "SenseVoice 没下下来：断网了",
      },
    ],
  };
  const busy = harness({ daemon: fakeDaemon({ running }) });
  assert.equal(await busy.speakmore("transcriber"), 0);
  assert.match(busy.output.out, /qwen3-asr-0\.6b-q8.*下载中 25%/);
  assert.match(busy.output.out, /sensevoice-small-q8.*没下下来\n(.*\n){2}.*断网了/);
});

test("transcriber <模型>：不用 key，让在运行的那个当场换；写错了以 2 退出说能填什么", async () => {
  haveModel("sensevoice-small-q8");
  const daemon = fakeDaemon({ running: LOCAL_READY });
  const { speakmore, output, asked } = harness({ daemon });
  assert.equal(await speakmore("transcriber", "sensevoice-small-q8"), 0);
  assert.deepEqual(daemon.requests.at(-1), { cmd: "set-transcriber", params: { transcriber: "sensevoice-small-q8" } });
  assert.equal(asked.length, 0);
  assert.match(output.out, /转文字的模型换成了 sensevoice-small-q8/);

  const wrong = harness();
  assert.equal(await wrong.speakmore("transcriber", "deepseek"), 2);
  assert.match(wrong.output.err, /qwen3-asr-0\.6b-q8/);
});

// ---------- 本机模型：下载、停下、删除 ----------

/**
 * 会下载的后台：download-model 之后每看一次状态前进一截，第二次看时下好了（outcome 为 "fail" 时报没下下来）。
 * delete-model 照内核的规矩：正在用的（local 模式的第一跳）不让删
 */
function modelDaemon({ running = LOCAL_READY, outcome = "finish" } = {}) {
  const daemon = fakeDaemon({ running });
  const total = (id) => downloadSize(findModel(id));
  const views = new Map();
  const view = (id) =>
    views.get(id) ?? {
      id,
      installed: existsSync(join(paths.modelsDir, id, ".complete.json")),
      download: null,
      partial: 0,
      problem: null,
    };
  const polls = new Map();
  const status = daemon.status;
  daemon.status = async (params) => {
    const current = await status.call(daemon, params);
    if (current === null) return null;
    for (const [id, count] of polls) {
      polls.set(id, count + 1);
      if (count >= 1) {
        polls.delete(id);
        if (outcome === "finish") {
          haveModel(id);
          views.delete(id);
        } else views.set(id, { ...view(id), download: null, problem: `${id} 没下下来：${outcome}` });
      }
    }
    return { ...current, localModels: ["qwen3-asr-0.6b-q8", "sensevoice-small-q8"].map(view) };
  };
  const request = daemon.request;
  daemon.request = async (cmd, params) => {
    if (cmd === "download-model") {
      daemon.calls.push(cmd);
      daemon.requests.push({ cmd, params });
      views.set(params.id, {
        ...view(params.id),
        download: { received: total(params.id) / 2, total: total(params.id) },
      });
      polls.set(params.id, 0);
      return { ok: true };
    }
    if (cmd === "cancel-download") {
      daemon.calls.push(cmd);
      polls.delete(params.id);
      views.delete(params.id);
      return { ok: true };
    }
    if (cmd === "delete-model") {
      daemon.calls.push(cmd);
      const current = daemon.current;
      if (current.mode === "local" && current.transcriber === params.id) {
        return { ok: false, problem: `${params.id} 正在用，删不了：先换一个模型` };
      }
      rmSync(join(paths.modelsDir, params.id), { recursive: true, force: true });
      return { ok: true };
    }
    return request.call(daemon, cmd, params);
  };
  return daemon;
}

test("transcriber <模型>：要换的还没下载时先问；答是就交给后台下完再换，进度一截一截说", async () => {
  const daemon = modelDaemon();
  const { speakmore, output, confirmed } = harness({ daemon, confirms: [true] });
  assert.equal(await speakmore("transcriber", "sensevoice-small-q8"), 0);
  assert.match(confirmed[0], /SenseVoice Small \(Q8_0\) 还没下载（253 MB，从魔搭下）。现在下载吗/);
  assert.match(output.out, /交给后台下了：按 Ctrl-C 只是不看进度/);
  assert.match(output.out, /下载中 50%/);
  assert.match(output.out, /SenseVoice Small \(Q8_0\) 下好了/);
  assert.deepEqual(daemon.requests.at(-1), { cmd: "set-transcriber", params: { transcriber: "sensevoice-small-q8" } });
});

test("transcriber <模型>：不想下就不下也不换；不能问时说先运行哪条命令；没下下来时不换", async () => {
  const declined = harness({ daemon: modelDaemon(), confirms: [false] });
  assert.equal(await declined.speakmore("transcriber", "sensevoice-small-q8"), 1);
  assert.match(declined.output.out, /没有下载，也没有换/);
  assert.ok(!declined.daemon.calls.includes("download-model") && !declined.daemon.calls.includes("set-transcriber"));

  const quiet = harness({ daemon: modelDaemon(), interactive: false });
  assert.equal(await quiet.speakmore("transcriber", "sensevoice-small-q8"), 1);
  assert.match(quiet.output.err, /还没下载：先运行 speakmore transcriber download sensevoice-small-q8/);

  const failing = harness({ daemon: modelDaemon({ outcome: "断网了" }), confirms: [true] });
  assert.equal(await failing.speakmore("transcriber", "sensevoice-small-q8"), 1);
  assert.match(failing.output.err, /没下下来：断网了/);
  assert.ok(!failing.daemon.calls.includes("set-transcriber"));
});

test("transcriber download：用户自己点的，不再问；后台没在运行就在命令行这个进程里下；已经下好的直说", async () => {
  const idle = harness();
  assert.equal(await idle.speakmore("transcriber", "download", "qwen3-asr-0.6b-q8"), 0);
  assert.deepEqual(idle.local.downloads, ["qwen3-asr-0.6b-q8"]);
  assert.deepEqual(idle.local.sources, ["cn"]);
  assert.match(idle.output.out, /下载 Qwen3-ASR 0\.6B \(Q8_0\)（850 MB，从魔搭）/);
  assert.match(idle.output.out, /下好了/);
  assert.equal(idle.confirmed.length, 0);

  const again = harness();
  assert.equal(await again.speakmore("transcriber", "download", "qwen3-asr-0.6b-q8"), 0);
  assert.match(again.output.out, /已经下载好了/);
  assert.deepEqual(again.local.downloads, []);

  const failing = harness({ modelDownload: "磁盘写不进去" });
  assert.equal(await failing.speakmore("transcriber", "download", "sensevoice-small-q8"), 1);
  assert.match(failing.output.err, /没下下来：磁盘写不进去/);

  const wrong = harness();
  assert.equal(await wrong.speakmore("transcriber", "download"), 2);
  assert.equal(await wrong.speakmore("transcriber", "download", "deepseek"), 2);
});

test("transcriber check：显示样本原文、转写结果和耗时；不写就查现在选的", async () => {
  haveModel();
  const daemon = modelDaemon();
  const request = daemon.request;
  daemon.request = async (cmd, params, options) => {
    if (cmd !== "check-transcriber") return request.call(daemon, cmd, params, options);
    daemon.calls.push(cmd);
    daemon.requests.push({ cmd, params });
    if (params.id === "sensevoice-small-q8") {
      return { ok: false, problem: "SenseVoice Small (Q8_0) 还没下载（253 MB）：先下载再用" };
    }
    const said = "今天下午三点开会，记得带上电脑。";
    return { ok: true, said, text: said, transcribeMs: 312, loadMs: 1840, backend: "metal" };
  };
  const { speakmore, output } = harness({ daemon, env: { SPEAKMORE_TRANSCRIBER: "qwen3-asr-0.6b-q8" } });
  assert.equal(await speakmore("transcriber", "check"), 0);
  assert.deepEqual(daemon.requests.at(-1), { cmd: "check-transcriber", params: { id: "qwen3-asr-0.6b-q8" } });
  assert.match(output.out, /正在检查 Qwen3-ASR 0\.6B \(Q8_0\)/);
  assert.match(
    output.out,
    /能用。样本原文是「今天下午三点开会，记得带上电脑。」，模型输出「今天下午三点开会，记得带上电脑。」，用了 0\.3 秒/,
  );
  assert.match(output.out, /临时装上用了 1\.8 秒/);

  // 没下载的不去问后台，直接说怎么下
  const asked = daemon.calls.filter((cmd) => cmd === "check-transcriber").length;
  assert.equal(await speakmore("transcriber", "check", "sensevoice-small-q8"), 1);
  assert.match(output.err, /还没下载：先运行 speakmore transcriber download sensevoice-small-q8/);
  assert.equal(daemon.calls.filter((cmd) => cmd === "check-transcriber").length, asked);
  assert.equal(await speakmore("transcriber", "check", "deepseek"), 2);
  assert.equal(await speakmore("transcriber", "check", "qwen3-asr-0.6b-q8", "extra"), 2);
});

test("transcriber cancel：后台正在下的停下；没在下的直说", async () => {
  const daemon = modelDaemon();
  const { speakmore, output } = harness({ daemon });
  await daemon.request("download-model", { id: "sensevoice-small-q8" });
  assert.equal(await speakmore("transcriber", "cancel", "sensevoice-small-q8"), 0);
  assert.ok(daemon.calls.includes("cancel-download"));
  assert.match(output.out, /停下了 SenseVoice Small \(Q8_0\) 的下载/);
  assert.equal(await speakmore("transcriber", "cancel", "sensevoice-small-q8"), 0);
  assert.match(output.out, /没有在下载/);
});

test("transcriber delete：先确认；--yes 不问；不能问又没 --yes 时以 2 退出；正在用的删不了；没下载的不用删", async () => {
  haveModel("sensevoice-small-q8");
  const asked = harness({ daemon: modelDaemon(), confirms: [false] });
  assert.equal(await asked.speakmore("transcriber", "delete", "sensevoice-small-q8"), 1);
  assert.match(asked.confirmed[0], /删掉 SenseVoice Small \(Q8_0\)（253 MB）/);
  assert.match(asked.output.out, /没有删/);
  assert.ok(existsSync(join(paths.modelsDir, "sensevoice-small-q8")));

  const quiet = harness({ daemon: modelDaemon(), interactive: false });
  assert.equal(await quiet.speakmore("transcriber", "delete", "sensevoice-small-q8"), 2);
  assert.match(quiet.output.err, /--yes/);

  const sure = harness({ daemon: modelDaemon() });
  assert.equal(await sure.speakmore("transcriber", "delete", "sensevoice-small-q8", "--yes"), 0);
  assert.match(sure.output.out, /删掉了 SenseVoice Small \(Q8_0\)，腾出 253 MB/);
  assert.equal(existsSync(join(paths.modelsDir, "sensevoice-small-q8")), false);

  haveModel("qwen3-asr-0.6b-q8");
  const inUse = harness({ daemon: modelDaemon() });
  assert.equal(await inUse.speakmore("transcriber", "delete", "qwen3-asr-0.6b-q8", "--yes"), 1);
  assert.match(inUse.output.err, /正在用，删不了/);

  const nothing = harness();
  assert.equal(await nothing.speakmore("transcriber", "delete", "sensevoice-small-q8", "--yes"), 0);
  assert.match(nothing.output.out, /本来就没下载/);
});

test("transcriber delete：后台没在运行时自己删；设置里 local 模式用的就是它就不删", async () => {
  haveModel("sensevoice-small-q8");
  const idle = harness();
  assert.equal(await idle.speakmore("transcriber", "delete", "sensevoice-small-q8", "--yes"), 0);
  assert.deepEqual(idle.local.removed, ["sensevoice-small-q8"]);

  haveModel("qwen3-asr-0.6b-q8");

  const inUse = harness({ env: { SPEAKMORE_TRANSCRIBER: "qwen3-asr-0.6b-q8" } });
  assert.equal(await inUse.speakmore("transcriber", "delete", "qwen3-asr-0.6b-q8", "--yes"), 1);
  assert.match(inUse.output.err, /正在用，删不了/);
  assert.deepEqual(inUse.local.removed, []);
});

test("polish：列出润色的那几家（第二跳），各家能挑的模型、key 有没有，自定义服务怎么填", async () => {
  const { speakmore, output } = harness({
    daemon: fakeDaemon({ running: LOCAL_READY }),
    env: { SPEAKMORE_POLISH: "deepseek" },
  });
  assert.equal(await speakmore("polish"), 0);
  assert.match(output.out, /整理的模型/);
  assert.match(output.out, /● deepseek\s+DeepSeek\s+deepseek-flash\s+key 存着/);
  assert.match(output.out, /deepseek-v4-pro/);
  assert.match(output.out, /custom\s+自定义服务/);
  assert.match(output.out, /speakmore polish custom\/<模型名> --url <地址>/);
});

test("polish <厂商>/<模型>：有 key 就让在运行的那个当场换", async () => {
  const daemon = fakeDaemon({ running: LOCAL_READY });
  const { speakmore, output } = harness({ daemon });
  assert.equal(await speakmore("polish", "deepseek/deepseek-v4-pro"), 0);
  assert.deepEqual(daemon.requests.at(-1), { cmd: "set-polish", params: { polish: "deepseek/deepseek-v4-pro" } });
  assert.match(output.out, /整理的模型换成了 DeepSeek 的 deepseek-v4-pro/);
});

test("polish custom/<模型> --url <地址>：先问自定义服务的 key，连模型和地址一起验证，再换", async () => {
  const daemon = fakeDaemon({ running: LOCAL_READY });
  const { speakmore, asked } = harness({ daemon, secrets: ["sk-custom"] });
  assert.equal(await speakmore("polish", "custom/qwen3:8b", "--url", "http://127.0.0.1:11434/v1/chat/completions"), 0);
  // 自定义服务没有申请 key 的页面
  assert.doesNotMatch(asked[0], /申请/);
  assert.deepEqual(daemon.requests.find(({ cmd }) => cmd === "set-key").params, {
    key: "sk-custom",
    provider: "custom",
    changes: { polish: "custom/qwen3:8b", customPolishUrl: "http://127.0.0.1:11434/v1" },
  });
  assert.deepEqual(daemon.requests.at(-1), {
    cmd: "set-polish",
    params: { polish: "custom/qwen3:8b", customPolishUrl: "http://127.0.0.1:11434/v1" },
  });
});

test("polish custom/<模型> --url --params：额外参数规整后连模型和地址一起验证、一起换（issue #8）", async () => {
  const daemon = fakeDaemon({ running: LOCAL_READY });
  const { speakmore, output } = harness({ daemon, secrets: ["sk-custom"] });
  const params = '{ "max_completion_tokens": 1024 }';
  assert.equal(
    await speakmore("polish", "custom/gpt-5-mini", "--url", "https://router.example/v1", "--params", params),
    0,
  );
  const changes = {
    polish: "custom/gpt-5-mini",
    customPolishUrl: "https://router.example/v1",
    customParams: '{"max_completion_tokens":1024}',
  };
  assert.deepEqual(daemon.requests.find(({ cmd }) => cmd === "set-key").params.changes, changes);
  assert.deepEqual(daemon.requests.at(-1), { cmd: "set-polish", params: changes });
  assert.match(output.out, /整理的模型换成了 router\.example 的 gpt-5-mini/);
});

test("polish --params：写坏了、给的不是自定义服务，以 2 退出说清楚", async () => {
  const { speakmore, output } = harness();
  assert.equal(await speakmore("polish", "custom/m", "--url", "https://x.example/v1", "--params", "{bad}"), 2);
  assert.match(output.err, /JSON/);
  assert.equal(await speakmore("polish", "deepseek", "--params", '{"temperature": 0.2}'), 2);
  assert.match(output.err, /--params.*自定义服务/);
});

test("polish：自定义服务带着额外参数时，列表里写出来", async () => {
  writeFileSync(
    paths.settingsFile,
    JSON.stringify({
      polish: "custom/gpt-5-mini",
      customPolishUrl: "https://router.example/v1",
      customParams: '{"reasoning_effort":"minimal"}',
    }),
  );
  const { speakmore, output } = harness();
  assert.equal(await speakmore("polish"), 0);
  assert.match(output.out, /额外参数：\{"reasoning_effort":"minimal"\}/);
});

test("polish：自定义服务没给地址、写的是收音频的那家，以 2 退出说清楚", async () => {
  const { speakmore, output } = harness();
  assert.equal(await speakmore("polish", "custom/m"), 2);
  assert.match(output.err, /--url/);
  assert.equal(await speakmore("polish", "groq"), 2);
  // 说出能用的每一家
  assert.ok(output.err.includes(CHAT_VENDORS.map(({ id }) => id).join(" / ")), output.err);
});

test("polish check：查第二跳现在用的那个能不能用", async () => {
  const daemon = fakeDaemon({ running: LOCAL_READY });
  const { speakmore, output } = harness({ daemon, env: { SPEAKMORE_POLISH: "deepseek" } });
  assert.equal(await speakmore("polish", "check"), 0);
  assert.deepEqual(daemon.requests.at(-1), { cmd: "check-polish", params: { polish: "deepseek/deepseek-flash" } });
  assert.match(output.out, /能用：DeepSeek 的 deepseek-flash/);
});

test("polish check custom/<模型> --url --params：按填的额外参数查，不换掉正在用的", async () => {
  const daemon = fakeDaemon({ running: LOCAL_READY });
  const { speakmore } = harness({ daemon });
  assert.equal(
    await speakmore(
      "polish",
      "check",
      "custom/gpt-5-mini",
      "--url",
      "https://router.example/v1",
      "--params",
      '{"max_completion_tokens":1024}',
    ),
    0,
  );
  assert.deepEqual(daemon.requests.at(-1), {
    cmd: "check-polish",
    params: {
      polish: "custom/gpt-5-mini",
      customPolishUrl: "https://router.example/v1",
      customParams: '{"max_completion_tokens":1024}',
    },
  });
});

// ---------- speakmore dict：词典只是本机的一个文件，直接读写，不经过后台应用 ----------

async function storedTerms() {
  const list = harness();
  assert.equal(await list.speakmore("dict", "--json"), 0);
  return JSON.parse(list.output.out);
}

test("dict：空词典说一句怎么加；加几个词、新加的在前；不碰后台应用", async () => {
  const empty = harness();
  assert.equal(await empty.speakmore("dict"), 0);
  assert.match(empty.output.out, /词典是空的/);

  const add = harness();
  assert.equal(await add.speakmore("dict", "add", "Runzo", "  Claude   Code "), 0);
  assert.match(add.output.out, /已添加：Runzo\n已添加：Claude Code/);
  assert.deepEqual(await storedTerms(), ["Claude Code", "Runzo"]);
  assert.deepEqual(add.daemon.calls, []);

  const list = harness();
  assert.equal(await list.speakmore("dict"), 0);
  assert.match(list.output.out, /2 个词/);
  assert.match(list.output.out, /Claude Code\n {2}Runzo/);

  const json = harness();
  await json.speakmore("dict", "--json");
  assert.deepEqual(JSON.parse(json.output.out), ["Claude Code", "Runzo"]);
});

test("dict add：重复的说清楚、其余照加，有没加上的就以 1 退出；不给词是用法错", async () => {
  await harness().speakmore("dict", "add", "GitHub");
  const { speakmore, output } = harness();
  assert.equal(await speakmore("dict", "add", "github", "埋点"), 1);
  assert.match(output.err, /github.*“GitHub”已在词典中/);
  assert.deepEqual(await storedTerms(), ["埋点", "GitHub"]);
  assert.equal(await harness().speakmore("dict", "add"), 2);
});

test("dict remove：删几个词，说删了几个；有不在词典里的照实说、以 1 退出（同 add）", async () => {
  await harness().speakmore("dict", "add", "a", "b", "c");
  const removed = harness();
  assert.equal(await removed.speakmore("dict", "remove", "A", "c", "zzz", "yyy"), 1);
  assert.match(removed.output.out, /已删除 2 个词/);
  assert.match(removed.output.err, /词典中没有“zzz、yyy”/);
  assert.deepEqual(await storedTerms(), ["b"]);
  const none = harness();
  assert.equal(await none.speakmore("dict", "remove", "zzz"), 1);
  assert.match(none.output.err, /词典中没有/);
});

test("dict import：列出无效行，取消不写入，确认后按文件顺序覆盖；文件读不出来照实说", async () => {
  await harness().speakmore("dict", "add", "Runzo");
  const file = join(dir, "words.csv");
  writeFileSync(file, `Runzo\nmultica,备注\n"Hello, World"\n${"x".repeat(60)}\n`);
  const declined = harness({ confirms: [false] });
  assert.equal(await declined.speakmore("dict", "import", file), 1);
  assert.match(declined.output.out, /新增 2.*删除 0.*改动 0.*无效 1.*无效行号 4/s);
  assert.deepEqual(await storedTerms(), ["Runzo"]);
  const { speakmore, confirmed } = harness({ confirms: [true] });
  assert.equal(await speakmore("dict", "import", file), 0);
  assert.match(confirmed[0], /确认导入/);
  assert.deepEqual(await storedTerms(), ["Runzo", "multica", "Hello, World"]);
  const missing = harness();
  assert.equal(await missing.speakmore("dict", "import", join(dir, "nope.csv")), 1);
  assert.match(missing.output.err, /nope\.csv/);
});

test("dict restore 默认恢复第一本，取消不消耗备份，确认后只能恢复一次", async () => {
  const file = join(dir, "words.csv");
  writeFileSync(file, "新词");
  await harness().speakmore("dict", "add", "旧词");
  assert.equal(await harness().speakmore("dict", "import", file, "--yes"), 0);
  const declined = harness({ confirms: [false] });
  assert.equal(await declined.speakmore("dict", "restore"), 1);
  assert.match(declined.confirmed[0], /恢复.*我的词条.*命中/);
  assert.deepEqual(await storedTerms(), ["新词"]);
  const accepted = harness({ confirms: [true] });
  assert.equal(await accepted.speakmore("dict", "restore"), 0);
  assert.match(accepted.output.out, /已恢复.*我的词条/);
  assert.deepEqual(await storedTerms(), ["旧词"]);
  const again = harness();
  assert.equal(await again.speakmore("dict", "restore", "--yes"), 1);
  assert.match(again.output.err, /没有可恢复的备份/);
});

test("dict restore 三种语言的帮助和用法都列出 --book、--yes，拒绝文件名和 --new", async () => {
  for (const locale of ["zh-CN", "zh-TW", "en"]) {
    const { speakmore, output } = harness({ locale });
    assert.equal(await speakmore("help"), 0);
    assert.match(output.out, /speakmore dict restore .*--book.*--yes/);
    assert.equal(await speakmore("dict", "restore", "--new", "项目"), 2);
    assert.match(output.err, /speakmore dict restore .*--book.*--yes/);
    assert.equal(await speakmore("dict", "restore", "file.csv"), 2);
  }
});

test("dict import：GBK 存的 CSV（中文 Windows 上 Excel 的默认）照样认；不是文本的文件不导", async () => {
  const gbk = join(dir, "gbk.csv");
  // "埋点,备注" 的 GBK
  writeFileSync(gbk, Buffer.from([0xc2, 0xf1, 0xb5, 0xe3, 0x2c, 0xb1, 0xb8, 0xd7, 0xa2]));
  const { speakmore } = harness();
  assert.equal(await speakmore("dict", "import", gbk, "--yes"), 0);
  assert.deepEqual(await storedTerms(), ["埋点"]);
  const binary = join(dir, "bin.csv");
  writeFileSync(binary, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0, 1, 2]));
  const refused = harness();
  assert.equal(await refused.speakmore("dict", "import", binary), 1);
  assert.match(refused.output.err, /不是文本文件/);
  assert.deepEqual(await storedTerms(), ["埋点"]);
});

test("dict：--json 只给看词典用，加、删、导入带上它是用法错", async () => {
  assert.equal(await harness().speakmore("dict", "add", "x", "--json"), 2);
});

test("dict：不认识的子命令是用法错，说怎么用", async () => {
  const { speakmore, output } = harness();
  assert.equal(await speakmore("dict", "frobnicate"), 2);
  assert.match(output.err, /speakmore dict/);
});

test("没有本机转写子包，transcriber 列表和启用时提示安装，不发起下载", async () => {
  const { io, output, speakmore, local } = harness({ confirms: [true] });
  io.packageDir = paths.dataDir;
  assert.equal(await speakmore("transcriber"), 0);
  const hint = process.platform === "linux" ? /sudo dnf install speakmore-local-asr/ : /重新安装 SpeakMore/;
  assert.match(output.out, hint);
  for (const args of [["sensevoice-small-q8"], ["download", "sensevoice-small-q8"], ["check", "sensevoice-small-q8"]]) {
    assert.equal(await speakmore("transcriber", ...args), 1);
    assert.match(output.err, hint);
  }
  assert.deepEqual(local.downloads, []);
});
