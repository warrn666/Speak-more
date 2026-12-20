import { LocalizedError, msg } from "../../i18n/index.mjs";
import { VENDORS } from "../../server/vendors.mjs";

// 同时清掉拆分自建服务前的共用条目。某一把被拒删也要尝试其余条目。
export async function purgeKeys(helper) {
  const ids = ["custom", ...VENDORS.map(({ id, secretId = id }) => secretId)];
  const results = await Promise.allSettled(ids.map((id) => helper.deleteSecret(id)));
  return { ok: results.every((result) => result.status === "fulfilled" && result.value.ok === true) };
}

// 每次操作取当前的小帮手，重启后不会复用旧通道。状态查询只报告已知的来源。
export function createKeyStores(vendors, getHelper) {
  // 首次访问任一自建条目时迁移。两份都写好才删除旧条目，失败可重试，不覆盖已有的新值。
  let migration;
  async function migrate(helper) {
    const legacy = createKeyStore("custom", () => helper);
    const value = await legacy.load();
    if (value === null) return;
    for (const id of ["custom-transcriber", "custom-polish"]) {
      const target = createKeyStore(id, () => helper);
      if ((await target.load()) === null) await target.save(value);
    }
    await legacy.clear();
  }
  async function customHelper() {
    const helper = getHelper();
    if (!helper) return null;
    migration ??= migrate(helper).catch((error) => {
      migration = null;
      throw error;
    });
    await migration;
    return helper;
  }
  return Object.fromEntries(
    vendors.map(({ id, secretId = id }) => [
      id,
      createKeyStore(secretId, secretId.startsWith("custom-") ? customHelper : getHelper),
    ]),
  );
}

export function createKeyStore(provider, getHelper) {
  let stored = false;
  return {
    async load() {
      const helper = await getHelper();
      if (!helper) return null;
      const result = await helper.getSecret(provider);
      if (result.ok !== true || (result.value !== null && typeof result.value !== "string")) {
        throw new LocalizedError(msg("key.unreadable"));
      }
      stored = result.value !== null;
      return result.value;
    },
    async save(value) {
      const helper = await getHelper();
      if ((await helper?.setSecret(provider, value))?.ok !== true) {
        throw new LocalizedError(msg("key.keychainUnavailable"));
      }
      stored = true;
    },
    async clear() {
      const helper = await getHelper();
      if ((await helper?.deleteSecret(provider))?.ok !== true) {
        throw new LocalizedError(msg("key.deleteFailed"));
      }
      stored = false;
    },
    exists: () => stored,
  };
}
