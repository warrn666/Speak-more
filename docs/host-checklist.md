# 开发版 RPM 与用户服务验收

用 Fedora 44 x86_64 的 KDE Wayland 测试账号，先退出源码版和旧实例。以下以默认 XDG 目录为例。记录每项结果、Fedora 和 Plasma 版本以及 `rpm -q speakmore` 输出。将脱敏结果附在对应的 Issue 或 PR 中。不要贴出密钥、恢复令牌、听写内容或完整日志。

## 安装与登录

- [ ] 在构建机的仓库根目录执行 `npm --force run rpm`，产物在 `dist/rpm/`。在可用 Podman 的环境执行 `scripts/dev/rpm-smoke.sh ./dist/rpm/<文件>.rpm`，确认 Fedora 44 容器安装、路径、版本和清除数据检查通过。无钥匙串时允许出现手动清理 key 的提示。
- [ ] 把主包和同版本、同发行号的可选子包从 `dist/rpm/` 复制到要验收的 Fedora 机器，放在同一个空目录中。
- [ ] 在测试机上进入该目录，执行 `sudo dnf install ./<主包文件名>.rpm`。检查 `speakmore --version` 与包版本一致，菜单里有带图标的 SpeakMore，桌面文件为 `/usr/share/applications/io.github.warrn666.VoiceInput.desktop`。
- [ ] 首次从菜单启动，按提示授权。用 `systemctl --user is-enabled speakmore.service` 和 `systemctl --user is-active speakmore.service` 确认分别为 `enabled` 和 `active`。用 `speakmore status --json` 查看 running 和小帮手状态。再次点菜单，确认只有一份主进程和小帮手。
- [ ] 重启电脑并登录图形桌面，不点菜单，确认服务已在运行。执行 `systemctl --user disable --now speakmore.service` 后从菜单启动，确认能运行且仍为 `disabled`。用 `systemctl --user enable speakmore.service` 恢复自启。

## 崩溃、升级与卸载

- [ ] 在空闲时用 `systemctl --user status speakmore.service` 记下主进程和 key-helper 的 PID。只结束该小帮手（`kill -KILL <小帮手PID>`），确认主进程不变、小帮手自动重启。再执行 `systemctl --user kill --kill-whom=main --signal=KILL speakmore.service`，数秒后确认两者均已重启。用 `journalctl --user -u speakmore.service -b` 核对退出及恢复记录。
- [ ] 服务运行时，在构建机上执行 `RPM_RELEASE=2 npm --force run rpm` 生成同一版本、发行号更高的包，把新包复制到测试机。在新包所在目录记录 `systemctl --user show -p MainPID speakmore.service`，执行 `sudo dnf upgrade ./<新文件>.rpm`，确认包已升级、主进程 PID 自动变化、服务仍为 `active` 且保持自启。
- [ ] 保留测试设置、词条和最近听写，服务运行时执行 `sudo dnf remove speakmore`。确认进程退出，用户单元不再运行，`~/.config/systemd/user/graphical-session.target.wants/speakmore.service` 无残留链接，菜单项消失。`~/.config/speakmore/`、`~/.local/share/speakmore/` 和已有钥匙串条目应保留。重装后从菜单启动，确认能继续使用原数据。不要运行 `purge` 做卸载验收。

# Linux 小帮手验收

在 Fedora KDE Wayland 会话上记录 Fedora、Plasma、Qt、libei 和 fcitx5 版本，以及各项结果。勿附恢复令牌、密钥或私人听写内容。

## 准备

- 开发版在仓库根目录执行 `npm --force run build:native`，生成 `build/key-helper`，编译需要 `libsecret-devel`。无头协议冒烟需要 `dbus-run-session`、`gdbus` 和 `gnome-keyring-daemon`。执行 `TMPDIR=/tmp node scripts/dev/test-linux.mjs`，它不使用当前桌面会话或麦克风。
- 安装与 portal 注册名匹配的桌面文件。默认名为 `io.github.warrn666.VoiceInput.desktop`，打包时可用 CMake 变量 `SPEAKMORE_APP_ID` 指定不含后缀的名称。
- 使用已配置好转写、润色模型提供方的测试账号。只运行一份常驻进程。源码版在终端运行 `node src/app/main.mjs`，另开终端执行下列命令。

## 授权与录音

- [ ] 首次启动只出现一次远程桌面授权。确认只请求键盘，允许并记住。用 `node bin/speakmore.mjs status --json` 确认八项能力齐全，录音为 `pcm`，记录实际贴字等级。
- [ ] 执行 `node bin/speakmore.mjs stop` 后重新启动两次。正常恢复时不再弹窗。仅检查 `${XDG_DATA_HOME:-$HOME/.local/share}/speakmore/remote-desktop.token` 的权限为 600，勿打印内容。
- [ ] 第一次执行 `node bin/speakmore.mjs toggle` 时立即说“一二三，今天开会”，再次执行结束。可在终端用 `(sleep 4; node bin/speakmore.mjs toggle; sleep 4; node bin/speakmore.mjs toggle) &` 留出切换焦点的时间。核对开头、尾字和录音时长，重复一次，确认两段不串音。空闲、停止和退出后检查麦克风不再采音。
- [ ] 录音中断开麦克风，确认能结束并报告错误，不投递不完整的文字。

## 上屏与降级

用无敏感内容的剪贴板样本。分别检查 Firefox 文本框、Electron 编辑器和 Konsole 中的空白编辑区，避免在命令提示符下发送换行。

- [ ] 在三种应用各完成一次听写。用 `node bin/speakmore.mjs history --json` 的成品核对实际内容、焦点和插入位置，无漏字或重复。
- [ ] 为逐字核对中文和 emoji，先停止常驻进程，单独运行下面的命令。看到 `ready` 中的 `direct` 后，五秒内聚焦目标输入框。分别在普通输入和 fcitx5 已输入拼音、候选词尚未确认时检查。各应用都应完整收到“明天见 👋，中文测试 👩‍💻”，剪贴板原内容保持不变。再用超过 255 字节的中英文混合长句复测。

```sh
{ sleep 5; echo '{"cmd":"paste","mode":"direct","id":1,"text":"明天见 👋，中文测试 👩‍💻"}'; sleep 3; } | build/key-helper 3>/dev/null
```

- [ ] 将样例的模式换为 `shortcut`，在支持 Ctrl+V 的输入框确认只粘贴一次，约半秒后剪贴板恢复。粘贴后立即另行复制，确认新内容未被还原覆盖。
- [ ] 在未授权的测试会话拒绝远程桌面权限。应报告 `clipboard`，听写后可手动粘贴成品。此等级会替换剪贴板内容。按「托盘与系统通知」一节核对手动粘贴通知。

## 密钥存储

使用独立的 KDE 测试用户和有效的百炼测试 key。**最后的 purge 会清除本应用所有模型提供方的 key、配置和数据。** 在未设置 `BAILIAN_API_KEY` 的环境中启动常驻进程，转写和润色都使用百炼。用 `busctl --user status org.freedesktop.secrets` 确认服务由 KWallet 提供，开始前确认钱包里没有本应用的百炼条目。

### 钥匙串锁定或拒绝解锁时拒存，key 不落盘

- [ ] 锁定默认钱包，重启常驻进程，在解锁提示中选择拒绝。等小帮手就绪后运行 `node bin/speakmore.mjs status --json`，确认 `status.capabilities.secrets` 为不可用、等级 `none`，记录原因（解锁失败为 `locked`，服务或默认集合不可用为 `no_secret_service`）。运行 `node bin/speakmore.mjs key bailian`，应在询问 key 前报错，退出码非零。
- [ ] 解锁钱包并重启常驻进程，确认密钥存储等级为 `keychain`。保持进程运行，再锁定钱包。运行 `node bin/speakmore.mjs key bailian`，只在隐藏输入中填入有效测试 key，如出现授权提示则拒绝。确认报错为无法保存，排除模型验证失败，退出码非零，`status.keys.bailian` 仍为 `null`。
- [ ] 检查 `${XDG_CONFIG_HOME:-$HOME/.config}/speakmore/` 和 `${XDG_DATA_HOME:-$HOME/.local/share}/speakmore/`，对照保存前的文件清单，确认无新增密钥文件或备用密文。用下面的命令核对配置、数据库和日志中无明文，只记录检查结果。解锁后检查钱包没有新增条目，重启常驻进程，确认来源仍为 `null`。

```sh
python3 - <<'PY'
from getpass import getpass
from os import getenv
from pathlib import Path

key = getpass("再次输入测试 key（不回显）: ").strip().encode()
if not key:
    raise SystemExit("未输入测试 key")
for variable, default in [("XDG_CONFIG_HOME", ".config"), ("XDG_DATA_HOME", ".local/share")]:
    root = Path(getenv(variable) or Path.home() / default) / "speakmore"
    if not root.is_dir():
        raise SystemExit("未找到应用目录，请核对常驻进程的 XDG 环境")
    if any(key in file.read_bytes() for file in root.rglob("*") if file.is_file()):
        raise SystemExit("发现明文 key，验收失败")
print("未发现明文 key")
PY
```

### 解锁后保存、重启与清除

- [ ] 执行 `node bin/speakmore.mjs status --json`，确认 `status.capabilities.secrets` 的 `available` 为 true、`level` 为 `keychain`。
- [ ] 执行 `node bin/speakmore.mjs key bailian`，在隐藏输入中填入测试 key。确认 `status.keys.bailian` 为 `stored`，在钱包管理器中只核对条目名称，勿显示密钥内容。
- [ ] 重启测试机并重新登录，仍不设置环境变量。启动常驻进程，等 `status.starting` 为 false 后确认来源仍为 `stored`，无需重新输入 key 即可完成一次听写和润色。
- [ ] 保持常驻进程运行，执行 `node bin/speakmore.mjs purge`，确认没有手动清理密钥的警告，钱包中的测试条目已消失。重新启动后确认钥匙串仍可用且 `status.keys.bailian` 为 null。

# GlobalShortcuts 热键

使用 Fedora KDE Wayland 测试账号，记录 Fedora、Plasma、xdg-desktop-portal 和 xdg-desktop-portal-kde 的版本。下列步骤需在 KDE 实测。自动化测试仅在独立总线上用模拟 portal 验证协议（`TMPDIR=/tmp node scripts/dev/test-linux.mjs`，另需 Python 3 的 gi 和 Gio）。

- [ ] 用无绑定记录的新账号首次启动，确认弹框列出听写 Meta+H、纠正 Meta+Shift+H、取消听写和切换场景，后两项无建议键。确认后重启，检查不重复弹框。打开「设置 → 热键」核对四项和实际绑定，点「去系统设置修改」，修改后回到浏览器确认更新。portal v1 应禁用跳转并说明原因。
- [ ] 听写键按一下开始、再按一下结束。为取消听写和切换场景各绑一个键，验证前者丢弃录音，后者每次只前进一个场景并循环。在应用中打开可用 Esc 关闭的菜单，录音期间按 Esc，菜单应正常关闭，录音继续。
- [ ] 用另一新账号取消首次绑定后重启。确认不重复弹框，`speakmore status --json` 中听写绑定为空、原因为 unbound。验证提示只在听写未绑定时出现。分别检查悬浮条可用、仅系统通知可用两种情况，点击提示应直达系统快捷键设置。

## 验证松开信号和延迟

在测试机的 KDE 会话里先执行 `systemctl --user stop speakmore.service` 停止常驻进程，再执行 `cd /usr/libexec/speakmore` 进入 RPM 安装目录。运行下面的探针，看到「就绪」后按显示的听写键。每行依次是按下或松开、portal 时间和本机收到事件的时间。测完按 Ctrl+C 退出。

从源码测试时，在已编译小帮手的仓库根目录运行，将脚本中的三处 `/usr/libexec/speakmore/` 替换为 `./`。

```sh
node --input-type=module <<'JS'
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { portalBindings } from "/usr/libexec/speakmore/src/hotkeys/actions.mjs";
import { createTranslator } from "/usr/libexec/speakmore/src/i18n/index.mjs";
const t = createTranslator("zh-CN");
const bindings = portalBindings(t);
const helper = spawn("/usr/libexec/speakmore/build/key-helper", [], { stdio: ["pipe", "pipe", "inherit", "ignore"] });
for await (const line of createInterface({ input: helper.stdout })) {
  const e = JSON.parse(line);
  if (e.event === "ready") helper.stdin.write(JSON.stringify({ cmd: "bind", bindings }) + "\n");
  if (e.event === "bound") {
    if (!e.bindings?.dictate) {
      console.error("听写键不可用，bound 回执", e);
      process.exitCode = 1;
      helper.stdin.end();
      break;
    }
    console.log("就绪，开始测试", e.bindings.dictate);
  }
  if (e.event === "binding" && e.action === "dictate")
    console.log(e.down ? "Activated" : "Deactivated", e.timestamp, performance.now().toFixed(1));
}
JS
```

- [ ] 短按 20 次、按住约 1.9 秒和 2.1 秒各 10 次，交替先松 H 和先松 Meta，切换前台应用再测。逐组报告按下数、成对松开数、缺失、重复和乱序数。对每对分别算两列的松开减按下，记录间隔和两者差值。两个时钟原点不同，不能直接相减求绝对延迟。
- [ ] 用高帧率视频同时拍摄手指和终端，数出松键到出现 Deactivated 的帧数，乘 1000 再除以帧率，记录端到端延迟中位数、最大值（毫秒）、帧率和样本数。仅提交汇总数据。
- [ ] 退出探针后执行 `systemctl --user start speakmore.service` 恢复常驻进程，探针报错退出时也要恢复。确认短按和 1.9 秒的按压能继续录音，满 2 秒松开作废，无成品。若松开不可靠，先执行 `systemctl --user stop speakmore.service`，在同一目录用 `SPEAKMORE_PORTAL_HOLD_CANCEL=0 node src/app/main.mjs` 复测，长按后应仍录音，可再按结束或用取消键作废。按 Ctrl+C 退出后再执行 `systemctl --user start speakmore.service`。记录是否需关闭 `src/app/dictation.mjs` 的默认开关。

# 悬浮条

在 Fedora KDE Wayland 测试账号执行，记录 Plasma、KWin、Qt、LayerShellQt、显卡驱动、各屏缩放比例和下列结果。仅附汇总数据和测试样文。

- 源码构建还需要 `qt6-qtdeclarative-devel layer-shell-qt-devel wayland-devel`。构建后可执行 `TMPDIR=/tmp python3 scripts/dev/overlay/test.py`，可选末尾参数是截图目录。需要 sway、grim、Qt 6 的 qml、C 编译器、wayland-scanner、Python Pillow、gi 和 Gio。无 sway 时明确跳过。
- [ ] 用 `speakmore status --json` 检查 bar 的 available、level 和 reason。双屏分别在输入框里完成 10 次听写，每块屏都要覆盖鼠标放在另一屏的情况。逐次核对悬浮条在键盘焦点屏底部居中、任务栏以上。录音中移动鼠标和切换场景，整理中移动鼠标，条都不换屏。下一次开始时重新选屏。记下每屏命中数和错屏时的焦点、鼠标位置。
- [ ] 检查录音时场景和声波、整理时场景、成功时的勾和失败提示。切换场景显示「已切换至 X」约 1.5 秒，录音中切换后仍能结束。全屏视频和全屏 Kate、Konsole 上方也应可见。
- [ ] 在 Kate、Firefox、Electron 编辑器和 Konsole 编辑区持续打字，分别用快捷键、点右侧 ✓ 结束、点左侧 ✕ 作废。显示、点击和隐藏均不丢焦点，不漏字。用 fcitx5 输入未确认的拼音，反复显示和隐藏，候选框不消失、不提前上屏。
- [ ] 在条下方铺满可点的编辑区，分别点两侧透明处、上方提示与条之间、左右圆角外侧，确认每次点击都在下层移动光标。点条内及按钮时光标不移动。隐藏再显示、切换到宽提示后复测。
- [ ] 保持悬浮条可见，在系统设置里从浅色切到深色再切回，应立即更新背景、文字、声波和按钮，检查圆角、对比度和文字清晰度。
- [ ] 用默认软件渲染，分别在显示空闲、隐藏空闲、说话时声波变化、再次隐藏后各采样 30 秒。记录 key-helper 和 kwin_wayland 的平均 CPU、key-helper 的 PSS（`/proc/<PID>/smaps_rollup`）和帧率。可单独启动 `build/key-helper`，按协议发 recording 和 idle 模拟前两段，避免麦克风干扰。静止后和隐藏时应停止提交帧，声波更新约每秒最多 30 次。可另用 `WAYLAND_DEBUG=client` 在仅发送测试样文的独立会话统计条对应的 wl_surface.commit 次数，勿上传原始日志。

# 托盘与系统通知

在 Fedora KDE Wayland 测试账号安装开发版 RPM，关闭勿扰模式。记录 Fedora、Plasma、Qt、RPM 版本和各项结果。勿附设置链接或令牌。自动化测试 `TMPDIR=/tmp node scripts/dev/test-linux.mjs` 另需 `xvfb-run`、`xauth`、Python 3 的 gi 和 Gio。它只用虚拟显示器和私有总线检查接口。

- [ ] 运行 `speakmore status --json`，确认 tray 和 notifications 可用，等级分别为 `menu` 和 `system`。展开 Plasma 系统托盘的隐藏图标，确认只有一个 SpeakMore，图标与应用菜单一致。悬停显示「当前场景：X」。
- [ ] 右键菜单依次列出「听写」、全部场景、「打开设置页」、「退出 SpeakMore」。打开设置页，确认默认浏览器进入设置，原链接不能再次兑换。新建第二个场景，分别从托盘和设置页切换，核对只有当前场景打勾，提示文字同步变化，重命名和删除后没有旧项。
- [ ] 从「听写」开始、结束一次听写。按上文「上屏与降级」让贴字降至 `clipboard`，确认通知弹窗和通知中心的应用名、图标、文字清晰，提示手动粘贴且不含听写内容，粘贴得到成品。
- [ ] 在听写键未绑定且 portal 支持配置的测试会话中，先停止用户服务，再运行 `QT_QPA_PLATFORM=xcb node src/app/main.mjs`（需 XWayland），确认 bar 不可用。点击未绑定通知的默认动作，应只打开一次系统热键设置。重启后直接关闭该通知，应无跳转。结束源码版并恢复用户服务。
- [ ] 点「退出 SpeakMore」，确认图标消失，`speakmore status` 显示未运行。重新启动后确认图标和当前场景恢复。

# 纠正热键与取选区

在 Fedora KDE Wayland 测试账号记录 Plasma、Qt、各应用版本和是否启用无障碍。逐项记录取选区途径、内容是否准确和焦点结果。仅选无敏感内容的测试文字，不附真实选区或听写内容。

## 区分 AT-SPI 和 primary

停止常驻进程，从源码根目录运行下列命令。输出就绪后有 5 秒聚焦目标应用并选中完整的「明天见 👋」。只打印能力、途径和是否匹配。第一轮用正常会话测试 AT-SPI。第二轮把首行的 `node` 换成 `env DBUS_SESSION_BUS_ADDRESS=unix:path=/dev/null node`，保留原 Wayland 连接，单独验证 primary。

```sh
node --input-type=module <<'JS'
import { startHelper } from "./src/app/helper.mjs";
const helper = startHelper("build/key-helper", {
  log: console,
  onEvent(event) {
    if (event.event !== "ready") return;
    console.log("就绪", event.capabilities.selection);
    setTimeout(async () => {
      const { via, reason, text } = await helper.selection();
      console.log(via ?? reason, text === "明天见 👋");
      helper.stop();
    }, 5000);
  },
});
JS
```

- [ ] Firefox 文本框
- [ ] Electron 编辑器（注明应用名）
- [ ] Kate 文档
- [ ] Konsole 输出区（只选择输出，勿向命令行粘贴）
- [ ] 每项分别记录正常会话的 `direct`、`primary` 或失败原因和第二轮的结果。确认普通剪贴板未改变。取消选区复测，注明是否仍读到上次的 primary。

## 逐对确认

- [ ] 恢复常驻进程。在上述应用分别选中改好专有词的完整听写，按实际纠正键（建议 Meta+Shift+H）。Konsole 可以选中打印的对应样文。确认逐对显示，分别点加入、记录、忽略，确认键盘焦点仍在原应用，光标和选区没有被按钮移动。另等 5 秒确认超时进入待处理。
- [ ] 听写后切换到收录词典不同的场景再纠正。确认加入只写入原收录词典。重复按纠正键不重开，确认中开始听写，剩余项都进入待处理。
- [ ] 选无关文字和只改标点的成品，分别提示后收起。按「托盘与系统通知」一节用 xcb 禁用悬浮条，确认有纠错时收到系统通知且全部进入待处理。

# 本机转写与 NVIDIA Vulkan

在 Fedora KDE Wayland 测试账号上填写。记录 Fedora、GPU、驱动版本和 `rpm -q speakmore speakmore-local-asr` 的结果。用相同的非敏感口述样本，保持显示器和其他 GPU 负载不变。只分享汇总数字和结论，不贴录音、文字、密钥或完整日志。

## 安装与切换

- [ ] 只装主包，确认 `rpm -q speakmore-local-asr` 未安装。首次启动使用百炼，打开设置不下载模型。选择「模型提供方 → 转写 → 本机转写」，设置页和 `speakmore transcriber` 都应显示 `sudo dnf install speakmore-local-asr`。本地安装时，在 RPM 所在目录用 `sudo dnf install ./<同版本的子包文件名>.rpm` 安装，再点「重新检查」。
- [ ] 有可用 Vulkan 显卡时推荐 Qwen3-ASR 0.6B Q8_0，无显卡时推荐 SenseVoice Small Q8_0。分别选模型，检查进度、取消、断网失败后重试及校验完成。文件应在 `${XDG_DATA_HOME:-$HOME/.local/share}/speakmore/models/<模型 id>/`。下载完仍使用原转写方式，保存后显示「录音不离开本机」和文字去向，`speakmore transcriber` 标记当前模型。
- [ ] 配好润色密钥，重启用户服务。第一次听写前 `speakmore status --json` 的 `status.localModel.state` 应为 `idle`，没有转写子进程。第一次开口时装载，完成后为 `ready`。核对 `backend` 为 Vulkan 设备名，若退到 CPU 则单列，不能当成 Vulkan 数据。切回云端后应立即释放。

## 冷热启动、速度和资源

- [ ] 两个模型分别测。用新的测试账号或独立的空驱动着色器缓存目录做首次运行，勿删除日常缓存。用 `journalctl --user -u speakmore.service -f -o cat` 查看 `transcriber_loaded` 的 `backend`、`load_ms`、`warmup_ms` 和 `local_refined` 的 `seconds`、`transcribe_ms`、`polish_ms`。装载耗时已包含预热。区分首次编译、保留着色器缓存但子进程已退出、同一进程已装载三种状态，若不能确认缓存为空则标注未知。
- [ ] 每种状态用相同长度的短句和长句，重复测量并记录样本数、装载及预热耗时、转写耗时、实时倍数（录音秒数 × 1000 ÷ 转写毫秒数）、停口到上屏的中位数与最慢值。记录是否碰到 20 秒整理超时，区分本机转写和云端润色耗时。
- [ ] 在另一终端运行 `nvidia-smi --query-gpu=timestamp,pstate,memory.used,power.draw --format=csv -l 1`。依次记录未装载、转写峰值、模型空闲驻留和释放后的显存与功耗，空闲阶段各取稳定的 60 秒均值。用 `systemctl --user status speakmore.service` 核对 worker PID 和 `ps -o pid,rss,etime,args -p <PID>` 的内存。空闲到期后检查 `local_model_idle_released`、原 PID 消失、显存和功耗回落，再听写能重新装载。
- [ ] 当前暂用上游按需测试的 5 分钟档，上游原默认是常驻。依次试 1m、5m、10m、30m。每轮先执行 `systemctl --user stop speakmore.service`，再执行 `speakmore config set localModelMemory 1m`（替换末尾时长），用 `systemctl --user start speakmore.service` 启动并核对 `status.localModelMemory`。按实际听写间隔比较重复装载增加的等待和空闲资源占用。缓存热时重载延迟小或驻留阻止显卡降频，优先短档。若短间隔常触发明显等待且空闲开销低，延长到能覆盖这些间隔的最短档。记录各档数据、推荐时长和取舍，确认后更新 `src/storage/settings.mjs` 的默认值。最后按同样的停启步骤执行 `speakmore config unset localModelMemory` 恢复默认。

# 跟手模式

在 Fedora KDE Wayland 测试账号上用一份常驻进程验收。记录内核、Plasma、KWin、libinput、fcitx5 版本及键盘类型。逐项记录次数、结果和异常，未测的注明原因。只用测试样文，不上传按键流、口述内容、密码或设置链接。测试前保存工作，准备好鼠标和空白编辑区。**同时按 Esc + Backspace + Enter 紧急退出**，先按的两个键可能送到当前应用。

## 权限与开关

- [ ] 只安装主包。`rpm -q speakmore-follow-mode` 应未安装。首次打开「设置 → 跟手模式」为关闭，按「GlobalShortcuts 热键」一节核对 portal。按住 Shift 用鼠标开启，在没有权限的账号上看到安装命令和重新插拔或登录的提示，portal 仍可听写。
- [ ] 确认可以接受当前座位用户的所有程序都能读取和模拟按键后，执行 `sudo dnf install speakmore-follow-mode`。本地安装时，在 RPM 所在目录改用 `sudo dnf install ./<同版本同发行号的跟手子包文件名>.rpm`。重新插拔键盘或重新登录，点「重新检查」。若内置键盘仍无权限，重启后复测并记录。关闭开关不会撤销设备权限。
- [ ] 关闭后按住 Shift，用鼠标重新开启。该键盘应等松开才接管，之后输入小写正常。系统输入设备中应出现 SpeakMore virtual keyboard。记录独立布局和键盘选项是否仍生效。开启时原有 portal 绑定仍在，按原组合不重复触发。关闭后虚拟键盘消失，系统热键立即生效。

## 转发、热键和输入法

- [ ] 分别在关闭和开启时照抄 `the quick brown fox jumps over the lazy dog 1234567890` 三遍、`Hello, World! (KDE) ~/path_name: "ok"?` 两遍。再在 Kate 和浏览器连续打字两分钟，比较手感、漏键、重复和修饰键卡住情况。按住 j 两秒、长按方向键，检查自动重复。切换 Caps Lock 检查灯，试 Ctrl+C/V、左 Alt+Tab、单按 Meta、音量和亮度键。笔记本同时轻触触摸板，比较打字时禁用触摸板的效果。
- [ ] 单按右 Alt，确认松开才听写，再按一次结束。录音时按住 1.9 秒松开可结束，满 2 秒立即作废，松开不再开始。右 Alt+Tab 切窗正常，AltGr 组合照常。Firefox 聚焦网页连测两次单按，菜单栏不出现。右 Alt+空格只纠正一次且不唤起 KRunner，左 Alt+空格照常。分别先松空格、先松右 Alt，均不多打空格或触发听写。
- [ ] 在「录制按键」单按右 Ctrl，确认听写、纠正和作废同步改键，原右 Alt 恢复普通按键，重启后仍生效。再录一次用 Esc 取消，确认不变，最后录回右 Alt。
- [ ] 在 fcitx5 切换中英文，打 nihaoshijie 和长句，用数字和空格选词。拼音未上屏时分别试单按右 Alt、右 Alt+空格，记录候选窗、拼音、选词是否被打断或误提交。
- [ ] 插入 USB 键盘或连接蓝牙键盘，两块键盘都能打字和触发热键，跨键盘按右 Alt+空格。外接键盘按住 Shift 时拔出，内置键盘能打小写。两边都按住 Shift 后拔出一块，另一块松开前仍为大写。检查重插、蓝牙断开重连和最后一块键盘拔出再接入是否自动接管。
- [ ] 开启后保存工作并休眠。唤醒后检查键盘能否解锁，输入 `after resume the keyboard still works 42`，复测热键、指示灯、重复键和蓝牙键盘。记录是否自动恢复及是否出现卡键。

## 看门狗与紧急退出

每轮先确认「已接管键盘」。用 `ps -C key-helper -o pid,ppid,args` 区分小帮手和带 `--follow-mode` 的独占子进程，每轮重新核对 PID。测试信号只发给独占子进程。可用 `(sleep 5 && kill -STOP <子进程PID>) &` 留出时间切到空白编辑区，第二轮把 STOP 换成 KILL。每轮后点「重新检查」恢复。

- [ ] 持续输入 asdf，模拟子进程卡死。测量从停顿到键盘恢复的时间，约 1 秒后子进程应消失，小帮手保留，设置页提示无响应。按住 Shift 跨过恢复时刻，松开后检查小写、重复字符和 portal 热键。
- [ ] 模拟子进程崩溃，独占应立即释放，虚拟键盘消失。重复上述 Shift 和 portal 检查。记录恢复时间。
- [ ] 按住 Esc + Backspace + Enter，独占应立即结束。检查设置页紧急退出提示、键盘恢复、修饰键松开和 portal 热键，记录前台应用实际收到哪些键。再测试用鼠标关闭开关和正常退出应用，确认无残留进程、虚拟键盘或卡键。
