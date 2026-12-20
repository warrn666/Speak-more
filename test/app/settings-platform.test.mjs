import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { startSettingsServer } from "../../src/app/settings-server.mjs";
import { createTranslator } from "../../src/i18n/index.mjs";

async function openSettings(t, platform, locale = "zh-CN", page = "settings") {
  let opened;
  const server = await startSettingsServer({
    platform,
    theme: "ink",
    packageDir: import.meta.dirname,
    arch: "x64",
    say: createTranslator(locale),
    spawn(command, args) {
      opened = { command, args };
      const child = new EventEmitter();
      child.unref = () => {};
      queueMicrotask(() => child.emit("spawn"));
      return child;
    },
  });
  t.after(() => server.close());
  await server.open(page);
  return opened;
}

test("按平台用默认浏览器打开回环设置链接，Windows start 使用空标题", async (t) => {
  for (const [platform, command, args] of [
    ["linux", "xdg-open", []],
    ["darwin", "open", []],
    ["win32", "cmd.exe", ["/d", "/c", "start", ""]],
  ]) {
    const opened = await openSettings(t, platform);
    const url = opened.args.at(-1);
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/settings\?token=[\w-]+$/);
    assert.deepEqual(opened, { command, args: [...args, url] });
  }
});

test("设置向导只提供当前系统和语言的麦克风排查提示", async (t) => {
  for (const [locale, linux, mac, windows] of [
    ["zh-CN", "麦克风和 PipeWire", "系统设置 → 隐私与安全性", "设置 → 隐私和安全性"],
    ["zh-TW", "麥克風和 PipeWire", "系統設定 → 隱私權與安全性", "設定 → 隱私權和安全性"],
    ["en", "microphone and PipeWire", "System Settings → Privacy & Security", "Settings → Privacy & security"],
  ]) {
    for (const [platform, hint] of Object.entries({ linux, darwin: mac, win32: windows })) {
      const { args } = await openSettings(t, platform, locale, "welcome");
      const html = await (await fetch(args.at(-1))).text();
      assert.ok(html.includes(hint), `${platform} ${locale}: ${hint}`);
      assert.equal(html.includes("PipeWire"), platform === "linux");
    }
  }
});

test("场景未挂词典时，英文设置页说明将新建的收录词典名称", async (t) => {
  const { args } = await openSettings(t, "linux", "en");
  const html = await (await fetch(args.at(-1))).text();
  assert.ok(html.includes("create “我的词条”"));
});

test("只有 Linux 的设置页提供跟手模式入口和控件", async (t) => {
  for (const platform of ["linux", "darwin", "win32"]) {
    const { args } = await openSettings(t, platform);
    const response = await fetch(args.at(-1));
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.ok(html.includes('id="hotkeys-nav"'));
    for (const id of ["follow-nav", "follow-switch", "follow-dialog"]) {
      assert.equal(html.includes(`id="${id}"`), platform === "linux", platform);
    }
  }
});

test("macOS 和 Windows 不接受跟手模式设置，转写运行库缺失时不提示执行终端命令", async (t) => {
  for (const [platform, locale, unavailable, install] of [
    ["darwin", "zh-CN", /不支持/, /重新安装/],
    ["win32", "zh-CN", /不支持/, /重新安装/],
    ["win32", "en", /does not support/i, /reinstall SpeakMore/i],
  ]) {
    const { args } = await openSettings(t, platform, locale);
    const url = args.at(-1);
    const html = await (await fetch(url)).text();
    const session = html.match(/name="session" content="([^"]+)"/)[1];
    const post = async (body) => {
      const response = await fetch(new URL("/api/settings", url), {
        method: "POST",
        headers: { authorization: `Bearer ${session}`, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return response.json();
    };
    assert.match((await post({ followMode: { enabled: true } })).error, unavailable);
    const result = await post({ local: { action: "list" } });
    assert.match(result.install, install);
    assert.equal(result.installIsCommand, false);
  }
});
