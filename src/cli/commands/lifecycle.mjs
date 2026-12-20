import { TimeoutError } from "../../control.mjs";
import { findVendor } from "../../server/vendors.mjs";
import {
  currentSettings,
  noPositionals,
  PACKAGED_RELAUNCH,
  parse,
  progressOf,
  readStats,
  showStatus,
} from "../common.mjs";
import { currentProvider, keyPrompter, needsNewKey, submitKey } from "./key.mjs";
import { offerDownload } from "./local-models.mjs";

// 起停和看状态：speakmore（start）、stop、restart、status。

export async function start(args, io) {
  noPositionals(parse(args).positionals, "start");
  // 先读一遍：设置文件坏了的话，在问任何问题之前就说清楚
  const fallback = currentProvider(io);
  let started = await io.daemon.status();
  if (!started) {
    io.out(io.t("cli.starting"));
    started = await io.daemon.start({ onProgress: progressOf(io) });
  }
  // 只有主进程知道钥匙串里有没有这把 key。等它报告缺少哪一家再问。
  if (io.interactive && needsNewKey(started.key)) {
    if (started.capabilities?.secrets?.available === false) io.err(io.t("key.keychainUnavailable"));
    else {
      const provider = findVendor(started.key.vendor?.id ?? started.provider) ?? fallback;
      const nextKey = keyPrompter(io, provider);
      for (let value = await nextKey(); value !== null; value = await nextKey()) {
        if (await submitKey(io, value, provider)) break;
      }
    }
  }
  const local = (await io.daemon.status())?.localModel;
  if (io.interactive && local?.state === "missing" && !local.total) await offerDownload(io, local.model);
  // 重新查一遍系统权限：用户可能刚去系统设置里改过
  const status = (await io.daemon.status({ recheck: true })) ?? started;

  io.out("");
  showStatus(io, status, currentSettings(io));
  return 0;
}

/** 停的结果各说什么（文案里的名字） */
const STOPPED = {
  "not-running": "cli.lifecycle.notRunning",
  quit: "cli.lifecycle.stopped",
  killed: "cli.lifecycle.killed",
};

export async function stop(args, io) {
  noPositionals(parse(args).positionals, "stop");
  io.out(io.t(STOPPED[await io.daemon.stop()]));
  return 0;
}

export async function restart(args, io) {
  noPositionals(parse(args).positionals, "restart");
  let current = null;
  try {
    current = await io.daemon.status();
  } catch (error) {
    // 卡住不答话：正是要重启的时候，下面的 stop 会把它强行结束
    if (!(error instanceof TimeoutError)) throw error;
  }
  if (current?.packaged) {
    io.err(io.t("cli.lifecycle.packagedRestart"));
    io.err(io.t("cli.lifecycle.howToRestart", { relaunch: PACKAGED_RELAUNCH }));
    return 1;
  }
  await io.daemon.stop();
  return start([], io);
}

export async function status(args, io) {
  const { values, positionals } = parse(args, { json: { type: "boolean", default: false } });
  noPositionals(positionals, "status");
  const settings = currentSettings(io);
  const current = await io.daemon.status({ recheck: true });
  if (values.json) {
    io.out(
      JSON.stringify({
        running: current !== null,
        status: current,
        settings,
        stats: readStats(io),
      }),
    );
  } else {
    showStatus(io, current, settings);
  }
  return current?.summary.ready ? 0 : 1;
}

export async function toggle(args, io) {
  noPositionals(parse(args).positionals, "toggle");
  await io.daemon.request("toggle");
  return 0;
}

export async function settings(args, io) {
  noPositionals(parse(args).positionals, "settings");
  await io.daemon.request("settings");
  return 0;
}
