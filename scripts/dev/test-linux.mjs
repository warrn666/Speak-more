// 无头协议冒烟。桌面与音频验收见 docs/host-checklist.md。
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { ensureHelper, helperPaths } from "../../src/cli/native-helper.mjs";

const root = resolve(import.meta.dirname, "../..");
ensureHelper(root);

test("跟手模式按键识别、跨键盘转发和紧急释放", (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), "speakmore-follow-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const binary = resolve(dir, "test-follow");
  execFileSync("c++", [
    "-std=c++17",
    "-Wall",
    "-Wextra",
    "-Inative/linux",
    "scripts/dev/test-follow.cpp",
    "-o",
    binary,
  ]);
  execFileSync(binary);
});

test("Linux 小帮手无桌面、portal 和 PipeWire 时仍报告 v1 能力、应答命令并在 EOF 退出", { timeout: 5000 }, async (t) => {
  const child = spawn(helperPaths(root).binary, {
    env: {
      ...process.env,
      DISPLAY: "",
      WAYLAND_DISPLAY: "",
      QT_QPA_PLATFORM: "",
      DBUS_SESSION_BUS_ADDRESS: "unix:path=/dev/null",
      PIPEWIRE_REMOTE: "/dev/null",
    },
    stdio: ["pipe", "pipe", "inherit", "pipe"],
  });
  t.after(() => child.kill());
  const exit = once(child, "exit");
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const read = async () => JSON.parse((await lines.next()).value);
  const { event, version, capabilities, followMode } = await read();
  assert.equal(event, "ready");
  assert.equal(version, 1);
  assert.equal(capabilities.bar.reason, "no_wayland");
  assert.deepEqual(Object.keys(capabilities).sort(), [
    "bar",
    "hotkeys",
    "notifications",
    "paste",
    "recording",
    "secrets",
    "selection",
    "targetWindow",
    "tray",
  ]);
  for (const item of Object.values(capabilities)) {
    assert.equal(item.available, false);
    assert.equal(item.level, "none");
    assert.ok(item.reason);
  }
  const request = (command) => {
    child.stdin.write(`${JSON.stringify(command)}\n`);
    return read();
  };
  assert.equal(capabilities.targetWindow.reason, "no_kwin");
  assert.deepEqual(await request({ cmd: "captureTarget", id: 21 }), {
    event: "targetCaptured",
    id: 21,
    target: null,
    reason: "failed",
  });
  assert.deepEqual(await request({ cmd: "pasteTarget", id: 22, target: "unknown", mode: "direct", text: "成品" }), {
    event: "targetPasted",
    id: 22,
    focusRestored: true,
    ok: false,
    reason: "failed",
  });
  assert.equal(typeof followMode.available, "boolean");
  if (!followMode.available) {
    assert.match(followMode.reason, /^(rules_missing|no_uinput|uinput_denied)$/);
    assert.deepEqual(await request({ cmd: "followMode", enabled: true, keyCode: 100 }), {
      event: "followMode",
      active: false,
      reason: followMode.reason,
    });
  }
  assert.deepEqual(await request({ cmd: "followMode", enabled: false, keyCode: 100 }), {
    event: "followMode",
    active: false,
  });
  for (const [index, name] of ["paste", "recording", "paste"].entries()) {
    const id = 15 + index;
    assert.deepEqual(await request({ cmd: "authorize", name, id }), {
      event: "authorized",
      id,
      capability: capabilities[name],
    });
  }
  const failure = await request({ cmd: "record", id: 7 });
  assert.equal(failure.event, "recordingError");
  assert.equal(failure.id, 7);
  assert.ok(failure.message);
  const text = "明天见 👋";
  for (const mode of ["direct", "shortcut"]) {
    assert.deepEqual(await request({ cmd: "paste", mode, text, id: 8 }), {
      event: "pasted",
      id: 8,
      ok: false,
      reason: "unsupported",
    });
  }
  assert.deepEqual(await request({ cmd: "clipboard", text, id: 4_294_967_297 }), {
    event: "copied",
    id: 4_294_967_297,
    ok: false,
    reason: "unavailable",
  });
  assert.deepEqual(await request({ cmd: "bind", bindings: [{ id: "dictate" }] }), {
    event: "bound",
    rejected: ["dictate"],
  });
  assert.deepEqual(await request({ cmd: "selection", id: 10 }), {
    event: "selection",
    id: 10,
    text: "",
    via: null,
    reason: "unavailable",
  });
  assert.deepEqual(await request({ cmd: "secretGet", provider: "example", id: 11 }), {
    event: "secret",
    id: 11,
    ok: false,
    reason: "unavailable",
  });
  child.stdin.end();
  assert.deepEqual(await exit, [0, null]);
});

// 独立总线不加载系统的 .service 文件，避免自动启动钥匙串或桌面 portal。
function isolatedBus(home, command) {
  const config = resolve(home, "bus.conf");
  writeFileSync(
    config,
    `<busconfig>
      <type>session</type>
      <listen>unix:tmpdir=/tmp</listen>
      <policy context="default">
        <allow send_destination="*"/><allow receive_sender="*"/><allow own="*"/>
      </policy>
    </busconfig>`,
  );
  return spawn("dbus-run-session", [`--config-file=${config}`, "--", ...command], {
    env: { PATH: process.env.PATH, HOME: home, XDG_RUNTIME_DIR: home, PIPEWIRE_REMOTE: "/dev/null" },
    stdio: ["pipe", "pipe", "inherit"],
  });
}

async function secretSession(t, keyring = "unlocked") {
  const home = mkdtempSync(resolve(tmpdir(), "speakmore-secrets-"));
  const start = `
    printf test-only | gnome-keyring-daemon --unlock --components=secrets --foreground >/dev/null 2>&1 &
    echo "$!"
    gdbus wait --session --timeout 3 org.freedesktop.secrets
    if [ "$2" = locked ]; then
      gdbus call --session -d org.freedesktop.secrets -o /org/freedesktop/secrets \
        -m org.freedesktop.Secret.Service.Lock '["/org/freedesktop/secrets/collection/login"]' >/dev/null
    fi
    exec "$1"
  `;
  const binary = helperPaths(root).binary;
  const command = keyring === "absent" ? [binary] : ["sh", "-ec", start, "sh", binary, keyring];
  const child = isolatedBus(home, command);
  const exit = once(child, "exit");
  let paused;
  t.after(async () => {
    if (paused) process.kill(paused, "SIGCONT");
    child.stdin.end();
    const result = await exit;
    rmSync(home, { recursive: true, force: true });
    assert.deepEqual(result, [0, null]);
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const read = async () => JSON.parse((await lines.next()).value);
  const pid = keyring === "absent" ? null : await read();
  const ready = await read();
  assert.equal(ready.event, "ready");
  const send = (command) => child.stdin.write(`${JSON.stringify(command)}\n`);
  return {
    secrets: ready.capabilities.secrets,
    pauseKeyring() {
      assert.ok(Number.isInteger(pid) && pid > 1);
      process.kill(pid, "SIGSTOP");
      paused = pid;
    },
    send,
    read,
    request(command) {
      send(command);
      return read();
    },
  };
}

test("Linux 小帮手能使用已解锁的系统钥匙串", { timeout: 10000 }, async (t) => {
  const { secrets } = await secretSession(t);
  assert.deepEqual(secrets, { available: true, level: "keychain" });
});

test("每家模型提供方各存一把 key，更新后只能读到新值", { timeout: 10000 }, async (t) => {
  const { request } = await secretSession(t);
  for (const [id, provider, value] of [
    [1, "bailian", "old"],
    [2, "openai", "another"],
    [3, "bailian", "测试-new"],
  ]) {
    assert.deepEqual(await request({ cmd: "secretSet", id, provider, value }), { event: "secret", id, ok: true });
  }
  assert.deepEqual(await request({ cmd: "secretGet", id: 4, provider: "bailian" }), {
    event: "secret",
    id: 4,
    ok: true,
    value: "测试-new",
  });
  assert.deepEqual(await request({ cmd: "secretGet", id: 5, provider: "openai" }), {
    event: "secret",
    id: 5,
    ok: true,
    value: "another",
  });
});

test("删除 key 后读取返回 null，重复删除也成功", { timeout: 10000 }, async (t) => {
  const { request } = await secretSession(t);
  const provider = "bailian";
  assert.deepEqual(await request({ cmd: "secretSet", id: 6, provider, value: "example-only" }), {
    event: "secret",
    id: 6,
    ok: true,
  });
  for (const id of [7, 8]) {
    assert.deepEqual(await request({ cmd: "secretDelete", id, provider }), { event: "secret", id, ok: true });
  }
  assert.deepEqual(await request({ cmd: "secretGet", id: 9, provider }), {
    event: "secret",
    id: 9,
    ok: true,
    value: null,
  });
});

test("会话总线上没有 Secret Service 时报告不可用并拒绝保存", { timeout: 5000 }, async (t) => {
  const { secrets, request } = await secretSession(t, "absent");
  assert.equal(secrets.available, false);
  assert.equal(secrets.level, "none");
  assert.ok(secrets.reason);
  assert.deepEqual(await request({ cmd: "secretSet", id: 10, provider: "bailian", value: "example-only" }), {
    event: "secret",
    id: 10,
    ok: false,
    reason: "unavailable",
  });
});

test("默认集合锁定且无处解锁时报告锁定，不能误报删除成功", { timeout: 10000 }, async (t) => {
  const { secrets, request } = await secretSession(t, "locked");
  assert.deepEqual(secrets, { available: false, level: "none", reason: "locked" });
  for (const command of [
    { cmd: "secretSet", id: 10, provider: "openai", value: "example-only" },
    { cmd: "secretDelete", id: 11, provider: "openai" },
  ]) {
    assert.deepEqual(await request(command), { event: "secret", id: command.id, ok: false, reason: "unavailable" });
  }
});

test("钥匙串无响应时仍能处理其他命令，并在主进程超时前回报失败", { timeout: 5000 }, async (t) => {
  const session = await secretSession(t);
  session.pauseKeyring();
  const start = performance.now();
  session.send({ cmd: "secretGet", id: 12, provider: "bailian" });
  session.send({ cmd: "bind", bindings: [] });
  assert.deepEqual(await session.read(), { event: "bound", rejected: [] });
  assert.deepEqual(await session.read(), { event: "secret", id: 12, ok: false, reason: "unavailable" });
  assert.ok(performance.now() - start < 3000);
});

const bindings = [
  { id: "dictate", description: "听写", preferred_trigger: "LOGO+h" },
  { id: "correct", description: "纠正", preferred_trigger: "LOGO+SHIFT+h" },
  { id: "cancel", description: "取消听写" },
  { id: "switchScene", description: "切换场景" },
];

async function shortcutsSession(t, mode = "new", home = mkdtempSync(resolve(tmpdir(), "speakmore-shortcuts-"))) {
  const child = isolatedBus(home, [
    "sh",
    "-ec",
    `
    python3 scripts/dev/fake-shortcuts.py "$2" &
    gdbus wait --session --timeout 3 org.freedesktop.portal.Desktop
    exec "$1"
  `,
    "sh",
    helperPaths(root).binary,
    mode,
  ]);
  const exit = once(child, "exit");
  const stop = async () => {
    child.stdin.end();
    assert.deepEqual(await exit, [0, null]);
  };
  t.after(async () => {
    await stop();
    rmSync(home, { recursive: true, force: true });
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const read = async () => JSON.parse((await lines.next()).value);
  const send = (cmd) => child.stdin.write(`${JSON.stringify(cmd)}\n`);
  const ready = await read();
  assert.equal(ready.capabilities.hotkeys.available, true);
  send({ cmd: "bind", bindings });
  return { home, read, send, stop };
}

test("GlobalShortcuts 首次绑定发送四个动作和两组建议键，按 ListShortcuts 回报实际和空绑定", {
  timeout: 8000,
}, async (t) => {
  const { read } = await shortcutsSession(t);
  assert.deepEqual((await read()).bind, {
    dictate: { description: "听写", preferred_trigger: "LOGO+h" },
    correct: { description: "纠正", preferred_trigger: "LOGO+SHIFT+h" },
    cancel: { description: "取消听写" },
    switchScene: { description: "切换场景" },
  });
  assert.deepEqual(await read(), {
    event: "bound",
    configurable: true,
    rejected: [],
    bindings: { dictate: "Alt+D", correct: "", cancel: "", switchScene: "" },
  });
});

test("GlobalShortcuts 已保存的动作无需再绑定，只转发本会话的按下和松开", { timeout: 5000 }, async (t) => {
  const { read } = await shortcutsSession(t, "saved");
  assert.equal((await read()).bindings.dictate, "Meta+H");
  for (const [down, timestamp] of [
    [true, 100],
    [false, 2100],
  ])
    assert.deepEqual(await read(), { event: "binding", source: "portal", action: "dictate", down, timestamp });
});

test("GlobalShortcuts 首次取消后仍可配置，下次启动不重复弹窗", { timeout: 6000 }, async (t) => {
  const first = await shortcutsSession(t, "cancel");
  assert.ok((await first.read()).bind);
  const empty = {
    event: "bound",
    configurable: true,
    rejected: [],
    bindings: { dictate: "", correct: "", cancel: "", switchScene: "" },
  };
  assert.deepEqual(await first.read(), empty);
  await first.stop();
  const second = await shortcutsSession(t, "cancel", first.home);
  assert.deepEqual(await second.read(), empty);
});

for (const mode of ["v1", "v2"]) {
  test(`GlobalShortcuts ${mode} 如实报告 ConfigureShortcuts 支持情况`, { timeout: 5000 }, async (t) => {
    const { send, read } = await shortcutsSession(t, mode);
    assert.equal((await read()).configurable, mode === "v2");
    send({ cmd: "configureShortcuts", id: 5 });
    if (mode === "v1") {
      assert.deepEqual(await read(), { event: "configured", id: 5, ok: false, reason: "unsupported" });
    } else {
      const events = [await read(), await read()];
      assert.deepEqual(
        events.find((e) => e.event === "configured"),
        { event: "configured", id: 5, ok: true },
      );
      assert.equal(events.find((e) => e.event === "bound").bindings.dictate, "Meta+K");
    }
  });
}

test("StatusNotifierWatcher 和 Notifications 验证托盘菜单、提示文字、通知和点击回报", { timeout: 10000 }, async (t) => {
  const home = mkdtempSync(resolve(tmpdir(), "speakmore-tray-"));
  const child = isolatedBus(home, [
    "xvfb-run",
    "-a",
    "-w",
    "0",
    "python3",
    "scripts/dev/test-tray.py",
    helperPaths(root).binary,
  ]);
  child.stdout.pipe(process.stderr, { end: false });
  t.after(() => {
    child.kill();
    rmSync(home, { recursive: true, force: true });
  });
  assert.deepEqual(await once(child, "exit"), [0, null]);
});

test("AT-SPI 从独立总线的焦点对象读取 Text 选区", { timeout: 6000 }, async (t) => {
  const home = mkdtempSync(resolve(tmpdir(), "speakmore-selection-"));
  const child = isolatedBus(home, [
    "sh",
    "-ec",
    `
    python3 scripts/dev/fake-selection.py &
    gdbus wait --session --timeout 3 org.a11y.Bus
    exec "$1"
  `,
    "sh",
    helperPaths(root).binary,
  ]);
  const exit = once(child, "exit");
  t.after(async () => {
    child.stdin.end();
    await exit;
    rmSync(home, { recursive: true, force: true });
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const read = async () => JSON.parse((await lines.next()).value);
  assert.deepEqual((await read()).capabilities.selection, { available: true, level: "direct" });
  child.stdin.write('{"cmd":"selection","id":15}\n');
  assert.deepEqual(await read(), { event: "selection", id: 15, via: "direct", text: "选区👋字" });
});

async function kwinSession(t, binary = helperPaths(root).binary) {
  const home = mkdtempSync(resolve(tmpdir(), "speakmore-kwin-"));
  const file = resolve(home, "workspace.json");
  const set = (state) =>
    writeFileSync(file, JSON.stringify({ windows: ["A", "B"], active: "A", desktop: "one", changes: [], ...state }));
  set();
  const child = isolatedBus(home, [
    "sh",
    "-ec",
    `
      python3 scripts/dev/fake-kwin.py &
      gdbus wait --session --timeout 3 org.kde.KWin
      exec "$1"
    `,
    "sh",
    binary,
  ]);
  const exit = once(child, "exit");
  t.after(async () => {
    child.stdin.end();
    await exit;
    rmSync(home, { recursive: true, force: true });
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const read = async () => JSON.parse((await lines.next()).value);
  const ready = await read();
  assert.deepEqual(ready.capabilities.targetWindow, { available: true, level: "kwin" });
  const request = (cmd) => {
    child.stdin.write(`${JSON.stringify(cmd)}\n`);
    return read();
  };
  return {
    set,
    state: () => JSON.parse(readFileSync(file)),
    capture: async () => {
      const reply = await request({ cmd: "captureTarget", id: 40 });
      assert.equal(reply.event, "targetCaptured");
      assert.equal(reply.id, 40);
      assert.ok(reply.target);
      return reply.target;
    },
    paste: (target, text = "成品") => request({ cmd: "pasteTarget", id: 41, mode: "direct", text, target }),
  };
}

test("KWin 目标已关闭时报告 missing，不激活其他窗口", { timeout: 5000 }, async (t) => {
  const session = await kwinSession(t);
  const target = await session.capture();
  session.set({ windows: ["B"], active: "B" });
  assert.deepEqual(await session.paste(target), {
    event: "targetPasted",
    id: 41,
    ok: false,
    focusRestored: true,
    reason: "missing",
  });
  assert.deepEqual(session.state().changes, []);
});

test("KWin 跨桌面激活最小化的目标，libei 不可用时也切回并恢复最小化", { timeout: 5000 }, async (t) => {
  const session = await kwinSession(t);
  const target = await session.capture();
  session.set({ active: "B", desktop: "two", minimized: "A" });
  assert.deepEqual(await session.paste(target), {
    event: "targetPasted",
    id: 41,
    ok: false,
    focusRestored: true,
    reason: "failed",
  });
  assert.deepEqual(session.state(), {
    windows: ["A", "B"],
    active: "B",
    desktop: "two",
    minimized: "A",
    changes: ["A", "B"],
  });
});

test("KWin 焦点未变不切换，过期目标也不能激活窗口", { timeout: 5000 }, async (t) => {
  const session = await kwinSession(t);
  const target = await session.capture();
  assert.equal((await session.paste(target)).reason, "failed");
  assert.deepEqual(session.state().changes, []);
  session.set({ active: "B" });
  assert.equal((await session.paste(target)).reason, "failed");
  assert.deepEqual(session.state().changes, []);
});

test("KWin 拒绝激活时报告失败并还原桌面", { timeout: 5000 }, async (t) => {
  const session = await kwinSession(t);
  const target = await session.capture();
  session.set({ active: "B", desktop: "two", denied: "A" });
  assert.deepEqual(await session.paste(target), {
    event: "targetPasted",
    id: 41,
    ok: false,
    focusRestored: true,
    reason: "failed",
  });
  assert.equal(session.state().active, "B");
  assert.equal(session.state().desktop, "two");
  assert.deepEqual(session.state().changes, ["A"]);
});

test("KWin 未能切回与写入失败分别报告", { timeout: 5000 }, async (t) => {
  const session = await kwinSession(t);
  const target = await session.capture();
  session.set({ active: "B", desktop: "two", denied: "B" });
  assert.deepEqual(await session.paste(target), {
    event: "targetPasted",
    id: 41,
    ok: false,
    focusRestored: false,
    reason: "failed",
  });
  assert.equal(session.state().active, "A");
});

function kwinWithInput(t) {
  const build = resolve(root, "build/test-target");
  execFileSync("cmake", ["-S", "scripts/dev/test-target", "-B", build]);
  execFileSync("cmake", ["--build", build, "--parallel", "2"]);
  return kwinSession(t, resolve(build, "test-target"));
}

test("KWin 切窗后直接写入失败则模拟粘贴，写入成功但切回失败也不重贴", { timeout: 30000 }, async (t) => {
  const session = await kwinWithInput(t);
  const target = await session.capture();
  session.set({ active: "B", desktop: "two", denied: "B" });
  assert.deepEqual(await session.paste(target), { event: "targetPasted", id: 41, ok: true, focusRestored: false });
  assert.deepEqual(session.state().changes, ["A", "B"]);
  assert.equal((await session.paste(target)).ok, false);
});

test("KWin 直接写入后未收到 EIS 确认，不再尝试可用的模拟粘贴", { timeout: 30000 }, async (t) => {
  const session = await kwinWithInput(t);
  const target = await session.capture();
  session.set({ active: "B", desktop: "two" });
  assert.deepEqual(await session.paste(target, "已发送"), {
    event: "targetPasted",
    id: 41,
    ok: false,
    focusRestored: true,
    reason: "failed",
  });
  assert.equal(session.state().active, "B");
});
