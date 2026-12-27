const correctionRequest = (action, fields = {}) => request({ correction: { action, ...fields } });

function pairView({ misheard, standard }) {
  const pair = element("div", "", "correction-pair");
  pair.append(element("span", misheard), element("span", "→"), element("strong", standard));
  return pair;
}

function ignoredRow(pair) {
  const row = element("div", "", "ignored-row");
  const restore = styleAction("恢复提示", () => updatePending("unignore", { pair }));
  restore.setAttribute("aria-label", `恢复提示，${pair.misheard} → ${pair.standard}`);
  row.append(pairView(pair), restore);
  return row;
}

export function attachCorrection(row, header, item) {
  const { id, refinedText } = item;
  const panel = element("div", "", "correction-panel");
  const start = styleAction("纠正", edit);
  header.append(start);
  const error = element("div");
  error.id = `correction-error-${id}`;
  error.setAttribute("role", "alert");
  const status = element("p", "", "correction-status");
  status.setAttribute("role", "status");

  function finish(notice = "") {
    start.hidden = false;
    panel.remove();
    error.remove();
    status.textContent = notice;
    if (notice) row.append(status);
  }

  function edit() {
    status.remove();
    start.hidden = true;
    const input = element("textarea");
    input.setAttribute("aria-label", "改后的成品");
    input.rows = 3;
    input.value = refinedText;
    const actions = element("div", "", "correction-actions");
    const submit = styleAction(
      "提交纠正",
      async () => {
        submit.textContent = "正在比对…";
        await perform(error.id, async () => {
          const result = await correctionRequest("submit", { id, text: input.value });
          if (result.pairs.length) showPair(result, 0);
          else finish(result.notice);
        });
        submit.textContent = "提交纠正";
      },
      "primary",
    );
    actions.append(
      styleAction("取消", () => finish(), "plain"),
      submit,
    );
    panel.replaceChildren(
      element("strong", "改后的成品"),
      input,
      element("small", "仅改标点或空白时在本机比对。其他改动会将原成品和改后全文交给这次听写的润色模型，原成品保留。"),
      actions,
    );
    row.append(panel, error);
    input.focus();
  }

  function showPair(result, index) {
    const { pairs, collection } = result;
    const pair = pairs[index];
    const title = element("div", "", "row");
    title.append(element("strong", "待记录的纠错"), element("small", `${index + 1} / ${pairs.length}`));
    const decide = (action) => () =>
      perform(error.id, async () => {
        const { notice } = await correctionRequest(action, { id, pair });
        if (index + 1 === pairs.length) finish(notice);
        else {
          toast(notice);
          showPair(result, index + 1);
        }
      });
    const actions = element("div", "", "correction-actions");
    actions.append(
      styleAction("以后忽略", decide("ignore"), "plain"),
      styleAction("稍后处理", decide("record")),
      styleAction("加入词典", decide("add"), "primary"),
    );
    panel.replaceChildren(
      title,
      pairView(pair),
      element("small", `加入「${collection}」供下次听写使用。「稍后处理」仅暂存，「以后忽略」将不再提示这对写法。`),
      actions,
    );
    panel.scrollIntoView({ block: "nearest" });
  }
}

function pendingRow(item, dictionaries) {
  const row = element("article", "", "pending-row");
  const field = (label, control) => {
    const wrapper = element("label");
    wrapper.append(element("small", label), control);
    row.append(wrapper);
    return control;
  };
  const misheard = field("听错的写法", element("input"));
  const standard = field("正确写法", element("input"));
  misheard.value = item.misheard;
  standard.value = item.standard;
  const book = field("收录词典", element("select", "", "select"));
  for (const { name, id } of dictionaries) book.add(new Option(name, id));
  book.value = item.collection;
  const actions = element("div", "", "correction-actions");
  actions.append(
    styleAction("删除", () => updatePending("delete", { id: item.id }, row), "plain problem"),
    styleAction(
      "加入词典",
      () =>
        updatePending(
          "accept",
          {
            id: item.id,
            collection: book.value,
            pair: { misheard: misheard.value, standard: standard.value },
          },
          row,
        ),
      "primary",
    ),
  );
  row.append(actions);
  return row;
}

async function updatePending(action, fields = {}, row) {
  await perform("pending-error", async () => {
    const { pending, ignored, dictionaries } = await correctionRequest(action, fields);
    const list = $("pending-list");
    if (action === "list") list.replaceChildren(...pending.map((item) => pendingRow(item, dictionaries)));
    // 处理一条时保留其它尚未提交的改写。
    row?.remove();
    if (!pending.length) list.replaceChildren(element("p", "暂无待处理的纠错。选择「稍后处理」可暂存到这里。"));
    $("clear-ignored").disabled = !ignored.length;
    $("ignored-list").replaceChildren(
      ...(ignored.length ? ignored.map(ignoredRow) : [element("p", "还没有忽略的写法。")]),
    );
    if (action !== "list")
      toast(
        {
          delete: "已删除",
          accept: "已加入专有词典",
          unignore: "已恢复这对写法的提示",
          clearIgnored: "已清空忽略名单",
        }[action],
      );
  });
  if ($("pending-error").textContent) $("pending-error").scrollIntoView({ block: "nearest" });
}

$("pending-nav").onclick = () => {
  page("pending-nav");
  updatePending("list");
};
$("clear-ignored").onclick = () => $("ignored-dialog").showModal();
$("cancel-ignored").onclick = () => $("ignored-dialog").close();
$("confirm-ignored").onclick = () => {
  $("ignored-dialog").close();
  updatePending("clearIgnored");
};
