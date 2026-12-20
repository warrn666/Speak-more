const $ = (id) => document.getElementById(id);
const meta = document.querySelector('meta[name="session"]');
const authorization = `Bearer ${meta.content}`;
meta.remove();
let simpleProviders = true;
let welcome = location.pathname === "/welcome";
history.replaceState(null, "", location.pathname);

async function request(body) {
  const response = await fetch("/api/settings", {
    method: body ? "POST" : "GET",
    headers: { Authorization: authorization, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
  });
  if (response.status === 403) throw new Error("会话已过期，请运行 speakmore settings 重新打开");
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

let data;
let toastTimer;
function toast(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    $("toast").hidden = true;
  }, 2400);
}

async function perform(errorId, action) {
  $("app").inert = true;
  $(errorId).textContent = "";
  try {
    await action();
  } catch (error) {
    $(errorId).textContent = error instanceof TypeError ? "无法连接主进程，请重新打开设置" : error.message;
  } finally {
    $("app").inert = false;
  }
}

const provider = (kind) => data[kind].find((p) => p.id === $(kind).value);
// 切到本机时才查设备。轮询只刷新下载状态，保留尚未保存的型号和密钥。
let localTimer;
let localRequest = 0;
let localReady = false;

function showLocal(field, saved) {
  clearTimeout(localTimer);
  localReady = false;
  const status = $("local-status");
  const button = $("local-action");
  const progress = $("local-progress");
  const command = $("local-install");
  status.textContent = "正在检查本机转写环境…";
  field.disabled = button.hidden = progress.hidden = command.hidden = true;
  field.replaceChildren(new Option("检测设备中…", ""));

  async function refreshLocal(action = "list") {
    const sequence = ++localRequest;
    clearTimeout(localTimer);
    button.disabled = true;
    try {
      const result = await request({ local: { action, id: field.value } });
      if (!field.isConnected || sequence !== localRequest) return;
      command.hidden = !result.install;
      progress.hidden = true;
      button.hidden = false;
      button.disabled = false;
      if (result.install) {
        field.disabled = true;
        field.replaceChildren(new Option("尚未安装", ""));
        command.textContent = result.install;
        command.hidden = result.installIsCommand === false;
        status.textContent = command.hidden ? result.install : "请在终端运行以下命令，安装后重新检查";
        button.textContent = "重新检查";
        button.onclick = () => refreshLocal();
        return;
      }
      if (field.disabled) {
        field.replaceChildren(
          ...result.items.map(({ id, name }) => new Option(id === result.recommended ? `${name} · 推荐` : name, id)),
        );
        field.value = saved ?? result.recommended;
        field.disabled = false;
      }
      const item = result.items.find((model) => model.id === field.value);
      localReady = item.installed;
      $("save").disabled = !localReady;
      status.title = item.problem ?? "";
      status.classList.toggle("problem", Boolean(item.problem));
      button.hidden = localReady;
      button.onclick = () => refreshLocal(item.download ? "cancel" : "download");
      if (item.download) {
        const { received, total } = item.download;
        progress.value = Math.floor((received * 100) / total);
        progress.hidden = false;
        status.textContent = progress.value === 100 ? "正在校验模型…" : `正在下载 · ${progress.value}%`;
        button.textContent = "取消下载";
        localTimer = setTimeout(() => refreshLocal(), 500);
      } else if (localReady) {
        status.textContent =
          item.id === data.settings.transcriber ? "已启用 · 开始听写时装载模型" : "模型已下载，保存后启用本机转写";
      } else {
        const size = item.bytes < 1000 ? `${item.bytes} B` : `${Math.round(item.bytes / 1e6)} MB`;
        status.textContent = item.problem
          ? "下载失败，请检查网络或磁盘空间"
          : `模型大小 ${size} · 下载完成并保存后启用`;
        button.textContent = item.problem ? "重试下载" : item.partial ? "继续下载" : "下载模型";
      }
    } catch (error) {
      if (!field.isConnected || sequence !== localRequest) return;
      status.textContent = error instanceof TypeError ? "无法连接主进程" : error.message;
      button.hidden = button.disabled = false;
      button.textContent = "重试";
      button.onclick = () => refreshLocal(action);
    }
  }
  field.onchange = () => {
    localReady = false;
    $("save").disabled = true;
    refreshLocal();
  };
  refreshLocal();
}

function showModel(kind, saved) {
  const model = saved ?? provider(kind).defaultModel;
  const { models } = provider(kind);
  const field = document.createElement(models.length ? "select" : "input");
  field.setAttribute("aria-label", kind === "audio" ? "转写型号" : "润色型号");
  if (models.length) {
    field.className = "select";
    for (const id of new Set([...models, model])) field.add(new Option(id, id));
  } else {
    field.placeholder = "输入型号 ID（必填）";
    field.spellcheck = false;
  }
  field.value = model ?? "";
  $(`${kind}-model`).replaceChildren(field);
  if (provider(kind).id === "local") showLocal(field, saved);
}
function configure(kind, choice) {
  $(kind).replaceChildren(...data[kind].map(({ id, name }) => new Option(name, id)));
  const slash = choice.indexOf("/");
  $(kind).value = slash < 0 ? "local" : choice.slice(0, slash);
  showModel(kind, choice.slice(slash + 1));
}

function preview() {
  const next = privacy(provider("audio"), provider("text"), $("audio-url").value, $("text-url").value);
  $("privacy").textContent = next === data.privacy ? next : `保存后，${next}`;
}

function showKeys() {
  const selected = new Map([provider("audio"), provider("text")].map(({ id, name }) => [id, name]));
  $("region").hidden = !selected.has("bailian");
  $("audio-url").parentElement.hidden = !selected.has("custom-transcriber");
  $("text-url").parentElement.hidden = !selected.has("custom");
  $("local").hidden = !selected.has("local");
  preview();

  const available = data.capabilities?.secrets.available;
  const info = $("key-info");
  info.classList.toggle("problem", !available);
  info.textContent = available
    ? "密钥保存在系统钥匙串"
    : data.capabilities
      ? "系统钥匙串不可用，无法保存密钥"
      : "小帮手未就绪，无法保存密钥";
  $("save").disabled =
    (welcome && simpleProviders && !available && !data.sources.bailian) || (selected.has("local") && !localReady);
  const keys = $("keys");
  const existing = new Map([...keys.children].map((label) => [label.querySelector("input").name, label]));
  keys.replaceChildren();
  for (const [id, name] of selected) {
    if (id === "local") continue;
    const label = existing.get(id) ?? $("key-field").content.firstElementChild.cloneNode(true);
    label.querySelector("span").textContent = name;
    const input = label.querySelector("input");
    input.name = id;
    input.setAttribute("aria-label", `${name} API 密钥`);
    input.disabled = !available;
    if (!available) input.value = "";
    const source = data.sources[id];
    input.placeholder =
      source === "env" ? "环境变量优先" : source === "stored" ? "已保存 · 留空保留原密钥" : "输入 API 密钥";
    keys.append(label);
  }
}

function fill() {
  const { transcriber, polish, bailianRegion, customTranscriberUrl, customPolishUrl } = data.settings;
  configure("audio", transcriber);
  configure("text", polish);
  $("audio-url").value = customTranscriberUrl;
  $("text-url").value = customPolishUrl;
  $("providers").elements.region.value = bailianRegion;
  $("keys").replaceChildren();
  showKeys();
}

function page(active = "models") {
  $("app").classList.toggle("welcome", welcome);
  $("intro").hidden = $("skip").hidden = $("binding-actions").hidden = !welcome;
  $("key-intro").hidden = $("other-providers").hidden = !welcome || !simpleProviders;
  $("permissions").hidden = active !== "permissions";
  if (welcome) {
    const step = ["models", "hotkeys-nav", "permissions"].indexOf(active);
    $("step-title").textContent = ["开始语音输入", "热键绑定", "贴字与录音授权"][step];
    document.querySelectorAll("#intro li").forEach((item, index) => {
      item.setAttribute("aria-current", index === step ? "step" : "false");
    });
  }
  $("model-title").hidden = welcome;
  $("choices").hidden = welcome && simpleProviders;
  $("providers").hidden = active !== "models";
  $("capabilities").hidden = active !== "status";
  $("vocabulary").hidden = active !== "vocabulary-nav";
  $("styles").hidden = active !== "style-nav";
  $("scenes").hidden = active !== "scene-nav";
  if ($("follow")) $("follow").hidden = active !== "follow-nav";
  $("hotkeys").hidden = active !== "hotkeys-nav";
  $("pending").hidden = active !== "pending-nav";
  $("recent").hidden = active !== "recent-nav";
  $("usage").hidden = active !== "usage-nav";
  for (const item of document.querySelectorAll("nav button:enabled")) {
    item.setAttribute("aria-current", item.id === active ? "page" : "false");
  }
  $("save").textContent = welcome ? "保存并继续" : "保存";
  document.title = `${welcome ? "首次引导" : $(active).textContent.trim()} · SpeakMore`;
  window.scrollTo(0, 0);
}

for (const kind of ["audio", "text"]) {
  $(kind).onchange = () => {
    showModel(kind);
    showKeys();
  };
}
$("audio-url").oninput = $("text-url").oninput = preview;
$("providers").oninput = () => {
  $("error").textContent = "";
};
$("skip").onclick = () => perform("error", () => advance("hotkeys"));
$("other-providers").onclick = () => {
  simpleProviders = false;
  $("app").classList.add("expanded");
  $("error").textContent = "";
  showKeys();
  page();
};
$("models").onclick = () => page();

function choice(kind) {
  const field = $(`${kind}-model`).firstElementChild;
  const { id, name } = provider(kind);
  const model = field.value.trim();
  if (!model) throw new Error(`请输入 ${name} ${kind === "audio" ? "转写" : "润色"}型号`);
  return id === "local" ? model : `${id}/${model}`;
}
$("providers").onsubmit = (event) => {
  event.preventDefault();
  perform("error", async () => {
    const settings = {
      transcriber: choice("audio"),
      polish: choice("text"),
      bailianRegion: $("providers").elements.region.value,
    };
    if (provider("audio").id === "custom-transcriber") settings.customTranscriberUrl = $("audio-url").value.trim();
    if (provider("text").id === "custom") settings.customPolishUrl = $("text-url").value.trim();
    const keys = {};
    for (const input of $("keys").querySelectorAll("input")) {
      if (input.value.trim()) keys[input.name] = input.value.trim();
    }
    if (welcome && simpleProviders && !keys.bailian && !data.sources.bailian)
      throw new Error("请输入阿里云百炼 API 密钥");
    const button = $("save");
    button.textContent = "保存中…";
    try {
      data = await request({ settings, keys });
      fill();
      if (welcome) return advance("hotkeys");
      page();
      toast("设置已保存");
    } finally {
      button.textContent = welcome ? "保存并继续" : "保存";
    }
  });
};

const capabilities = {
  hotkeys: ["热键", "global", "全局快捷键"],
  paste: ["贴字", "direct", "直接写入"],
  selection: ["取选区", "direct", "直接读取"],
  recording: ["录音", "pcm", "PCM 音频"],
  bar: ["悬浮条", "overlay", "原生覆盖层"],
  tray: ["托盘", "menu", "托盘菜单"],
  secrets: ["密钥存储", "keychain", "系统钥匙串"],
  notifications: ["系统通知", "system", "系统通知"],
};
const fallback = { shortcut: "模拟粘贴", window: "普通窗口", none: "不可用" };
const reasons = { permission_denied: "权限不足", unbound: "未绑定", unavailable: "服务不可用" };
function element(tag, text, style = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = style;
  return el;
}
function renderHotkeys({ hotkeys, capabilities, followMode, lockTargetWindow }) {
  $("target-window").hidden = welcome;
  $("target-label").textContent = lockTargetWindow.label;
  $("target-info").textContent = lockTargetWindow.message;
  $("target-info").hidden = !lockTargetWindow.message;
  $("target-switch").checked = lockTargetWindow.enabled;
  $("target-switch").disabled = !lockTargetWindow.available;
  if (welcome) {
    hotkeys = hotkeys.filter(({ id }) => id === "dictate" || id === "correct");
    const complete = hotkeys.every(({ trigger }) => trigger);
    $("open-system").hidden = complete;
    $("open-system").disabled = !capabilities?.hotkeys.configurable;
    $("next-step").textContent = complete ? "继续" : "跳过";
    $("next-step").classList.toggle("primary", complete);
  }
  const status = capabilities?.hotkeys;
  $("configure-shortcuts").disabled = !status?.configurable;
  $("hotkey-list").replaceChildren(
    ...hotkeys.map(({ description, trigger }) => {
      const row = element("div", "", "row");
      row.append(element("strong", description), trigger ? element("kbd", trigger) : element("span", "未绑定"));
      return row;
    }),
  );
  if (followMode?.active) {
    $("hotkey-info").textContent = `跟手模式正在使用${followMode.label}，上方的系统热键已暂停。`;
    return;
  }
  $("hotkey-info").textContent = !status
    ? "小帮手未就绪"
    : status.configurable
      ? welcome && !$("open-system").hidden
        ? "未绑定的动作暂时无法用热键触发。"
        : ""
      : status.bindings && status.reason !== "unavailable"
        ? "当前系统不支持直接打开热键设置，请手动前往系统设置修改。"
        : status.available
          ? "正在读取热键…"
          : "系统热键服务不可用";
}
$("target-switch").onchange = () => {
  const toggle = $("target-switch");
  perform("hotkey-error", async () => {
    try {
      renderHotkeys(await request({ lockTargetWindow: toggle.checked }));
    } catch (error) {
      toggle.checked = !toggle.checked;
      throw error;
    }
  });
};

function refreshHotkeys() {
  return perform("hotkey-error", async () => renderHotkeys(await request()));
}

function renderPermissions() {
  const { paste, recording } = data.capabilities ?? {};
  const canPaste = paste?.available && ["direct", "shortcut"].includes(paste.level);
  const canRecord = recording?.available;
  for (const [name, granted] of [
    ["paste", canPaste],
    ["recording", canRecord],
  ]) {
    const state = $(`${name}-state`);
    state.textContent = granted ? "已授权" : data.capabilities ? "未授权或不可用" : "正在检查…";
    state.className = granted ? "ok" : "problem";
    $(`allow-${name}`).hidden = Boolean(granted);
    $(`allow-${name}`).disabled = !data.capabilities;
  }
  $("paste-info").textContent = !paste
    ? "正在等待小帮手就绪。"
    : canPaste
      ? paste.level === "direct"
        ? "文字会直接写入光标处。"
        : "通过剪贴板模拟粘贴，写入后恢复剪贴板。"
      : paste.level === "clipboard"
        ? "文字只会复制到剪贴板，需要手动粘贴。"
        : "无法写入或复制，请从最近听写取回文字。";
  $("recording-info").textContent = !recording
    ? "正在等待小帮手就绪。"
    : canRecord
      ? "麦克风可用，可以开始听写。"
      : microphoneHint;
  $("finish").textContent = canPaste && canRecord ? "完成" : "跳过";
  $("finish").classList.toggle("primary", Boolean(canPaste && canRecord));
}

for (const name of ["paste", "recording"]) {
  const button = $(`allow-${name}`);
  button.onclick = () =>
    perform("permission-error", async () => {
      const label = button.textContent;
      button.textContent = "正在请求…";
      try {
        const result = await request({ permissions: { action: "request", name } });
        data.capabilities = result.capabilities;
        renderPermissions();
        if (!button.hidden) $("permission-error").textContent = "仍未获得访问权限，请检查系统设置后重试。";
      } finally {
        button.textContent = label;
      }
    });
}

async function advance(welcomeStep) {
  await request({ welcomeStep });
  data.welcomeStep = welcomeStep;
  if (welcomeStep === "hotkeys") {
    $("error").textContent = "";
    for (const input of $("keys").querySelectorAll("input")) input.value = "";
  }
  if (welcomeStep === "done") {
    welcome = false;
    history.replaceState(null, "", "/settings");
    fill();
  }
  showStep();
}

$("next-step").onclick = () => perform("hotkey-error", () => advance("permissions"));
$("finish").onclick = () => perform("permission-error", () => advance("done"));

let welcomeTimer;
function showStep() {
  clearTimeout(welcomeTimer);
  if (welcome && data.welcomeStep === "hotkeys") {
    page("hotkeys-nav");
    renderHotkeys(data);
  } else if (welcome && data.welcomeStep === "permissions") {
    page("permissions");
    renderPermissions();
  } else page();
  if (welcome) pollWelcome();
}

// 系统设置可能留在另一个屏幕，不能只依赖窗口重新获得焦点。
async function pollWelcome() {
  const step = data.welcomeStep;
  if (step !== "hotkeys" && data.capabilities) return;
  try {
    const current = await request();
    if (!welcome || step !== data.welcomeStep) return;
    // 仅在绑定或可用性变化时重绘，避免读屏器反复朗读同一条提示。
    const bindingState = (value) => JSON.stringify([value.capabilities?.hotkeys, value.followMode]);
    const changed = bindingState(data) !== bindingState(current);
    data = current;
    if (step === "hotkeys") {
      if (changed) renderHotkeys(data);
    } else if (data.capabilities) {
      if (step === "permissions") renderPermissions();
      else showKeys();
    }
    welcomeTimer = setTimeout(pollWelcome, 1000);
  } catch (error) {
    const id = step === "hotkeys" ? "hotkey-error" : step === "permissions" ? "permission-error" : "error";
    $(id).textContent = error.message;
  }
}
$("hotkeys-nav").onclick = () => {
  page("hotkeys-nav");
  refreshHotkeys();
};
window.addEventListener("focus", () => {
  if (!welcome && !$("hotkeys").hidden) refreshHotkeys();
});
$("open-system").onclick = $("configure-shortcuts").onclick = () =>
  perform("hotkey-error", () => request({ hotkeys: { action: "configure" } }));

function report() {
  $("report").replaceChildren();
  if (!data.capabilities) {
    $("summary").textContent = "小帮手未就绪，请稍后刷新";
    return;
  }
  let count = 0;
  for (const [id, [name, preferred, label]] of Object.entries(capabilities)) {
    const { available, level, reason, label: binding } = data.capabilities[id];
    const normal = available && level === preferred;
    if (normal) count++;
    const row = element("div", "");
    const mode =
      level === "clipboard" ? (id === "paste" ? "仅复制" : "模拟复制") : (data.levelNames[level] ?? fallback[level]);
    const detail = element("dd", normal ? binding || label : (mode ?? level));
    detail.append(element("code", level));
    if (reason) detail.append(element("small", reasons[reason] ?? reason));
    if (id === "recording" && !available) detail.append(element("small", microphoneHint));
    row.append(
      element("dt", name),
      detail,
      element("dd", normal ? "正常" : available ? "已降级" : "不可用", normal ? "ok" : "problem"),
    );
    $("report").append(row);
  }
  $("summary").textContent = `小帮手报告 · ${count} / 8 项正常`;
}

async function refresh() {
  await perform("report-error", async () => {
    data = await request();
    report();
    showKeys();
    startup();
  });
}
$("status").onclick = () => {
  page("status");
  refresh();
};
$("refresh").onclick = refresh;
function startup() {
  $("startup").checked = data.autostart;
  $("startup-error").textContent = data.autostartError;
}
$("startup").onchange = () => {
  perform("startup-error", async () => {
    try {
      data = await request({ autostart: $("startup").checked });
    } finally {
      startup();
    }
  });
};
await perform("loading", async () => {
  data = await request();
  simpleProviders = data.settings.transcriber.startsWith("bailian/") && data.settings.polish.startsWith("bailian/");
  $("app").classList.toggle("expanded", !simpleProviders);
  fill();
  startup();
  showStep();
  $("loading").hidden = true;
  $("app").hidden = false;
});
