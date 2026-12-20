import { writeSync } from "node:fs";
import { connect } from "node:net";
import { createInterface } from "node:readline";

// 测试从旁边扮演用户，能看到的只有小帮手收到的命令。
const driver = connect(process.env.DRIVER);
const emit = (event) => console.log(JSON.stringify(event));
let pendingEnd;
createInterface({ input: driver }).on("line", (line) => {
  if (line === "crash") process.exit(17);
  if (line === "finish") {
    writeSync(3, pendingEnd);
    pendingEnd = null;
    return;
  }
  emit(JSON.parse(line));
});
if (process.env.READY_DELAY) await new Promise((resolve) => setTimeout(resolve, Number(process.env.READY_DELAY)));
const stored = JSON.parse(process.env.FAKE_SECRETS);
const secrets = new Map(Object.entries(stored ?? {}));
const available = (level) => ({ available: true, level });
const target = process.env.FAKE_TARGET;
emit({
  event: "ready",
  version: 1,
  ...(process.platform === "linux" && { followMode: { available: true } }),
  capabilities: {
    ...(target && {
      targetWindow:
        target === "unsupported" ? { available: false, level: "none", reason: "no_kwin" } : available("kwin"),
    }),
    hotkeys: available("global"),
    paste: available(process.env.FAKE_PASTE),
    selection: available(process.env.FAKE_SELECTION_LEVEL ?? "direct"),
    recording: process.env.FAKE_RECORDING === "true" ? available("pcm") : { available: false, level: "none" },
    bar: process.env.NO_BAR ? { available: false, level: "none" } : available("overlay"),
    tray: process.env.NO_TRAY ? { available: false, level: "none", reason: "no_tray_host" } : available("menu"),
    secrets: stored === null ? { available: false, level: "none", reason: "unavailable" } : available("keychain"),
    notifications: available("system"),
  },
});
createInterface({ input: process.stdin })
  .on("line", (line) => {
    driver.write(`${line}\n`);
    const { cmd, id, mode, provider, value, name } = JSON.parse(line);
    if (cmd === "authorize") {
      if (name === "paste" && process.env.REFUSE_FIRST_PASTE) {
        delete process.env.REFUSE_FIRST_PASTE;
        return emit({ event: "authorized", id, capability: available("clipboard") });
      }
      const capability = available(name === "paste" ? "shortcut" : "pcm");
      emit({ event: "authorized", id, capability });
    }
    if (cmd === "bind") emit({ event: "bound", rejected: [] });
    if (cmd === "configureShortcuts") emit({ event: "configured", id, ok: true });
    if (cmd === "selection") {
      const text = process.env.FAKE_SELECTION;
      emit({ event: "selection", id, text, via: "direct", reason: text ? null : "none" });
    }
    if (cmd === "secretGet") emit({ event: "secret", id, ok: true, value: secrets.get(provider) ?? null });
    if (
      (cmd === "secretDelete" && provider === process.env.REFUSE_DELETE) ||
      (cmd === "secretSet" && provider === process.env.REFUSE_SAVE)
    ) {
      return emit({ event: "secret", id, ok: false, reason: "unavailable" });
    }
    if (cmd === "secretSet" || cmd === "secretDelete") {
      if (cmd === "secretSet") secrets.set(provider, value);
      else secrets.delete(provider);
      emit({ event: "secret", id, ok: true });
    }
    if (cmd === "captureTarget" && target !== "captureTimeout") {
      if (target === "captureFailed") emit({ event: "targetCaptured", id, target: null, reason: "failed" });
      else emit({ event: "targetCaptured", id, target: target === "invalidTarget" ? "" : "window-A" });
    }
    if (cmd === "pasteTarget" && target !== "timeout") {
      if (target === "focusLost") emit({ event: "targetPasted", id, ok: true, focusRestored: false });
      else if (target === "success") emit({ event: "targetPasted", id, ok: true });
      else if (target === "failed")
        emit({ event: "targetPasted", id, ok: false, reason: "failed", focusRestored: true });
      else emit({ event: "targetPasted", id, ok: false, reason: target });
    }
    if (cmd === "record") {
      emit({ event: "recording", id });
      emit({ event: "level", id, value: 0.4 });
      const frame = Buffer.alloc(8 + 32000);
      frame.writeUInt32LE(id);
      frame.writeUInt32LE(32000, 4);
      frame.fill(Buffer.from([0x34, 0x12]), 8);
      writeSync(3, frame.subarray(0, 5));
      writeSync(3, frame.subarray(5));
    }
    if (cmd === "stop") {
      const end = Buffer.alloc(8);
      end.writeUInt32LE(id);
      if (process.env.HOLD_FIRST_END) {
        pendingEnd = end;
        delete process.env.HOLD_FIRST_END;
      } else writeSync(3, end);
    }
    if (cmd === "paste")
      emit({ event: "pasted", id, ok: !(mode === "direct" && process.env.REJECT_DIRECT === "true") });
    if (cmd === "clipboard") emit({ event: "copied", id, ok: true });
  })
  .on("close", () => driver.end());
