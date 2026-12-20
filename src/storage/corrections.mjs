import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

export function openCorrections(file) {
  function read() {
    if (!existsSync(file)) return { ignored: [], pending: [] };
    try {
      const data = JSON.parse(readFileSync(file, "utf8"));
      if (!Array.isArray(data.ignored) || !Array.isArray(data.pending)) throw new Error();
      return data;
    } catch {
      throw new Error("无法读取纠错，请检查 corrections.json");
    }
  }
  function write(data) {
    writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
    return data;
  }
  return { read, write };
}
