// 听写的状态机，纯函数：给当前状态和一个事件，得到新状态和要执行的动作。
// 照原版 2.8.1 的单击流程做：
// 按一下热键开始，再按一下结束；按住满 LONG_PRESS_MS 松开时取消（这一版不支持按住说话）。
// 说话的时候可以取消（按取消的键或点悬浮条上的 ✕），点 ✓ 等于再按一下热键。
// 小帮手把平台热键映射为动作，状态机不需要知道具体键码。

import { actionOf } from "../hotkeys/actions.mjs";
import { msg } from "../i18n/index.mjs";

/** 按住满这么久作废：动作目录里语音输入的 longPressMs */
export const LONG_PRESS_MS = actionOf("dictate").longPressMs;

const CLICKS = Object.freeze({ cancel: "USER_CANCEL", confirm: "USER_CONFIRM" });

const HANDLERS = Object.freeze({
  session: (input) => {
    if (input.event === "interrupted") return "OTHER_KEY";
    return input.down ? "KEY_DOWN" : "KEY_UP";
  },
  cancel: (input) => (input.event === "binding" && input.down ? "USER_CANCEL" : null),
  correction: () => null,
  scene: () => null, // 切换由主进程处理，听写阶段不变。
});

/**
 * 小帮手输入 → 状态机的事件类型。绑定事件带上动作名 action：
 * { event: "binding", action, down }、{ event: "interrupted", action }；或者悬浮条上的点击 { event: "click", id }。
 * 这一下不用管的是 null；认不出来的是 undefined
 */
export function eventTypeOf(input) {
  if (input?.event === "click") return Object.hasOwn(CLICKS, input.id) ? CLICKS[input.id] : undefined;
  if (input?.event !== "binding" && input?.event !== "interrupted") return undefined;
  const action = actionOf(input.action);
  return action === null ? undefined : HANDLERS[action.handler](input);
}

export const Phase = Object.freeze({
  IDLE: "idle",
  STARTING: "starting", // 已按下，麦克风还没就绪
  RECORDING: "recording",
  FINISHING: "finishing", // 已结束录音，等成品
  ERROR: "error",
});

export const Action = Object.freeze({
  START: "start", // 打开麦克风、准备本机模型
  CANCEL: "cancel", // 丢弃这次录音
  STOP: "stop", // 结束录音并要成品
});

/**
 * heldSince：开始这次录音的按下时间（毫秒），松开或停止录音后为 null。
 * message：出错原因或给用户的提示，只在 error 和带提示回到 idle 时有。
 */
export const initialState = Object.freeze({
  phase: Phase.IDLE,
  heldSince: null,
  message: null,
  action: null,
});

const idle = (message = null) => ({ ...initialState, message });
const unchanged = (state) => ({ state, actions: [] });

export function transition(state, event) {
  const { phase, heldSince } = state;
  switch (event.type) {
    case "KEY_DOWN":
      if (phase === Phase.IDLE || phase === Phase.ERROR) {
        return {
          state: {
            ...initialState,
            phase: Phase.STARTING,
            heldSince: event.timestamp ?? 0,
            action: event.action ?? null,
          },
          actions: [Action.START],
        };
      }
      // 不看 heldSince：万一上一次松开的事件丢了，再按一下也要能结束，不能卡在录音里
      if (phase === Phase.RECORDING) {
        return { state: { ...state, phase: Phase.FINISHING, heldSince: null }, actions: [Action.STOP] };
      }
      // 麦克风还没就绪就按了第二下：什么都没录到，直接作罢
      if (phase === Phase.STARTING && heldSince === null) return { state: idle(), actions: [Action.CANCEL] };
      return unchanged(state);

    case "KEY_UP":
      if (heldSince === null) return unchanged(state);
      if (event.holdCancel !== false && event.timestamp - heldSince >= LONG_PRESS_MS)
        return { state: idle(msg("bar.noHold")), actions: [Action.CANCEL] };
      return unchanged({ ...state, heldSince: null });

    case "OTHER_KEY":
      // 热键还按着就来了别的键，说明用户按的是组合键（比如 Option+字母），不是听写
      if (heldSince === null) return unchanged(state);
      return { state: idle(), actions: [Action.CANCEL] };

    case "USER_CANCEL":
      // 用户不要这一次了。等成品时已经取消不了：录音已经交出去了
      if (phase !== Phase.STARTING && phase !== Phase.RECORDING) return unchanged(state);
      return { state: idle(), actions: [Action.CANCEL] };

    case "USER_CONFIRM":
      if (phase !== Phase.RECORDING) return unchanged(state);
      return { state: { ...state, phase: Phase.FINISHING, heldSince: null }, actions: [Action.STOP] };

    case "MIC_READY":
      return phase === Phase.STARTING ? unchanged({ ...state, phase: Phase.RECORDING }) : unchanged(state);

    case "MAX_DURATION":
      if (phase !== Phase.RECORDING) return unchanged(state);
      return { state: { ...state, phase: Phase.FINISHING, heldSince: null }, actions: [Action.STOP] };

    case "RESULT":
      // message 在这里是给用户的提示，比如"没有听到声音""已复制，请按 ⌘V"
      return phase === Phase.FINISHING ? unchanged(idle(event.message ?? null)) : unchanged(state);

    case "FAILED": {
      if (phase === Phase.IDLE || phase === Phase.ERROR) return unchanged(state);
      const next = { ...initialState, phase: Phase.ERROR, message: event.message };
      // 等成品时出错，录音已经停了；其余阶段要把麦克风收掉
      const actions = phase === Phase.FINISHING ? [] : [Action.CANCEL];
      return { state: next, actions };
    }

    default:
      throw new Error(`状态机不认识的事件：${event.type}`);
  }
}
