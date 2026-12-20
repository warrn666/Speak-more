import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { presets, styleDraft } from "../server/tasks/dictate/styles.mjs";

function customStyle({ id, name, ...draft }) {
  if (typeof name !== "string" || !name.trim()) throw new Error("请填写风格名称");
  return { id, name: name.trim(), preset: false, ...styleDraft(draft) };
}

export function openStyles(file, usage) {
  function read() {
    if (!existsSync(file)) return { items: [...presets] };
    try {
      const { current, custom } = JSON.parse(readFileSync(file, "utf8"));
      const items = [...presets, ...custom.map(customStyle)];
      if (current !== undefined && !items.some((item) => item.id === current)) throw new Error();
      return { current, items };
    } catch {
      throw new Error("无法读取润色风格，请检查 styles.json");
    }
  }
  function write(items) {
    const custom = items.filter((item) => !item.preset);
    writeFileSync(`${file}.tmp`, JSON.stringify({ custom }, null, 2), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  }
  function migrate(createDefault) {
    const { current, items } = read();
    const data = createDefault(current ?? "chat");
    if (current !== undefined) write(items);
    return data;
  }
  function change(input) {
    const { id, action } = input;
    const { items } = read();
    const found = items.find((item) => item.id === id);
    if (!found && (action !== "save" || id !== undefined)) throw new Error("找不到该润色风格");
    if (found?.preset) throw new Error("预设只读，请以此为底新建");
    else if (action === "delete") {
      const users = usage(id);
      if (users.length) throw new Error(`${users.join("、")}正在使用这个风格，请先在场景中更换润色风格`);
      items.splice(items.indexOf(found), 1);
    } else if (action === "save") {
      const item = customStyle({ ...found, ...input, id: id ?? crypto.randomUUID() });
      if (items.some((other) => other.id !== id && other.name === item.name))
        throw new Error("与已有润色风格重名，请换个名称");
      if (found) items[items.indexOf(found)] = item;
      else items.push(item);
    } else throw new Error("无效的润色风格操作");
    write(items);
    return { items };
  }
  return { list: () => ({ items: read().items }), change, migrate };
}
