import { writeFileSync } from "node:fs";
import { LocalizedError, msg } from "../../i18n/index.mjs";
import { openVocabulary, readImportFile } from "../../storage/vocabulary.mjs";
import { DEFAULT_BOOK_NAME } from "../../vocabulary/terms.mjs";
import { parse, say, UsageError } from "../common.mjs";

// speakmore dict：看、加、删、导入、导出、恢复词典。词典只是本机的一个文件（storage/vocabulary.mjs），这里直接读写，
// 不经过后台应用：后台每次听写时重读一次，改完下一句话就用上。

const usage = () => new UsageError(msg("cli.dict.usage"));

export async function dict(args, io) {
  const { values, positionals } = parse(args, {
    json: { type: "boolean" },
    yes: { type: "boolean" },
    book: { type: "string" },
    new: { type: "string" },
  });
  const [action, ...rest] = positionals;
  // --json 只给"看"用：加、删、导入的结果是给人看的话
  if (values.json && action !== undefined) throw usage();
  if (values.yes && action !== "import" && action !== "restore") throw usage();
  if (values.new !== undefined && action !== "import") throw usage();
  if (values.book !== undefined && (values.new !== undefined || !["import", "export", "restore"].includes(action)))
    throw usage();
  const vocabulary = openVocabulary(io.paths.dictionariesFile, io.paths.vocabularyFile);

  if (action === undefined) {
    const { items } = vocabulary.list();
    const terms = items.flatMap((book) => book.entries.map((entry) => entry.standard));
    if (values.json) io.out(JSON.stringify(terms));
    else if (items.length === 0) say(io, msg("cli.dict.empty"));
    else {
      say(io, msg("cli.dict.header", { count: terms.length, file: io.paths.dictionariesFile }));
      for (const book of items) {
        io.out(book.name);
        for (const { standard } of book.entries) io.out(`  ${standard}`);
      }
    }
    return 0;
  }

  if (action === "add") {
    if (rest.length === 0) throw usage();
    // 一个一个加：重复、太长的说清楚，其余照加
    let failed = 0;
    for (const raw of rest) {
      try {
        say(io, msg("cli.dict.added", { term: vocabulary.add(raw) }));
      } catch (error) {
        if (!(error instanceof LocalizedError)) throw error;
        failed += 1;
        io.err(io.t("cli.dict.notAdded", { term: raw.trim(), reason: io.t.text(error.problem) }));
      }
    }
    return failed > 0 ? 1 : 0;
  }

  if (action === "remove") {
    if (rest.length === 0) throw usage();
    // 同 add：有一个不在词典里就照实说、以 1 退出，在的照删
    const { removed, missing } = vocabulary.remove(rest);
    if (removed > 0) say(io, msg("cli.dict.removed", { count: removed }));
    if (missing.length > 0) io.err(io.t("vocabulary.notFound", { term: io.t.list(missing) }));
    return missing.length > 0 ? 1 : 0;
  }

  if (action === "import" || action === "export" || action === "restore") {
    if (action === "restore" && rest.length) throw usage();
    if (rest.length > 1 || (action === "import" && !rest[0])) throw usage();
    const { items } = vocabulary.list();
    const selected = values.book === undefined ? items[0] : items.find((book) => book.name === values.book);
    if (!selected && values.book !== undefined) throw new LocalizedError(msg("vocabulary.missingBook"));
    if (action === "restore") {
      if (!selected?.canRestore) throw new LocalizedError(msg("vocabulary.noBackup"));
      const { id, name } = selected;
      if (!values.yes) {
        if (!io.interactive) throw new UsageError(msg("cli.dict.restoreNeedsConfirm"));
        if (!(await io.confirm(io.t("cli.dict.confirmRestore", { name })))) {
          say(io, msg("cli.dict.restoreCancelled"));
          return 1;
        }
      }
      vocabulary.restoreBook(id);
      say(io, msg("cli.dict.restored", { name }));
      return 0;
    }
    const [filename] = rest;
    if (action === "export") {
      const data = JSON.stringify(vocabulary.exportBook(selected?.id), null, 2);
      if (!filename) io.out(data);
      else {
        try {
          writeFileSync(filename, `${data}\n`, { flag: "wx", mode: 0o600 });
        } catch (error) {
          throw new LocalizedError(msg("vocabulary.unwritable", { file: filename, reason: error.code }), {
            cause: error,
          });
        }
        say(io, msg("cli.dict.exported", { file: filename }));
      }
      return 0;
    }
    const target =
      values.new !== undefined || !selected ? { name: values.new ?? DEFAULT_BOOK_NAME } : { id: selected.id };
    const input = { ...target, filename, text: await readImportFile(filename) };
    const preview = vocabulary.previewImport(input);
    say(io, msg(target.id ? "cli.dict.overwrite" : "cli.dict.create", { name: preview.name }));
    const { added, deleted, changed, duplicates, invalid } = preview;
    say(io, msg("cli.dict.preview", { added, deleted, changed, duplicates, invalid: invalid.length }));
    if (invalid.length)
      say(io, msg(preview.json ? "cli.dict.indices" : "cli.dict.lines", { numbers: invalid.join(", ") }));
    if (!preview.canImport) throw new LocalizedError(msg("vocabulary.noEntries"));
    if (!values.yes) {
      if (!io.interactive) throw new UsageError(msg("cli.dict.needsConfirm"));
      if (!(await io.confirm(io.t("cli.dict.confirm")))) {
        say(io, msg("cli.dict.cancelled"));
        return 1;
      }
    }
    vocabulary.importBook(input, preview.revision);
    say(io, msg("cli.dict.imported", { name: preview.name }));
    return 0;
  }

  throw usage();
}
