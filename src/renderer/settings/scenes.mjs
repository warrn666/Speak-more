// 复用风格列表的图标、按钮和页面会话。
const sceneEditor = $("scene-editor");
let sceneData;
let sceneDraft;
const sceneOption = (item) => new Option(item.name, item.id);
const bookName = (id) => sceneData.dictionaries.find((book) => book.id === id)?.name ?? "词典已删除";

function sceneRow(scene) {
  const { id, name, dictionaries } = scene;
  const current = id === sceneData.current;
  const style = sceneData.styles.find((item) => item.id === scene.style);
  const row = element("div", "", "style-row");
  const info = element("div", "", "style-info");
  const title = element("strong", name);
  if (current) title.append(element("span", "当前场景", "scene-badge"));
  info.append(title, element("small", `${style?.name ?? "风格已删除"} · ${dictionaries.map(bookName).join("、")}`));
  const actions = element("div", "", "style-actions");
  if (!current) actions.append(styleAction("启用", () => updateScene("select", { id })));
  actions.append(styleAction("编辑", () => editScene(scene), "plain"));
  const remove = styleAction(
    "删除",
    () => {
      if (window.confirm(`删除场景「${name}」？润色风格和专有词典会保留。`)) updateScene("delete", { id });
    },
    "plain problem",
  );
  remove.disabled = sceneData.items.length === 1;
  if (remove.disabled) remove.title = "最后一个场景不能删除";
  actions.append(remove);
  row.append(styleIcon(style ?? {}), info, actions);
  return row;
}

async function updateScene(action, params = {}) {
  const error = action === "save" ? "scene-edit-error" : "scene-error";
  await perform(error, async () => {
    sceneData = await request({ scene: { action, ...params } });
    $("scene-rows").replaceChildren(...sceneData.items.map(sceneRow));
    $("new-scene").disabled = false;
    sceneEditor.hidden = true;
    $("scene-list").hidden = false;
    if (action === "save") window.scrollTo(0, 0);
    if (action !== "list") toast({ select: "场景已启用", save: "场景已保存", delete: "场景已删除" }[action]);
  });
  if ($(error).textContent) $(error).scrollIntoView({ block: "nearest" });
}

function attachedRow(id, index) {
  const { dictionaries } = sceneDraft;
  const row = element("div", "", "scene-book");
  const name = bookName(id);
  const label = element("label", "", "scene-collection");
  const radio = element("input", "");
  radio.type = "radio";
  radio.name = "collection";
  radio.checked = id === sceneDraft.collection;
  radio.setAttribute("aria-label", `指定「${name}」为收录词典`);
  radio.onchange = () => {
    sceneDraft.collection = id;
  };
  label.append(radio, "收录词典");
  const actions = element("div", "", "style-actions");
  for (const [text, offset] of [
    ["上移", -1],
    ["下移", 1],
  ]) {
    const target = index + offset;
    const move = styleAction(
      text,
      () => {
        dictionaries.splice(index, 1);
        dictionaries.splice(target, 0, id);
        showSceneBooks();
        $("scene-books").children[target].querySelector("input").focus();
      },
      "plain",
    );
    move.disabled = target < 0 || target >= dictionaries.length;
    actions.append(move);
  }
  actions.append(
    styleAction(
      "摘下",
      () => {
        dictionaries.splice(index, 1);
        if (sceneDraft.collection === id) sceneDraft.collection = dictionaries[0];
        showSceneBooks();
      },
      "plain",
    ),
  );
  row.append(element("strong", name), label, actions);
  return row;
}

function showSceneBooks() {
  const { dictionaries } = sceneDraft;
  const list = $("scene-books");
  list.replaceChildren(...dictionaries.map(attachedRow));
  if (!dictionaries.length) list.append(element("p", vocabularyLabels.defaultBookHint));
  const available = sceneData.dictionaries.filter((book) => !dictionaries.includes(book.id));
  $("attach-book").hidden = !available.length;
  $("available-books").replaceChildren(...available.map(sceneOption));
}

function editScene(scene) {
  sceneDraft = { ...scene, dictionaries: [...(scene?.dictionaries ?? [])] };
  $("scene-title").textContent = scene ? "编辑场景" : "新建场景";
  $("scene-name").value = scene?.name ?? "";
  $("scene-style").replaceChildren(...sceneData.styles.map(sceneOption));
  $("scene-style").value = scene?.style ?? "chat";
  showSceneBooks();
  $("scene-edit-error").textContent = "";
  $("scene-list").hidden = true;
  sceneEditor.hidden = false;
  window.scrollTo(0, 0);
  if (!scene) $("scene-name").focus();
}

$("add-book").onclick = () => {
  const id = $("available-books").value;
  sceneDraft.dictionaries.push(id);
  sceneDraft.collection ??= id;
  showSceneBooks();
};
sceneEditor.onsubmit = (event) => {
  event.preventDefault();
  updateScene("save", { ...sceneDraft, name: $("scene-name").value, style: $("scene-style").value });
};
$("new-scene").onclick = () => editScene();
$("back-scenes").onclick = $("scene-nav").onclick = () => {
  page("scene-nav");
  sceneEditor.hidden = true;
  $("scene-list").hidden = false;
  updateScene("list");
};
