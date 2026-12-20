import { followKey } from "../hotkeys/keys.mjs";
import { readFollowMode, saveFollowMode } from "../storage/settings.mjs";

export function createFollowMode(file, send, t) {
  const saved = readFollowMode(file);
  let enabled = saved?.enabled === true;
  let key = followKey(saved?.code) ?? followKey("AltRight");
  let supported = false;
  let reason;
  let active = false;
  let recording;

  function apply() {
    clearTimeout(recording);
    recording = null;
    active = false;
    reason = supported ? "starting" : "unavailable";
    if (supported) send({ cmd: "followMode", enabled, keyCode: key.keyCode });
  }

  function reasonText() {
    const id = `follow.${reason}`;
    const message = t(id);
    return message === id ? t("follow.inactive") : message;
  }
  return {
    ready(report) {
      supported = !!report;
      apply();
    },
    update(event) {
      active = enabled && !recording && event.active === true;
      reason = event.reason;
    },
    accepts(source = "portal") {
      return !recording && source === (active ? "follow" : "portal");
    },
    get state() {
      return {
        enabled,
        active,
        code: key.code,
        label: t.text(key.label),
        reason: enabled && !active ? reason : null,
        message: enabled && !active ? reasonText() : "",
        install: enabled && reason === "rules_missing" ? "sudo dnf install speakmore-follow-mode" : null,
      };
    },
    change(options) {
      if (options.action === "record") {
        // 暂停接管，让浏览器也能收到原来的键。页面意外关闭时自动恢复。
        clearTimeout(recording);
        recording = setTimeout(apply, 15000).unref();
        active = false;
        if (supported && enabled) send({ cmd: "followMode", enabled: false, keyCode: key.keyCode });
        return this.state;
      }
      if (options.action !== "resume") {
        const next = options.code === undefined ? key : followKey(options.code);
        if (!next) return { error: t("follow.invalid_key") };
        const on = options.enabled === undefined ? enabled : options.enabled;
        if (typeof on !== "boolean" || (options.code === undefined && options.enabled === undefined))
          return { error: t("follow.invalidSettings") };
        saveFollowMode(file, { enabled: on, code: next.code });
        enabled = on;
        key = next;
      }
      apply();
      return this.state;
    },
  };
}
