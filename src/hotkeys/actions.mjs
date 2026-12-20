import { msg } from "../i18n/index.mjs";

// 动作目录同时供 portal、设置页和命令行使用。只有带建议键的动作需要检查绑定。
export const ACTIONS = Object.freeze(
  [
    { id: "dictate", preferred_trigger: "LOGO+h", when: "always", longPressMs: 2000, handler: "session" },
    { id: "correct", preferred_trigger: "LOGO+SHIFT+h", when: "always", longPressMs: null, handler: "correction" },
    { id: "cancel", when: "capturing", longPressMs: null, handler: "cancel" },
    { id: "switchScene", when: "always", longPressMs: null, handler: "scene" },
  ].map(Object.freeze),
);

/** 说话的功能（录音会话的动作：语音输入）：首页、命令行的口述统计只数它们 */
export const SPOKEN_ACTIONS = Object.freeze(ACTIONS.filter(({ handler }) => handler === "session").map(({ id }) => id));

/** 一个动作最多几个组合（D4，同 Typeless） */
export const MAX_CHORDS = 4;

/** 这个 id 的动作；不认识的是 null */
export const actionOf = (id) => ACTIONS.find((action) => action.id === id) ?? null;

/** 动作的名字：一句还没定语言的话 */
export const actionName = (action) => msg(`actions.${action.id}.name`);

export function portalBindings(t) {
  return ACTIONS.map((action) => ({
    id: action.id,
    description: t.text(actionName(action)),
    ...(action.preferred_trigger ? { preferred_trigger: action.preferred_trigger } : {}),
  }));
}
