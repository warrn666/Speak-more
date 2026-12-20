const recentTime = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "medium" });

// 到期只替换重试按钮，保留页面上正在编辑的纠正内容。
let retryTimer;
function expireRetries() {
  clearTimeout(retryTimer);
  const now = Date.now();
  let next = Infinity;
  for (const button of $("recent-list").querySelectorAll("[data-retry-until]")) {
    const until = Number(button.dataset.retryUntil);
    if (until <= now) button.replaceWith(element("small", "录音已删除"));
    else next = Math.min(next, until);
  }
  $("retry-hint").hidden = next === Infinity;
  if (next !== Infinity) retryTimer = setTimeout(expireRetries, next - now);
}

function recentRow(item) {
  const row = element("article", "", "recent-row");
  const header = element("div", "", "row");
  const meta = element("div", "", "recent-meta");
  const time = element("time", recentTime.format(new Date(item.createdAt)));
  time.dateTime = item.createdAt;
  const failed = item.status === "failed";
  const status = element("span", failed ? "失败" : "成功", failed ? "problem" : "ok");
  meta.append(time, element("strong", item.scene), element("span", `${item.duration.toFixed(1)} 秒`), status);
  header.append(meta);
  if (item.canRetry) {
    const retry = styleAction("重试", async () => {
      retry.textContent = "重试中…";
      await updateRecent("retry", { id: item.id });
      retry.textContent = "重试";
    });
    retry.dataset.retryUntil = item.retryUntil;
    header.append(retry);
  } else if (failed) header.append(element("small", "录音已删除"));
  row.append(header);
  for (const [label, value] of [
    ["原文", item.original],
    ["成品", item.refinedText],
  ]) {
    const line = element("div", "", "recent-text");
    line.append(element("small", label), element("span", value || "—"));
    row.append(line);
  }
  if (!failed && item.refinedText) attachCorrection(row, header, item);
  return row;
}

async function updateRecent(action, fields = {}) {
  await perform("recent-error", async () => {
    const { items, notice } = await request({ recent: { action, ...fields } });
    $("recent-list").replaceChildren(...items.map(recentRow));
    $("recent-list").hidden = $("clear-recent").disabled = !items.length;
    $("recent-empty").hidden = Boolean(items.length);
    expireRetries();
    if (notice) toast(notice);
    if (action === "clear") toast("已清除最近听写和失败录音");
  });
  if ($("recent-error").textContent) $("recent-error").scrollIntoView({ block: "nearest" });
}

$("recent-nav").onclick = () => {
  page("recent-nav");
  updateRecent("list");
};
$("clear-recent").onclick = () => $("recent-dialog").showModal();
$("cancel-clear").onclick = () => $("recent-dialog").close();
$("confirm-clear").onclick = () => {
  $("recent-dialog").close();
  updateRecent("clear", { confirmed: true });
};
