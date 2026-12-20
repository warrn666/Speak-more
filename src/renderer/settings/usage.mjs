const usageNumber = new Intl.NumberFormat("zh-CN");

function usagePeriod({ transcriptions, audioSeconds, polishes, inputTokens, outputTokens }, label) {
  const cell = element("td", "");
  cell.dataset.label = label;
  const metric = (kind, count, amount) => {
    const line = element("div", "");
    line.append(element("strong", `${kind} ${usageNumber.format(count)} 次`), element("small", amount));
    cell.append(line);
  };
  if (transcriptions) metric("转写", transcriptions, `${usageNumber.format(audioSeconds)} 秒`);
  if (polishes)
    metric("润色", polishes, `${usageNumber.format(inputTokens)} / ${usageNumber.format(outputTokens)} token`);
  if (!transcriptions && !polishes) cell.textContent = "—";
  return cell;
}

function usageRow({ provider, model, month, total, medianMs }) {
  const row = element("tr", "");
  const name = [...data.audio, ...data.text].find((item) => item.id === provider)?.name ?? provider;
  const title = element("th", "");
  title.scope = "row";
  title.append(element("strong", name), element("small", model));
  const wait = element("td", medianMs === null ? "—" : `${usageNumber.format(medianMs)} ms`);
  row.append(title, usagePeriod(month, "本月"), usagePeriod(total, "累计"), wait);
  return row;
}

function updateUsage(action, fields = {}) {
  return perform("usage-error", async () => {
    const { models } = await request({ usage: { action, ...fields } });
    $("usage-rows").replaceChildren(...models.map(usageRow));
    $("usage-report").hidden = $("clear-usage").disabled = !models.length;
    $("usage-empty").hidden = Boolean(models.length);
    if (action === "clear") toast("已清除用量");
  });
}

$("usage-nav").onclick = () => {
  page("usage-nav");
  updateUsage("list");
};
$("clear-usage").onclick = () => $("usage-dialog").showModal();
$("cancel-usage").onclick = () => $("usage-dialog").close();
$("confirm-usage").onclick = () => {
  $("usage-dialog").close();
  updateUsage("clear", { confirmed: true });
};
