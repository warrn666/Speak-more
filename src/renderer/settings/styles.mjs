// 和 page.mjs 一同加载，复用本页会话。
const styleRequest = (action, fields = {}) => request({ style: { action, ...fields } });
const editor = $("style-editor");
const fields = editor.elements;
let catalog;
let editing;

function styleAction(label, action, variant = "") {
  const button = element("button", label, `button ${variant}`);
  button.type = "button";
  button.onclick = action;
  return button;
}

function styleIcon({ id, preset }) {
  const icon = element("span", "", "style-icon");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", `#i-${preset ? id : "pencil"}`);
  svg.append(use);
  icon.append(svg);
  return icon;
}

function styleRow(item) {
  const { name, id, preset, options } = item;
  const row = element("div", "", "style-row");
  const title = element("div", "", "style-info");
  title.append(element("strong", name));
  const list = { none: "不用列表", numbered: "编号列表", points: "要点" };
  const summary = [
    options.tone === "spoken" ? "口语" : "书面",
    options.period === "omit" ? "不加句号" : "保留句号",
    list[options.list],
  ];
  if (options.compression === "summarize") summary.push("概括");
  if (options.code === "on") summary.push("反引号");
  title.append(element("small", summary.join(" · ")));
  const actions = element("div", "", "style-actions");
  actions.append(styleAction(preset ? "查看" : "编辑", () => editStyle(item), "plain"));
  if (preset) actions.append(styleAction("以此为底新建", () => editStyle(item, true)));
  else
    actions.append(
      styleAction(
        "删除",
        () => {
          if (window.confirm(`删除润色风格「${name}」？`)) updateStyles("delete", { id }, "已删除风格");
        },
        "plain problem",
      ),
    );
  row.append(styleIcon(item), title, actions);
  return row;
}

function showStyles(result) {
  catalog = result;
  $("new-style").disabled = false;
  const { items } = result;
  $("preset-list").replaceChildren(...items.filter((item) => item.preset).map(styleRow));
  const custom = items.filter((item) => !item.preset);
  $("custom-list").replaceChildren(...custom.map(styleRow));
  if (!custom.length) $("custom-list").append(element("p", "还没有自定义风格。新建风格会沿用「聊天」的选项。"));
  editor.hidden = true;
  $("style-list").hidden = false;
  $("list-error").textContent = "";
}

async function updateStyles(action, params, message) {
  await perform("list-error", async () => {
    showStyles(await styleRequest(action, params));
    if (message) toast(message);
  });
  if ($("list-error").textContent) $("list-error").scrollIntoView({ block: "nearest" });
}

$("style-nav").onclick = () => {
  page("style-nav");
  editor.hidden = true;
  $("style-list").hidden = false;
  updateStyles("list");
};
$("back-styles").onclick = () => {
  showStyles(catalog);
  window.scrollTo(0, 0);
};
$("new-style").onclick = () =>
  editStyle(
    catalog.items.find((item) => item.id === "chat"),
    true,
  );

function editStyle(item, create = false) {
  editing = create ? null : item;
  const preset = !!editing?.preset;
  $("style-title").textContent = preset ? item.name : create ? "新建风格" : "编辑风格";
  if (preset) $("style-title").append(element("small", "预设 · 只读"));
  $("copy-style").hidden = !preset;
  $("save-style").hidden = preset;
  $("name-row").hidden = $("extra-row").hidden = preset;
  $("style-name").value = editing?.name ?? "";
  for (const control of $("style-fields").querySelectorAll("input,select,fieldset")) control.disabled = preset;
  for (const key of ["tone", "period", "list", "compression"]) fields[key].value = item.options[key];
  fields.code.checked = item.options.code === "on";
  $("style-extra").value = item.extra;
  resetPreview();
  $("style-list").hidden = true;
  editor.hidden = false;
  window.scrollTo(0, 0);
  if (create) $("style-name").focus({ preventScroll: true });
}
$("copy-style").onclick = () => editStyle(editing, true);

function draft() {
  const options = {};
  for (const key of ["tone", "period", "list", "compression"]) options[key] = fields[key].value;
  options.code = fields.code.checked ? "on" : "off";
  return { options, extra: $("style-extra").value };
}
function resetPreview() {
  const count = [...$("style-extra").value].length;
  $("extra-count").textContent = `${count} / 300`;
  $("extra-count").classList.toggle("problem", count > 300);
  $("style-error").textContent = $("trial-error").textContent = "";
  $("comparison").hidden = $("style-prompt").hidden = true;
  $("show-prompt").setAttribute("aria-expanded", "false");
}
editor.oninput = resetPreview;
editor.onsubmit = async (event) => {
  event.preventDefault();
  if (editing?.preset) return;
  await perform("style-error", async () => {
    const saved = await styleRequest("save", { id: editing?.id, name: $("style-name").value, ...draft() });
    showStyles(saved);
    window.scrollTo(0, 0);
    toast("润色风格已保存");
  });
  if (!editor.hidden) $("style-error").scrollIntoView({ block: "nearest" });
};
$("show-prompt").onclick = () => {
  const panel = $("style-prompt");
  if (!panel.hidden) {
    panel.hidden = true;
    $("show-prompt").setAttribute("aria-expanded", "false");
    return;
  }
  perform("trial-error", async () => {
    const { prompt } = await styleRequest("prompt", draft());
    $("prompt-text").textContent = prompt;
    panel.hidden = false;
    $("show-prompt").setAttribute("aria-expanded", "true");
    $("show-prompt").scrollIntoView({ block: "start" });
  });
};
$("try-style").onclick = () =>
  perform("trial-error", async () => {
    $("try-style").textContent = "润色中…";
    $("comparison").hidden = true;
    try {
      const { original, text, example } = await styleRequest("try", draft());
      $("original-title").textContent = example ? "原文 · 内置示例" : "原文 · 最近一次听写";
      $("original").textContent = original;
      $("polished").textContent = text || "没有要输入的内容";
      $("comparison").hidden = false;
      $("comparison").scrollIntoView({ block: "nearest" });
    } finally {
      $("try-style").textContent = "试一试";
    }
  });
