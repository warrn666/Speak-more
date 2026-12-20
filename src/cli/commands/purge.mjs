import { rmSync } from "node:fs";
import { capabilitiesOf, launchHelper } from "../../app/helper.mjs";
import { purgeKeys } from "../../app/keys/key-store.mjs";
import { NotRunningError } from "../../control.mjs";
import { noPositionals, parse } from "../common.mjs";

async function purgeOffline(env) {
  const ready = Promise.withResolvers();
  const helper = launchHelper(env, {
    log: { warn() {}, error() {} },
    onEvent(event) {
      if (event.event === "exit") ready.resolve(false);
      if (event.event === "ready") ready.resolve(capabilitiesOf(event)?.secrets.available);
    },
  });
  // Linux 小帮手允许钥匙串解锁等待 15 秒。
  const timeout = setTimeout(() => ready.resolve(false), 20_000);
  try {
    if (!(await ready.promise)) return { ok: false };
    return await purgeKeys(helper);
  } finally {
    clearTimeout(timeout);
    await helper.stop();
  }
}

export async function purge(args, io) {
  noPositionals(parse(args).positionals, "purge");
  // 主进程不在时才另起小帮手。停不下主进程时不能删文件。
  const keys = await io.daemon.request("purge-keys").catch((error) => {
    if (error instanceof NotRunningError) return purgeOffline(io.env).catch(() => null);
    return null;
  });
  if (!keys?.ok) io.err(io.t("cli.purge.keysLeft"));
  await io.daemon.stop();
  for (const dir of [io.paths.configDir, io.paths.dataDir]) {
    rmSync(dir, { recursive: true, force: true });
  }
  io.out(io.t("cli.purge.done"));
  return 0;
}
