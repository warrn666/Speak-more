import { msg } from "../i18n/index.mjs";
import { saveAutostart } from "../storage/settings.mjs";
import { loginService } from "./desktop-service.mjs";

export function createAutostart(file, firstRun, options) {
  const service = loginService(options);
  let enabled = false;
  let error = "";
  async function apply(value) {
    try {
      await service.set(value);
      enabled = value;
      error = "";
    } catch {
      error = service.failure;
    }
  }

  async function initialize() {
    if (firstRun) return apply(true);
    try {
      enabled = await service.read();
    } catch {
      error = msg("autostart.readFailed");
    }
  }

  const ready = initialize();
  return {
    get state() {
      return { autostart: enabled, autostartError: error };
    },
    ready,
    async set(value) {
      await apply(value);
      if (!error) saveAutostart(file, value);
      return error;
    },
  };
}
