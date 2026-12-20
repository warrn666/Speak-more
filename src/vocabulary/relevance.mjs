import { pinyin } from "pinyin-pro";
import { termKey } from "./terms.mjs";

const compact = (text) => termKey(text).replaceAll(/\s+/gu, "");
const syllables = (text) => pinyin(text, { toneType: "none", type: "array" });
// 保留音节边界，避免一个字的拼音恰好是另一个字的一部分。
const phonetic = (parts) => `|${parts.join("|")}|`;

// 英文名的中文音译只作低优先级候选。Claude 和「克劳的」都保留 kld，
// 至少三个辅音，且必须覆盖连续的完整汉字，避免短缩写和跨标点误配。
function transliterations(text, parts) {
  const keys = new Set();
  const sounds = [...text].map((char, i) => (/\p{Script=Han}/u.test(char) ? parts[i].replace(/[aeiouü]/g, "") : null));
  for (let i = 0; i < sounds.length; i++) {
    let key = "";
    for (let j = i; j < sounds.length && j < i + 8 && sounds[j] !== null; j++) {
      key += sounds[j];
      if (j > i && key.length >= 3) keys.add(key);
    }
  }
  return keys;
}

// 四字以上允许一个音节不同。短词只收完整同音，避免只对上一个字就送出。
function nearSound(parts, word) {
  if (word.length < 4) return false;
  for (let start = 0; start <= parts.length - word.length; start++) {
    let differences = 0;
    for (let i = 0; i < word.length; i++) {
      if (word[i] !== parts[start + i] && ++differences > 1) break;
    }
    if (differences <= 1) return true;
  }
  return false;
}

export function relevantEntries(entries, transcript) {
  if (!entries.length || !transcript.trim()) return [];
  const text = compact(transcript);
  const parts = syllables(text);
  const sounds = phonetic(parts);
  const names = transliterations(text, parts);
  const similar = [];
  const literal = [];
  const homophones = [];
  for (const entry of entries) {
    const forms = (typeof entry === "string" ? [entry] : [entry.standard, ...entry.misheard]).map(compact);
    if (forms.some((form) => text.includes(form))) {
      literal.push(entry);
      continue;
    }
    const words = forms.filter((form) => /\p{Script=Han}/u.test(form)).map(syllables);
    if (words.some((word) => sounds.includes(phonetic(word)))) homophones.push(entry);
    else if (
      words.some((word) => word.every((part) => /^[a-zü]+$/.test(part)) && nearSound(parts, word)) ||
      forms.some(
        (form) => /^[a-z]{4,}$/.test(form) && names.has(form.replace(/c(?![eiy])/g, "k").replace(/[aeiou]/g, "")),
      )
    ) {
      similar.push(entry);
    }
  }
  return [...literal, ...homophones, ...similar];
}
