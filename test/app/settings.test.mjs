import assert from "node:assert/strict";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { boot } from "./daemon-harness.mjs";

async function session(url) {
  const page = await fetch(url);
  assert.equal(page.status, 200);
  const html = await page.text();
  const token = html.match(/name="session" content="([^"]+)"/)?.[1];
  assert.ok(token);
  return (body) =>
    fetch(new URL("/api/settings", url), {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
}

test("首次启动打开回环引导，链接只能兑换一次，设置命令另开会话，匿名和错误令牌不能读写", async (t) => {
  const app = await boot(t, { variables: {} });
  const [first] = app.opened();
  assert.match(first, /^http:\/\/127\.0\.0\.1:\d+\/welcome\?token=.+/);
  const base = new URL(first).origin;
  for (const path of ["/welcome", "/welcome?token=bad", "/api/settings"]) {
    assert.equal((await fetch(base + path)).status, 403);
  }
  const read = await session(first);
  assert.equal((await fetch(first)).status, 403);
  for (const method of ["GET", "POST"]) {
    assert.equal(
      (await fetch(`${base}/api/settings`, { method, headers: { Authorization: "Bearer bad" } })).status,
      403,
    );
  }
  assert.equal((await read()).status, 200);
  await app.cli("settings");
  const second = app.opened()[1];
  assert.match(second, /\/settings\?token=/);
  assert.equal((await (await session(second))()).status, 200);
});

test("引导为所选百炼区域保存共用密钥，设置文件、再次读取和运行中的模型一致", async (t) => {
  const app = await boot(t, { variables: {} });
  const api = await session(app.opened()[0]);
  const settings = {
    bailianRegion: "singapore",
    transcriber: "bailian/qwen-audio-3.1-asr-flash",
    polish: "bailian/deepseek-v4.1-flash",
  };
  const key = "singapore-test-secret";
  const response = await api({ settings, keys: { bailian: key } });
  assert.equal(response.status, 200);
  assert.equal((await app.until("secretSet")).value, key);
  assert.ok(app.requests().every(({ url }) => url.startsWith("https://dashscope-intl.aliyuncs.com/")));
  assert.equal((await app.control("status")).transcriber, settings.transcriber);
  const disk = JSON.parse(readFileSync(join(app.configDir, "settings.json"), "utf8"));
  assert.deepEqual(disk, settings);
  const current = await (await api()).json();
  assert.equal(current.sources.bailian, "stored");
  assert.deepEqual(current.settings, { ...settings, customTranscriberUrl: "", customPolishUrl: "" });
  assert.ok(!JSON.stringify([current, await response.json()]).includes(key));
});

test("设置页分别保存、验证自建服务，隐私说明和密钥跟随各自的地址", async (t) => {
  const app = await boot(t, { variables: {} });
  const api = await session(app.opened()[0]);
  const settings = {
    transcriber: "custom/audio",
    polish: "custom/chat",
    customTranscriberUrl: "https://audio.example/v1",
    customPolishUrl: "https://chat.example/v2",
  };
  const keys = { "custom-transcriber": "audio-secret", custom: "chat-secret" };
  const result = await api({ settings, keys });
  assert.equal(result.status, 200);
  const saved = await (await api()).json();
  assert.equal(saved.privacy, "录音发往 audio.example、文字发往 chat.example");
  assert.equal(saved.settings.customTranscriberUrl, settings.customTranscriberUrl);
  assert.equal(saved.settings.customPolishUrl, settings.customPolishUrl);
  assert.equal(saved.sources["custom-transcriber"], "stored");
  assert.equal(saved.sources.custom, "stored");
  for (const [field, label] of [
    ["customTranscriberUrl", "转写服务地址"],
    ["customPolishUrl", "润色服务地址"],
  ]) {
    const invalid = await api({ settings: { [field]: "" } });
    assert.equal(invalid.status, 400);
    assert.match((await invalid.json()).error, new RegExp(label));
  }
  assert.deepEqual(
    new Set(app.requests().map(({ url }) => url)),
    new Set(["https://audio.example/v1/audio/transcriptions", "https://chat.example/v2/chat/completions"]),
  );
});

test("单独更换自建润色地址和密钥时，新地址不会收到缓存的旧密钥", async (t) => {
  const app = await boot(t, { variables: { BAILIAN_API_KEY: "bl-good" } });
  const api = await session(app.opened()[0]);
  for (const host of ["first", "second"]) {
    const settings = { polish: "custom/chat", customPolishUrl: `https://${host}.example/v1` };
    assert.equal((await api({ settings, keys: { custom: `${host}-key` } })).status, 200);
  }
  await dictateMessages(app);
  const calls = app.requests().filter(({ url }) => url.startsWith("https://second.example/"));
  assert.ok(calls.length >= 2);
  const previous = app.requests().find(({ url }) => url.startsWith("https://first.example/"));
  assert.ok(calls.every(({ auth }) => auth !== previous.auth));
});

test("隐私说明随转写和润色变化，本机转写不发送录音，型号缺失时不切换", async (t) => {
  const app = await boot(t, { variables: { FAKE_MODEL: "1" } });
  const api = await session(app.opened()[0]);
  assert.equal((await (await api()).json()).privacy, "录音发往阿里云百炼、文字发往阿里云百炼");
  for (const polish of ["openai", "openrouter/"]) {
    assert.equal((await api({ settings: { polish } })).status, 400);
  }
  const settings = { transcriber: "groq", polish: "openrouter/studio/abc" };
  const cloud = await (await api({ settings, keys: { groq: "audio-secret", openrouter: "text-secret" } })).json();
  assert.equal(cloud.privacy, "录音发往 Groq、文字发往 OpenRouter");
  assert.equal(cloud.settings.polish, "openrouter/studio/abc");
  writeFileSync(join(app.home, "model-response"), "ok");
  await app.cli("transcriber", "download", "sensevoice-small-q8");
  const local = await (await api({ settings: { transcriber: "sensevoice-small-q8", polish: "deepseek" } })).json();
  assert.equal(local.privacy, "录音不离开本机、文字发往 DeepSeek");
});

test("能力状态原样保留小帮手的八项报告和降级原因，钥匙串不可用时拒绝保存", async (t) => {
  const app = await boot(t, { variables: {}, paste: "clipboard", secrets: null });
  const api = await session(app.opened()[0]);
  const { capabilities } = await (await api()).json();
  assert.deepEqual(capabilities, (await app.control("status")).capabilities);
  assert.equal(Object.keys(capabilities).length, 8);
  assert.equal(capabilities.paste.level, "clipboard");
  assert.equal(capabilities.secrets.reason, "unavailable");
  const result = await api({ settings: { bailianRegion: "singapore" }, keys: { bailian: "no-store" } });
  assert.equal(result.status, 400);
  assert.match((await result.json()).error, /钥匙串不可用/);
  assert.equal(app.requests().length, 0);
});

test("登录时启动默认开启，关闭后系统启动项和再次读取的状态一致，已有设置不自动打开", async (t) => {
  const app = await boot(t);
  const api = await session(app.opened()[0]);
  assert.equal((await (await api()).json()).autostart, true);
  assert.equal((await api({ autostart: false })).status, 200);
  assert.equal((await (await api()).json()).autostart, false);
  if (process.platform === "linux") {
    const [on, off] = readFileSync(join(app.home, "systemctl.log"), "utf8").trim().split("\n");
    assert.match(on, /^--user enable [\w-]+\.service$/);
    assert.equal(off, on.replace("enable", "disable"));
  }
  const next = await boot(t, {
    initialSettings: JSON.parse(readFileSync(join(app.configDir, "settings.json"), "utf8")),
  });
  assert.deepEqual(next.opened(), []);
  await next.cli("settings");
  const again = await session(next.opened()[0]);
  assert.equal((await (await again()).json()).autostart, false);
});

test("引导与设置链接返回能在浏览器独立加载的设置页", async (t) => {
  const app = await boot(t);
  await app.cli("settings");
  for (const url of app.opened()) {
    const page = await fetch(url);
    const html = await page.text();
    assert.match(html, /模型提供方/);
    assert.doesNotMatch(html, /当前润色风格/);
    assert.match(html, /新建场景/);
    assert.match(html, /收录词典/);
    assert.match(html, /启用/);
    assert.match(html, /以此为底新建/);
    assert.match(html, /补充要求/);
    assert.match(html, /试一试/);
    assert.match(html, /完整提示词/);
    assert.match(html, /新建词典/);
    assert.match(html, /标准写法/);
    assert.match(html, /添加听错写法/);
    assert.match(html, /按添加时间/);
    assert.match(html, /按命中次数/);
    assert.match(html, /每次都送/);
    assert.match(html, /相关时才送/);
    assert.match(html, /最近命中/);
    assert.match(html, /清除最近听写/);
    assert.match(html, /提交纠正/);
    assert.match(html, /待记录的纠错/);
    assert.match(html, /清空忽略名单/);
    assert.match(html, /恢复提示/);
    assert.match(html, /加入词典/);
    assert.match(html, /稍后处理/);
    assert.match(html, /以后忽略/);
    assert.match(html, /清除用量/);
    assert.match(html, /本月等待时间中位数/);
    assert.match(html, /次数含失败的调用，等待时间中位数只算成功的/);
    assert.match(html, /重试/);
    assert.match(html, /能力状态/);
    assert.match(html, /登录时启动/);
    assert.match(html, /热键绑定/);
    if (process.platform === "linux") {
      assert.match(html, /录制按键/);
      assert.match(html, /Esc.*Backspace.*Enter/);
    } else assert.doesNotMatch(html, /录制按键/);
    assert.match(html, /type="password"/);
    assert.match(html, /prefers-reduced-motion/);
  }
});

test("引导先于小帮手打开时，首次读取等到密钥能力报告", async (t) => {
  let initial;
  await boot(t, {
    variables: { READY_DELAY: "400" },
    async onHelperConnected(opened) {
      const api = await session(opened()[0]);
      initial = await (await api()).json();
    },
  });
  assert.equal(initial.capabilities?.secrets.available, true);
});

const styleApi = async (app) => settingsAction(await session(app.opened()[0]), "style");
const dictionaryApi = async (app) => settingsAction(await session(app.opened()[0]), "vocabulary");

function settingsAction(api, kind) {
  return async (action, fields = {}, status = 200) => {
    const response = await api({ [kind]: { action, ...fields } });
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
  };
}

test("润色风格的四种预设只读，复制和空白新建可取到五个选项", async (t) => {
  const styles = await styleApi(await boot(t));
  const { items } = await styles("list");
  assert.deepEqual(
    items.map(({ name, options }) => [
      name,
      ...["tone", "period", "list", "compression", "code"].map((key) => options[key]),
    ]),
    [
      ["聊天", "spoken", "omit", "none", "keep", "off"],
      ["正式书面", "written", "keep", "numbered", "keep", "off"],
      ["笔记 / 要点", "spoken", "omit", "points", "summarize", "off"],
      ["技术语境", "spoken", "keep", "numbered", "keep", "on"],
    ],
  );
  for (const item of items) {
    assert.equal(item.preset, true);
    for (const action of ["save", "delete"]) {
      assert.match((await styles(action, { id: item.id, name: "改名" }, 400)).error, /预设/);
    }
  }
});

test("自定义风格保存到 styles.json，不能和预设或彼此重名，补充要求最多 300 字", async (t) => {
  const app = await boot(t);
  const styles = await styleApi(app);
  const { items } = await styles("save", { name: " 工作 " });
  const work = items.at(-1);
  assert.equal(work.name, "工作");
  assert.deepEqual(work.options, items[0].options);
  const extra = "🌲".repeat(300);
  const copy = { name: "纪要", options: items[2].options, extra };
  await styles("save", copy);
  for (const name of ["聊天", " 工作 ", "纪要"]) {
    assert.match((await styles("save", { name }, 400)).error, /重名/);
  }
  await styles("save", { id: work.id, name: "纪要" }, 400);
  await styles("save", { name: " " }, 400);
  await styles("save", { name: "非法", options: { list: "other" } }, 400);
  assert.match((await styles("save", { name: "试", extra: `${extra}字` }, 400)).error, /300/);
  await styles("save", { id: work.id, name: "日常" });
  const list = (await styles("list")).items;
  assert.equal(list.length, 6);
  assert.equal(list[4].name, "日常");
  assert.deepEqual(list[5].options, copy.options);
  assert.equal(list[5].extra, extra);
  assert.match(readFileSync(join(app.configDir, "styles.json"), "utf8"), /日常/);
});

test("删除风格列出所有使用它的场景，改名仍在用，全部换掉后可删除", async (t) => {
  const call = await session((await boot(t)).opened()[0]);
  const scene = settingsAction(call, "scene");
  const styles = settingsAction(call, "style");
  const { id } = (await styles("save", { name: "临时" })).items.at(-1);
  const {
    items: [, a],
  } = await scene("save", { name: "周报", style: id });
  const {
    items: [, , b],
  } = await scene("save", { name: "月报", style: id });
  await styles("save", { id, name: "常用" });
  const { error } = await styles("delete", { id }, 400);
  assert.match(error, /周报、月报正在使用/);
  assert.doesNotMatch(error, /默认场景/);
  for (const item of [a, b]) await scene("save", { id: item.id, style: "formal" });
  await styles("delete", { id });
  assert.equal((await styles("list")).items.length, 4);
});

async function editCurrent(call, fields) {
  const scene = settingsAction(call, "scene");
  const { current } = await scene("list");
  return scene("save", { id: current, ...fields });
}

async function dictateMessages(app) {
  app.tap();
  await app.until("level");
  app.tap();
  await app.until("paste");
  await app.until("bar", "done");
  return app.requests().at(-1).body.messages;
}

test("听写随当前预设组合语气、句号、列表、压缩、反引号，空白新建等于聊天", async (t) => {
  const app = await boot(t);
  const call = await session(app.opened()[0]);
  const styles = settingsAction(call, "style");
  const chat = await dictateMessages(app);
  const { id } = (await styles("save", { name: "新风格" })).items.at(-1);
  await editCurrent(call, { style: id });
  assert.deepEqual(await dictateMessages(app), chat);
  for (const [id, pattern] of [
    ["formal", /收成书面语.*末尾的句号保留.*拆成编号列表.*不压缩.*不加反引号/s],
    ["notes", /语气和用词照他的来.*末尾都不加句号.*默认写成要点.*可以概括.*不加反引号/s],
    ["tech", /语气和用词照他的来.*末尾的句号保留.*拆成编号列表.*不压缩.*用反引号包起来/s],
  ]) {
    await editCurrent(call, { style: id });
    const [system, user] = await dictateMessages(app);
    assert.match(system.content, pattern);
    assert.deepEqual(user, chat[1]);
  }
});

test("组合风格在五条指令后追加补充要求，优先级受保持原意约束，完整提示词与实际请求一致", async (t) => {
  const app = await boot(t, { variables: { BAILIAN_API_KEY: "bl-good", FAKE_TRANSCRIPT: "看看 Speak More" } });
  const call = await session(app.opened()[0]);
  const styles = settingsAction(call, "style");
  await app.cli("dict", "add", "SpeakMore");
  const extra = "每个步骤末尾用感叹号";
  const draft = {
    options: { tone: "written", period: "omit", list: "points", compression: "keep", code: "on" },
    extra,
  };
  const { id } = (await styles("save", { name: "步骤", ...draft })).items.at(-1);
  await editCurrent(call, { style: id });
  const [system, user] = await dictateMessages(app);
  assert.match(
    system.content,
    /收成书面语.*末尾都不加句号.*默认写成要点.*不压缩.*用反引号包起来.*\n另外，用户还要求：每个步骤末尾用感叹号\n.*只输出成品文字.*用户词典.*\nSpeakMore\n.*按上下文/s,
  );
  assert.match(system.content, /补充要求优先于风格选项.*不能推翻.*保持是他的话/s);
  assert.doesNotMatch(user.content, /步骤|SpeakMore/);
  assert.equal((await styles("prompt", draft)).prompt, system.content);
});

test("试一试用未保存的设置只发一次润色请求，按实际 token 记一笔用量，不切换风格或新增听写", async (t) => {
  const app = await boot(t);
  const call = await session(app.opened()[0]);
  const styles = settingsAction(call, "style");
  const draft = { extra: "用短句", options: { code: "on", list: "numbered" } };
  const usage = async () => JSON.parse(await app.cli("usage", "--json")).models;
  assert.deepEqual(await usage(), []);
  const before = app.requests().length;
  const { original, text } = await styles("try", draft);
  assert.ok(original.length > 0);
  assert.equal(text, "明天见 👋");
  const requests = app.requests().slice(before);
  assert.equal(requests.length, 1);
  const [system, user] = requests[0].body.messages;
  assert.match(system.content, /拆成编号列表.*用反引号包起来.*另外，用户还要求：用短句/s);
  assert.ok(user.content.includes(`<原文>\n${original}\n</原文>`));
  const [after] = await usage();
  assert.equal(after.model, "deepseek-v4.1-flash");
  assert.deepEqual(after.total, { transcriptions: 0, audioSeconds: 0, polishes: 1, inputTokens: 11, outputTokens: 3 });
  assert.equal((await settingsAction(call, "scene")("list")).items[0].style, "chat");
  assert.equal((await styles("list")).items.length, 4);
  assert.deepEqual(JSON.parse(await app.cli("history", "--json")), []);
});

test("有最近听写时试一试用转写原文，不用成品", async (t) => {
  const app = await boot(t);
  const styles = await styleApi(app);
  await dictateMessages(app);
  const { original } = await styles("try");
  assert.equal(original, "嗯明天见");
  assert.match(app.requests().at(-1).body.messages.at(-1).content, /<原文>\n嗯明天见\n<\/原文>/);
});

const unusedEntry = { hitCount: 0, lastHitAt: null, alwaysSent: true };

test("旧词典只迁移一次，原有词条保留顺序，命令行与设置共用「我的词条」", async (t) => {
  const app = await boot(t, { initialConfig: { "vocabulary.json": { terms: [" Runzo ", "runzo", "埋点"] } } });
  const legacy = join(app.configDir, "vocabulary.json");
  const dictionaries = await dictionaryApi(app);
  const { items } = await dictionaries("list");
  assert.equal(items.length, 1);
  assert.equal(items[0].name, "我的词条");
  assert.deepEqual(items[0].entries, [
    { ...unusedEntry, standard: "Runzo", misheard: [] },
    { ...unusedEntry, standard: "埋点", misheard: [] },
  ]);
  writeFileSync(legacy, JSON.stringify({ terms: ["旧数据"] }));
  await app.cli("dict", "add", "KDE");
  const [book] = (await dictionaries("list")).items;
  assert.equal(book.id, items[0].id);
  assert.deepEqual(book.entries, [{ ...unusedEntry, standard: "KDE", misheard: [] }, ...items[0].entries]);
  assert.match(await app.cli("dict"), /我的词条.*KDE.*Runzo.*埋点/s);
});

test("专有词典可新建、改名和删除，空名与重名不写入，删完不会重新迁移", async (t) => {
  const app = await boot(t, { initialConfig: { "vocabulary.json": ["GitHub"] } });
  const books = await dictionaryApi(app);
  const {
    items: [first, second],
  } = await books("save", { name: " 开发 " });
  assert.equal(second.name, "开发");
  assert.deepEqual(second.entries, []);
  assert.match((await books("save", { name: " " }, 400)).error, /名称/);
  assert.match((await books("save", { name: "开发" }, 400)).error, /重名/);
  assert.match((await books("save", { id: first.id, name: " 开发 " }, 400)).error, /重名/);
  await books("save", { id: first.id, name: "项目" });
  await books("delete", { id: second.id });
  assert.deepEqual((await books("list")).items, [{ ...first, name: "项目" }]);
  await books("delete", { id: first.id });
  assert.deepEqual(
    (await books("list")).items.map((book) => book.entries),
    [[]],
  );
});

test("同一本词典的标准写法不重复，编辑可单删听错写法，删词条不影响另一本", async (t) => {
  const app = await boot(t);
  const books = await dictionaryApi(app);
  const {
    items: [{ id }, other],
  } = await books("save", { name: "项目" });
  const entry = { standard: " GitHub ", misheard: ["吉特哈布", " 吉哈布 "] };
  await books("saveEntry", { id, ...entry });
  await books("saveEntry", { id: other.id, standard: "GitHub" });
  await books("saveEntry", { id, standard: "KDE" });
  for (const invalid of [
    { standard: " " },
    { standard: "Git", misheard: [" "] },
    { standard: "github" },
    { previous: "KDE", standard: "ＧitHub" },
  ])
    assert.ok((await books("saveEntry", { id, ...invalid }, 400)).error);
  const list = async () => (await books("list")).items[0].entries;
  assert.deepEqual(await list(), [
    { ...unusedEntry, standard: "KDE", misheard: [] },
    { ...unusedEntry, standard: "GitHub", misheard: ["吉特哈布", "吉哈布"] },
  ]);
  await books("saveEntry", { id, previous: "GitHub", standard: "GitHub Actions", misheard: ["吉哈布"] });
  await books("deleteEntry", { id, previous: "KDE" });
  assert.deepEqual(await list(), [{ ...unusedEntry, standard: "GitHub Actions", misheard: ["吉哈布"] }]);
  assert.deepEqual((await books("list")).items[1].entries, [{ ...unusedEntry, standard: "GitHub", misheard: [] }]);
});

test("听写按场景挂的专有词典去重，转写只收标准写法，润色按上下文判断，贴字不替换听错写法", async (t) => {
  const app = await boot(t);
  const call = await session(app.opened()[0]);
  const api = settingsAction(call, "vocabulary");
  await api("save", { name: "工作" });
  const {
    items: [, first, second],
  } = await api("save", { name: "联系人" });
  await editCurrent(call, { dictionaries: [first.id, second.id] });
  await api("saveEntry", { id: first.id, standard: "KDE" });
  await api("saveEntry", { id: first.id, standard: "明天健", misheard: ["明天见"] });
  app.tap();
  await app.until("level");
  await api("saveEntry", { id: second.id, standard: "明天健", misheard: ["明天见", "明添健"] });
  await api("saveEntry", { id: second.id, standard: "小周" });
  app.tap();
  assert.equal((await app.until("paste")).text, "明天见 👋");
  const [asr, polish] = app.requests().slice(-2);
  assert.deepEqual(asr.body.messages[0], { role: "system", content: [{ type: "text", text: "明天健，KDE，小周" }] });
  assert.doesNotMatch(JSON.stringify(asr.body), /明天见|明添健/);
  const [system, user] = polish.body.messages;
  assert.equal(system.role, "system");
  assert.match(system.content, /用户词典.*\n明天健（常被听成：明天见、明添健）\n.*按上下文判断/s);
  assert.doesNotMatch(system.content, /KDE|小周/);
  assert.match(user.content, /<原文>\n嗯明天见\n/);
  const styles = settingsAction(call, "style");
  assert.equal((await styles("prompt")).prompt, system.content);
  await styles("try");
  assert.deepEqual(app.requests().at(-1).body.messages[0], system);
});

test("百炼热词按标准写法的长度挑选，润色预算计入听错写法，超限后继续挑短词", async (t) => {
  const app = await boot(t, {
    variables: { BAILIAN_API_KEY: "bl-good", SPEAKMORE_TRANSCRIBER: "bailian/qwen-audio-3.1-asr-flash" },
  });
  const books = await dictionaryApi(app);
  const {
    items: [{ id }],
  } = await books("list");
  await books("saveEntry", { id, standard: "GitHub", misheard: ["吉特哈布", "明天"] });
  await books("saveEntry", { id, standard: "字".repeat(16), misheard: ["天见"] });
  await books("saveEntry", {
    id,
    standard: "KDE",
    misheard: ["明天见", ...Array.from({ length: 65 }, (_, i) => "听".repeat(47) + i)],
  });
  const [system] = await dictateMessages(app);
  const audio = app.requests().at(-2).body;
  assert.deepEqual(audio.parameters.vocabulary, { KDE: 4, GitHub: 4 });
  assert.doesNotMatch(JSON.stringify(audio), /吉特哈布|听听/);
  assert.match(system.content, /字{16}（常被听成：天见）\nGitHub（常被听成：吉特哈布、明天）/);
  assert.doesNotMatch(system.content, /KDE|听听/);
});

test("新词典文件损坏或有重名时拒绝写入，不提示改回旧格式或泄露词条", async (t) => {
  const app = await boot(t);
  const books = await dictionaryApi(app);
  const file = join(app.configDir, "dictionaries.json");
  const book = { id: "one", name: "内部项目", entries: [] };
  for (const content of ['{"items":["内部项目",', JSON.stringify({ items: [book, { ...book, id: "two" }] })]) {
    writeFileSync(file, content);
    const { error } = await books("save", { name: "其他" }, 400);
    assert.match(error, /dictionaries\.json/);
    assert.doesNotMatch(error, /terms|内部项目/);
    assert.equal(readFileSync(file, "utf8"), content);
  }
});

test("新装只有默认场景，使用聊天，自动挂上「我的词条」作为收录词典", async (t) => {
  const app = await boot(t);
  const call = await session(app.opened()[0]);
  const scenes = await settingsAction(call, "scene")("list");
  const {
    items: [book],
  } = await settingsAction(call, "vocabulary")("list");
  assert.equal(book.name, "我的词条");
  assert.deepEqual(scenes.dictionaries, [{ id: book.id, name: "我的词条" }]);
  assert.equal(scenes.styles[0].name, "聊天");
  assert.deepEqual(scenes.items, [
    { id: scenes.current, name: "默认场景", style: "chat", dictionaries: [book.id], collection: book.id },
  ]);
});

test("升级时默认场景沿用旧风格和原有词典，原来的风格选择不再保存", async (t) => {
  const app = await boot(t, {
    initialConfig: {
      "styles.json": { current: "work", custom: [{ id: "work", name: "会议", extra: "分段记录" }] },
      "dictionaries.json": { items: ["A", "B"].map((id) => ({ id, name: id, entries: [] })) },
    },
  });
  const call = await session(app.opened()[0]);
  const {
    items: [scene],
  } = await settingsAction(call, "scene")("list");
  assert.equal(scene.style, "work");
  assert.deepEqual(scene.dictionaries, ["A", "B"]);
  assert.equal(scene.collection, "A");
  assert.match((await dictateMessages(app))[0].content, /分段记录/);
  assert.equal("current" in JSON.parse(readFileSync(join(app.configDir, "styles.json"), "utf8")), false);
});

test("新建场景、改名、按顺序挂词典并指定收录词典，摘完自动新建，拒绝重名或无效引用", async (t) => {
  const call = await session((await boot(t)).opened()[0]);
  const scene = settingsAction(call, "scene");
  const books = settingsAction(call, "vocabulary");
  const {
    items: [first],
  } = await scene("list");
  const {
    items: [, second],
  } = await scene("save", { name: " 邮件 ", style: "formal" });
  assert.equal(second.name, "邮件");
  assert.equal(second.style, "formal");
  assert.notEqual(second.collection, first.collection);
  assert.deepEqual(second.dictionaries, [second.collection]);
  const id = second.id;
  const dictionaries = [first.collection, second.collection];
  const updated = await scene("save", { id, name: "周报", dictionaries, collection: first.collection });
  assert.deepEqual(updated.items[1], { ...second, name: "周报", dictionaries, collection: first.collection });
  const reordered = await scene("save", { id, dictionaries: dictionaries.toReversed() });
  assert.equal(reordered.items[1].collection, first.collection);
  for (const invalid of [
    { name: " " },
    { name: " 周报 " },
    { id, name: first.name },
    { id, style: "gone" },
    { id, dictionaries: ["gone"] },
    { id, collection: "gone" },
    { id, dictionaries: [first.collection, first.collection] },
  ]) {
    assert.ok((await scene("save", invalid, 400)).error);
  }
  const empty = await scene("save", { id, dictionaries: [] });
  const book = (await books("list")).items.at(-1);
  assert.match(book.name, /^我的词条/);
  assert.ok(!dictionaries.includes(book.id));
  assert.deepEqual(empty.items[1].dictionaries, [book.id]);
  assert.equal(empty.items[1].collection, book.id);
});

test("删除共享词典从所有场景摘下，收录词典改取剩余第一本，没有则新建", async (t) => {
  const call = await session((await boot(t)).opened()[0]);
  const scene = settingsAction(call, "scene");
  const books = settingsAction(call, "vocabulary");
  const {
    items: [first],
  } = await scene("list");
  const {
    items: [, a],
  } = await books("save", { name: "工作" });
  const {
    items: [, , b],
  } = await books("save", { name: "联系" });
  const {
    items: [, second],
  } = await scene("save", { name: "项目", dictionaries: [b.id, first.collection, a.id], collection: first.collection });
  const result = await books("delete", { id: first.collection });
  const replacement = result.items.find((item) => item.name === "我的词条");
  assert.ok(replacement);
  assert.notEqual(replacement.id, first.collection);
  assert.deepEqual((await scene("list")).items, [
    { ...first, dictionaries: [replacement.id], collection: replacement.id },
    { ...second, dictionaries: [b.id, a.id], collection: b.id },
  ]);
});

test("托盘列出全部场景，设置启用和菜单选择互通，重启沿用，删除当前退回第一项且不能删光", {
  timeout: 10000,
}, async (t) => {
  const app = await boot(t);
  const scene = settingsAction(await session(app.opened()[0]), "scene");
  const initial = await app.until("tray");
  assert.equal(initial.tooltip, "当前场景：默认场景");
  const {
    items: [first, second],
  } = await scene("save", { name: "办公" });
  const menu = await app.until("tray");
  const radio = menu.items.filter((item) => item.group);
  assert.deepEqual(
    radio.map((item) => [item.label, item.group, item.checked]),
    [
      ["默认场景", "scene", true],
      ["办公", "scene", false],
    ],
  );
  await scene("select", { id: second.id });
  const selected = await app.until("tray");
  assert.deepEqual(
    selected.items.filter((item) => item.group).map((item) => item.checked),
    [false, true],
  );
  app.send({ event: "menu", id: radio[0].id });
  assert.equal((await app.until("tray")).tooltip, "当前场景：默认场景");
  assert.equal((await scene("list")).current, first.id);
  app.send({ event: "click", id: radio[1].id });
  const switched = await app.until("tray");
  assert.equal(switched.tooltip, "当前场景：办公");
  assert.deepEqual(switched.items, selected.items);
  app.send({ event: "click", id: "quit" });
  assert.deepEqual(await app.waitForExit(), [0, null]);
  const restart = await boot(t, {
    initialConfigDir: app.configDir,
  });
  assert.equal((await restart.until("tray")).tooltip, "当前场景：办公");
  await restart.cli("settings");
  const again = settingsAction(await session(restart.opened().at(-1)), "scene");
  assert.equal((await again("delete", { id: second.id })).current, first.id);
  assert.equal((await restart.until("tray")).tooltip, "当前场景：默认场景");
  assert.match((await again("delete", { id: first.id }, 400)).error, /最后|至少/);
});

test("启动时上次场景已不存在，托盘和设置页均回到列表第一项", async (t) => {
  const app = await boot(t, {
    initialConfig: {
      "scenes.json": {
        current: "removed",
        items: ["first", "second"].map((id) => ({ id, name: id, style: "chat", dictionaries: ["a"], collection: "a" })),
      },
      "dictionaries.json": { items: [{ id: "a", name: "术语", entries: [] }] },
    },
  });
  assert.equal((await app.until("tray")).tooltip, "当前场景：first");
  assert.equal((await settingsAction(await session(app.opened()[0]), "scene")("list")).current, "first");
});

async function scenePair(t, options) {
  const app = await boot(t, {
    variables: { BAILIAN_API_KEY: "bl-good", FAKE_TRANSCRIPT: "日常词 Plasma 和 KDE", ...options?.variables },
  });
  const call = await session(app.opened()[0]);
  const scene = settingsAction(call, "scene");
  const books = settingsAction(call, "vocabulary");
  const {
    items: [first],
  } = await scene("list");
  await books("saveEntry", { id: first.collection, standard: "日常词" });
  const {
    items: [, a],
  } = await books("save", { name: "开发" });
  const {
    items: [, , b],
  } = await books("save", { name: "项目" });
  await books("saveEntry", { id: a.id, standard: "KDE" });
  await books("saveEntry", { id: b.id, standard: "Plasma" });
  await app.until("tray");
  const {
    items: [, second],
  } = await scene("save", { name: "开发", style: "tech", dictionaries: [b.id, a.id] });
  const menu = await app.until("tray");
  return { app, scene, second, menu };
}

test("录音中从托盘切换，这次的悬浮条、转写和润色使用新场景及其词典顺序", { timeout: 6000 }, async (t) => {
  const { app, menu } = await scenePair(t);
  app.tap();
  assert.equal((await app.until("bar", "recording")).message, "默认场景");
  app.send({ event: "menu", id: menu.items.find((item) => item.label === "开发").id });
  assert.equal((await app.until("bar", "recording")).message, "开发");
  app.tap();
  assert.equal((await app.until("bar", "finishing")).message, "开发");
  await app.until("paste");
  const [asr, polish] = app.requests().slice(-2);
  assert.equal(asr.body.messages[0].content[0].text, "Plasma，KDE");
  const system = polish.body.messages[0].content;
  assert.match(system, /用反引号包起来.*Plasma\nKDE/s);
  assert.doesNotMatch(system, /日常词/);
});

function cycleScene(app) {
  for (const down of [true, false]) app.send({ event: "binding", action: "switchScene", down });
}
test("切换场景动作只响应按下，按列表循环，悬浮条提示约 1.5 秒后收起", { timeout: 7000 }, async (t) => {
  const { app } = await scenePair(t);
  cycleScene(app);
  assert.equal((await app.until("tray")).tooltip, "当前场景：开发");
  assert.equal((await app.until("bar", "done")).message, "已切换至 开发");
  const start = performance.now();
  await app.until("bar", "idle");
  assert.ok(performance.now() - start >= 1350);
  cycleScene(app);
  assert.equal((await app.until("tray")).tooltip, "当前场景：默认场景");
  assert.equal((await app.until("bar", "done")).message, "已切换至 默认场景");
});

test("整理中切换只影响下一次，即使还没收齐录音，提示结束也恢复这次的场景名", { timeout: 8000 }, async (t) => {
  const { app, scene, second } = await scenePair(t, { variables: { BAILIAN_API_KEY: "bl-good", HOLD_FIRST_END: "1" } });
  app.tap();
  await app.until("level");
  app.tap();
  await app.until("stop");
  cycleScene(app);
  assert.equal((await app.until("bar", "finishing")).message, "已切换至 开发");
  assert.equal((await app.until("bar", "finishing")).message, "默认场景");
  assert.equal((await scene("list")).current, second.id);
  app.finishRecording();
  await app.until("bar", "done");
  assert.equal(app.requests().at(-2).body.messages[0].content[0].text, "日常词");
  assert.match(app.requests().at(-1).body.messages[0].content, /不加反引号.*日常词/s);
  const [system] = await dictateMessages(app);
  assert.equal(app.requests().at(-2).body.messages[0].content[0].text, "Plasma，KDE");
  assert.match(system.content, /用反引号包起来.*Plasma\nKDE/s);
});

test("场景文件损坏时仍能打开设置，不覆盖原文件或把内容发给小帮手", async (t) => {
  const invalid = { items: [{ name: "内部内容" }] };
  const app = await boot(t, { initialConfig: { "scenes.json": invalid } });
  const scene = settingsAction(await session(app.opened()[0]), "scene");
  assert.match((await scene("list", {}, 400)).error, /scenes\.json/);
  assert.doesNotMatch(JSON.stringify(await app.until("tray")), /内部内容/);
  assert.deepEqual(JSON.parse(readFileSync(join(app.configDir, "scenes.json"), "utf8")), invalid);
});

test("词典已删除而场景尚未更新，重启后补上收录词典", async (t) => {
  const app = await boot(t, {
    initialConfig: {
      "scenes.json": {
        current: "a",
        items: [{ id: "a", name: "日常", style: "chat", dictionaries: ["removed"], collection: "removed" }],
      },
      "dictionaries.json": { items: [] },
    },
  });
  const {
    items: [scene],
    dictionaries,
  } = await settingsAction(await session(app.opened()[0]), "scene")("list");
  assert.equal(dictionaries[0].name, "我的词条");
  assert.deepEqual(scene.dictionaries, [dictionaries[0].id]);
  assert.equal(scene.collection, dictionaries[0].id);
});

test("重启时删除过期录音，试一试仍能取到最新一条的原文", async (t) => {
  const now = Date.now();
  const app = await boot(t, {
    variables: { BAILIAN_API_KEY: "bl-good", REJECT_FIRST_POLISH: "1", FAKE_TIME: String(now) },
  });
  app.tap();
  await app.until("level");
  app.tap();
  await app.until("bar", "error");
  const [failed] = JSON.parse(await app.cli("history", "--json"));
  await app.control("quit");
  await app.waitForExit();
  const restarted = await boot(t, {
    initialDataDir: app.dataDir,
    variables: { BAILIAN_API_KEY: "bl-good", FAKE_TIME: String(now + 7 * 86400000) },
  });
  const [row] = JSON.parse(await restarted.cli("history", "--json"));
  assert.equal(row.audioLocalPath, null);
  assert.equal(row.id, failed.id);
  const styles = await styleApi(restarted);
  assert.equal((await styles("try")).original, "嗯明天见");
});

async function failedPolish(t, variables = {}) {
  const app = await boot(t, { variables: { BAILIAN_API_KEY: "bl-good", REJECT_FIRST_POLISH: "1", ...variables } });
  app.tap();
  await app.until("level");
  app.tap();
  await app.until("bar", "error");
  const api = await session(app.opened()[0]);
  const recent = settingsAction(api, "recent");
  const [row] = JSON.parse(await app.cli("history", "--json"));
  return { app, api, recent, row };
}

test("设置页用当前模型提供方和场景重试，原位更新并删录音，只复制不贴字", async (t) => {
  const { app, api, recent, row } = await failedPolish(t);
  const {
    items: [failed],
  } = await recent("list");
  assert.equal(failed.id, row.id);
  assert.equal(failed.scene, "默认场景");
  assert.equal(failed.canRetry, true);
  assert.equal(failed.retryUntil, Date.parse(row.createdAt) + 7 * 86400000);
  const scene = settingsAction(api, "scene");
  const updated = await scene("save", { name: "开发", style: "tech" });
  await scene("select", { id: updated.items.at(-1).id });
  const settings = { transcriber: "groq", polish: "openrouter/studio/abc" };
  assert.equal((await api({ settings, keys: { groq: "audio-secret", openrouter: "text-secret" } })).status, 200);
  const audio = readFileSync(row.audioLocalPath);
  const result = await recent("retry", { id: row.id });
  const [asr, polish] = app.requests().slice(-2);
  assert.equal(asr.body.model, "whisper-large-v3-turbo");
  assert.deepEqual(Buffer.from(asr.body.file, "base64"), audio);
  assert.equal(polish.body.model, "studio/abc");
  assert.match(polish.body.messages[0].content, /用反引号包起来/);
  assert.equal((await app.until("clipboard")).text, "明天见 👋");
  assert.equal(
    app.commands.some(({ cmd }) => cmd === "paste"),
    false,
  );
  assert.equal(result.items.length, 1);
  const [done] = result.items;
  assert.equal(done.id, row.id);
  assert.equal(done.createdAt, row.createdAt);
  assert.equal(done.scene, "开发");
  assert.equal(done.status, "completed");
  assert.equal(done.canRetry, false);
  assert.equal(done.original, "嗯明天见");
  assert.equal(done.refinedText, "明天见 👋");
  assert.equal(existsSync(row.audioLocalPath), false);
  assert.equal(JSON.parse(await app.cli("history", "--json"))[0].audioLocalPath, null);
  await recent("retry", { id: row.id }, 400);
});

test("清除最近听写需要确认，清除失败录音和试一试原文，不清用量", async (t) => {
  const { app, api, recent, row } = await failedPolish(t);
  await dictateMessages(app);
  const usage = async () => JSON.parse(await app.cli("usage", "--json")).models;
  const before = await usage();
  await recent("clear", {}, 400);
  assert.equal((await recent("list")).items.length, 2);
  const unrelated = join(row.audioLocalPath, "..", "notes.txt");
  writeFileSync(unrelated, "保留");
  assert.ok(existsSync(row.audioLocalPath));
  assert.deepEqual((await recent("clear", { confirmed: true })).items, []);
  assert.equal(readFileSync(unrelated, "utf8"), "保留");
  assert.equal(existsSync(row.audioLocalPath), false);
  assert.deepEqual(JSON.parse(await app.cli("history", "--json")), []);
  assert.deepEqual(await usage(), before);
  assert.doesNotMatch(readFileSync(join(app.dataDir, "recent.db"), "utf8"), /嗯明天见|明天见 👋/);
  assert.equal((await settingsAction(api, "style")("try")).example, true);
});

test("只有试一试写入用量时，也清掉满七天的失败录音并停止提供重试", async (t) => {
  const now = Date.now();
  const { app, api, row } = await failedPolish(t, { FAKE_TIME: String(now) });
  writeFileSync(join(app.home, "time"), String(now + 7 * 86400000));
  await settingsAction(api, "style")("try");
  assert.equal(existsSync(row.audioLocalPath), false);
  await app.cli("settings");
  const recent = settingsAction(await session(app.opened().at(-1)), "recent");
  assert.equal((await recent("list")).items[0].canRetry, false);
  await recent("retry", { id: row.id }, 400);
});

test("失败录音已被移走时，设置页保留原文并停止提供重试", async (t) => {
  const { app, recent, row } = await failedPolish(t);
  renameSync(row.audioLocalPath, join(app.home, "moved.wav"));
  const [failed] = (await recent("list")).items;
  assert.equal(failed.original, "嗯明天见");
  assert.equal(failed.canRetry, false);
  assert.equal(JSON.parse(await app.cli("history", "--json"))[0].audioLocalPath, null);
  const before = app.requests().length;
  await recent("retry", { id: failed.id }, 400);
  assert.equal(app.requests().length, before);
});

test("用量按模型提供方和型号分行，本地月初计入本月，等待时间取各次调用的中位数", async (t) => {
  const app = await boot(t, {
    variables: { TZ: "Asia/Shanghai", FAKE_TIME: String(Date.parse("2026-12-10T08:00:00Z")) },
  });
  const usage = settingsAction(await session(app.opened()[0]), "usage");
  const db = new DatabaseSync(join(app.dataDir, "recent.db"));
  db.exec(`INSERT INTO model_calls
    (provider, model, purpose, input_tokens, output_tokens, audio_seconds, latency_ms, created_at) VALUES
    ('custom','mix','transcribe',9,3,2.5,9999,'2026-11-30T15:59:59.999Z'),
    ('custom','mix','polish',100,2,0,900,'2026-11-30T16:00:00.000Z'),
    ('custom','mix','transcribe',9,3,1.5,200,'2026-12-01T01:00:00.000Z'),
    ('custom','mix','correct',23,8,0,411,'2026-12-01T01:00:01.000Z'),
    ('custom','mix','try',10,4,0,400,'2026-12-01T01:00:02.000Z'),
    ('openai','mix','polish',8,1,0,80,'2026-12-01T01:00:03.000Z'),
    ('openai','old','polish',7,5,0,50,'2025-01-01T00:00:00.000Z')`);
  db.close();
  const { models } = await usage("list");
  assert.deepEqual(models, [
    {
      provider: "custom",
      model: "mix",
      month: { transcriptions: 1, audioSeconds: 1.5, polishes: 3, inputTokens: 133, outputTokens: 14 },
      total: { transcriptions: 2, audioSeconds: 4, polishes: 3, inputTokens: 133, outputTokens: 14 },
      medianMs: 405.5,
    },
    {
      provider: "openai",
      model: "mix",
      month: { transcriptions: 0, audioSeconds: 0, polishes: 1, inputTokens: 8, outputTokens: 1 },
      total: { transcriptions: 0, audioSeconds: 0, polishes: 1, inputTokens: 8, outputTokens: 1 },
      medianMs: 80,
    },
    {
      provider: "openai",
      model: "old",
      month: { transcriptions: 0, audioSeconds: 0, polishes: 0, inputTokens: 0, outputTokens: 0 },
      total: { transcriptions: 0, audioSeconds: 0, polishes: 1, inputTokens: 7, outputTokens: 5 },
      medianMs: null,
    },
  ]);
});

test("清除用量需要确认，只清用量，保留最近听写与失败录音", async (t) => {
  const { app, api, recent, row } = await failedPolish(t);
  await dictateMessages(app);
  const usage = settingsAction(api, "usage");
  const entries = await recent("list");
  const before = await usage("list");
  assert.equal(before.models.length, 2);
  assert.deepEqual(JSON.parse(await app.cli("usage", "--json")), before);
  await usage("clear", {}, 400);
  assert.deepEqual(await usage("list"), before);
  assert.deepEqual(await usage("clear", { confirmed: true }), { models: [] });
  assert.deepEqual(JSON.parse(await app.cli("usage", "--json")), { models: [] });
  assert.deepEqual(await recent("list"), entries);
  assert.ok(existsSync(row.audioLocalPath));
});

test("本月某型号只有失败调用时仍计次数，设置页和命令行都没有等待时间中位数", async (t) => {
  const { app, api } = await failedPolish(t);
  const report = await settingsAction(api, "usage")("list");
  const polish = report.models.find(({ model }) => model === "deepseek-v4.1-flash");
  assert.equal(polish.month.polishes, 1);
  assert.equal(polish.total.polishes, 1);
  assert.equal(polish.medianMs, null);
  assert.deepEqual(JSON.parse(await app.cli("usage", "--json")), report);
  assert.match(await app.cli("usage"), /deepseek-v4\.1-flash.*润色 1 次.*—$/m);
});

test("同一型号的润色被截断、试一试成功，次数和 token 都累计，中位数只取成功调用", async (t) => {
  const { app, api } = await failedPolish(t, { REJECT_FIRST_POLISH: "truncated" });
  await settingsAction(api, "style")("try");
  // 固定两次调用的等待时间，避免实际耗时相同而掩盖错误。
  const db = new DatabaseSync(join(app.dataDir, "recent.db"));
  db.exec(`UPDATE model_calls SET latency_ms = CASE purpose WHEN 'polish' THEN 900 ELSE 310 END
           WHERE model = 'deepseek-v4.1-flash'`);
  db.close();
  const report = await settingsAction(api, "usage")("list");
  const polish = report.models.find(({ model }) => model === "deepseek-v4.1-flash");
  assert.equal(polish.month.polishes, 2);
  assert.equal(polish.total.polishes, 2);
  assert.equal(polish.month.inputTokens, 22);
  assert.equal(polish.month.outputTokens, 5);
  assert.equal(polish.medianMs, 310);
  assert.deepEqual(JSON.parse(await app.cli("usage", "--json")), report);
});

test("引导跳过密钥和热键后重启可继续授权，完成后不再自动打开", async (t) => {
  const app = await boot(t, { variables: {} });
  const api = await session(app.opened()[0]);
  const restart = (previous) =>
    boot(t, { variables: {}, initialSettings: JSON.parse(readFileSync(join(previous.configDir, "settings.json"))) });
  assert.equal((await api({ welcomeStep: "hotkeys" })).status, 200);
  assert.equal((await api({ welcomeStep: "permissions" })).status, 200);
  const next = await restart(app);
  assert.match(next.opened()[0], /\/welcome\?token=/);
  const resume = await session(next.opened()[0]);
  assert.equal((await (await resume()).json()).welcomeStep, "permissions");
  assert.equal((await resume({ welcomeStep: "done" })).status, 200);
  assert.deepEqual((await restart(next)).opened(), []);
});

test("引导授权仅限贴字与录音，取消后保留复制降级并允许重试", async (t) => {
  const app = await boot(t, { paste: "clipboard", variables: { REFUSE_FIRST_PASTE: "1" } });
  const api = await session(app.opened()[0]);
  const authorize = settingsAction(api, "permissions");
  await authorize("request", { name: "secrets" }, 400);
  const denied = await authorize("request", { name: "paste" });
  assert.equal(denied.capabilities.paste.level, "clipboard");
  const granted = await authorize("request", { name: "paste" });
  assert.equal(granted.capabilities.paste.level, "shortcut");
  assert.equal((await (await api()).json()).capabilities.paste.level, "shortcut");
});

test("引导请求贴字和录音授权，结果在设置和听写中立即生效", { timeout: 4000 }, async (t) => {
  const app = await boot(t, { paste: "clipboard", recording: false });
  const api = await session(app.opened()[0]);
  const authorize = settingsAction(api, "permissions");
  const initial = (await (await api()).json()).capabilities;
  assert.equal(initial.paste.level, "clipboard");
  assert.equal(initial.recording.available, false);
  const { capabilities } = await authorize("request", { name: "paste" });
  assert.equal((await app.until("authorize")).name, "paste");
  assert.equal(capabilities.paste.level, "shortcut");
  assert.equal(capabilities.recording.available, false);
  await authorize("request", { name: "recording" });
  assert.equal((await app.until("authorize")).name, "recording");
  assert.ok(!app.commands.some(({ cmd }) => ["paste", "clipboard", "record"].includes(cmd)));
  const current = (await (await api()).json()).capabilities;
  assert.equal(current.recording.level, "pcm");
  assert.equal(current.paste.level, "shortcut");
  app.tap();
  await app.until("level");
  app.tap();
  assert.equal((await app.until("paste")).mode, "shortcut");
});

test("引导从未绑定打开系统热键设置，收到新的绑定表才显示听写和纠正键", { timeout: 4000 }, async (t) => {
  const app = await boot(t);
  const api = await session(app.opened()[0]);
  const triggers = async () =>
    (await (await api()).json()).hotkeys.filter(({ id }) => ["dictate", "correct"].includes(id)).map((h) => h.trigger);
  app.send({ event: "bound", bindings: { dictate: " ", correct: "" }, configurable: true });
  await app.until("bar", "notice");
  assert.deepEqual(await triggers(), ["", ""]);
  assert.equal((await api({ hotkeys: { action: "configure" } })).status, 200);
  await app.until("configureShortcuts");
  assert.deepEqual(await triggers(), ["", ""]);
  app.send({ event: "bound", bindings: { dictate: "Meta+K", correct: "Alt+K" }, configurable: true });
  for (let i = 0; i < 100 && !(await triggers())[0]; i++) await sleep(10);
  assert.deepEqual(await triggers(), ["Meta+K", "Alt+K"]);
});

test("热键页读取实际绑定，跳转系统设置，旧 portal 不可跳转", async (t) => {
  const app = await boot(t);
  const api = await session(app.opened()[0]);
  const bindings = { dictate: "Alt+D", correct: "", cancel: "", switchScene: "Alt+S" };
  app.send({ event: "bound", bindings, configurable: true });
  app.send({ event: "binding", action: "dictate", down: true });
  await app.until("level");
  const { hotkeys } = await (await api()).json();
  assert.deepEqual(
    hotkeys.map(({ description, trigger }) => [description, trigger]),
    [
      ["听写", "Alt+D"],
      ["纠正", ""],
      ["取消听写", ""],
      ["切换场景", "Alt+S"],
    ],
  );
  const configure = () => api({ hotkeys: { action: "configure" } });
  assert.equal((await configure()).status, 200);
  await app.until("configureShortcuts");
  app.send({ event: "bound", bindings: {}, configurable: false });
  const prompt = await app.until("bar", "notice");
  assert.equal(prompt.action, undefined);
  assert.equal((await configure()).status, 400);
});

test("纠正未改动或只改全半角标点、空白时直接结束，不调模型", async (t) => {
  const app = await boot(t);
  const call = await session(app.opened()[0]);
  await dictateMessages(app);
  const [{ id, refinedText }] = (await settingsAction(call, "recent")("list")).items;
  const before = app.requests().length;
  for (const text of [refinedText, "明 天，见!…👋。", "明天见\n\t👋"]) {
    const result = await settingsAction(call, "correction")("submit", { id, text });
    assert.deepEqual(result.pairs, []);
    assert.match(result.notice, /无需记录/);
  }
  assert.equal(app.requests().length, before);
});

const heard = "请在飞书上讨论酷伯、瑞克特、皮蛋和蓝图。";
const edited = "在飞书上讨论 Kube、React、Python 和蓝兔吧！";
const corrections = [
  { misheard: "酷伯", standard: "Kube" },
  { misheard: "瑞克特", standard: "React" },
  { misheard: "皮蛋", standard: "Python" },
  { misheard: "蓝图", standard: "蓝兔" },
];

async function correctionApp(t, reply = JSON.stringify(corrections), variables = {}) {
  const app = await boot(t, {
    variables: {
      BAILIAN_API_KEY: "bl-good",
      DEEPSEEK_API_KEY: "ds-good",
      FAKE_POLISH: heard,
      FAKE_CORRECTION: reply,
      ...variables,
    },
  });
  const api = await session(app.opened()[0]);
  const action = (name) => settingsAction(api, name);
  const correct = action("correction");
  async function submit() {
    const [entry] = (await action("recent")("list")).items;
    return correct("submit", { id: entry.id, text: edited });
  }
  return { app, api, correct, submit, books: action("vocabulary"), scene: action("scene"), usage: action("usage") };
}

test("技术名词只改符号或空格也可逐项确认，普通空白和句末标点不触发模型", async (t) => {
  const original = "请核对 Speak More、Node js、C 和 GPT5 的写法";
  const { app, api, correct, books } = await correctionApp(t, "[]", { FAKE_POLISH: original });
  await dictateMessages(app);
  const [{ id }] = (await settingsAction(api, "recent")("list")).items;
  const calls = app.requests().length;
  for (const [misheard, standard] of [
    ["Speak More", "SpeakMore"],
    ["Node js", "Node.js"],
    ["C", "C#"],
    ["GPT5", "GPT-5"],
  ]) {
    const pair = { misheard, standard };
    const result = await correct("submit", { id, text: original.replace(misheard, standard) });
    assert.deepEqual(result.pairs, [pair]);
    assert.equal((await books("list")).items[0].entries.length, 0);
    await correct("record", { id, pair });
  }
  for (const text of [`${original}。`, original.replace("C 和", "C和"), original.replace("GPT5", "GPT5.")]) {
    assert.deepEqual((await correct("submit", { id, text })).pairs, []);
  }
  const { pending } = await correct("list");
  assert.equal(pending.length, 4);
  const item = pending.find((row) => row.standard === "C#");
  await correct("accept", { id: item.id, collection: item.collection, pair: item });
  assert.equal((await books("list")).items[0].entries[0].standard, "C#");
  const again = await correct("submit", { id, text: original.replace("C", "C#") });
  assert.deepEqual(again.pairs, []);
  assert.match(again.notice, /已收录/);
  assert.equal(app.requests().length, calls);
});

test("同一收录词典的同一对写法只暂存一次，换词典后可以单独暂存", async (t) => {
  const { app, api, correct, scene } = await correctionApp(t);
  const recent = settingsAction(api, "recent");
  await dictateMessages(app);
  const [{ id }] = (await recent("list")).items;
  const pair = corrections[0];
  await correct("record", { id, pair });
  const [first] = (await correct("list")).pending;
  await correct("record", { id, pair: { ...pair, standard: "kube" } });
  assert.deepEqual((await correct("list")).pending, [first]);
  const other = (await scene("save", { name: "另一场景" })).items.at(-1);
  await scene("select", { id: other.id });
  await dictateMessages(app);
  const [next] = (await recent("list")).items;
  await correct("record", { id: next.id, pair });
  assert.deepEqual(
    (await correct("list")).pending.map((p) => p.collection),
    [other.collection, first.collection],
  );
  await correct("add", { id: next.id, pair });
  assert.deepEqual((await correct("list")).pending, [first]);
});

test("被忽略的写法有单独提示，可以只恢复其中一对", async (t) => {
  const pairs = corrections.slice(0, 2);
  const { app, api, correct, submit } = await correctionApp(t, JSON.stringify(pairs));
  await dictateMessages(app);
  const [{ id }] = (await settingsAction(api, "recent")("list")).items;
  for (const pair of pairs) await correct("ignore", { id, pair });
  const result = await submit();
  assert.deepEqual(result.pairs, []);
  assert.match(result.notice, /忽略名单/);
  await correct("unignore", { pair: {} }, 400);
  assert.deepEqual((await correct("list")).ignored, pairs);
  assert.deepEqual((await correct("unignore", { pair: pairs[0] })).ignored, [pairs[1]]);
  assert.deepEqual((await submit()).pairs, [pairs[0]]);
});

test("纠正在切换模型、清除用量后沿用那次的润色模型，发送逐字差异和上下文，最多三对，只记一次用量", async (t) => {
  const { app, api, usage, submit } = await correctionApp(t);
  assert.equal((await api({ settings: { polish: "bailian/qwen3.8-flash", bailianRegion: "singapore" } })).status, 200);
  await dictateMessages(app);
  const polish = app.requests().at(-1);
  await usage("clear", { confirmed: true });
  assert.equal((await api({ settings: { polish: "deepseek", bailianRegion: "beijing" } })).status, 200);
  const before = app.requests().length;
  assert.deepEqual((await submit()).pairs, corrections.slice(0, 3));
  const requests = app.requests().slice(before);
  assert.equal(requests.length, 1);
  const [{ body, url, auth }] = requests;
  assert.equal(url, polish.url);
  assert.equal(auth, polish.auth);
  assert.equal(body.model, "qwen3.8-flash");
  assert.equal(body.enable_thinking, false);
  const [system, user] = body.messages;
  assert.match(system.content, /专有词.*整词.*文风.*3.*JSON/s);
  const input = JSON.parse(user.content);
  assert.equal(input.before, heard);
  assert.equal(input.after, edited);
  assert.ok(input.changes.some((change) => change.before === "酷伯" && change.after === "Kube"));
  const [row] = (await usage("list")).models;
  assert.deepEqual(row.total, { transcriptions: 0, audioSeconds: 0, polishes: 1, inputTokens: 11, outputTokens: 3 });
  assert.equal(row.model, body.model);
  assert.equal(row.provider, "bailian");
});

test("纠正返回无效 JSON、缺字段或编造的词时不提出纠错，不回显模型回复", async (t) => {
  for (const reply of [
    "无效回复",
    JSON.stringify([corrections[0], { misheard: "皮蛋" }]),
    JSON.stringify([{ misheard: "不存在", standard: "Kube" }]),
  ]) {
    const { app, submit } = await correctionApp(t, reply);
    await dictateMessages(app);
    const result = await submit();
    assert.deepEqual(result.pairs, []);
    assert.match(result.notice, /没有/);
  }
});

test("纠正加入按听写场景的收录词典，改名切换后仍合并已有标准写法，下一次听写立即生效", async (t) => {
  const { app, books, scene, correct, submit, api } = await correctionApp(t, undefined, { FAKE_TRANSCRIPT: heard });
  const {
    current,
    items: [first],
  } = await scene("list");
  const target = (await books("save", { name: "开发" })).items.at(-1);
  await books("saveEntry", { id: target.id, standard: "Kube", misheard: ["库伯"] });
  const second = (
    await scene("save", { name: "技术", dictionaries: [first.collection, target.id], collection: target.id })
  ).items.at(-1);
  await scene("select", { id: second.id });
  await dictateMessages(app);
  const [{ id }] = (await settingsAction(api, "recent")("list")).items;
  await scene("save", { id: second.id, name: "研发" });
  await scene("select", { id: current });
  const { pairs, collection } = await submit();
  assert.equal(collection, "开发");
  for (const pair of pairs.slice(0, 2)) await correct("add", { id, pair, collection: first.collection });
  assert.deepEqual((await submit()).pairs, pairs.slice(2));
  const {
    items: [other, updated],
  } = await books("list");
  assert.deepEqual(other.entries, []);
  assert.deepEqual(updated.entries, [
    { ...unusedEntry, standard: "React", misheard: ["瑞克特"] },
    { ...unusedEntry, standard: "Kube", misheard: ["库伯", "酷伯"] },
  ]);
  await scene("select", { id: second.id });
  const [system] = await dictateMessages(app);
  assert.match(system.content, /酷伯/);
});

test("纠正忽略只针对这一对，忽略名单可查看、清空，清空后能重新提出", async (t) => {
  const { app, api, correct, submit } = await correctionApp(t);
  await dictateMessages(app);
  const [{ id }] = (await settingsAction(api, "recent")("list")).items;
  const [pair] = (await submit()).pairs;
  await correct("ignore", { id, pair });
  assert.deepEqual((await submit()).pairs, corrections.slice(1, 3));
  assert.deepEqual((await correct("list")).ignored, [pair]);
  await correct("clearIgnored");
  assert.deepEqual((await correct("list")).ignored, []);
  assert.deepEqual((await submit()).pairs[0], pair);
});

test("纠正记录默认那次的收录词典，待处理可编辑、换词典加入或删除，purge 清除纠错", async (t) => {
  const { app, api, correct, scene, submit, books } = await correctionApp(t);
  const {
    current,
    items: [first],
  } = await scene("list");
  const target = (await scene("save", { name: "研发" })).items.at(-1);
  await scene("select", { id: target.id });
  await dictateMessages(app);
  await scene("select", { id: current });
  const [{ id }] = (await settingsAction(api, "recent")("list")).items;
  const { pairs } = await submit();
  for (const pair of pairs.slice(0, 2)) await correct("record", { id, pair });
  await correct("ignore", { id, pair: pairs[2] });
  await settingsAction(api, "recent")("clear", { confirmed: true });
  const { pending, dictionaries } = await correct("list");
  assert.equal(pending.length, 2);
  assert.ok(pending.every((item) => item.collection === target.collection));
  assert.ok(dictionaries.some((book) => book.id === first.collection));
  const item = pending.find((item) => item.standard === "Kube");
  const pair = { standard: "Kubernetes", misheard: "酷伯内提斯" };
  await correct("accept", { id: item.id, pair, collection: first.collection });
  assert.deepEqual((await books("list")).items[0].entries, [
    { ...unusedEntry, standard: pair.standard, misheard: [pair.misheard] },
  ]);
  const left = (await correct("list")).pending;
  assert.equal(left.length, 1);
  await correct("delete", { id: left[0].id });
  assert.deepEqual((await correct("list")).pending, []);
  assert.ok(existsSync(join(app.configDir, "corrections.json")));
  await app.cli("purge");
  assert.ok(!existsSync(app.configDir));
});

test("纠正沿用听写时的收录词典，词典删除按原场景重选，场景删除退到当前场景", async (t) => {
  const { app, api, correct, scene, submit, books } = await correctionApp(t);
  const {
    current,
    items: [first],
  } = await scene("list");
  const second = (await scene("save", { name: "第二场景" })).items.at(-1);
  const extra = (await books("save", { name: "备用" })).items.at(-1);
  await scene("select", { id: second.id });
  await dictateMessages(app);
  const [{ id }] = (await settingsAction(api, "recent")("list")).items;
  await scene("select", { id: current });
  await scene("save", { id: second.id, dictionaries: [second.collection, extra.id], collection: extra.id });
  const { pairs, collection } = await submit();
  assert.equal(collection, "我的词条 2");
  await correct("record", { id, pair: pairs[0] });
  await books("delete", { id: second.collection });
  assert.equal((await correct("list")).pending[0].collection, extra.id);
  await correct("add", { id, pair: pairs[1] });
  await scene("delete", { id: second.id });
  await correct("add", { id, pair: pairs[2] });
  const { items } = await books("list");
  assert.equal(items.find((book) => book.id === extra.id).entries[0].standard, "React");
  assert.equal(items.find((book) => book.id === first.collection).entries[0].standard, "Python");
});

test("纠正回复截断时不提出纠错，用量保留一次失败的 correct 调用和实际 token", async (t) => {
  const { app, submit, usage } = await correctionApp(t, JSON.stringify(corrections), {
    FAKE_CORRECTION_FINISH: "length",
  });
  await dictateMessages(app);
  await usage("clear", { confirmed: true });
  assert.deepEqual((await submit()).pairs, []);
  const [row] = (await usage("list")).models;
  assert.equal(row.medianMs, null);
  assert.equal(row.total.outputTokens, 3);
  const db = new DatabaseSync(join(app.dataDir, "recent.db"), { readOnly: true });
  const calls = db.prepare("SELECT purpose, succeeded FROM model_calls").all();
  db.close();
  assert.deepEqual(
    calls.map(({ purpose, succeeded }) => [purpose, succeeded]),
    [["correct", 0]],
  );
});

test("纠正自建模型沿用关闭思考的参数，地址更换后不将文字或新密钥发送到旧地址", async (t) => {
  const { app, api, submit, correct } = await correctionApp(t, JSON.stringify(corrections), {
    SPEAKMORE_CUSTOM_API_KEY: "custom-key",
    SPEAKMORE_CUSTOM_PARAMS: '{"enable_thinking":false}',
  });
  assert.equal(
    (await api({ settings: { polish: "custom/my-model", customPolishUrl: "https://first.example/v1" } })).status,
    200,
  );
  await dictateMessages(app);
  const polish = app.requests().at(-1);
  await submit();
  const request = app.requests().at(-1);
  assert.equal(request.body.enable_thinking, false);
  assert.equal(request.url, polish.url);
  assert.equal(request.body.model, "my-model");
  assert.equal((await api({ settings: { customPolishUrl: "https://second.example/v1" } })).status, 200);
  const [{ id }] = (await settingsAction(api, "recent")("list")).items;
  const before = app.requests().length;
  assert.match((await correct("submit", { id, text: edited }, 400)).error, /地址/);
  assert.equal(app.requests().length, before);
});

test("长听写首尾各改一个词时，纠正请求分别列出两处逐字差异", async (t) => {
  const middle = "正在讨论明天的工作计划。".repeat(160);
  const { app, api, correct } = await correctionApp(t, "[]", { FAKE_POLISH: `酷伯${middle}皮蛋` });
  await dictateMessages(app);
  const [{ id }] = (await settingsAction(api, "recent")("list")).items;
  await correct("submit", { id, text: `Kube${middle}Python` });
  const input = JSON.parse(app.requests().at(-1).body.messages.at(-1).content);
  assert.deepEqual(input.changes, [
    { before: "酷伯", after: "Kube" },
    { before: "皮蛋", after: "Python" },
  ]);
});

const hotkeyPairs = [
  { misheard: "飞输", standard: "飞书" },
  { misheard: "蓝图", standard: "蓝兔" },
  { misheard: "订订", standard: "钉钉" },
];
const sample = "明天请在飞输上讨论蓝图项目和订订的接入计划";
const selection = "明天请在飞书上讨论蓝兔项目和钉钉的接入计划。";
function pressCorrect(app) {
  app.send({ event: "binding", action: "correct", down: true });
  app.send({ event: "binding", action: "correct", down: false });
}

test("纠正热键匹配更像的较早听写，逐对加入原收录词典、记录和忽略", async (t) => {
  const { app, books, scene, correct } = await correctionApp(t, JSON.stringify(hotkeyPairs), {
    FAKE_SELECTION: selection,
    FAKE_POLISH: sample,
    NEXT_POLISH: "昨天请在飞输上讨论蓝图项目和订订的测试计划",
  });
  const {
    items: [original],
  } = await scene("list");
  await dictateMessages(app);
  const other = (await scene("save", { name: "其他" })).items.at(-1);
  await scene("select", { id: other.id });
  await dictateMessages(app);
  pressCorrect(app);
  for (const [i, id] of ["add", "record", "ignore"].entries()) {
    const { review, timeoutMs, ...bar } = await app.until("bar");
    assert.deepEqual(bar, { cmd: "bar", state: "correction", ...hotkeyPairs[i] });
    assert.equal(timeoutMs, 12000);
    assert.ok(review.title.includes(`${i + 1}/3`));
    assert.match(review.destination, /我的词条/);
    assert.deepEqual([review.add, review.record, review.ignore], ["加入词典", "稍后处理", "以后忽略"]);
    app.send({ event: "click", id, collection: other.collection });
  }
  const summary = await app.until("bar", "notice");
  assert.match(summary.message, /加入 1.*待处理 1.*忽略 1/);
  assert.equal(summary.action, "open-pending");
  assert.equal(JSON.parse(app.requests().at(-1).body.messages.at(-1).content).before, sample);
  const { pending, ignored } = await correct("list");
  assert.deepEqual(ignored, [hotkeyPairs[2]]);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].standard, "蓝兔");
  assert.equal(pending[0].collection, original.collection);
  const { items } = await books("list");
  assert.deepEqual(items.find((book) => book.id === original.collection).entries, [
    { ...unusedEntry, standard: "飞书", misheard: ["飞输"] },
  ]);
});

for (const [text, message] of [
  ["", /取不到选区/],
  ["明天下午天气晴朗", /对不上/],
  ["明天，见！ 👋", /标点或空白/],
]) {
  test(`纠正热键遇到 ${message.source} 时提示并结束，不调模型`, async (t) => {
    const app = await boot(t, { selection: text });
    await dictateMessages(app);
    const count = app.requests().length;
    pressCorrect(app);
    assert.match((await app.until("bar", "notice")).message, message);
    assert.equal(app.requests().length, count);
  });
}

async function followCorrectionNotice(t, app, notice, page) {
  assert.equal(notice.action, `open-${page}`);
  assert.ok(notice.actionLabel);
  const next = app.opened().length;
  app.send({ event: "click", id: notice.action });
  while (!app.opened()[next] && !t.signal.aborted) await sleep(10);
  const link = app.opened()[next];
  assert.equal(new URL(link).pathname, `/${page}`);
  assert.equal((await fetch(link)).status, 200);
  assert.equal((await fetch(link)).status, 403);
}

test("纠正浮窗超时只暂存，可跳转待处理，确认后下次才使用", async (t) => {
  const { app, correct, books } = await correctionApp(t, "[]", {
    FAKE_POLISH: "今天试试 Speak More 听写",
    FAKE_SELECTION: "今天试试 SpeakMore 听写",
  });
  await dictateMessages(app);
  const calls = app.requests().length;
  pressCorrect(app);
  const bar = await app.until("bar");
  assert.equal(bar.state, "correction");
  assert.equal(bar.standard, "SpeakMore");
  assert.match(bar.review.countdown, /待处理/);
  assert.equal(app.requests().length, calls);
  app.send({ event: "click", id: "record", timeout: true });
  const notice = await app.until("bar", "notice");
  assert.match(notice.message, /自动.*待处理.*未加入/);
  assert.equal((await books("list")).items[0].entries.length, 0);
  await followCorrectionNotice(t, app, notice, "pending");
  const [item] = (await correct("list")).pending;
  await correct("accept", { id: item.id, collection: item.collection, pair: item });
  assert.equal((await books("list")).items[0].entries[0].standard, "SpeakMore");
});

test("取不到选区时可直接打开最近听写，不提交文字", async (t) => {
  const app = await boot(t, { selection: "" });
  const calls = app.requests().length;
  pressCorrect(app);
  const notice = await app.until("bar", "notice");
  assert.match(notice.message, /取不到选区/);
  await followCorrectionNotice(t, app, notice, "recent");
  assert.equal(app.requests().length, calls);
});

test("纠正热键在没有悬浮条时全部记录到待处理并发系统通知", async (t) => {
  const { app, correct } = await correctionApp(t, JSON.stringify(hotkeyPairs), {
    FAKE_SELECTION: selection,
    FAKE_POLISH: sample,
    NO_BAR: "1",
    FAKE_PASTE: "clipboard",
  });
  app.tap();
  await app.until("record");
  while ((await app.control("status")).phase === "starting") await new Promise((resolve) => setTimeout(resolve, 10));
  app.tap();
  await app.until("notify");
  pressCorrect(app);
  assert.match((await app.until("notify")).message, /已记录到待处理/);
  assert.deepEqual((await correct("list")).pending.map((item) => item.standard).sort(), ["蓝兔", "钉钉", "飞书"]);
  assert.ok(!app.commands.some((cmd) => cmd.cmd === "bar"));
});

test("纠正热键重复按下不重开，超时记录一对，开始听写自动记录剩余两对", async (t) => {
  const { app, correct } = await correctionApp(t, JSON.stringify(hotkeyPairs), {
    FAKE_SELECTION: selection,
    FAKE_POLISH: sample,
  });
  await dictateMessages(app);
  pressCorrect(app);
  await app.until("bar", "correction");
  pressCorrect(app);
  await new Promise((resolve) => setTimeout(resolve, 900)); // 听写完成的自动收起不能覆盖确认
  app.send({ event: "click", id: "record", timeout: true });
  assert.equal((await app.until("bar")).standard, "蓝兔");
  assert.equal((await correct("list")).pending[0].standard, "飞书");
  app.tap();
  await app.until("bar", "recording");
  pressCorrect(app);
  app.send({ event: "click", id: "cancel" });
  await app.until("bar", "idle");
  assert.equal(app.commands.filter((cmd) => cmd.cmd === "selection").length, 1);
  assert.deepEqual((await correct("list")).pending.map((item) => item.standard).sort(), ["蓝兔", "钉钉", "飞书"]);
});

test("纠正热键确认前清除最近听写，不能把纠错加入别的场景", async (t) => {
  const { app, books, scene, api } = await correctionApp(t, JSON.stringify([hotkeyPairs[0]]), {
    FAKE_SELECTION: selection,
    FAKE_POLISH: sample,
  });
  await dictateMessages(app);
  pressCorrect(app);
  await app.until("bar", "correction");
  const other = (await scene("save", { name: "其他" })).items.at(-1);
  await scene("select", { id: other.id });
  await settingsAction(api, "recent")("clear", { confirmed: true });
  app.send({ event: "click", id: "add" });
  assert.match((await app.until("bar", "notice")).message, /未保存/);
  assert.ok((await books("list")).items.every((book) => book.entries.length === 0));
});

const installHint = process.platform === "linux" ? /sudo dnf install speakmore-local-asr/ : /重新安装 SpeakMore/;

test("未启用时不下载，运行库缺失时设置页给出安装提示，并拒绝下载和切换", async (t) => {
  const app = await boot(t, { variables: { NO_LOCAL_ASR: "1" } });
  const api = await session(app.opened()[0]);
  const current = await (await api()).json();
  assert.equal(current.settings.transcriber, "bailian/qwen3-asr-flash");
  const local = settingsAction(api, "local");
  const { install } = await local("list");
  assert.match(install, installHint);
  const id = "sensevoice-small-q8";
  assert.equal((await local("download", { id }, 400)).error, install);
  assert.equal((await (await api({ settings: { transcriber: id } })).json()).error, install);
  assert.equal((await app.control("status")).transcriber, current.settings.transcriber);
  assert.equal(existsSync(join(app.dataDir, "models")), false);
  assert.deepEqual(app.requests(), []);
});

test("设置页先选本机模型，下载可取消、失败可重试，下好后保存才切换", async (t) => {
  const app = await boot(t, { variables: { FAKE_MODEL: "1" } });
  const api = await session(app.opened()[0]);
  const local = settingsAction(api, "local");
  const id = "sensevoice-small-q8";
  const first = await local("list");
  assert.equal(first.install, null);
  assert.deepEqual(
    first.items.map((m) => m.name),
    ["Qwen3-ASR 0.6B (Q8_0)", "SenseVoice Small (Q8_0)"],
  );
  assert.equal(first.recommended, "qwen3-asr-0.6b-q8"); // 测试设备有 Vulkan 显卡，仍可另选 SenseVoice
  assert.equal(existsSync(join(app.dataDir, "models")), false);
  const settings = { transcriber: id };
  assert.equal((await api({ settings })).status, 400);
  assert.equal((await app.control("status")).transcriber, "bailian/qwen3-asr-flash");
  async function waitFor(ready) {
    while (!t.signal.aborted) {
      const item = (await local("list")).items.find((m) => m.id === id);
      if (ready(item)) return item;
      await sleep(10);
    }
  }
  await local("download", { id });
  assert.deepEqual((await waitFor((m) => m.download?.received)).download, { received: 4, total: 8 });
  await local("cancel", { id });
  assert.equal((await local("list")).items[1].download, null);
  const response = join(app.home, "model-response");
  writeFileSync(response, "fail");
  await local("download", { id });
  assert.match((await waitFor((m) => m.problem)).problem, /503/);
  writeFileSync(response, "ok");
  await local("download", { id });
  await waitFor((m) => m.installed);
  assert.equal(readFileSync(join(app.dataDir, "models", id, "SenseVoiceSmall-Q8_0.gguf"), "utf8"), "testgguf");
  assert.equal((await app.control("status")).transcriber, "bailian/qwen3-asr-flash");
  const result = await (await api({ settings })).json();
  assert.equal(result.privacy, "录音不离开本机、文字发往阿里云百炼");
  assert.equal((await app.control("status")).localModel.state, "idle");
  assert.match(await app.cli("transcriber"), /● sensevoice-small-q8/);
  await api({ settings: { transcriber: "bailian" } });
  await app.cli("transcriber", "delete", id, "--yes");
  assert.equal(existsSync(join(app.dataDir, "models", id)), false);
});

test("已选择本机转写后缺少子包，CLI 状态提示安装，设置切回云端后解除阻塞", async (t) => {
  const app = await boot(t, {
    variables: { NO_LOCAL_ASR: "1", BAILIAN_API_KEY: "bl-good" },
    initialSettings: { transcriber: "qwen3-asr-0.6b-q8" },
  });
  await assert.rejects(app.cli("status"), { code: 1, stdout: installHint });
  await app.cli("settings");
  const api = await session(app.opened().at(-1));
  assert.equal((await api({ settings: { transcriber: "bailian" } })).status, 200);
  const status = await app.control("status");
  assert.equal(status.localModel.state, "off");
  assert.equal(status.summary.ready, true);
});

const followOnly = { skip: process.platform !== "linux" && "只有 Linux 小帮手支持跟手模式" };

test("跟手模式默认关闭，开启后下发右 Alt，缺少规则时提示安装并保留系统热键", followOnly, async (t) => {
  const app = await boot(t);
  const api = await session(app.opened()[0]);
  const initial = (await (await api()).json()).followMode;
  assert.equal(initial.enabled, false);
  assert.equal(initial.code, "AltRight");
  assert.deepEqual(await app.until("followMode"), { cmd: "followMode", enabled: false, keyCode: 100 });
  assert.equal((await api({ followMode: { enabled: true } })).status, 200);
  assert.deepEqual(await app.until("followMode"), { cmd: "followMode", enabled: true, keyCode: 100 });
  app.send({ event: "followMode", active: false, reason: "rules_missing" });
  app.tap();
  await app.until("level");
  const { followMode } = await (await api()).json();
  assert.equal(followMode.active, false);
  assert.equal(followMode.install, "sudo dnf install speakmore-follow-mode");
  assert.match(followMode.message, /重新插拔键盘或重新登录/);
});

test("跟手模式只响应已接管的来源，听写、作废和纠正各一次，关闭后切回 portal", followOnly, async (t) => {
  const app = await boot(t);
  const api = await session(app.opened()[0]);
  await app.until("followMode");
  await api({ followMode: { enabled: true } });
  await app.until("followMode");
  app.send({ event: "bound", bindings: { dictate: "Meta+H" }, configurable: true });
  app.send({ event: "followMode", active: true });
  const press = (action, source = "follow") => {
    for (const down of [true, false]) app.send({ event: "binding", action, down, source });
  };
  press("dictate", "portal");
  press("correct");
  await app.until("selection");
  await app.until("bar", "notice");
  assert.equal((await app.control("status")).hotkeyLabel, "右 Alt");
  press("dictate");
  await app.until("level");
  press("dictate", "portal");
  press("cancel");
  await app.until("cancel");
  assert.equal((await api({ followMode: { enabled: false } })).status, 200);
  assert.equal((await app.until("followMode")).enabled, false);
  press("correct");
  press("dictate", "portal");
  await app.until("level");
  assert.equal((await app.control("status")).hotkeyLabel, "Meta+H");
  assert.deepEqual(
    app.commands.map((c) => c.cmd).filter((cmd) => ["record", "selection", "cancel", "stop"].includes(cmd)),
    ["selection", "record", "cancel", "record"],
  );
});

test("跟手模式录键时暂停接管，拒绝空格，右 Ctrl 改键后重启小帮手仍生效", followOnly, async (t) => {
  const app = await boot(t, { initialSettings: { followMode: { enabled: true, code: "AltRight" } } });
  await app.cli("settings");
  const api = await session(app.opened()[0]);
  assert.equal((await app.until("followMode")).enabled, true);
  app.send({ event: "followMode", active: true });
  assert.equal((await api({ followMode: { action: "record" } })).status, 200);
  assert.equal((await app.until("followMode")).enabled, false);
  assert.equal((await api({ followMode: { code: "Space" } })).status, 400);
  const changed = await (await api({ followMode: { code: "ControlRight" } })).json();
  assert.equal(changed.label, "右 Ctrl");
  const expected = { cmd: "followMode", enabled: true, keyCode: 97 };
  assert.deepEqual(await app.until("followMode"), expected);
  assert.deepEqual(JSON.parse(readFileSync(join(app.configDir, "settings.json"), "utf8")).followMode, {
    enabled: true,
    code: "ControlRight",
  });
  await app.crash();
  assert.deepEqual(await app.until("followMode"), expected);
});

test("启动跟手模式时暂缓未绑定提示，看门狗释放后再提示并恢复系统热键", followOnly, async (t) => {
  const app = await boot(t, { initialSettings: { followMode: { enabled: true, code: "F9" } } });
  assert.equal((await app.until("followMode")).keyCode, 67);
  app.send({ event: "bound", bindings: { dictate: "" }, configurable: true });
  app.send({ event: "followMode", active: true });
  app.send({ event: "binding", source: "follow", action: "dictate", down: true });
  await app.until("level");
  assert.ok(!app.commands.some((item) => item.action === "configureShortcuts"));
  app.send({ event: "binding", source: "follow", action: "cancel", down: true });
  await app.until("cancel");
  app.send({ event: "followMode", active: false, reason: "watchdog" });
  assert.equal((await app.until("bar", "notice")).action, "configureShortcuts");
  app.send({ event: "bound", bindings: { dictate: "Meta+H" }, configurable: true });
  app.tap();
  await app.until("level");
  assert.equal((await app.control("status")).hotkeyLabel, "Meta+H");
});

test("英文界面使用对应的跟手键名、纠正提示、能力等级和场景提示", { timeout: 4000 }, async (t) => {
  const app = await boot(t, {
    variables: { SPEAKMORE_LANGUAGE: "en", FAKE_SELECTION_LEVEL: "primary", BAILIAN_API_KEY: "test" },
  });
  const api = await session(app.opened()[0]);
  const data = await (await api()).json();
  const books = settingsAction(api, "vocabulary");
  const [empty] = (await books("list")).items;
  assert.equal(empty.countLabel, "0 entries");
  assert.equal((await books("saveEntry", { id: empty.id, standard: "Claude" })).items[0].countLabel, "1 entry");
  if (process.platform === "linux") assert.equal(data.followMode.label, "Right Alt");
  else assert.equal(data.followMode, undefined);
  assert.equal(data.capabilities.selection.level, "primary");
  assert.equal(data.levelNames.primary, "Primary selection");
  assert.equal(data.hotkeys.find((h) => h.id === "correct").description, "Correct");
  app.send({ event: "binding", action: "correct", down: true });
  assert.match((await app.until("bar", "notice")).message, /select the corrected text/i);
  app.send({ event: "binding", action: "switchScene", down: true });
  assert.match((await app.until("bar", "done")).message, /Switched to/);
});

test("未送给模型的词条在成品里重复出现只命中一次，下一次优先转写，命中数据留在本机", async (t) => {
  const terms = [...Array.from({ length: 350 }, (_, i) => `项目${i}`), "Claude", "明天见"];
  const app = await boot(t, {
    initialConfig: { "vocabulary.json": { terms } },
    variables: { BAILIAN_API_KEY: "bl-good", FAKE_POLISH: "Claude 和 Claude" },
  });
  const books = await dictionaryApi(app);
  const start = Date.now();
  await dictateMessages(app);
  for (const request of app.requests().slice(-2))
    assert.doesNotMatch(JSON.stringify(request.body.messages[0]), /Claude/);
  const [hit, original] = (await books("list")).items[0].entries.slice(-2);
  assert.equal(hit.hitCount, 1);
  assert.ok(hit.lastHitAt >= start && hit.lastHitAt <= Date.now());
  assert.equal(original.hitCount, 0);
  await dictateMessages(app);
  assert.match(app.requests().at(-2).body.messages[0].content[0].text, /^Claude，/);
  assert.doesNotMatch(JSON.stringify(app.requests()), /hitCount|lastHitAt|recentHits/);
  assert.equal((await books("list")).items[0].entries.at(-2).hitCount, 2);
});

test("专有词典生效状态按当前场景共用转写预算，切换模型后按单词上限重算", async (t) => {
  const book = (id, terms) => ({ id, name: id, entries: terms.map((standard) => ({ standard, misheard: [] })) });
  const long = "甲".repeat(16);
  const filler = Array.from({ length: 20 }, (_, i) => "乙".repeat(48) + String(i).padStart(2, "0"));
  const app = await boot(t, {
    initialConfig: {
      "dictionaries.json": {
        items: [book("a", [long, ...filler]), book("b", ["KDE", "用于检验转写字数上限的长词条"])],
      },
    },
  });
  const call = await session(app.opened()[0]);
  const books = settingsAction(call, "vocabulary");
  const status = async () => {
    const {
      items: [first, second],
    } = await books("list");
    return [first.entries[0], ...second.entries].map((entry) => entry.alwaysSent);
  };
  assert.deepEqual(await status(), [true, true, false]);
  assert.equal((await call({ settings: { transcriber: "bailian/qwen-audio-3.1-asr-flash" } })).status, 200);
  assert.deepEqual(await status(), [false, true, true]);
});

test("转写模型不收词表时专有词典说明仅在润色时按相关性送，切回支持的模型后撤下说明", async (t) => {
  const app = await boot(t, { initialConfig: { "vocabulary.json": ["Claude"] } });
  const call = await session(app.opened()[0]);
  const books = settingsAction(call, "vocabulary");
  assert.equal((await call({ settings: { transcriber: "bailian/other" } })).status, 200);
  const result = await books("list");
  assert.match(result.transcriptionHint, /当前转写模型不收词表.*润色.*相关/);
  assert.equal(result.items[0].entries[0].alwaysSent, false);
  assert.equal((await call({ settings: { transcriber: "bailian/qwen3-asr-flash" } })).status, 200);
  assert.equal((await books("list")).transcriptionHint, "");
});

test("无效的词条排序方式用设置页语言报错", async (t) => {
  const books = await dictionaryApi(
    await boot(t, { variables: { SPEAKMORE_LANGUAGE: "en", BAILIAN_API_KEY: "test" } }),
  );
  const { error } = await books("sort", { sort: "invalid" }, 400);
  assert.match(error, /invalid.*sort/i);
});

test("专有词典默认按添加时间，按命中次数的选择在重启后保留，切回添加时间后重新打开仍生效", {
  timeout: 8000,
}, async (t) => {
  const app = await boot(t);
  const books = await dictionaryApi(app);
  assert.equal((await books("list")).sort, "added");
  await books("sort", { sort: "hits" });
  const next = await boot(t, { initialConfigDir: app.configDir });
  await next.cli("settings");
  const reopened = await dictionaryApi(next);
  assert.equal((await reopened("list")).sort, "hits");
  await reopened("sort", { sort: "invalid" }, 400);
  assert.equal((await reopened("list")).sort, "hits");
  await reopened("sort", { sort: "added" });
  await next.cli("settings");
  const again = settingsAction(await session(next.opened().at(-1)), "vocabulary");
  assert.equal((await again("list")).sort, "added");
});

test("锁定开始听写时的窗口默认开启，关闭后保存并从下次听写恢复普通贴字", async (t) => {
  const app = await boot(t, { variables: { BAILIAN_API_KEY: "bl-good", FAKE_TARGET: "success" } });
  const api = await session(app.opened()[0]);
  const initial = (await (await api()).json()).lockTargetWindow;
  assert.equal(initial.enabled, true);
  assert.equal(initial.available, true);
  assert.match(initial.label, /锁定.*窗口/);
  app.tap();
  await app.until("bar", "recording");
  assert.equal((await api({ lockTargetWindow: false })).status, 200);
  assert.equal((await (await api()).json()).lockTargetWindow.enabled, false);
  assert.equal(JSON.parse(readFileSync(join(app.configDir, "settings.json"))).lockTargetWindow, false);
  app.tap();
  await app.until("bar", "done");
  app.tap();
  await app.until("bar", "recording");
  app.tap();
  await app.until("bar", "done");
  assert.deepEqual(
    app.commands.filter((c) => /Target|paste/.test(c.cmd)).map((c) => c.cmd),
    ["captureTarget", "pasteTarget", "paste"],
  );
});

test("没有 KWin 时设置页按界面语言说明原因，保留用户关闭锁定的选择", async (t) => {
  const app = await boot(t, {
    initialSettings: { language: "en", lockTargetWindow: false },
    variables: { BAILIAN_API_KEY: "bl-good", FAKE_TARGET: "unsupported" },
  });
  await app.cli("settings");
  const api = await session(app.opened()[0]);
  const { lockTargetWindow } = await (await api()).json();
  assert.equal(lockTargetWindow.enabled, false);
  assert.equal(lockTargetWindow.available, false);
  assert.match(lockTargetWindow.label, /window/);
  assert.match(lockTargetWindow.message, /KWin/);
});

test("设置页预览大文件、确认覆盖、导出单本、恢复和新建专有词典", async (t) => {
  const app = await boot(t, { initialConfig: { "vocabulary.json": ["旧词", "KDE"] } });
  const books = await dictionaryApi(app);
  const [{ id }] = (await books("list")).items;
  const file = Buffer.from(`标准写法,常被听成 1\nKDE,凯迪\n,空\n新词\n${" ".repeat(17000)}`).toString("base64");
  const input = { id, file, filename: "team.csv" };
  const preview = await books("previewImport", input);
  assert.deepEqual([preview.added, preview.deleted, preview.changed, preview.invalid], [1, 1, 1, [3]]);
  await books("import", input, 400);
  assert.equal((await books("list")).items[0].entries[0].standard, "旧词");
  const result = await books("import", { ...input, revision: preview.revision });
  assert.equal(result.items[0].canRestore, true);
  assert.equal(result.items[0].backup, undefined);
  const exported = await books("export", { id });
  assert.deepEqual(exported, {
    format: "speakmore-dictionary",
    version: 1,
    entries: [
      { standard: "KDE", misheard: ["凯迪"] },
      { standard: "新词", misheard: [] },
    ],
  });
  assert.equal((await books("restore", { id })).items[0].entries[0].standard, "旧词");
  const copy = { name: "项目", file: Buffer.from(JSON.stringify(exported)).toString("base64"), filename: "copy.json" };
  const { revision } = await books("previewImport", copy);
  assert.equal((await books("list")).items.length, 1);
  const { items } = await books("import", { ...copy, revision });
  assert.equal(items[1].name, "项目");
  assert.deepEqual(await books("export", { id: items[1].id }), exported);
  await books("previewImport", { ...input, file: Buffer.from([0, 1]).toString("base64") }, 400);
});

test("命令行按名称恢复设置页的备份，非交互须 --yes，恢复后设置页不能重复恢复", async (t) => {
  const app = await boot(t, { initialConfig: { "vocabulary.json": ["第一本"] } });
  const books = await dictionaryApi(app);
  const { id } = (await books("save", { name: "团队" })).items[1];
  await books("saveEntry", { id, standard: "旧词" });
  const input = { id, filename: "words.csv", file: Buffer.from("新词").toString("base64") };
  const { revision } = await books("previewImport", input);
  await books("import", { ...input, revision });
  await assert.rejects(app.cli("dict", "restore", "--book", "团队"), (e) => e.code === 2 && /--yes/.test(e.stderr));
  assert.equal((await books("list")).items[1].entries[0].standard, "新词");
  assert.match(await app.cli("dict", "restore", "--book", "团队", "--yes"), /已恢复.*团队/);
  const { items } = await books("list");
  assert.deepEqual(
    items.map((book) => book.entries[0].standard),
    ["第一本", "旧词"],
  );
  assert.equal(items[1].canRestore, false);
  await books("restore", { id }, 400);
});

test("命令行导出指定词典，导入先预览，非交互须 --yes，覆盖与新建结果在设置页可见", async (t) => {
  const app = await boot(t, { initialConfig: { "vocabulary.json": ["旧词"] } });
  const books = await dictionaryApi(app);
  const {
    items: [original, team],
  } = await books("save", { name: "团队" });
  await books("saveEntry", { id: team.id, standard: "GitHub", misheard: ["吉哈布"] });
  const file = join(app.home, "team.json");
  await app.cli("dict", "export", file, "--book", "团队");
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), await books("export", { id: team.id }));
  await assert.rejects(
    app.cli("dict", "import", file),
    (e) => /新增 1.*删除 1.*改动 0/.test(e.stdout) && /--yes/.test(e.stderr),
  );
  assert.equal((await books("list")).items[0].entries[0].standard, "旧词");
  const result = await app.cli("dict", "import", file, "--book", original.name, "--yes");
  assert.match(result, /新增 1.*删除 1.*改动 0.*已导入/s);
  assert.deepEqual((await books("list")).items[0].entries[0].misheard, ["吉哈布"]);
  await books("restore", { id: original.id });
  await app.cli("dict", "import", file, "--new", "副本", "--yes");
  assert.deepEqual(
    (await books("list")).items.map((book) => book.entries[0].standard),
    ["旧词", "GitHub", "GitHub"],
  );
});
