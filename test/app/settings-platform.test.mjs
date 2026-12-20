import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { startSettingsServer } from "../../src/app/settings-server.mjs";
import { createTranslator } from "../../src/i18n/index.mjs";

async function openSettings(t, platform) {
  let opened;
  const server = await startSettingsServer({
    platform,
    theme: "ink",
    packageDir: import.meta.dirname,
    arch: "x64",
    say: createTranslator("zh-CN"),
    spawn(command, args) {
      opened = { command, args };
      const child = new EventEmitter();
      child.unref = () => {};
      queueMicrotask(() => child.emit("spawn"));
      return child;
    },
  });
  t.after(() => server.close());
  await server.open();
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
  for (const platform of ["darwin", "win32"]) {
    const { args } = await openSettings(t, platform);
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
    assert.match((await post({ followMode: { enabled: true } })).error, /不支持/);
    const result = await post({ local: { action: "list" } });
    assert.match(result.install, /重新安装/);
    assert.equal(result.installIsCommand, false);
  }
});
