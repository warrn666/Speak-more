// 词典里的词：怎么规整、怎么算重复、导入的文件怎么拆。存在哪由 storage/vocabulary.mjs 管，
// 每个模型收多少、怎么收由 support.mjs 管。这里不碰文件和网络，主进程、命令行、页面都能直接用。

export const DEFAULT_BOOK_NAME = "我的词条";

/** 一个词最多几个字（按码点算）。再长就不是一个词了，各家的热词也收不下（百炼一个中文热词最多 15 字） */
export const MAX_TERM_LENGTH = 50;

/** 每本专有词典的容量。送给模型的词条另按模型上限挑选。 */
export const MAX_TERMS = 5000;

/** 导入的文件最大多少：同原版（一列的 CSV，5 MB）。词典页和命令行共用 */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

/** 字数：按码点算，表情符号、生僻字算一个 */
export const termLength = (term) => [...term].length;

/**
 * 规整：去掉控制字符和看不见的格式字符（零宽空格、软连字符、方向控制，从网页、聊天软件复制来的字常带），
 * 连着的空白（含换行、制表）并成一个空格，去掉首尾空白
 */
export function normalizeTerm(raw) {
  return String(raw ?? "")
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, (run) => (/\s/u.test(run) ? " " : ""))
    .trim();
}

/**
 * 规整之后的词有什么问题：没问题是 null，否则是问题的名字（文案在 vocabulary.problems.<名字>）
 * @param {string} term 规整过的
 * @returns {"empty" | "tooLong" | null}
 */
export function termProblem(term) {
  if (term === "") return "empty";
  if (termLength(term) > MAX_TERM_LENGTH) return "tooLong";
  return null;
}

/** 认重复用的写法：大小写、全角半角不论（GitHub 和 github 是同一个词，留先加的那个写法） */
export const termKey = (term) => term.normalize("NFKC").toLowerCase();

// 每行一个词条。引号内允许分隔符和成对的双引号，不允许跨行。
function csvRow(line) {
  const cells = [];
  const field = /[ ]*(?:"((?:[^"]|"")*)"[ ]*|([^,;\t]*))([,;\t]|$)/y;
  for (;;) {
    const match = field.exec(line);
    if (!match || match[2]?.startsWith('"')) return null;
    cells.push(match[2] ?? match[1].replaceAll('""', '"'));
    if (!match[3]) break;
  }
  const [standard, ...variants] = cells;
  return { standard, misheard: variants.filter((value) => value.trim()) };
}

function checkedEntry(row) {
  if (typeof row?.standard !== "string" || !Array.isArray(row.misheard)) return null;
  const standard = normalizeTerm(row.standard);
  if (termProblem(standard)) return null;
  const variants = new Map();
  for (const raw of row.misheard) {
    if (typeof raw !== "string") return null;
    const term = normalizeTerm(raw);
    if (termProblem(term)) return null;
    variants.set(termKey(term), term);
  }
  return { standard, misheard: [...variants.values()] };
}

export function dictionaryFile(entries) {
  return {
    format: "speakmore-dictionary",
    version: 1,
    entries: entries.map(({ standard, misheard }) => ({ standard, misheard })),
  };
}

// CSV 按行号、JSON 按 entries 中的序号报告无效项，均从 1 开始。
export function parseTermList(text, filename = "") {
  const json = /\.json$/i.test(filename) || /^\s*[{[]/.test(text);
  let rows;
  if (json) {
    let data;
    try {
      data = JSON.parse(text.trim());
    } catch {
      return null;
    }
    const { format, version } = dictionaryFile([]);
    if (data?.format !== format || data.version !== version || !Array.isArray(data.entries)) return null;
    rows = data.entries;
  } else rows = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  const entries = [];
  const seen = new Set();
  const invalidRows = [];
  let duplicates = 0;
  let first = true;
  for (const [index, value] of rows.entries()) {
    let row = value;
    if (!json) {
      if (!value.trim()) continue;
      row = csvRow(value);
      const header =
        first &&
        /^(标准写法|標準寫法|Standard|Standard spelling)$/i.test(row?.standard.trim()) &&
        /^(常被[听聽]成|Misheard)/i.test(row.misheard[0]?.trim());
      first = false;
      if (header) continue;
    }
    const entry = checkedEntry(row);
    if (!entry) {
      invalidRows.push(index + 1);
      continue;
    }
    const key = termKey(entry.standard);
    if (seen.has(key)) duplicates++;
    else {
      seen.add(key);
      entries.push(entry);
    }
  }
  return {
    json,
    entries,
    terms: entries.map(({ standard }) => standard),
    duplicates,
    invalidRows,
    invalid: invalidRows.length,
  };
}

/**
 * 导入的文件按编码解成文字。认 UTF-8（带不带 BOM）、带 BOM 的 UTF-16（Excel 的"Unicode 文本"、
 * PowerShell 5 的重定向），都不是的按 GB18030 解（中文 Windows 上 Excel 存 CSV 默认是 GBK）。
 * 里面有 0 字节、又不是 UTF-16 的，不是文本文件，回 null
 * @param {Uint8Array} bytes
 * @returns {string | null}
 */
export function decodeImport(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    // 不是合法的 UTF-8：不是坏了，是另一种编码
    return new TextDecoder("gb18030").decode(bytes);
  }
}
