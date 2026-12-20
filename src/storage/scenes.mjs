import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

export function openScenes(file, styles, vocabulary, onChange) {
  function write(data) {
    writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
    return data;
  }
  function list() {
    if (existsSync(file)) {
      let data;
      try {
        data = JSON.parse(readFileSync(file, "utf8"));
        if (
          !Array.isArray(data.items) ||
          !data.items.length ||
          data.items.some(
            (item) => typeof item.id !== "string" || typeof item.name !== "string" || !Array.isArray(item.dictionaries),
          )
        )
          throw new Error();
      } catch {
        throw new Error("无法读取场景，请检查 scenes.json");
      }
      if (!data.items.some((item) => item.id === data.current)) {
        data.current = data.items[0].id;
        write(data);
      }
      return data;
    }
    const { items } = vocabulary.list();

    const dictionaries = items.map((book) => book.id);
    return styles.migrate((style) => {
      const scene = withCollection({ id: crypto.randomUUID(), name: "默认场景", style, dictionaries });
      return write({ current: scene.id, items: [scene] });
    });
  }
  function active() {
    const { current, items } = list();
    return items.find((item) => item.id === current);
  }
  function withCollection(scene) {
    if (!scene.dictionaries.length) scene.dictionaries.push(vocabulary.createDefault());
    if (!scene.dictionaries.includes(scene.collection)) scene.collection = scene.dictionaries[0];
    return scene;
  }
  function update(data, announce = false) {
    write(data);
    onChange(data, announce);
    return data;
  }
  function cycle() {
    const data = list();
    const index = data.items.findIndex((scene) => scene.id === data.current);
    data.current = data.items[(index + 1) % data.items.length].id;
    update(data, true);
  }
  function change(input) {
    const data = list();
    const { items } = data;
    const { id, action } = input;
    const found = items.find((item) => item.id === id);
    if (!found && (action !== "save" || id !== undefined)) throw new Error("找不到该场景");
    if (action === "select") {
      data.current = id;
      return update(data);
    }
    if (action === "delete") {
      if (items.length === 1) throw new Error("最后一个场景不能删除");
      items.splice(items.indexOf(found), 1);
      if (data.current === id) data.current = items[0].id;
      return update(data);
    }
    if (action !== "save") throw new Error("无效的场景操作");
    const { name, style = "chat", dictionaries = [], collection } = { ...found, ...input };
    if (typeof name !== "string" || !name.trim()) throw new Error("请填写场景名称");
    if (items.some((item) => item !== found && item.name === name.trim()))
      throw new Error("与已有场景重名，请换个名称");
    if (!styles.list().items.some((item) => item.id === style)) throw new Error("找不到该润色风格");
    const books = new Set(vocabulary.list().items.map((book) => book.id));
    if (
      !Array.isArray(dictionaries) ||
      new Set(dictionaries).size !== dictionaries.length ||
      dictionaries.some((key) => !books.has(key))
    )
      throw new Error("请检查所选专有词典");
    if (input.collection !== undefined && !dictionaries.includes(collection))
      throw new Error("请从已挂的专有词典中选择收录词典");
    const scene = withCollection({ id: id ?? crypto.randomUUID(), name: name.trim(), style, dictionaries, collection });
    if (found) items[items.indexOf(found)] = scene;
    else items.push(scene);
    return update(data);
  }
  function reconcile(books) {
    const data = list();
    const available = new Set((books ?? vocabulary.list().items).map((book) => book.id));
    let changed = false;
    for (const scene of data.items) {
      if (scene.dictionaries.every((id) => available.has(id)) && scene.dictionaries.includes(scene.collection))
        continue;
      scene.dictionaries = scene.dictionaries.filter((id) => available.has(id));
      withCollection(scene);
      changed = true;
    }
    if (changed) update(data);
  }
  return { list, active, change, cycle, reconcile };
}
