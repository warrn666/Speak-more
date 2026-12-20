import { msg } from "../i18n/index.mjs";
import { ACTIONS, actionName, actionOf } from "./actions.mjs";
import { chordsText, chordText, sortChord } from "./chord.mjs";
import { isModifier, nativeCode } from "./keys.mjs";
import { chordsOf, settingNameOf } from "./settings.mjs";
import { checkBindings } from "./validate.mjs";

// 下发给小帮手的绑定表（docs/hotkey-research.md 5.8）。小帮手不认键名，也不知道有哪些动作：它只拿到 id 和原生码，
// 按下、松开、被打断都只报 id。id 写成"动作#第几个组合"，主进程靠它认回是哪个动作。
// 下发之前再按存设置时那套规矩查一遍（5.2 的第三道）：手改的文件、环境变量、从别的系统搬来的设置都在这里兜住。

/**
 * 一个组合没装上（chord、reason）。
 * 能装但要提醒的也是这个样子（resolveHotkeys 的 warnings）
 * @typedef {{ action: string, chord: string[], reason: object } | { action: string, fallback: string[][] }} HotkeyProblem
 */

/** 按 checkBindings 查一遍，留下没被拒绝的；问题和提醒按组合交出来 */
function screen(bindings, platform) {
  const found = checkBindings(bindings, platform);
  const kept = {};
  const problems = [];
  const warnings = [];
  for (const [id, chords] of Object.entries(bindings)) {
    const rejected = new Set(found.filter((p) => p.action === id && p.level === "reject").map((p) => p.index));
    kept[id] = chords.filter((_, index) => !rejected.has(index));
  }
  for (const { action, index, level, reason } of found) {
    (level === "reject" ? problems : warnings).push({ action, chord: bindings[action][index], reason });
  }
  return { kept, problems, warnings };
}

/** 手动指定的本地组合按动作目录顺序检查，不用本地按键替代 portal 绑定。 */
export function resolveHotkeys(settings, platform) {
  const bindings = Object.fromEntries(
    ACTIONS.map((action) => [action.id, chordsOf(settings[settingNameOf(action)].value)]),
  );
  const { kept, problems, warnings } = screen(bindings, platform);
  return { chords: kept, problems, warnings };
}

const BOUND_REASONS = {
  register_failed: "hotkeyProblem.registerFailed",
  invalid: "hotkeyProblem.invalid",
};

/**
 * 小帮手的 bound 回执里装不上的几个，按绑定 id 认回是哪个动作的哪个组合
 * @param {Array<{ id: string, reason: string }>} rejected
 * @param {Record<string, string[][]>} chords 下发的那一份（resolveHotkeys 的 chords），绑定 id 的序号按它数
 * @returns {HotkeyProblem[]} 认不回来的（不该有）不在里面，由调用方记日志
 */
export function boundProblems(rejected, chords) {
  return rejected.flatMap(({ id, reason }) => {
    const action = actionOfBinding(id);
    const chord = action && chords[action.id]?.[Number(id.split("#")[1])];
    if (!chord || !Object.hasOwn(BOUND_REASONS, reason)) return [];
    return [{ action: action.id, chord, reason: msg(BOUND_REASONS[reason]) }];
  });
}

/** 一条问题或提醒怎么说：放进"还差什么"（setup-state.mjs）、写进日志 */
export function describeHotkeyProblem(problem) {
  const action = actionName(actionOf(problem.action));
  if (problem.fallback) return msg("hotkeyProblem.fallback", { action, chord: chordsText(problem.fallback) });
  return msg("hotkeyProblem.chord", { action, chord: chordText(problem.chord), reason: problem.reason });
}

/**
 * 一份"动作 → 组合"换成绑定表。组合要先校验过：这里只换码，这个系统上没有的键直接报错
 * @param {Record<string, string[][]>} chords 动作 id → 组合列表（规整过的 code 数组）；目录里没有的动作不出
 * @param {"darwin" | "win32"} platform
 * @returns {Array<{ id: string, mods: number[], key?: number, when: "always" | "capturing" }>}
 */
export function bindingTable(chords, platform) {
  const native = (code) => {
    const value = nativeCode(code, platform);
    if (value === null) throw new RangeError(`${platform} 上没有 ${code} 这个键`);
    return value;
  };
  return ACTIONS.filter((action) => Object.hasOwn(chords, action.id)).flatMap((action) =>
    chords[action.id].map((codes, index) => {
      const sorted = sortChord(codes);
      const key = sorted.find((code) => !isModifier(code));
      return {
        id: `${action.id}#${index}`,
        mods: sorted.filter(isModifier).map(native),
        ...(key === undefined ? {} : { key: native(key) }),
        when: action.when,
      };
    }),
  );
}

/** 小帮手报上来的绑定 id 是哪个动作的；不认识的是 null */
export function actionOfBinding(id) {
  const match = /^([a-zA-Z]+)#\d+$/.exec(typeof id === "string" ? id : "");
  return match ? actionOf(match[1]) : null;
}
