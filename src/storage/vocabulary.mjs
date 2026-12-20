import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { LocalizedError, msg } from "../i18n/index.mjs";
import { hostPlatform, isWindows } from "../platform.mjs";
import { fitTerms } from "../vocabulary/support.mjs";
import {
  DEFAULT_BOOK_NAME,
  decodeImport,
  dictionaryFile,
  MAX_IMPORT_BYTES,
  MAX_TERM_LENGTH,
  MAX_TERMS,
  normalizeTerm,
  parseTermList,
  termKey,
  termProblem,
} from "../vocabulary/terms.mjs";
import { restrictToOwner } from "./owner-only.mjs";

// 新词条排在每本词典最前面。每次操作重新读，命令行和设置页共用一份数据。
const newBook = (name = DEFAULT_BOOK_NAME) => ({ id: crypto.randomUUID(), name, entries: [] });
const standardOf = (entry) => entry.standard;

/** Windows 上目标文件正被别的程序开着（杀毒软件扫描、搜索索引）时换不上，报的是这几种，过一会儿就好 */
const BUSY = new Set(["EPERM", "EACCES", "EBUSY"]);
/** 被拒后隔多久再试（毫秒），合计约半秒：写词典是在主进程里同步做的，等太久界面会卡 */
const RETRY_WAITS = [10, 20, 40, 80, 160, 250];

/**
 * 把写好的临时文件换成正式的。Windows 上目标正被别的程序开着时会被拒（别的程序允许删除共享也一样），
 * 隔一会儿再试（graceful-fs 也是这么做的）；别的系统、别的错误照原样抛
 */
export function replaceFile(from, to, { rename = renameSync, platform = hostPlatform, waits = RETRY_WAITS } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      rename(from, to);
      return;
    } catch (error) {
      if (!isWindows(platform) || attempt >= waits.length || !BUSY.has(error?.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waits[attempt]);
    }
  }
}

/** 读写文件出错时给人看的原因：常见的几种照这种语言说，别的给错误代码 */
const fileReason = (error) =>
  ["ENOENT", "EACCES", "EPERM", "EISDIR"].includes(error?.code)
    ? msg(`vocabulary.fileErrors.${error.code}`)
    : (error?.code ?? String(error?.message ?? error));

function invalidDictionaries(file) {
  return new Error(`专有词典文件 ${file} 的格式不对，请检查词典名称和词条`);
}

function readJson(file, legacy = false) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    throw new LocalizedError(msg("vocabulary.unreadable", { file, reason: fileReason(error) }), { cause: error });
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    // JSON 解析错误可能带有词典内容，不写进日志。
    if (!legacy) throw invalidDictionaries(file);
    throw new LocalizedError(msg("vocabulary.malformed", { file }));
  }
}

function migrate(stored, file) {
  const terms = Array.isArray(stored) ? stored : stored?.terms;
  if (!Array.isArray(terms) || terms.some((term) => typeof term !== "string")) {
    throw new LocalizedError(msg("vocabulary.malformed", { file }));
  }
  const book = newBook();
  const seen = new Set();
  for (const raw of terms) {
    const standard = normalizeTerm(raw);
    if (!standard || seen.has(termKey(standard))) continue;
    seen.add(termKey(standard));
    book.entries.push({ standard, misheard: [] });
  }
  return [book];
}

function dictionariesForDictation(items, ids) {
  // 独立开发服务器没有场景，仍使用全部词典。
  if (ids === undefined) return items;
  const byId = new Map(items.map((book) => [book.id, book]));
  return ids.map((id) => {
    const book = byId.get(id);
    if (!book) throw new Error("找不到场景中的专有词典");
    return book;
  });
}

const DAY = 86400000;
const recentHits = (entry, now) => (entry.recentHits ?? []).filter((at) => at >= now - 30 * DAY && at <= now);

// 整词边界只检查标准写法的两端，保留词条内部的空格和标点。
function hitIn(text) {
  const lower = text.toLowerCase();
  return (standard) => {
    if (!/\p{Script=Latin}/u.test(standard)) return text.includes(standard);
    const word = standard.toLowerCase();
    for (let i = lower.indexOf(word); i !== -1; i = lower.indexOf(word, i + 1)) {
      if (/[\p{Script=Latin}\p{N}]$/u.test(lower.slice(0, i))) continue;
      if (!/^[\p{Script=Latin}\p{N}]/u.test(lower.slice(i + word.length))) return true;
    }
    return false;
  };
}

function priority(entry, now) {
  return {
    fresh: Number(entry.addedAt > now - 7 * DAY && entry.addedAt <= now),
    count: recentHits(entry, now).length,
    last: entry.lastHitAt ?? 0,
  };
}

function comparePriority(a, b) {
  return b.fresh - a.fresh || b.count - a.count || b.last - a.last;
}

// 同一标准写法保留先遇到的拼写，合并各词典的听错写法，不改变原词条。
function mergedEntries(books, now) {
  const entries = new Map();
  for (const book of books) {
    for (const entry of book.entries) {
      const { standard, misheard } = entry;
      const key = termKey(standard);
      if (!entries.has(key)) entries.set(key, { standard, variants: new Map() });
      const merged = entries.get(key);
      // 跨词典重复的词取较高顺位，避免同一次听写重复加权。
      if (now !== undefined) {
        const rank = priority(entry, now);
        if (!merged.rank || comparePriority(rank, merged.rank) < 0) merged.rank = rank;
      }
      const { variants } = merged;
      for (const term of misheard) variants.set(termKey(term), term);
    }
  }
  const ordered = [...entries.values()];
  if (now !== undefined) ordered.sort((a, b) => comparePriority(a.rank, b.rank));
  return ordered.map(({ standard, variants }) => ({ standard, misheard: [...variants.values()] }));
}

function validateDictionaries(items, file) {
  if (!Array.isArray(items)) throw invalidDictionaries(file);
  const ids = new Set();
  const names = new Set();
  function unique(value, seen) {
    if (typeof value !== "string" || !value || normalizeTerm(value) !== value || seen.has(termKey(value)))
      throw invalidDictionaries(file);
    seen.add(termKey(value));
  }
  for (const book of items) {
    unique(book?.id, ids);
    unique(book.name, names);
    if (!Array.isArray(book.entries)) throw invalidDictionaries(file);
    const standards = new Set();
    for (const entry of book.entries) {
      unique(entry?.standard, standards);
      if (!Array.isArray(entry.misheard)) throw invalidDictionaries(file);
      const variants = new Set();
      for (const variant of entry.misheard) unique(variant, variants);
    }
  }
}

// 逐次命中时间只用于本机排序。
function listed(items) {
  return {
    items: items.map(({ backup, ...book }) => ({
      ...book,
      canRestore: Boolean(backup),
      entries: book.entries.map(({ recentHits, addedAt, ...entry }) => entry),
    })),
  };
}

// 主进程已通过 ensureStorage 保护配置目录。离线 dict 首次写入和目录重建仍需设置 ACL。
export function openVocabulary(file, legacyFile, { platform = hostPlatform, run, aclReady = false } = {}) {
  function read() {
    if (!existsSync(file)) {
      if (!legacyFile || !existsSync(legacyFile)) return [];
      const items = migrate(readJson(legacyFile, true), legacyFile);
      write(items);
      return items;
    }
    const { items } = readJson(file) ?? {};
    validateDictionaries(items, file);
    return items;
  }

  function write(items) {
    const temporary = `${file}.${process.pid}.tmp`;
    try {
      const dir = dirname(file);
      const created = mkdirSync(dir, { recursive: true, mode: 0o700 });
      if (isWindows(platform) && (created || !aclReady)) {
        aclReady = false;
        restrictToOwner(dir, { platform, run });
        aclReady = true;
      }
      writeFileSync(temporary, `${JSON.stringify({ items }, null, 2)}\n`, { mode: 0o600 });
      replaceFile(temporary, file, { platform });
    } catch (error) {
      rmSync(temporary, { force: true });
      throw new LocalizedError(msg("vocabulary.unwritable", { file, reason: fileReason(error) }), { cause: error });
    }
  }

  // 沿用命令行的单本操作，默认写入第一本，没有词典时才创建。
  function firstBook() {
    const items = read();
    if (!items.length) items.push(newBook());
    return { items, book: items[0] };
  }

  /** 规整并检查一个要加进来的词：有问题照实说 */
  function checked(raw) {
    const term = normalizeTerm(raw);
    const problem = termProblem(term);
    if (problem) throw new LocalizedError(msg(`vocabulary.problems.${problem}`, { max: MAX_TERM_LENGTH }));
    return term;
  }

  function findEntry(book, previous) {
    const found =
      typeof previous === "string" && book.entries.find((entry) => termKey(entry.standard) === termKey(previous));
    if (!found) throw new LocalizedError(msg("vocabulary.notFound", { term: previous }));
    return found;
  }

  function saveEntry(book, { previous, standard, misheard }) {
    const existing = previous === undefined ? null : findEntry(book, previous);
    if (typeof standard !== "string") throw new Error("请填写标准写法");
    standard = checked(standard);
    const clash = book.entries.find((entry) => entry !== existing && termKey(entry.standard) === termKey(standard));
    if (clash) throw new LocalizedError(msg("vocabulary.duplicate", { term: clash.standard }));
    if (misheard === undefined) misheard = existing?.misheard ?? [];
    if (!Array.isArray(misheard)) throw new Error("听错写法格式不对");
    const variants = new Map();
    for (const raw of misheard) {
      if (typeof raw !== "string" || !normalizeTerm(raw)) throw new Error("请填写听错写法，或删掉空行");
      const term = checked(raw);
      variants.set(termKey(term), term);
    }
    const entry = { standard, misheard: [...variants.values()], addedAt: existing ? existing.addedAt : Date.now() };
    if (existing) {
      if (existing.standard === standard) existing.misheard = entry.misheard;
      else book.entries[book.entries.indexOf(existing)] = entry;
    } else {
      if (roomOf(book.entries) === 0) throw new LocalizedError(msg("vocabulary.full", { max: MAX_TERMS }));
      book.entries.unshift(entry);
    }
    return standard;
  }

  /** 还能加几个。手改文件可能超过上限：那就是 0，不是负数 */
  const roomOf = (terms) => Math.max(0, MAX_TERMS - terms.length);

  function target(items, id) {
    const book = items.find((item) => item.id === id);
    if (!book) throw new LocalizedError(msg("vocabulary.missingBook"));
    return book;
  }

  function previewImport({ text, filename, id, name }, items = read()) {
    if (id === undefined) {
      name = typeof name === "string" && normalizeTerm(name);
      if (!name || items.some((item) => termKey(item.name) === termKey(name))) {
        throw new LocalizedError(msg("vocabulary.invalidName"));
      }
    }
    const book = id === undefined ? newBook(name) : target(items, id);
    const parsed = parseTermList(text, filename);
    if (!parsed) throw new LocalizedError(msg("vocabulary.invalidJson"));
    const { entries, duplicates, invalidRows, json } = parsed;
    if (entries.length > MAX_TERMS) throw new LocalizedError(msg("vocabulary.tooMany", { max: MAX_TERMS }));
    const previous = new Map(book.entries.map((entry) => [termKey(entry.standard), entry]));
    let added = 0;
    let changed = 0;
    for (const entry of entries) {
      const old = previous.get(termKey(entry.standard));
      if (!old) added++;
      else if (
        old.standard !== entry.standard ||
        !new Set(old.misheard).isSubsetOf(new Set(entry.misheard)) ||
        old.misheard.length !== entry.misheard.length
      )
        changed++;
    }
    const deleted = previous.size - (entries.length - added);
    // 确认绑定文件、目标和预览时的词条，期间新增的命中不影响确认。
    const revision = createHash("sha256")
      .update(JSON.stringify([id, book.name, dictionaryFile(book.entries), text, json]))
      .digest("hex");
    const canImport = entries.length > 0 || (json && invalidRows.length === 0);
    return {
      entries,
      canImport,
      name: book.name,
      added,
      deleted,
      changed,
      duplicates,
      invalid: invalidRows,
      json,
      revision,
    };
  }

  return {
    /** 词典里的词，按先后。文件坏了抛 LocalizedError，不当成空词典 */
    list: () => listed(read()),
    forSettings(ids, support) {
      const items = read();
      const now = Date.now();
      const sent = (books) => new Set(fitTerms(mergedEntries(books, now).map(standardOf), support));
      const current = sent(dictionariesForDictation(items, ids));
      // 未挂在当前场景的词典按单独使用时预览。
      for (const book of items) {
        const picked = ids.includes(book.id) ? current : sent([book]);
        for (const entry of book.entries) {
          entry.alwaysSent = picked.has(entry.standard);
          entry.hitCount ??= 0;
          entry.lastHitAt ??= null;
        }
      }
      return { ...listed(items), activeBooks: ids };
    },
    createDefault() {
      const items = read();
      const names = new Set(items.map((book) => termKey(book.name)));
      let name = DEFAULT_BOOK_NAME;
      for (let n = 2; names.has(termKey(name)); n++) name = `${DEFAULT_BOOK_NAME} ${n}`;
      const book = newBook(name);
      items.push(book);
      write(items);
      return book.id;
    },
    change(input) {
      const { action, id } = input;
      const items = read();
      const book = items.find((item) => item.id === id);
      if (!book && (action !== "save" || id !== undefined)) throw new Error("找不到该专有词典");
      if (action === "save") {
        const name = typeof input.name === "string" && normalizeTerm(input.name);
        if (!name) throw new Error("请填写词典名称");
        if (items.some((item) => item !== book && termKey(item.name) === termKey(name)))
          throw new Error("与已有专有词典重名，请换个名称");
        if (book) book.name = name;
        else items.push(newBook(name));
      } else if (action === "delete") {
        items.splice(items.indexOf(book), 1);
      } else if (action === "saveEntry") {
        saveEntry(book, input);
      } else if (action === "deleteEntry") {
        const entry = findEntry(book, input.previous);
        book.entries.splice(book.entries.indexOf(entry), 1);
      } else throw new Error("无效的专有词典操作");
      write(items);
      return listed(items);
    },
    addCorrection(id, { standard, misheard }) {
      const items = read();
      const book = items.find((item) => item.id === id);
      if (!book) throw new Error("找不到该专有词典");
      const existing = book.entries.find((entry) => termKey(entry.standard) === termKey(standard));
      if (existing?.misheard.some((term) => termKey(term) === termKey(misheard))) return;
      saveEntry(book, {
        previous: existing?.standard,
        standard: existing?.standard ?? standard,
        misheard: [...(existing?.misheard ?? []), misheard],
      });
      write(items);
    },
    recordHits(ids, text, now = Date.now()) {
      if (!text) return;
      const matches = hitIn(text);
      const items = read();
      let changed = false;
      for (const book of items) {
        if (!ids.includes(book.id)) continue;
        for (const entry of book.entries) {
          if (!matches(entry.standard)) continue;
          entry.hitCount = (entry.hitCount ?? 0) + 1;
          entry.lastHitAt = now;
          entry.recentHits = [...recentHits(entry, now), now];
          changed = true;
        }
      }
      if (changed) write(items);
    },
    forDictation: (ids, now = Date.now()) => mergedEntries(dictionariesForDictation(read(), ids), now),
    terms: () => mergedEntries(read()).map(standardOf),

    /** 加一个词，放在最前面。@returns 规整后的写法 */
    add(raw) {
      const { items, book } = firstBook();
      const term = saveEntry(book, { standard: raw });
      write(items);
      return term;
    },

    update(previous, raw) {
      const { items, book } = firstBook();
      const term = saveEntry(book, { previous, standard: raw });
      write(items);
      return term;
    },

    /**
     * 删掉这几个词（大小写不论）
     * @returns {{ removed: number, missing: string[] }} 删了几个；哪些本来就不在词典里（原样）
     */
    remove(list) {
      const { items, book } = firstBook();
      const terms = book.entries.map(standardOf);
      const present = new Set(terms.map(termKey));
      const missing = list.filter((term) => !present.has(termKey(normalizeTerm(term))));
      const gone = new Set(list.map((term) => termKey(normalizeTerm(term))));
      const kept = book.entries.filter(({ standard }) => !gone.has(termKey(standard)));
      book.entries = kept;
      if (kept.length !== terms.length) write(items);
      return { removed: terms.length - kept.length, missing };
    },

    exportBook(id) {
      return dictionaryFile(target(read(), id).entries);
    },

    previewImport,
    importBook(input, revision) {
      const items = read();
      const preview = previewImport(input, items);
      if (!preview.canImport) throw new LocalizedError(msg("vocabulary.noEntries"));
      if (revision !== preview.revision) throw new LocalizedError(msg("vocabulary.previewAgain"));
      const book = input.id === undefined ? newBook(preview.name) : target(items, input.id);
      // 旧词条与新词条用同一次原子替换落盘，备份沿用词典文件的权限。
      if (input.id === undefined) items.push(book);
      else book.backup = book.entries;
      const existing = new Map(book.entries.map((entry) => [termKey(entry.standard), entry]));
      const now = Date.now();
      book.entries = preview.entries.map((entry) => ({
        ...(existing.get(termKey(entry.standard)) ?? { addedAt: now }),
        ...entry,
      }));
      write(items);
      return book.id;
    },
    restoreBook(id) {
      const items = read();
      const book = target(items, id);
      if (!book.backup) throw new LocalizedError(msg("vocabulary.noBackup"));
      book.entries = book.backup;
      delete book.backup;
      validateDictionaries(items, file);
      write(items);
    },
  };
}

/**
 * 读要导入的文件：最多读 MAX_IMPORT_BYTES，多了就停（管道、命名管道没有大小，不能只看 stat），按编码解成文字。
 * 读不出、太大、不是文本都抛 LocalizedError，说清是哪个文件
 * @param {string} path
 * @returns {Promise<string>}
 */
export async function readImportFile(path) {
  const chunks = [];
  let total = 0;
  try {
    for await (const chunk of createReadStream(path, { highWaterMark: 64 * 1024 })) {
      total += chunk.length;
      if (total > MAX_IMPORT_BYTES) {
        throw new LocalizedError(msg("vocabulary.fileTooLarge", { max: MAX_IMPORT_BYTES / 1024 / 1024 }));
      }
      chunks.push(chunk);
    }
  } catch (error) {
    if (error instanceof LocalizedError) throw error;
    throw new LocalizedError(msg("vocabulary.importUnreadable", { file: path, reason: fileReason(error) }), {
      cause: error,
    });
  }
  return decodeImportFile(Buffer.concat(chunks), path);
}

export function decodeImportFile(bytes, path) {
  if (bytes.length > MAX_IMPORT_BYTES) {
    throw new LocalizedError(msg("vocabulary.fileTooLarge", { max: MAX_IMPORT_BYTES / 1024 / 1024 }));
  }
  const text = decodeImport(bytes);
  if (text === null) throw new LocalizedError(msg("vocabulary.notText", { file: path }));
  return text;
}
