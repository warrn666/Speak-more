// 随设置页一起加载，沿用同一会话与操作反馈。
const vocabularyDialog = $("vocabulary-dialog");
const vocabularyForm = $("vocabulary-form");
const vocabularyValue = $("vocabulary-value");
const variantList = $("variant-list");
const bookIcon = () => $("book-icon").content.cloneNode(true);

async function updateVocabulary(action, params = {}, bookId) {
  const editing = vocabularyDialog.open;
  await perform(editing ? "vocabulary-edit-error" : "vocabulary-error", async () => {
    const { items } = await request({ vocabulary: { action, ...params } });
    if (editing) vocabularyDialog.close();
    showVocabulary(items, bookId);
    if (action !== "list") toast(action.startsWith("delete") ? "已删除" : "已保存");
  });
  if (!vocabularyDialog.open && $("vocabulary-error").textContent)
    $("vocabulary-error").scrollIntoView({ block: "nearest" });
}

function vocabularyButton(text, click, variant = "plain") {
  const button = element("button", text, `button ${variant}`);
  button.type = "button";
  button.onclick = click;
  return button;
}

function bookRow(book, items) {
  const { id, name, entries } = book;
  const row = element("div", "", "style-row");
  const title = element("div", "", "style-info");
  const sample = entries
    .slice(0, 3)
    .map((entry) => entry.standard)
    .join("、");
  title.append(element("strong", name), element("small", `${entries.length} 个词条${sample ? ` · ${sample}` : ""}`));
  const actions = element("div", "", "style-actions");
  actions.append(
    vocabularyButton(
      "管理词条",
      () => {
        showVocabulary(items, id);
        window.scrollTo(0, 0);
      },
      "",
    ),
    vocabularyButton("改名", () => editVocabulary(book)),
    vocabularyButton(
      "删除",
      () => {
        if (window.confirm(`删除专有词典「${name}」和其中的 ${entries.length} 个词条？`))
          updateVocabulary("delete", { id });
      },
      "plain problem",
    ),
  );
  row.append(bookIcon(), title, actions);
  return row;
}

function entryRow(book, entry) {
  const { standard, misheard } = entry;
  const row = element("div", "", "entry-row");
  const actions = element("div", "", "style-actions");
  actions.append(
    vocabularyButton("编辑", () => editVocabulary(book, entry)),
    vocabularyButton(
      "删除",
      () => {
        if (window.confirm(`删除词条「${standard}」？`))
          updateVocabulary("deleteEntry", { id: book.id, previous: standard }, book.id);
      },
      "plain problem",
    ),
  );
  row.append(element("strong", standard), element("p", misheard.join("、") || "—"), actions);
  return row;
}

function showVocabulary(items, bookId) {
  const book = items.find((item) => item.id === bookId);
  $("back-books").hidden = !book;
  $("back-books").onclick = () => {
    showVocabulary(items);
    window.scrollTo(0, 0);
  };
  $("vocabulary-error").textContent = "";
  $("vocabulary-title").textContent = book?.name ?? "专有词典";
  $("vocabulary-hint").textContent = book
    ? `共 ${book.entries.length} 个词条。转写只使用标准写法，润色时会参考听错写法。`
    : "在「场景」中选择听写时使用的词典。可以按项目、领域或人名分别建词典。";
  $("vocabulary-add-label").textContent = book ? "添加词条" : "新建词典";
  $("vocabulary-add").disabled = false;
  $("vocabulary-add").onclick = () => editVocabulary(book, book ? {} : undefined);
  const list = $("vocabulary-list");
  list.replaceChildren();
  if (!(book ? book.entries : items).length) {
    const empty = element("div", "", "vocabulary-empty");
    empty.append(
      bookIcon(),
      element("h2", book ? "还没有词条" : "还没有专有词典"),
      element("p", book ? "添加常用的标准写法，也可以记下它常被听成什么。" : "新建一本词典，记下你常说的专有名词。"),
    );
    list.append(empty);
  } else if (book) {
    const heading = element("div", "", "entry-row entry-heading");
    heading.append(element("small", "标准写法"), element("small", "听错写法"));
    list.append(heading, ...book.entries.map((entry) => entryRow(book, entry)));
  } else list.append(...items.map((item) => bookRow(item, items)));
}

function addVariant(value = "") {
  const row = element("div", "", "row");
  const field = element("input", "");
  field.setAttribute("aria-label", "听错写法");
  field.spellcheck = false;
  field.value = value;
  field.placeholder = "输入听错写法";
  const remove = vocabularyButton("移除", () => {
    row.remove();
    $("vocabulary-edit-error").textContent = "";
    $("add-variant").focus();
  });
  row.append(field, remove);
  variantList.append(row);
  return field;
}

function editVocabulary(book, entry) {
  $("vocabulary-edit-title").textContent = entry
    ? entry.standard
      ? "编辑词条"
      : "添加词条"
    : book
      ? "词典改名"
      : "新建词典";
  $("vocabulary-label").textContent = entry ? "标准写法" : "词典名称";
  vocabularyValue.placeholder = entry ? "例如 GitHub" : "例如 开发工具";
  vocabularyValue.value = entry ? (entry.standard ?? "") : (book?.name ?? "");
  $("variants").hidden = !entry;
  variantList.replaceChildren();
  for (const term of entry?.misheard ?? []) addVariant(term);
  $("vocabulary-edit-error").textContent = "";
  vocabularyForm.onsubmit = (event) => {
    event.preventDefault();
    if (entry) {
      const misheard = Array.from(variantList.querySelectorAll("input"), (field) => field.value);
      updateVocabulary(
        "saveEntry",
        { id: book.id, previous: entry.standard, standard: vocabularyValue.value, misheard },
        book.id,
      );
    } else updateVocabulary("save", { id: book?.id, name: vocabularyValue.value });
  };
  vocabularyDialog.showModal();
  vocabularyValue.select();
}

$("vocabulary-nav").onclick = () => {
  page("vocabulary-nav");
  updateVocabulary("list");
};
$("vocabulary-cancel").onclick = () => vocabularyDialog.close();
$("add-variant").onclick = () => addVariant().focus();
vocabularyForm.oninput = () => {
  $("vocabulary-edit-error").textContent = "";
};
