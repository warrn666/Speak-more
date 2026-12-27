# 原生小帮手协议 v1

[ADR 0001](adr/0001-node-daemon-with-native-helpers.md) 规定每个平台一个小帮手。Node 管听写、模型、投递顺序和菜单数据。小帮手负责平台操作和绘制。Linux（C++ / Qt 6）、macOS（Swift）和 Windows（Go）共用以下消息和音频格式。

## 进程和通道

运行 `node src/app/main.mjs` 启动前台常驻进程。Linux 和 macOS 默认启动 `build/key-helper`（macOS 是指向 `SpeakMoreHelper.app` 内可执行文件的符号链接），Windows 启动 `build/key-helper.exe`。可用环境变量 `SPEAKMORE_HELPER` 指定可执行文件的绝对路径。以 `.mjs` 结尾时由同一份 Node 运行。

| 小帮手端 | 数据和方向 |
| --- | --- |
| stdin | Node → 小帮手，命令带 `cmd` |
| stdout | 小帮手 → Node，事件或回执带 `event` |
| stderr | 仅诊断，不能含 key、录音、选区或听写文字 |
| fd 3 | 小帮手 → Node，独立的二进制流，只有 PCM 帧 |

控制消息是 UTF-8 JSON 对象，一行一个，LF 结尾，立即刷新。字符串中的换行必须转义。下文 JSON 块每行是一条示例。请求的 `id` 是 Node 分配的正整数，回执原样带回，同类请求按 id 配对。忽略未知事件、额外字段和迟到的回执。通用诊断可报 `{"event":"error","message":"设备不可用"}`，有专用失败回执的请求仍须回执。

小帮手启动后先报一条 `ready`。Node 在版本和八项基础能力检查通过后才接受操作事件。stdin EOF 时小帮手释放设备和快捷键并退出。意外退出时 Node 丢弃未收完整的录音，结束挂起的请求，重新拉起小帮手并等待新报告。第一次重试等 250 ms，连续启动失败时等待时间翻倍，最长 10 s。正常关闭主进程时不重启。

## 能力报告

三个平台都报告八项基础能力。`capabilities.targetWindow` 是 v1 可选扩展，三个平台均实现。只有 Linux 报告顶层 `followMode`。下面是 Linux 示例。

```json
{"event":"ready","version":1,"capabilities":{"hotkeys":{"available":true,"level":"global"},"paste":{"available":true,"level":"direct"},"selection":{"available":true,"level":"direct"},"recording":{"available":true,"level":"pcm"},"bar":{"available":true,"level":"overlay"},"tray":{"available":true,"level":"menu"},"secrets":{"available":true,"level":"keychain"},"notifications":{"available":true,"level":"system"},"targetWindow":{"available":true,"level":"kwin"}},"followMode":{"available":true}}
```

下表对照 macOS 和 Windows 的 `level` 和常见降级原因。不可用时 `available` 为 `false`、`level` 为 `none`。`reason` 可以是原因码，也可以是可直接显示的权限提示。部分功能降级后仍可用，例如贴字降为 `clipboard` 时只能复制。

| 能力 | macOS | Windows |
| --- | --- | --- |
| `hotkeys` | `global`，需要辅助功能权限，监听失败时提示检查输入监控 | `global`，低级键盘钩子不可用时报 `unavailable` |
| `paste` | `shortcut`（⌘V），缺辅助功能或无法发送按键时降为 `clipboard` | `shortcut`（Ctrl+V），无法模拟按键时降为 `clipboard`，无法打开剪贴板报 `no_clipboard` |
| `selection` | `direct`，经辅助功能（AX）读取选区，未授权时不可用 | `direct`，经 UI Automation 读取选区，接口不可用报 `no_uia` |
| `recording` | `pcm`，缺权限或设备时给出文字提示，缺音频通道报 `no_pcm_channel` | `pcm`，失败时报 `no_microphone`、`no_winmm` 或 `no_pcm_pipe` |
| `bar` | `overlay`，无桌面报 `no_display` | `overlay`，无桌面或创建失败报 `no_display` 或 `no_overlay` |
| `tray` | `menu`，无菜单栏图标报 `no_system_tray` | `menu`，无托盘图标报 `no_system_tray` |
| `secrets` | `keychain`，钥匙串不可用报 `no_keychain`、`locked` 或 `permission_denied` | `keychain`，凭据管理器不可用报 `no_credential_manager` |
| `notifications` | `system`，首次发送时请求授权，拒绝后提示去系统设置放行 | `system`，托盘通知不可用报 `no_notification_service` |
| `targetWindow` | `ax`，依赖辅助功能和模拟粘贴 | `win32`，缺少窗口操作或模拟按键支持时报 `unsupported` |

无交互桌面时，依赖桌面的能力会分别报告不可用。macOS 和 Windows 取选区都只用 `direct`，没有 Linux 的 `primary` 降级。取不到文字时 `via` 为 `null`，`reason` 为 `none` 或 `unavailable`。

macOS 跳过安全输入框。优先读焦点控件的 `AXSelectedText`，为空时只用 `AXSelectedTextRange` 请求 `AXStringForRange`。选区为空、返回的 UTF-16 长度不符、范围或焦点发生变化时放弃，不读输入框全文，不模拟复制。

每项必有布尔值 `available` 和字符串 `level`。不可用时仍要列出，例如 `{"available":false,"level":"none","reason":"no_pipewire"}`。下表列出 Linux 启动时的能力和不可用原因。具体命令的失败原因见各节。

| 能力 | 可用时的 level（从优到次） | 不可用时的 reason |
| --- | --- | --- |
| hotkeys 热键 | `global` | `unavailable`，无法建立 GlobalShortcuts 会话 |
| paste 贴字 | `direct` 直接写入、`shortcut` 模拟粘贴、`clipboard` 仅复制 | `no_display`，无法直接写入且没有可用的剪贴板 |
| selection 取选区 | `direct` 通过 AT-SPI 读取、`primary` 读取主选区 | `unavailable`，两种接口均不可用 |
| recording 录音 | `pcm` | `no_pipewire`，无法建立可用的录音流 |
| bar 悬浮条 | `overlay` | `no_wayland`、`no_layer_shell`、`qml_unavailable` |
| tray 托盘 | `menu` | `no_tray_host`、`no_system_tray` |
| secrets 密钥存储 | `keychain` | `no_secret_service`，服务、默认集合或会话不可用。默认集合解锁失败报 `locked` |
| notifications 系统通知 | `system` | `no_notification_service`，无法取得通知服务能力 |
| targetWindow 锁定窗口（v1 可选扩展） | `kwin` | `no_kwin`，没有 KWin 或无法执行脚本 |

Linux 小帮手仅在 Wayland 合成器提供 layer-shell 且界面加载成功时报告 `bar.available: true`、`level: "overlay"`。每次出现交给合成器选屏，已显示时更新状态不换屏。layer-shell 没有查询键盘焦点屏策略的接口。以 KWin 的 `kde_output_order_v1` 为识别线索，未检测到时另报 `reason: "active_screen_unconfirmed"`，仍不指定输出。无 Wayland、无 layer-shell 或界面加载失败时分别报 `no_wayland`、`no_layer_shell`、`qml_unavailable`，等级均为 `none`，不影响其他能力。

## 热键和悬浮条

macOS 和 Windows 接受相同的 `bind` 动作，忽略门户建议键。单按右 Option（macOS）或右 Alt（Windows）听写，松开时成对发送 `binding`，保留按下的时间戳。加空格触发纠正。macOS 在开麦和录音时还绑定 Esc 取消。两者都不需要跟手模式，`configureShortcuts` 返回 `configured`、`ok:false`、`reason:"unsupported"`。

Linux 小帮手在已注册应用 ID 的总线上创建 GlobalShortcuts 会话。`ready` 的 `capabilities.hotkeys` 先报告会话能否使用。可用时 Node 发一次 `bind` 整表，`description` 是显示名称，`preferred_trigger` 是 [XDG 格式](https://specifications.freedesktop.org/shortcuts/latest/)的建议键。KDE 的 Meta 写成 LOGO。取消听写和切换场景不建议按键，KDE 上不注册、不拦截 Esc。

```json
{"cmd":"bind","bindings":[{"id":"dictate","description":"听写","preferred_trigger":"LOGO+h"},{"id":"correct","description":"纠正","preferred_trigger":"LOGO+SHIFT+h"},{"id":"cancel","description":"取消听写"},{"id":"switchScene","description":"切换场景"}]}
{"event":"bound","rejected":[],"bindings":{"dictate":"Meta+H","correct":"Meta+Shift+H","cancel":"","switchScene":""},"configurable":true}
{"event":"binding","source":"portal","action":"dictate","down":true,"timestamp":1000}
{"event":"binding","source":"portal","action":"dictate","down":false,"timestamp":1110}
{"event":"binding","source":"portal","action":"correct","down":true,"timestamp":1200}
{"event":"binding","source":"portal","action":"correct","down":false,"timestamp":1300}
{"event":"binding","source":"portal","action":"cancel","down":true}
{"event":"binding","source":"portal","action":"switchScene","down":true}
{"event":"binding","source":"portal","action":"switchScene","down":false}
```

Linux 每次启动先 ListShortcuts。列表为空且没有弹框记录时调用 BindShortcuts。确认或取消后在 XDG 数据目录下创建空文件 `speakmore/shortcuts-prompted`，再查一次列表。`bound.bindings` 将动作 id 映射到系统的 `trigger_description`，缺失或未绑定用空串。ShortcutsChanged 也发整表。`rejected` 列出无法注册的 id，已知 portal 版本但会话失效时带 `reason: "unavailable"`。未取得版本时只回 `event` 和 `rejected`。Node 收到绑定表后用听写键名更新 `label`。听写键为空且没有其他失败原因时，Node 将等级改为 `none`、原因设为 `unbound`。按下 `correct` 请求选区，松开不触发。

Activated、Deactivated 分别报按下和松开，`timestamp` 是 portal 的毫秒时间戳，基准未指定。第一次按下开始，第二次按下结束。首次按下到松开满 2000 毫秒时在松开那一刻作废。无时间戳时用 Node 单调时钟。缺少松开不会自动取消。设置 `SPEAKMORE_PORTAL_HOLD_CANCEL=0` 后重启即可禁用长按作废。

```json
{"cmd":"bar","state":"notice","message":"听写热键未绑定，请前往系统设置修改","action":"configureShortcuts"}
{"cmd":"notify","message":"听写热键未绑定，请前往系统设置修改","action":"configureShortcuts"}
{"event":"click","id":"configureShortcuts"}
{"cmd":"configureShortcuts","id":12}
{"event":"configured","id":12,"ok":true}
{"event":"configured","id":13,"ok":false,"reason":"unsupported"}
```

听写未绑定时，悬浮条可用就发 `bar` 的 `notice` 提示，否则发 `notify`。两者的可选 `action` 表示点击后以该值为 id 报 `click`。点击和设置页按钮都向小帮手请求 ConfigureShortcuts。`configurable` 仅在会话有效且 portal 版本至少为 2 时为真，否则省略提示的 action、禁用按钮。`configured` 按 id 回执，成功表示系统接受请求，实际键名等下一条 `bound`。旧版本回 `unsupported`，调用失败回 `unavailable`。

```json
{"cmd":"bar","state":"starting"}
{"cmd":"bar","state":"recording","message":"默认场景"}
{"cmd":"level","value":0.4}
{"event":"click","id":"confirm"}
{"cmd":"bar","state":"finishing","message":"默认场景"}
{"cmd":"bar","state":"done"}
{"cmd":"bar","state":"idle"}
```

悬浮条只绘制 Node 给的状态、可选提示 `message` 和音量。上例的状态依次表示开麦、录音、整理、已完成和隐藏。`finishing` 显示「正在整理」，指录音结束后等待成品的整个阶段，包括转写和润色。✓ 报 confirm，✕ 报 `{"event":"click","id":"cancel"}`。取消时直接回 idle。失败时显示 `{"cmd":"bar","state":"error","message":"设备已断开"}`。下一次开始和完成后收起都由 Node 决定。

开麦、录音、整理期间 message 显示场景名。录音中切换立即更新，发 stop 时确定本次场景，整理中切换留给下次。switchScene 按下时按列表循环，message 显示「已切换至 X」约 1.5 秒，期间保留听写阶段。空闲时借用 done 显示提示，随后回 idle。

Linux 上开麦时只能点 ✕，录音时可点 ✕ 和 ✓。只在录音时处理 `level`，音量取值 0 到 1。没有 message 的 done 显示「已写好」，有 message 时显示该提示。notice 和 error 约 4 秒后自行收起，带 action 的 notice 点击后立即收起。新 bar 命令替换旧状态并取消旧计时。

### 纠正确认

一次只传一对，`misheard` 是听错的写法，`standard` 是正确写法。Node 指定 `timeoutMs: 12000`，缺省或非正值仍按旧协议等 5000 毫秒。每对独立计时，只能回报一次。新 `bar` 命令须撤销上一条的定时器，连续两条 `correction` 也一样。Node 决定收录和下一对，小帮手不改词典。

| Mac 按钮 | 事件 id | 结果 |
| --- | --- | --- |
| 加入词典 | `add` | 使用原听写场景的收录词典 |
| 稍后处理 | `record` | 仅转入待处理，同一收录词典的相同词对不重复暂存 |
| 以后忽略 | `ignore` | 不再提出这对写法，可在待处理页逐条恢复 |
| 等到超时 | `record` 并附 `timeout: true` | 自动转入待处理，不能当作加入词典 |

`review` 是可选的本地化显示文字。`title` 含多项时的进度，`destination` 含收录词典名称，`add`、`record`、`ignore` 为按钮名。把 `countdown` 中的 `{seconds}` 替换为向上取整的剩余秒数。字段缺失时仍须支持旧消息。所有文字都按纯文本显示。

```json
{"cmd":"bar","state":"correction","misheard":"开文","standard":"KWin","timeoutMs":12000,"review":{"title":"下次听写采用新写法？","destination":"收录词典 · 我的词条","add":"加入词典","record":"稍后处理","ignore":"以后忽略","countdown":"{seconds} 秒后转入待处理，不会自动加入词典"}}
{"event":"click","id":"add"}
{"cmd":"bar","state":"correction","misheard":"维兰","standard":"Wayland"}
{"event":"click","id":"record","timeout":true}
{"cmd":"bar","state":"notice","message":"已自动转入待处理，尚未加入词典","action":"open-pending","actionLabel":"查看待处理"}
{"event":"click","id":"open-pending"}
{"cmd":"bar","state":"notice","message":"取不到选区，请先选中改好的整段成品","action":"open-recent","actionLabel":"从最近听写纠正"}
{"event":"click","id":"open-recent"}
```

`actionLabel` 只用于按钮显示，点击仍回传 `action`。Node 只识别预定义的页面，不向小帮手提供设置链接或会话。上例展示 macOS 的实现，Windows 和 Linux 可逐步接入这两个可选字段。验收时分别检查单条加入、超时后进入待处理、连续多条的汇总、空选区跳转、重复点击和开始听写时取消旧倒计时。

## Linux 跟手模式（#40）

`ready` 顶层可选的 `followMode` 与 `capabilities` 并列。例子为 `"followMode":{"available":true}` 或 `"followMode":{"available":false,"reason":"rules_missing"}`。它只预检 /dev/uinput 的读写权限。没有此字段时沿用 portal，不发跟手命令。启动时不开设备，收到开启命令后才由独立子进程创建虚拟键盘、等待按键松开并接管。

每次小帮手就绪、设置更改或重新检查时，Node 下发开关和 Linux evdev 键码。默认关闭，右 Alt 为 100。配置文件 `followMode` 保存 `enabled` 和物理键名 `code`（默认 AltRight）。录键时暂时下发关闭，浏览器只在录制对话框内接收单键，Esc、失焦或超时取消，页面消失时主进程最多 15 秒后恢复。子进程不向 Node 发送原始按键。

```json
{"cmd":"followMode","enabled":true,"keyCode":100}
{"event":"followMode","active":false,"reason":"waiting_release"}
{"event":"followMode","active":true}
{"event":"binding","source":"follow","action":"dictate","down":true}
{"event":"binding","source":"follow","action":"dictate","down":false}
{"event":"binding","source":"follow","action":"correct","down":true}
{"event":"binding","source":"follow","action":"correct","down":false}
{"event":"binding","source":"follow","action":"cancel","down":true}
{"event":"binding","source":"follow","action":"cancel","down":false}
{"cmd":"followMode","enabled":false,"keyCode":100}
{"event":"followMode","active":false}
```

状态可随热插拔多次上报。至少一把键盘已接管才报 `active:true`。保留 portal 会话和实际绑定，接管期间 Node 只处理 `source:"follow"`，未接管或关闭时只处理 `source:"portal"`（旧版省略来源也按 portal 处理）。跟手动作在本地识别后立即发送成对的按下和松开。单按松开触发听写，按住时按空格触发纠正，单独按满 2 秒立即作废。与其他键组合时先补发听写键，再转发其余按键。

| active 为 false 时的 reason | 含义 |
| --- | --- |
| 省略 | 已关闭 |
| rules_missing | 权限不足且未找到子包规则。提示 `sudo dnf install speakmore-follow-mode`，装好后重新插拔键盘或重新登录 |
| no_uinput、uinput_denied、uinput_failed | 缺少 uinput 设备、权限不足、虚拟键盘创建失败 |
| no_keyboard、keyboard_denied、waiting_release、grab_failed | 未发现键盘、无法读写输入设备、等待松键、独占失败。保持监视新设备 |
| invalid_key、input_failed、write_failed | 键码无效、读取输入失败、转发失败 |
| emergency、watchdog、child_exit | 紧急退出、心跳超时、子进程意外退出 |

子进程每 100 ms 向小帮手发一次心跳，1 秒收不到心跳时小帮手发送 SIGKILL。子进程收不到父进程应答也会退出。关闭、按 Esc+Backspace+Enter 或正常退出时，先补发已转发按键的松开。崩溃或强杀时由内核关闭设备、释放独占。独占子进程退出后不循环拉起，可在设置页重新检查。

## 引导中的授权

```json
{"cmd":"authorize","id":15,"name":"paste"}
{"event":"authorized","id":15,"capability":{"available":true,"level":"shortcut"}}
{"cmd":"authorize","id":16,"name":"recording"}
{"event":"authorized","id":16,"capability":{"available":false,"level":"none","reason":"no_pipewire"}}
```

用户点击后按项请求一次。Node 按 id 用回执里的单项能力更新启动报告，授权失败也回当前等级和原因。事件名只表示请求结束。

- macOS 的 `paste` 请求辅助功能授权，最多等 120 秒。新获授权时可再发一次 `ready`，同时刷新热键、贴字、取选区和锁定窗口。`recording` 请求麦克风权限，系统弹框超过 2.5 秒时先回当前状态，授权后可再次请求。
- Windows 的 `paste` 和 `recording` 分别复查剪贴板与按键支持、WinMM 录音设备与 PCM 管道。麦克风权限由用户在系统设置中调整。
- Linux 的 `paste` 复用启动时的 RemoteDesktop 流程。SelectDevices 只请求键盘（`types=1`、`persist_mode=2`），读取 XDG 数据目录下的 `speakmore/remote-desktop.token` 作为 `restore_token`，用 Start 返回的新令牌替换旧值（仅所有者读写）。令牌不传给 Node 或网页。Start 等待用户最多 120 秒，Node 等整次请求最多 155 秒。已有 `direct` 或 `shortcut` 时不重复弹框。未能建立可用的输入通道时仍为 `clipboard` 或 `none`。请求期间不发送按键，不操作剪贴板。
- Linux 的 `recording` 复查 PipeWire 录音流，不可用时重新建流。Linux 以流可用（`pcm`）表示能访问录音设备，没有单独的麦克风授权弹框。检查不激活录音，不传 PCM。

## 录音和 PCM

```json
{"cmd":"record","id":7}
{"event":"recording","id":7}
{"event":"level","id":7,"value":0.4}
{"cmd":"stop","id":7}
```

录音 id 在一次录音期间固定。开麦成功报 recording，音量 value 是 0 到 1 的数。设备出错立即停录，报 `{"event":"recordingError","id":7,"message":"麦克风已断开或没有数据"}`。收到 `{"cmd":"cancel","id":7}` 立即丢弃并关麦，不要求结束帧。

fd 3 从开麦起连续写帧。PCM 为 **16,000 Hz、单声道、有符号 16 位小端**，没有容器头。每帧如下。

| 偏移 | 字节数 | 内容 |
| --- | --- | --- |
| 0 | 4 | uint32 LE，录音 id |
| 4 | 4 | uint32 LE，载荷字节数 N，偶数，0 到 65536 |
| 8 | N | 原始 PCM，N / 2 个采样点 |

一次写入可能被拆开，读到的数据也可能包含多帧。两条流没有相对顺序保证。收到 stop 后关麦，写完剩余 PCM，再写同 id、N 为 0 的结束帧，保持 fd 3 打开。例子中结束帧为 `07 00 00 00 00 00 00 00`。Node 只收当前 id，见结束帧才开始转写。最长录音 9 分钟，发 stop 后最多等结束帧 5 秒。

## 锁定开始听写时的窗口

设置文件的布尔项 `lockTargetWindow` 默认开启，按听写开始时的值决定本次投递。只有 `capabilities.targetWindow.available` 为 `true` 且设置开启，Node 才使用以下两条命令。旧版省略该能力、报告不可用或用户关闭时，仍按下节向当前焦点贴字。锁定只到窗口，同一窗口内的输入框和光标由应用保持。

### 记下目标窗口

```json
{"cmd":"captureTarget","id":21}
{"event":"targetCaptured","id":21,"target":"opaque-token"}
{"cmd":"captureTarget","id":22}
{"event":"targetCaptured","id":22,"target":null,"reason":"failed"}
```

Node 在 `record` 前发出请求，无需等待回执才发送录音命令。成功时 `target` 是小帮手签发的非空字符串，只对这次听写有效。Node 原样传回，不持久化。小帮手仅保留最新一次目标，新的记窗请求（包括失败）、消费令牌或进程退出都会使旧令牌失效。取消听写、无声、整理失败时不写回。记窗失败、超时或未取得有效令牌时，Node 只记录原因，不为记窗失败发通知。这次听写按普通贴字处理，向结束时的当前焦点投递，降级顺序与关闭锁定时相同。

### 写回目标窗口

```json
{"cmd":"pasteTarget","id":23,"target":"opaque-token","mode":"direct","text":"明天见 👋"}
{"event":"targetPasted","id":23,"ok":true,"focusRestored":true}
{"event":"targetPasted","id":23,"ok":true,"focusRestored":false}
{"event":"targetPasted","id":23,"ok":false,"reason":"missing","focusRestored":true}
{"event":"targetPasted","id":23,"ok":false,"reason":"failed","focusRestored":false}
```

每个请求只返回一条回执。`ok` 表示写入结果。窗口已关闭报 `missing`，无效令牌、无法确认目标已激活、输入失败或无法确认输入报 `failed`。`focusRestored` 单独报告焦点是否切回，未尝试切窗、无需恢复时为 `true`。写入成功后即使未能切回，Node 也只记录日志，不重贴、不补复制、不发失败通知。旧版回执没有 `focusRestored` 时仍按 `ok` 处理。

两条命令各等 3 秒。已取得令牌后，令牌失效、写回失败或超时都只复制并通知，不向当前窗口重发 `paste`。写回途中小帮手退出，每份等待补复制的成品各等最多 3 秒，新进程就绪后按等待顺序逐份补复制。仅支持复制时照旧走 `clipboard`。复制也失败时提示从最近听写取回。

macOS 和 Windows 的 `pasteTarget` 只接受 `mode:"shortcut"`。前者用进程 ID 和 AX 窗口对象核对目标，后者用窗口句柄、进程 ID 和线程 ID 核对。两者都会确认前台窗口后再模拟粘贴，切过窗口时再恢复先前的焦点。模拟粘贴成功不保证目标应用已接收文字。

Linux 小帮手通过会话总线加载临时 KWin 脚本，以窗口内部 ID 区分窗口。脚本不含听写文字。焦点未变时不切窗。焦点变化时先记下当前窗口和桌面，按需切桌面、还原最小化的目标并核对激活结果，再通过 libei 写入。无论是否切窗，都从指定的 `mode` 开始。`direct` 明确未发送时，小帮手在同一次写回内再试一次 `shortcut`，发送按键前再次核对目标焦点。切窗后先等待 EIS 往返确认，再切回并恢复原有最小化状态。EIS 确认超时不重贴。输入通道的确认无法证明应用已插入文字。

切换期间，跟手模式的键盘子进程在本地暂扣转发帧，确认切回后按原顺序放行。热键识别、紧急退出和心跳照常工作。150 ms 内未确认暂扣则放弃切窗。每次脚本加载最多等 150 ms，回调最多等 250 ms，EIS 确认最多等 300 ms。未确认焦点恢复时不重放暂扣的按下或重复事件，只补松开，避免卡键。

## 贴字与系统通知

```json
{"cmd":"paste","id":1,"mode":"direct","text":"明天见 👋"}
{"event":"pasted","id":1,"ok":false,"reason":"unsupported"}
{"cmd":"paste","id":2,"mode":"shortcut","text":"明天见 👋"}
{"event":"pasted","id":2,"ok":true}
```

从报告的等级开始。direct 不碰剪贴板，明确未写入才回 ok 为 false，这时 Node 可以再试 shortcut。shortcut 将文字写入剪贴板并模拟粘贴键。失败时或报告 clipboard 时，Node 单独要求复制。写入请求超时 3 秒时无法判断是否写入，跳过自动重贴，避免重复输入。

```json
{"cmd":"clipboard","id":3,"text":"明天见 👋"}
{"event":"copied","id":3,"ok":true}
{"cmd":"notify","message":"文字已复制，请手动粘贴"}
```

Linux 贴字失败时 `pasted` 的原因是 `unsupported`，复制失败回 `{"event":"copied","id":3,"ok":false,"reason":"unavailable"}`。Node 只在复制成功后提示已复制。通知为单向命令，无回执。系统通知不可用时提示仍送给悬浮条。

Linux 通过会话总线上的 `org.freedesktop.Notifications` 显示通知。服务不可用时报告 `none` 和 `no_notification_service`。有 `action` 时设置默认动作，点击后以该值作为 `click` 的 id。没有动作的通知和已关闭的通知不回报点击。

## 取选区

```json
{"cmd":"selection","id":4}
{"event":"selection","id":4,"text":"选中的字","via":"direct"}
{"cmd":"selection","id":5}
{"event":"selection","id":5,"text":"选中的字","via":"primary"}
{"cmd":"selection","id":6}
{"event":"selection","id":6,"text":"","via":null,"reason":"none"}
```

每个请求按 `id` 回一条 `selection` 事件。`ready` 中的 `level` 是启动时可用的最高等级。Linux 事件只带 `event`、`id`、`text`、`via` 和失败时的 `reason`，不发送 `rect` 和 `ms`。

| Linux 读取结果 | text | via | reason |
| --- | --- | --- | --- |
| AT-SPI 取到文字 | 选中文字 | `"direct"` | 省略 |
| 主选区取到文字 | 选中文字 | `"primary"` | 省略 |
| 接口可用但没读到文字 | `""` | `null` | `"none"` |
| 两种接口都不可用 | `""` | `null` | `"unavailable"` |

[Node 的 selection()](../src/app/helper.mjs) 返回 `{ text, rect, via, reason, ms }`，不带事件名和请求 id。

- `text` 只接受字符串，其他值按空串处理。有文字时 `reason` 为 `null`，空串时保留回执的原因，缺失或为 `null` 时取 `"none"`。
- `via` 保留任意字符串，其他值转为 `null`。仅当文字非空且 `rect` 的 `x`、`y`、`width`、`height` 都是有限数值时，才返回这四个坐标和尺寸字段。`ms` 为可选耗时，只接受有限数值。无效或缺失的 `rect`、`ms` 各自返回 `null`。
- 默认等 3.5 秒，超时由 Node 给出 `"timeout"`。请求时小帮手已停止或正在停止，或等待中小帮手退出，原因是 `"gone"`。这两种情况下 `text` 为 `""`，`rect`、`via` 和 `ms` 均为 `null`。

Linux 经会话总线的 `org.a11y.Bus.GetAddress` 连接 AT-SPI，查找活动窗口内的焦点对象，读取 Text 接口的第一个选区。没有结果时读 `QClipboard::Selection`。沿用小帮手的 `QT_WAYLAND_USE_DATA_CONTROL=1`，在支持 data-control 的 KWin 会话中允许无键盘焦点的进程读取 primary。全程不模拟复制，也不读取普通剪贴板。primary 可能保留上一次的选区。

Node 只比较最近听写中已完成的成品。去掉标点和空白后，统计单字和相邻字对的出现次数，用多重集 Dice 系数（两倍共有次数除以两边总次数）取最高分，至少 0.55，平分取较新一条。匹配成功后把原样选区和听写交给设置页共用的纠正流程。无匹配、无选区和无需记录时显示 notice。确认只接受当前一对的按钮动作，加入时沿用该次听写的收录词典。无悬浮条时全部记录到待处理并发通知。

纠正中重复按键无效。听写优先，开始听写时结束纠正，已生成但未确认的各对按记录处理，迟到的选区和模型回复丢弃。听写中忽略纠正键。

## 托盘

```json
{"cmd":"tray","tooltip":"当前场景：默认场景","items":[{"id":"toggle","label":"语音输入"},{"id":"scene:a","label":"默认场景","group":"scene","checked":true},{"id":"scene:b","label":"会议","group":"scene","checked":false},{"id":"open-settings","label":"打开设置页"},{"id":"quit","label":"退出 SpeakMore"}]}
{"event":"click","id":"scene:b"}
```

每次收到 tray 都替换整个菜单，按 items 顺序显示。id 是动作标识，label 是显示文字。可选 enabled 默认为 true。单选项带同一个 group 和布尔 checked，场景使用 scene 组，当前场景打勾。小帮手就绪和场景变动时由 Node 下发整表。点击后用 `click` 原样回报 id，Node 也接受旧的 `menu` 事件。`toggle` 与命令行相同，`open-settings` 和命令行 `settings` 一样用默认浏览器打开一次性链接，`quit` 退出主进程。

Linux 启动时检查 StatusNotifierWatcher 是否有宿主。没有宿主报 `no_tray_host`，Qt 无法提供托盘报 `no_system_tray`。两种情况均为 `none`，Node 跳过菜单下发，`speakmore status` 显示原因。

## 密钥存储

```json
{"cmd":"secretSet","id":6,"provider":"bailian","value":"example-only"}
{"event":"secret","id":6,"ok":true}
{"cmd":"secretGet","id":7,"provider":"bailian"}
{"event":"secret","id":7,"ok":true,"value":"example-only"}
{"cmd":"secretDelete","id":8,"provider":"bailian"}
{"event":"secret","id":8,"ok":true}
```

provider 是模型提供方 id。读取未保存的密钥返回 ok 为 true、value 为 null。删除不存在的密钥也算成功。钥匙串不可用或用户拒绝时回 `{"event":"secret","id":9,"ok":false,"reason":"unavailable"}`。不能打印消息内容。小帮手将 key 存入 Linux Secret Service、macOS 钥匙串或 Windows 凭据管理器。Node 不把密钥写入文件，也不另存密文。能力报告里 `secrets.available` 为 false 时直接拒绝保存，保存失败时不启用新 key。

内置模型提供方各用一把 key，同一家的转写和润色共用。转写自建服务和润色自建服务各有独立的地址和 key。**主进程优先使用非空环境变量中的 key**。环境变量未设置或去掉首尾空白后为空时，才向小帮手读取钥匙串里的 key。保存或删除钥匙串条目不改变环境变量。主进程在小帮手就绪后只为当前组合取 key，切换或检查模型时按需查询目标模型提供方。查询状态不遍历读取钥匙串，`status.keys` 只报告环境变量和已知的存储状态。

| provider | 环境变量 | 转写预设 | 润色预设 |
| --- | --- | --- | --- |
| bailian | BAILIAN_API_KEY | qwen3-asr-flash、qwen-audio-3.1-asr-flash | deepseek-v4.1-flash |
| deepseek | DEEPSEEK_API_KEY | — | deepseek-flash |
| openai | OPENAI_API_KEY | gpt-transcribe | 必填型号 ID |
| openrouter | OPENROUTER_API_KEY | — | 必填型号 ID |
| groq | GROQ_API_KEY | whisper-large-v3-turbo | — |
| siliconflow | SILICONFLOW_API_KEY | SenseVoiceSmall | — |
| custom-transcriber | SPEAKMORE_CUSTOM_TRANSCRIBER_API_KEY | 自填模型 | — |
| custom-polish | SPEAKMORE_CUSTOM_POLISH_API_KEY | — | 自填模型 |

默认用百炼的 `qwen3-asr-flash` 转写、`deepseek-v4.1-flash` 润色。`bailianRegion`（`SPEAKMORE_BAILIAN_REGION`）同时选择两者的地域，默认 `beijing`，也可填 `singapore`。请使用所选地域的 key。地址见[百炼地域和服务部署范围](https://help.aliyun.com/zh/model-studio/regions/)和[新加坡地域接入信息](https://www.alibabacloud.com/help/zh/model-studio/singapore-regional-access-information)。

`transcriber`（`SPEAKMORE_TRANSCRIBER`）和 `polish`（`SPEAKMORE_POLISH`）可写成 `provider/模型名`，有默认模型时可以只写 provider。OpenAI 和 OpenRouter 润色没有默认型号，必须填写 `openai/<型号 ID>` 或 `openrouter/<型号 ID>`。型号 ID 中可以包含斜杠。两种自建服务都可以写成 `custom/模型名`。转写使用 `customTranscriberUrl`（`SPEAKMORE_CUSTOM_TRANSCRIBER_URL`），润色使用 `customPolishUrl`（`SPEAKMORE_CUSTOM_POLISH_URL`）。地址填到 API 根路径，例如 `http://127.0.0.1:8080/v1`。兼容转写用 multipart 表单向 `/audio/transcriptions` 发送 WAV 和模型名。[硅基流动](https://docs.siliconflow.cn/docs/api/audio-transcriptions-post)发送完整的 `FunAudioLLM/SenseVoiceSmall`。所有润色请求使用 `/chat/completions`。

主进程运行时，`node bin/speakmore.mjs key [provider]` 从隐藏输入或标准输入读取 key，经控制命令 `set-key` 验证并保存。`key [provider] --forget` 经 `forget-key` 删除。省略 provider 时使用当前润色模型提供方。主进程未运行时这两个命令都会报错。切换模型时控制命令 `key-source` 只返回来源，不返回密钥。

## 从控制通道和测试驱动

`node bin/speakmore.mjs purge` 通过控制通道发出 `purge-keys`。主进程未运行时，命令行按相同路径启动临时小帮手，等待 v1 能力报告。密钥存储可用时，两种路径都会向小帮手发送 `secretDelete`，逐一删除上表所有条目和拆分前的 `custom` 条目。全部成功才算清除成功。

命令行关闭临时小帮手的标准输入并等待退出，或请求运行中的主进程停机。停机失败时保留文件并报错。小帮手启动失败、密钥存储不可用或无法确认全部删除时，命令行仍删除本程序的配置和数据目录，并提示手动处理钥匙串。

`node bin/speakmore.mjs toggle` 经已有控制通道发送一次切换，再运行一次结束录音。`status --json` 的 status.phase 为听写阶段，status.capabilities 为当前报告。完成时状态机已回 idle，悬浮条短暂显示 done。quit 由 `node bin/speakmore.mjs stop` 发出。

`TMPDIR=/tmp node --test test/app/daemon.test.mjs` 启动真实主进程。测试入口 `test/app/daemon-harness.mjs` 将 `HOME`、`XDG_CONFIG_HOME` 和 `XDG_DATA_HOME` 指向临时目录。测试脚本经独立的测试套接字操作假小帮手，模型请求由 `--import` 加载的假 fetch 在子进程内接收，不接触真实账号或网络。
