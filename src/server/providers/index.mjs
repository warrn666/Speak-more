import { msg } from "../../i18n/index.mjs";

const MAX_KEY_LENGTH = 512;

/**
 * key 的样子对不对（不联网）。不对时返回一句说明（msg），句子里不带 key 本身。
 * @returns {{ key: string, params?: object } | null} 没问题时是 null
 */
export function apiKeyProblem(key) {
  if (key.length > MAX_KEY_LENGTH) return msg("key.tooLong", { length: key.length });
  if (/\s/.test(key)) return msg("key.whitespace");
  // 只该有看得见的英文字符：别的字符放不进请求头
  if (!/^[\x21-\x7e]+$/.test(key)) return msg("key.badCharacters");
  return null;
}
