const followDialog = $("follow-dialog");
let followTimer;
let followRevision = 0;
let recordTimeout;
let pressed;

function showFollow(state) {
  const { enabled, active, label, reason, message, install } = state;
  $("follow-switch").checked = enabled;
  $("follow-status").textContent = active
    ? "已接管键盘，单按听写键，松开时触发。"
    : enabled
      ? "尚未接管键盘，仍使用系统热键。"
      : "当前使用系统热键。开启后，单按听写键即可开始录音。";
  $("follow-status").classList.toggle("ok", active);
  $("follow-notice").hidden = !message;
  $("follow-message").textContent = message;
  $("follow-install").hidden = !install;
  $("follow-install").textContent = install;
  $("follow-retry").hidden = ["starting", "waiting_release"].includes(reason);
  for (const id of ["follow-key", "follow-correct", "follow-cancel"]) $(id).textContent = label;
  if (enabled && !$("follow").hidden) followTimer = setTimeout(refreshFollow, reason === "starting" ? 300 : 1500);
}

async function refreshFollow() {
  if ($("follow").hidden || followDialog.open) return;
  clearTimeout(followTimer);
  const revision = ++followRevision;
  try {
    const result = await request();
    if (revision === followRevision) showFollow(result.followMode);
  } catch (error) {
    $("follow-error").textContent = error.message;
  }
}

function changeFollow(options) {
  clearTimeout(followTimer);
  followRevision++;
  return perform("follow-error", async () => {
    try {
      showFollow(await request({ followMode: options }));
    } catch (error) {
      await refreshFollow();
      throw error;
    }
  });
}

$("follow-nav").onclick = () => {
  page("follow-nav");
  showFollow(data.followMode);
  refreshFollow();
};
$("follow-switch").onchange = () => changeFollow({ enabled: $("follow-switch").checked });
$("follow-retry").onclick = () => changeFollow({ action: "resume" });
$("follow-record").onclick = async () => {
  clearTimeout(followTimer);
  followRevision++;
  await perform("follow-error", async () => {
    await request({ followMode: { action: "record" } });
    pressed = null;
    $("follow-record-error").textContent = "";
    $("follow-preview").textContent = "等待按键…";
    followDialog.showModal();
    recordTimeout = setTimeout(() => followDialog.close(), 14000);
  });
};

$("follow-close").onclick = () => followDialog.close();
window.addEventListener("blur", () => followDialog.close());
followDialog.onclose = () => {
  clearTimeout(recordTimeout);
  if (followDialog.returnValue !== "saved") changeFollow({ action: "resume" });
  followDialog.returnValue = "";
};
followDialog.onkeydown = (event) => {
  if (event.code === "Escape") return;
  event.preventDefault();
  if (event.repeat) return;
  $("follow-record-error").textContent = "";
  if (pressed) {
    pressed = null;
    $("follow-preview").textContent = "请单按一个键";
    return;
  }
  pressed = event.code;
  $("follow-preview").textContent = pressed;
};
followDialog.onkeyup = async (event) => {
  if (!pressed || event.code !== pressed) return;
  pressed = null;
  try {
    const result = await request({ followMode: { code: event.code } });
    followDialog.close("saved");
    showFollow(result);
  } catch (error) {
    $("follow-record-error").textContent = error.message;
    $("follow-preview").textContent = "请重新按键";
  }
};
