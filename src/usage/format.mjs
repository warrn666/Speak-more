/**
 * 等了多久：秒，一位小数
 * @param {(key: string, params: object) => string} t 界面语言的翻译函数
 */
export const formatSeconds = (ms, t) => t("units.seconds", { value: (ms / 1000).toFixed(1) });
