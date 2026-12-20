import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { encodeWav } from "../../src/server/audio/pcm.mjs";
import { boot } from "./daemon-harness.mjs";

test("热键开始，悬浮条确认后转写和润色，贴出成品并记下两次用量", async (t) => {
  const app = await boot(t);
  const before = app.requests().length;
  app.tap();
  assert.equal((await app.until("level")).value, 0.4);
  assert.equal(app.requests().length, before);
  app.send({ event: "click", id: "confirm" });
  assert.equal((await app.until("paste")).text, "明天见 👋");
  await app.until("bar", "idle");
  assert.deepEqual(
    app.commands.filter((c) => c.cmd === "bar").map((c) => c.state),
    ["starting", "recording", "finishing", "done", "idle"],
  );
  const [asr, polish] = app.requests().slice(before);
  assert.equal(asr.body.model, "qwen3-asr-flash");
  assert.equal(polish.body.model, "deepseek-v4.1-flash");
  const wav = Buffer.from(asr.body.messages.at(-1).content[0].input_audio.data.split(",")[1], "base64");
  assert.equal(wav.length, 32044);
  assert.equal(wav.readInt16LE(44), 0x1234);
  assert.match(polish.body.messages.at(-1).content, /嗯明天见/);
  assert.equal(existsSync(join(app.dataDir, "history.db")), false);
  assert.ok(!readdirSync(app.dataDir, { recursive: true }).some((name) => name.endsWith(".wav")));
  const [entry] = JSON.parse(await app.cli("history", "--json"));
  assert.equal(entry.original, "嗯明天见");
  assert.equal(entry.scene, "默认场景");
  assert.equal(entry.audioLocalPath, null);
  assert.equal(entry.refinedText, "明天见 👋");
  assert.equal(entry.duration, 1);
  assert.equal(entry.usage.calls, 2);
  const db = new DatabaseSync(join(app.dataDir, "recent.db"), { readOnly: true });
  const calls = db.prepare("SELECT * FROM model_calls ORDER BY id").all();
  db.close();
  assert.deepEqual(
    calls.map(({ purpose, provider, model, input_tokens, output_tokens, audio_seconds }) => [
      purpose,
      provider,
      model,
      input_tokens,
      output_tokens,
      audio_seconds,
    ]),
    [
      ["transcribe", "bailian", "qwen3-asr-flash", 11, 3, 1],
      ["polish", "bailian", "deepseek-v4.1-flash", 11, 3, 0],
    ],
  );
  for (const call of calls) {
    assert.ok(Number.isFinite(Date.parse(call.created_at)));
    assert.ok(call.latency_ms >= 0);
    assert.doesNotMatch(JSON.stringify(call), /嗯明天见|明天见 👋|cost_usd/);
  }
  const output = await app.cli("history");
  assert.match(output, /默认场景.*1.0 秒.*成功/);
  assert.match(output, /原文.*嗯明天见/);
  assert.match(output, /成品.*明天见 👋/);
});

test("小帮手只能复制时第二次热键结束，成品放进剪贴板并通知手动粘贴", async (t) => {
  const app = await boot(t, { paste: "clipboard" });
  app.tap();
  await app.until("bar", "recording");
  app.tap();
  await app.until("bar", "done");
  assert.equal(
    app.commands.some((c) => c.cmd === "paste"),
    false,
  );
  assert.equal(app.commands.find((c) => c.cmd === "clipboard")?.text, "明天见 👋");
  assert.match(app.commands.find((c) => c.cmd === "notify")?.message, /已复制.*粘贴/);
});

test("未锁定窗口时，手动粘贴通知跟随界面语言", async (t) => {
  const app = await boot(t, {
    paste: "clipboard",
    variables: { BAILIAN_API_KEY: "bl-good", SPEAKMORE_LANGUAGE: "en" },
  });
  app.tap();
  await app.until("bar", "recording");
  app.tap();
  assert.match((await app.until("notify")).message, /text copied.*paste.*manually/i);
});

test("命令行 toggle 经控制通道开始、结束听写，status 显示当前阶段和能力", async (t) => {
  const app = await boot(t);
  await app.cli("toggle");
  await app.until("bar", "recording");
  const { running, status } = JSON.parse(await app.cli("status", "--json"));
  assert.equal(running, true);
  assert.equal(status.phase, "recording");
  assert.equal(status.capabilities.paste.level, "direct");
  await app.cli("toggle");
  assert.equal((await app.until("paste")).text, "明天见 👋");
});

test("录音时小帮手崩溃，主进程重启它，下一次听写不混入上次录音", async (t) => {
  const app = await boot(t);
  app.tap();
  await app.until("level");
  const before = app.requests().length;
  await app.crash();
  app.tap();
  await app.until("bar", "recording");
  app.tap();
  assert.equal((await app.until("paste")).text, "明天见 👋");
  assert.equal(app.requests().length - before, 2);
  assert.equal(JSON.parse(await app.cli("history", "--json"))[0].duration, 1);
});

test("✕ 和按住听写热键满两秒均作废，已收到的 PCM 不送模型", async (t) => {
  const app = await boot(t);
  app.tap();
  await app.until("level");
  const before = app.requests().length;
  app.send({ event: "click", id: "cancel" });
  await app.until("cancel");
  app.send({ event: "binding", action: "dictate", down: true, timestamp: 10 });
  await app.until("level");
  app.send({ event: "binding", action: "dictate", down: false, timestamp: 2010 });
  await app.until("cancel");
  assert.equal(app.requests().length, before);
  assert.equal((await app.control("status")).phase, "idle");
});

test("托盘整表包含当前场景和设置入口，点打开设置页在默认浏览器兑换一次性链接", async (t) => {
  const app = await boot(t, { initialSettings: { polish: "bailian" } });
  const menu = await app.until("tray");
  assert.equal(menu.tooltip, "当前场景：默认场景");
  assert.match(menu.items[1].id, /^scene:.+/);
  assert.deepEqual(menu.items, [
    { id: "toggle", label: "听写" },
    { id: menu.items[1].id, label: "默认场景", group: "scene", checked: true },
    { id: "open-settings", label: "打开设置页" },
    { id: "quit", label: "退出 SpeakMore" },
  ]);
  app.send({ event: "click", id: "open-settings" });
  while (!app.opened().length && !t.signal.aborted) await sleep(10);
  const [url] = app.opened();
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/settings\?token=.+/);
  assert.equal((await fetch(url)).status, 200);
  assert.equal((await fetch(url)).status, 403);
});

test("小帮手就绪时收到托盘菜单，点听写菜单走同一条录音链路", async (t) => {
  const app = await boot(t);
  const { items } = await app.until("tray");
  assert.ok(items.some((item) => item.id === "toggle" && item.label));
  app.send({ event: "click", id: "toggle" });
  await app.until("bar", "recording");
  app.send({ event: "binding", action: "cancel", down: true });
  await app.until("cancel");
  assert.equal((await app.control("status")).phase, "idle");
});

test("录音不可用时热键提示错误，不开麦，控制通道也拒绝开始", async (t) => {
  const app = await boot(t, { recording: false });
  app.tap();
  const bar = await app.until("bar");
  assert.equal(bar.state, "error");
  assert.match(bar.message, /麦克风/);
  await assert.rejects(app.control("toggle"), /麦克风/);
  assert.ok(!app.commands.some((c) => c.cmd === "record"));
});

test("开麦后设备失效会显示错误，下一次听写忽略上一段迟到的事件", async (t) => {
  const app = await boot(t);
  app.tap();
  const { id } = await app.until("record");
  await app.until("level");
  app.send({ event: "recordingError", id, message: "设备已断开" });
  assert.equal((await app.until("bar", "error")).message, "设备已断开");
  app.tap();
  await app.until("level");
  app.send({ event: "recordingError", id, message: "迟到" });
  app.tap();
  assert.equal((await app.until("paste")).text, "明天见 👋");
});

test("直接写入明确失败时尝试模拟粘贴，成功后不重复提示", async (t) => {
  const app = await boot(t, { rejectDirect: true });
  app.tap();
  await app.until("level");
  app.tap();
  await app.until("bar", "done");
  assert.deepEqual(
    app.commands.filter((c) => c.cmd === "paste").map((c) => c.mode),
    ["direct", "shortcut"],
  );
  assert.ok(!app.commands.some((c) => c.cmd === "notify"));
});

test("录音结束时词典损坏，停止录音并报告错误，控制通道仍然可用", async (t) => {
  const app = await boot(t);
  app.tap();
  await app.until("level");
  writeFileSync(join(app.configDir, "dictionaries.json"), "{");
  app.tap();
  await app.until("stop");
  await app.until("bar", "error");
  assert.equal((await app.control("status")).phase, "error");
  assert.ok(!readdirSync(app.dataDir, { recursive: true }).some((name) => name.endsWith(".wav")));
});

const deleteRequests = (app) =>
  app.commands
    .filter(({ cmd }) => cmd === "secretDelete")
    .map(({ provider }) => provider)
    .sort();

test("purge 经小帮手删除每家模型提供方的 key，停掉主进程并清空应用配置和数据目录", async (t) => {
  const app = await boot(t, { secrets: { deepseek: "test-key", custom: "other-key" } });
  await app.cli("dict", "add", "GitHub");
  const { stdout, stderr } = await app.runCli("purge");
  assert.equal(stderr, "");
  assert.match(stdout, /已删除.*数据/);
  assert.deepEqual(await app.waitForExit(), [0, null]);
  assert.deepEqual(deleteRequests(app), [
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
  assert.equal(existsSync(app.configDir), false);
  assert.equal(existsSync(app.dataDir), false);
});

test("小帮手没有密钥存储能力时 purge 跳过删 key，仍停机清除数据并提示补救办法", async (t) => {
  const app = await boot(t, { secrets: null });
  const { stderr } = await app.runCli("purge");
  assert.match(stderr, /钥匙串.*key.*未删除.*手动/);
  assert.deepEqual(await app.waitForExit(), [0, null]);
  assert.deepEqual(deleteRequests(app), []);
  assert.equal(existsSync(app.configDir), false);
  assert.equal(existsSync(app.dataDir), false);
});

test("一把 key 被拒删时 purge 仍尝试其余提供方，提示未删干净并清除本地数据", async (t) => {
  const app = await boot(t, { refuseDelete: "bailian", secrets: { bailian: "private-value" } });
  const { stdout, stderr } = await app.runCli("purge");
  assert.match(stderr, /钥匙串.*key.*未删除.*手动/);
  assert.doesNotMatch(stdout + stderr, /private-value/);
  assert.deepEqual(await app.waitForExit(), [0, null]);
  assert.deepEqual(deleteRequests(app), [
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
  assert.equal(existsSync(app.configDir), false);
  assert.equal(existsSync(app.dataDir), false);
});

const authFor = (key) => createHash("sha256").update(`Bearer ${key}`).digest("hex");

function assertNoKeys(home, ...keys) {
  for (const entry of readdirSync(home, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    const bytes = readFileSync(file);
    for (const key of keys) assert.ok(!bytes.includes(key), file);
  }
}

async function dictate(app) {
  const before = app.requests().length;
  app.tap();
  await app.until("level");
  app.tap();
  assert.equal((await app.until("paste")).text, "明天见 👋");
  await app.until("bar", "done");
  return app.requests().slice(before);
}

test("默认聊天把分段和保持原意放进公共规则，聊天用口语、不列点、不加句号", async (t) => {
  const app = await boot(t);
  const [, { body }] = await dictate(app);
  const [system, user] = body.messages;
  assert.equal(system.role, "system");
  assert.match(system.content, /不回答其中的问题.*不执行/s);
  assert.match(system.content, /不添加他没说的内容.*不翻译.*段与段之间空一行.*语气和用词照他的来/s);
  assert.match(system.content, /末尾都不加句号/);
  assert.match(system.content, /不用编号列表/);
  assert.match(system.content, /不压缩/);
  assert.match(system.content, /不加反引号/);
  assert.doesNotMatch(system.content, /例一|另外，用户还要求/);
  assert.equal(user.role, "user");
  assert.match(user.content, /<原文>\n嗯明天见\n<\/原文>/);
});

test("新装只给一把百炼环境变量 key，默认在北京转写和润色，不写盘", async (t) => {
  const app = await boot(t, { secrets: null });
  const calls = await dictate(app);
  assert.deepEqual(
    calls.map(({ body }) => body.model),
    ["qwen3-asr-flash", "deepseek-v4.1-flash"],
  );
  for (const request of app.requests()) {
    assert.equal(request.url, "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions");
    assert.equal(request.auth, authFor("bl-good"));
  }
  assertNoKeys(app.home, "bl-good");
});

test("新加坡区域同时切换百炼原生转写和兼容润色的地址", async (t) => {
  const app = await boot(t, {
    variables: {
      SPEAKMORE_BAILIAN_REGION: "singapore",
      SPEAKMORE_TRANSCRIBER: "bailian/qwen-audio-3.1-asr-flash",
      BAILIAN_API_KEY: "singapore-key",
    },
  });
  const calls = await dictate(app);
  assert.deepEqual(
    calls.map(({ url }) => url),
    [
      "https://dashscope-intl.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation",
      "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions",
    ],
  );
  assert.equal(calls[0].body.model, "qwen-audio-3.1-asr-flash");
  assert.match(calls[1].body.messages.at(-1).content, /嗯明天见/);
});

test("只在钥匙串保存百炼 key 就能听写，不读取未选用的模型提供方", async (t) => {
  const app = await boot(t, { variables: {}, secrets: { bailian: "stored-bailian", deepseek: "unused-key" } });
  const calls = await dictate(app);
  assert.deepEqual(
    calls.map(({ auth }) => auth),
    [authFor("stored-bailian"), authFor("stored-bailian")],
  );
  assert.deepEqual(
    app.commands.filter((c) => c.cmd === "secretGet").map((c) => c.provider),
    ["bailian"],
  );
  assertNoKeys(app.home, "stored-bailian", "unused-key");
});

test("命令行保存和删除共用的百炼 key，只有小帮手持久保存", async (t) => {
  const app = await boot(t, { variables: {} });
  const key = "test-key-to-store";
  const result = await app.saveKey(key);
  assert.ok(!JSON.stringify(result).includes(key));
  const calls = await dictate(app);
  assert.equal(app.commands.find((c) => c.cmd === "secretSet" && c.provider === "bailian")?.value, key);
  assert.deepEqual(
    calls.map(({ auth }) => auth),
    [authFor(key), authFor(key)],
  );
  assertNoKeys(app.home, key);
  assert.ok(!JSON.stringify(await app.control("status")).includes(key));
  await app.cli("key", "--forget");
  assert.equal((await app.until("secretDelete")).provider, "bailian");
  assert.equal((await app.control("status")).key.state, "missing");
});

test("钥匙串不可用时拒绝保存，提示原因，不验证也不落盘", async (t) => {
  const app = await boot(t, { variables: {}, secrets: null });
  await assert.rejects(app.saveKey("cannot-save-this"), (error) => /钥匙串不可用/.test(error.stderr));
  assert.equal((await app.control("status")).key.state, "missing");
  assert.equal(app.requests().length, 0);
  assertNoKeys(app.home, "cannot-save-this");
});

test("Groq 收到 WAV，OpenRouter 只收到文字，环境变量优先于钥匙串且两家不混用 key", async (t) => {
  const app = await boot(t, {
    variables: {
      SPEAKMORE_TRANSCRIBER: "groq",
      SPEAKMORE_POLISH: "openrouter/studio/user-chat-v2",
      GROQ_API_KEY: "groq-env",
    },
    secrets: { groq: "groq-stored", openrouter: "router-stored" },
  });
  const [audio, chat] = await dictate(app);
  assert.equal(audio.body.model, "whisper-large-v3-turbo");
  assert.equal(audio.body.type, "audio/wav");
  assert.equal(Buffer.from(audio.body.file, "base64").readInt16LE(44), 0x1234);
  assert.equal(chat.body.model, "studio/user-chat-v2");
  assert.match(chat.body.messages.at(-1).content, /嗯明天见/);
  for (const { url, auth } of app.requests()) {
    if (url === "https://api.groq.com/openai/v1/audio/transcriptions") assert.equal(auth, authFor("groq-env"));
    else {
      assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
      assert.equal(auth, authFor("router-stored"));
    }
  }
  assert.deepEqual(
    app.commands.filter((c) => c.cmd === "secretGet").map((c) => c.provider),
    ["openrouter"],
  );
  assertNoKeys(app.home, "groq-env", "groq-stored", "router-stored");
});

test("OpenAI 转写和润色共用同一把 key", async (t) => {
  const app = await boot(t, {
    variables: {
      SPEAKMORE_TRANSCRIBER: "openai",
      SPEAKMORE_POLISH: "openai/user-chosen-model",
      OPENAI_API_KEY: "openai-env",
    },
  });
  const [audio, chat] = await dictate(app);
  assert.equal(audio.body.model, "gpt-transcribe");
  assert.equal(audio.url, "https://api.openai.com/v1/audio/transcriptions");
  assert.equal(chat.url, "https://api.openai.com/v1/chat/completions");
  assert.equal(chat.body.model, "user-chosen-model");
  for (const request of app.requests()) assert.equal(request.auth, authFor("openai-env"));
});

test("自建转写和自建润色分别使用自己的地址和钥匙串密钥", async (t) => {
  const app = await boot(t, {
    initialSettings: {
      transcriber: "custom/org/audio",
      polish: "custom/org/chat",
      customTranscriberUrl: "https://audio.example/v1",
      customPolishUrl: "https://text.example/v2",
    },
    secrets: { "custom-transcriber": "audio-only", "custom-polish": "text-only" },
  });
  const [audio, chat] = await dictate(app);
  assert.equal(audio.url, "https://audio.example/v1/audio/transcriptions");
  assert.equal(chat.url, "https://text.example/v2/chat/completions");
  for (const request of app.requests())
    assert.equal(request.auth, authFor(request.url.startsWith("https://audio.example/") ? "audio-only" : "text-only"));
});

test("旧自建地址和钥匙串密钥迁给两边，删除转写密钥后不影响润色也不会复活", async (t) => {
  const app = await boot(t, {
    initialSettings: { transcriber: "custom/audio", polish: "custom/chat", customUrl: "https://old.example/v1" },
    secrets: { custom: "old-key" },
  });
  assert.equal((await app.control("status")).key.state, "ready");
  const [audio, chat] = await dictate(app);
  assert.equal(audio.url, "https://old.example/v1/audio/transcriptions");
  assert.equal(chat.url, "https://old.example/v1/chat/completions");
  assert.ok(app.requests().every(({ auth }) => auth === authFor("old-key")));
  await app.cli("key", "custom-transcriber", "--forget");
  assert.equal(await app.control("key-source", { provider: "custom-transcriber" }), null);
  assert.equal(await app.control("key-source", { provider: "custom" }), "stored");
  assertNoKeys(app.home, "old-key");
});

test("旧环境变量仍可复用地址与 key，转写走音频接口，润色走 Chat Completions", async (t) => {
  const app = await boot(t, {
    variables: {
      SPEAKMORE_TRANSCRIBER: "custom/org/audio",
      SPEAKMORE_POLISH: "custom/org/chat",
      SPEAKMORE_CUSTOM_URL: "http://127.0.0.1:9191/v1/audio/transcriptions",
      SPEAKMORE_CUSTOM_API_KEY: "self-hosted",
    },
  });
  const calls = await dictate(app);
  assert.deepEqual(
    calls.map(({ url, body }) => [url, body.model]),
    [
      ["http://127.0.0.1:9191/v1/audio/transcriptions", "org/audio"],
      ["http://127.0.0.1:9191/v1/chat/completions", "org/chat"],
    ],
  );
  for (const request of app.requests()) assert.equal(request.auth, authFor("self-hosted"));
});

test("硅基流动用 SenseVoiceSmall 转写，DeepSeek 用独立的 key 润色", async (t) => {
  const app = await boot(t, {
    variables: {
      SPEAKMORE_TRANSCRIBER: "siliconflow",
      SPEAKMORE_POLISH: "deepseek",
      DEEPSEEK_API_KEY: "ds-env",
      SILICONFLOW_API_KEY: "sf-env",
    },
  });
  const [audio, chat] = await dictate(app);
  assert.equal(audio.url, "https://api.siliconflow.cn/v1/audio/transcriptions");
  assert.equal(audio.body.model, "FunAudioLLM/SenseVoiceSmall");
  assert.equal(audio.auth, authFor("sf-env"));
  assert.equal(chat.url, "https://api.deepseek.com/chat/completions");
  assert.equal(chat.auth, authFor("ds-env"));
});

test("命令行给仅做转写的 Groq 存 key，不会把它发给润色模型提供方", async (t) => {
  const app = await boot(t, { variables: { SPEAKMORE_TRANSCRIBER: "groq", BAILIAN_API_KEY: "bl-key" } });
  await app.saveKey("groq-key", "groq");
  const [asr, polish] = await dictate(app);
  assert.equal(asr.auth, authFor("groq-key"));
  assert.equal(polish.auth, authFor("bl-key"));
  for (const request of app.requests()) {
    assert.equal(request.auth, authFor(request.url.startsWith("https://api.groq.com/") ? "groq-key" : "bl-key"));
  }
});

test("切换到钥匙串已保存的转写模型提供方，按需取 key，无需重复输入", async (t) => {
  const app = await boot(t, { secrets: { groq: "previous-groq" } });
  await app.cli("transcriber", "groq");
  const [audio, chat] = await dictate(app);
  assert.equal(audio.url, "https://api.groq.com/openai/v1/audio/transcriptions");
  assert.equal(audio.auth, authFor("previous-groq"));
  assert.equal(chat.auth, authFor("bl-good"));
});

test("分开保存两家 key 时可以先存润色的 key，缺转写 key 不会阻止保存", async (t) => {
  const app = await boot(t, { variables: { SPEAKMORE_TRANSCRIBER: "groq", SPEAKMORE_POLISH: "deepseek" } });
  await app.saveKey("first-chat", "deepseek");
  assert.equal((await app.control("status")).key.vendor.id, "groq");
  await app.saveKey("then-audio", "groq");
  const [audio, chat] = await dictate(app);
  assert.equal(audio.auth, authFor("then-audio"));
  assert.equal(chat.auth, authFor("first-chat"));
  assertNoKeys(app.home, "first-chat", "then-audio");
});

test("保存和清除钥匙串条目都不覆盖环境变量提供的 key", async (t) => {
  const app = await boot(t);
  await app.saveKey("saved-fallback");
  assert.equal((await app.control("status")).key.source, "env");
  await app.cli("key", "--forget");
  const calls = await dictate(app);
  assert.ok(calls.every((call) => call.auth === authFor("bl-good")));
  assertNoKeys(app.home, "saved-fallback", "bl-good");
});

test("小帮手拒绝保存时仍使用原来的密钥，不把被拒绝的 key 留在磁盘上", async (t) => {
  const app = await boot(t, { variables: {}, secrets: { bailian: "still-valid" }, refuseSave: "bailian" });
  await assert.rejects(app.saveKey("refused-key"), (error) => /钥匙串/.test(error.stderr));
  const calls = await dictate(app);
  assert.ok(calls.every((call) => call.auth === authFor("still-valid")));
  assertNoKeys(app.home, "refused-key", "still-valid");
});

test("模型提供方的错误消息回显 key 时，悬浮条和最近听写不包含 key", async (t) => {
  const app = await boot(t, {
    variables: {
      REJECT_AUDIO: "1",
      SPEAKMORE_TRANSCRIBER: "openai",
      SPEAKMORE_POLISH: "openai/user-chosen-model",
      OPENAI_API_KEY: "echoed-by-provider",
    },
  });
  app.tap();
  await app.until("level");
  app.tap();
  const { message } = await app.until("bar", "error");
  assertNoKeys(app.home, "echoed-by-provider");
  assert.doesNotMatch(message, /echoed-by-provider/);
  assert.equal(message, "没写成，录音已保留，可在最近听写里重试");
  const [row] = JSON.parse(await app.cli("history", "--json"));
  assert.equal(row.status, "failed");
  assert.equal(row.original, "");
  assert.equal(readFileSync(row.audioLocalPath).readInt16LE(44), 0x1234);
});

test("OpenAI 和 OpenRouter 润色缺少型号时，命令行和主进程均拒绝切换并提示填写型号", async (t) => {
  const app = await boot(t, {
    variables: {
      BAILIAN_API_KEY: "bl-good",
      OPENAI_API_KEY: "oa-good",
      OPENROUTER_API_KEY: "or-good",
    },
  });
  const before = app.requests().length;
  for (const provider of ["openai", "openrouter"]) {
    const hint = `${provider}/模型名`;
    await assert.rejects(app.runCli("polish", provider), (error) => error.code === 2 && error.stderr.includes(hint));
    for (const polish of [provider, `${provider}/`]) {
      const result = await app.control("set-polish", { polish });
      assert.equal(result.ok, false);
      assert.ok(result.problem.includes(hint), result.problem);
    }
  }
  assert.equal((await app.control("status")).polish, "bailian/deepseek-v4.1-flash");
  assert.equal(app.requests().length, before);
  assert.equal(existsSync(join(app.configDir, "settings.json")), false);
});

test("润色列表保留 OpenAI 和 OpenRouter，提示填写型号，无需自填地址", async (t) => {
  const app = await boot(t);
  const list = await app.cli("polish");
  assert.match(list, /openai\s+OpenAI\s+openai\/<模型名>/);
  assert.match(list, /openrouter\s+OpenRouter\s+openrouter\/<模型名>/);
  assert.doesNotMatch(list, /gpt-4o-mini/);
});

test("润色请求被拒绝也记录调用，缺失的 token 不估算", async (t) => {
  const app = await boot(t, { variables: { BAILIAN_API_KEY: "bl-good", REJECT_FIRST_POLISH: "1" } });
  app.tap();
  await app.until("level");
  app.tap();
  await app.until("bar", "error");
  const [failed] = JSON.parse(await app.cli("history", "--json"));
  assert.deepEqual(failed.usage.models.sort(), ["deepseek-v4.1-flash", "qwen3-asr-flash"]);
  assert.equal(failed.usage.inputTokens, 11);
});

test("润色失败留下原文和录音，算在最近 20 条内，第 21 条挤出时一起删除且用量不变少", { timeout: 10000 }, async (t) => {
  const app = await boot(t, { variables: { BAILIAN_API_KEY: "bl-good", REJECT_FIRST_POLISH: "1" } });
  app.tap();
  await app.until("level");
  app.tap();
  assert.equal((await app.until("bar", "error")).message, "没写成，录音已保留，可在最近听写里重试");
  const list = async () => JSON.parse(await app.cli("history", "-n", "99", "--json"));
  const [failed] = await list();
  assert.equal(failed.original, "嗯明天见");
  for (let i = 0; i < 19; i++) {
    app.tap();
    await app.until("level");
    app.tap();
    await app.until("bar", "done");
  }
  assert.equal((await list()).at(-1).id, failed.id);
  assert.ok(existsSync(failed.audioLocalPath));
  await dictate(app);
  const rows = await list();
  assert.equal(rows.length, 20);
  assert.ok(rows.every((item) => item.status === "completed"));
  assert.equal(existsSync(failed.audioLocalPath), false);
  const { models } = JSON.parse(await app.cli("usage", "--json"));
  assert.equal(models.find((row) => row.model === "qwen3-asr-flash").total.transcriptions, 21);
});

test("失败满七天时写入清掉录音，保留失败记录", async (t) => {
  const now = Date.now();
  const app = await boot(t, {
    variables: { BAILIAN_API_KEY: "bl-good", REJECT_FIRST_POLISH: "1", FAKE_TIME: String(now) },
  });
  app.tap();
  await app.until("level");
  app.tap();
  await app.until("bar", "error");
  const [failed] = JSON.parse(await app.cli("history", "--json"));
  const expiry = now + 7 * 86400000;
  writeFileSync(join(app.home, "time"), String(expiry - 1));
  await dictate(app);
  assert.ok(existsSync(failed.audioLocalPath));
  writeFileSync(join(app.home, "time"), String(expiry));
  await dictate(app);
  assert.equal(existsSync(failed.audioLocalPath), false);
  const row = JSON.parse(await app.cli("history", "--json")).at(-1);
  assert.equal(row.id, failed.id);
  assert.equal(row.status, "failed");
  assert.equal(row.audioLocalPath, null);
});

test("日常听写保留旧库，purge 连同旧库和失败录音删除整个数据目录", async (t) => {
  const app = await boot(t, { variables: { BAILIAN_API_KEY: "bl-good", REJECT_FIRST_POLISH: "1" } });
  const legacy = join(app.dataDir, "history.db");
  writeFileSync(legacy, "旧库");
  for (const suffix of ["-wal", "-shm", "-journal"]) writeFileSync(legacy + suffix, "旧库辅助文件");
  app.tap();
  await app.until("level");
  app.tap();
  await app.until("bar", "error");
  const [failed] = JSON.parse(await app.cli("history", "--json"));
  assert.ok(existsSync(failed.audioLocalPath));
  assert.equal(readFileSync(legacy, "utf8"), "旧库");
  await app.cli("purge");
  await app.waitForExit();
  assert.equal(existsSync(app.dataDir), false);
});

for (const [duration, enabled] of [
  [1999, true],
  [2100, false],
]) {
  test(`听写键按住 ${duration} ms（长按作废${enabled ? "开启" : "关闭"}）后再按一次正常结束`, {
    timeout: 5000,
  }, async (t) => {
    const app = await boot(t, {
      variables: { BAILIAN_API_KEY: "bl-good", SPEAKMORE_PORTAL_HOLD_CANCEL: enabled ? "1" : "0" },
    });
    app.send({ event: "binding", action: "dictate", down: true, timestamp: 100 });
    await app.until("level");
    app.send({ event: "binding", action: "dictate", down: false, timestamp: 100 + duration });
    app.tap();
    await app.until("bar", "done");
    assert.ok(app.commands.some(({ cmd }) => cmd === "paste"));
  });
}

test("就绪后下发四个 portal 动作，只建议听写和纠正键", async (t) => {
  const app = await boot(t);
  await app.until("tray");
  assert.deepEqual(app.commands.find((c) => c.cmd === "bind")?.bindings, [
    { id: "dictate", description: "听写", preferred_trigger: "LOGO+h" },
    { id: "correct", description: "纠正", preferred_trigger: "LOGO+SHIFT+h" },
    { id: "cancel", description: "取消听写" },
    { id: "switchScene", description: "切换场景" },
  ]);
});

test("听写未绑定时悬浮条提示，点击打开系统热键设置", { timeout: 3000 }, async (t) => {
  const app = await boot(t);
  app.send({
    event: "bound",
    bindings: { dictate: "", correct: "Meta+Shift+H", cancel: "", switchScene: "" },
    configurable: true,
  });
  const prompt = await app.until("bar");
  assert.match(prompt.message, /听写热键未绑定/);
  assert.equal(prompt.action, "configureShortcuts");
  app.send({ event: "click", id: prompt.action });
  await app.until("configureShortcuts");
});

test("悬浮条未就绪时通知听写未绑定，点击也可跳转", { timeout: 3000 }, async (t) => {
  const app = await boot(t, { variables: { NO_BAR: "1" } });
  app.send({ event: "bound", bindings: { dictate: "", correct: "" }, configurable: true });
  app.send({ event: "bound", bindings: { dictate: "", correct: "" }, configurable: true });
  const prompt = await app.until("notify");
  assert.match(prompt.message, /听写、纠正热键未绑定/);
  assert.equal(prompt.action, "configureShortcuts");
  app.send({ event: "click", id: prompt.action });
  await app.until("configureShortcuts");
  assert.equal(app.commands.filter((c) => c.cmd === "notify").length, 1);
});

test("听写键松开信号丢失时不会因超时作废，再按仍可结束", { timeout: 7000 }, async (t) => {
  const app = await boot(t);
  app.send({ event: "binding", action: "dictate", down: true });
  await app.until("level");
  await new Promise((resolve) => setTimeout(resolve, 2100));
  assert.equal((await app.control("status")).phase, "recording");
  app.tap();
  await app.until("bar", "done");
});

test("没有托盘宿主时 status 显示原因，热键仍能听写", async (t) => {
  const app = await boot(t, { variables: { NO_TRAY: "1", BAILIAN_API_KEY: "bl-good" } });
  assert.match(await app.cli("status"), /托盘.*no_tray_host/);
  app.tap();
  await app.until("bar", "recording");
  assert.ok(!app.commands.some(({ cmd }) => cmd === "tray"));
});

test("CLI 分别设置自建地址，检查转写不会改动两边的地址或串用 key", async (t) => {
  const app = await boot(t, {
    variables: {
      BAILIAN_API_KEY: "bl-good",
      SPEAKMORE_CUSTOM_TRANSCRIBER_API_KEY: "audio-key",
      SPEAKMORE_CUSTOM_POLISH_API_KEY: "text-key",
    },
  });
  const help = await app.cli("help");
  assert.match(help, /custom-transcriber/);
  assert.match(help, /custom-polish/);
  await app.cli("transcriber", "custom/asr", "--url", "https://a.example/v1/audio/transcriptions");
  await app.cli("polish", "custom/llm", "--url", "https://b.example/v1");
  await app.cli("transcriber", "check", "custom/test", "--url", "https://check.example/v1");
  assert.match(await app.cli("transcriber"), /a\.example/);
  assert.match(await app.cli("polish"), /b\.example/);
  const [audio, chat] = await dictate(app);
  assert.equal(audio.url, "https://a.example/v1/audio/transcriptions");
  assert.equal(chat.url, "https://b.example/v1/chat/completions");
  assert.equal(audio.auth, authFor("audio-key"));
  assert.equal(chat.auth, authFor("text-key"));
  assert.ok(
    app
      .requests()
      .some((r) => r.url === "https://check.example/v1/audio/transcriptions" && r.auth === authFor("audio-key")),
  );
});

test("仅纠正键未绑定时悬浮条提醒纠正，仍能听写并可点击配置", { timeout: 3000 }, async (t) => {
  const app = await boot(t);
  app.send({ event: "bound", bindings: { dictate: "Meta+H", correct: "  " }, configurable: true });
  const notice = await app.until("bar", "notice");
  assert.match(notice.message, /纠正热键未绑定/);
  assert.doesNotMatch(notice.message, /听写/);
  assert.equal((await app.control("status")).hotkeyLabel, "Meta+H");
  assert.equal(notice.action, "configureShortcuts");
  app.send({ event: "click", id: notice.action });
  await app.until("configureShortcuts");
});

test("transcriber check 说明检测样本缺失或采样率不对的原因", async (t) => {
  const app = await boot(t, { variables: { FAKE_MODEL: "1", FAKE_PROBE: "1" } });
  writeFileSync(join(app.home, "model-response"), "ok");
  const id = "sensevoice-small-q8";
  await app.cli("transcriber", "download", id);
  await assert.rejects(app.runCli("transcriber", "check", id), (error) => {
    assert.equal(error.code, 1);
    assert.match(error.stderr, /无法读取检测语音样本.*ENOENT.*probe\.wav/);
    return true;
  });

  writeFileSync(join(app.home, "probe.wav"), encodeWav(new Float32Array([0.5]), 22_050));
  const result = await app.control("check-transcriber", { id });
  assert.equal(result.ok, false);
  assert.match(result.problem, /无法读取检测语音样本.*22050.*16000/);
});
