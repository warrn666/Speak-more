import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";
import { renderConfig } from "../../src/cli/render/settings.mjs";
import { ACTIONS, portalBindings } from "../../src/hotkeys/actions.mjs";
import { LEGACY_HOTKEYS } from "../../src/hotkeys/legacy.mjs";
import { envOf, settingNameOf } from "../../src/hotkeys/settings.mjs";
import { createTranslator, LOCALES } from "../../src/i18n/index.mjs";
import { resolveSettings, SETTINGS } from "../../src/storage/settings.mjs";

// 动作目录是"有哪些动作"唯一的出处（docs/hotkey-research.md 5.4）：按它逐个动作查，生成出来的每一处都有它。
// 目录里加了一行而漏了哪一处，这里会红。

const ROOT = resolve(import.meta.dirname, "../..");
test("portal 只为听写和纠正建议组合，设置页和小帮手共用动作目录", () => {
  assert.deepEqual(portalBindings(createTranslator("zh-CN")), [
    { id: "dictate", description: "听写", preferred_trigger: "LOGO+h" },
    { id: "correct", description: "纠正", preferred_trigger: "LOGO+SHIFT+h" },
    { id: "cancel", description: "取消听写" },
    { id: "switchScene", description: "切换场景" },
  ]);
});

test("每个动作：有设置项 hotkey.<动作> 和环境变量，config 列出它", () => {
  const settings = resolveSettings({ file: join(ROOT, "no-such-dir", "settings.json"), env: {} });
  const listing = renderConfig(
    { settings, paths: { home: "/h", settingsFile: "/h/settings.json", logFile: "/h/main.log" } },
    { color: false, t: createTranslator("en") },
  );
  for (const action of ACTIONS) {
    const name = settingNameOf(action);
    assert.ok(Object.hasOwn(SETTINGS, name), name);
    assert.equal(SETTINGS[name].env, envOf(action));
    assert.match(listing, new RegExp(`^ {2}${name.replace(".", "\\.")}\\s`, "m"), name);
  }
});

test("每个动作：每种语言都有名字", () => {
  for (const { id, messages } of LOCALES) {
    for (const action of ACTIONS) {
      assert.equal(typeof messages.actions?.[action.id]?.name, "string", `${id} 的 actions.${action.id}.name`);
    }
  }
});

/** 一个目录下的文件，跳过 node_modules 和生成的样例 */
function filesUnder(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory())
      return ["node_modules", "fixtures", "build"].includes(name) ? [] : filesUnder(path);
    return [path];
  });
}

test("旧 id（right_option 这几个）只在 src/hotkeys/legacy.mjs 里出现：别处一律用组合", () => {
  // fn 这个 id 和 fn 键的键帽同字，查不出来，只查另外五个
  const ids = Object.keys(LEGACY_HOTKEYS).filter((id) => id !== "fn");
  const pattern = new RegExp(`\\b(${ids.join("|")})\\b`);
  const allowed = join(ROOT, "src/hotkeys/legacy.mjs");
  const files = [...filesUnder(join(ROOT, "src")), ...filesUnder(join(ROOT, "native"))].filter(
    (file) => /\.(mjs|cjs|html|cpp|h|qml)$/.test(file) && file !== allowed,
  );
  assert.ok(files.length > 50, `只扫到 ${files.length} 个文件，路径可能不对`);
  const found = files.filter((file) => pattern.test(readFileSync(file, "utf8"))).map((file) => relative(ROOT, file));
  assert.deepEqual(found, []);
});
