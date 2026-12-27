# SpeakMore

SpeakMore 把口述内容转写、润色，再将成品写回开始听写时的窗口。支持 Fedora KDE（Wayland），另有 macOS 和 Windows 测试版。

[English](README.en.md) · [安装](#安装) · [GitHub Releases](https://github.com/warrn666/Speak-more/releases) · [参与开发](CONTRIBUTING.md)

| 模型提供方 · 浅色 | 润色风格 · 深色 |
| :---: | :---: |
| ![在设置页分别选择转写和润色模型，查看录音和文字的去向](docs/images/settings-light.png) | ![在设置页查看聊天、正式书面、笔记和技术语境四种润色风格预设](docs/images/settings-dark.png) |

## 功能亮点

- **按场景切换写法。** 回消息时保留口语，写会议笔记时分条列出要点。每个场景都能搭配一种润色风格和多本专有词典。
- **纠正专有词。** 人名或产品名写错了，改好后选中整段成品，按热键纠正。由你决定哪些写法加入词典。
- **自己选模型。** 可以在本机或云端转写，单独选择润色模型，也可以填入兼容的自建服务地址。

## 安装

### Fedora KDE Wayland（x86_64）

从 [GitHub Releases](https://github.com/warrn666/Speak-more/releases) 下载主包 `speakmore` 的 RPM。把本次发布的 RPM 放进一个空目录，在该目录打开终端，运行以下命令。

```sh
sudo dnf install ./speakmore-[0-9]*.x86_64.rpm
```

升级时，从 GitHub Releases 下载新版本的 RPM，放进新的空目录，用同样的命令安装。

从应用菜单启动 SpeakMore。按 KDE 提示确认全局热键，并允许远程桌面门户使用键盘来写入文字。麦克风不可用时，检查输入设备和 PipeWire 服务。

主包支持云端转写。需要以下功能时，从同一次发布下载版本和发行号都与主包一致的子包，用 `sudo dnf install ./子包文件名.rpm` 安装。

| 可选子包 | 用途 |
| --- | --- |
| `speakmore-local-asr` | 安装 CPU 和 Vulkan 库。在「模型提供方 → 转写」选择「本机转写」，下载模型并保存。 |
| `speakmore-follow-mode` | 安装键盘和 uinput 的 udev 规则。**当前座位用户运行的所有程序都能读取和模拟按键，关闭跟手模式也不会撤销权限。** 安装后重新插拔键盘或重新登录，再在设置页开启「跟手模式」。 |

### macOS 14 及以上（Apple Silicon 和 Intel，测试版）

1. 从 [GitHub Releases](https://github.com/warrn666/Speak-more/releases) 下载 `SpeakMore-0.1.1-universal.dmg`，打开后将 SpeakMore 拖到「应用程序」。
2. 应用未签名、未公证。确认下载来源可信后，首次打开时右键点击 SpeakMore，选「打开」。如果 Gatekeeper 仍拦截，可在「系统设置 → 隐私与安全性」中[允许打开](https://support.apple.com/guide/mac-help/mh40616/mac)，或在终端执行 `xattr -dr com.apple.quarantine /Applications/SpeakMore.app` 后重试。
3. 在「系统设置 → 隐私与安全性」中为 SpeakMore 放行「辅助功能」「输入监控」和「麦克风」，以便写入文字、监听热键和录音。

### Windows 10/11（x64，测试版）

1. 从 [GitHub Releases](https://github.com/warrn666/Speak-more/releases) 下载并运行 `SpeakMore-0.1.1-x64-setup.exe`。安装程序未签名。若 SmartScreen 拦截，确认来源可信后选择「更多信息 → 仍要运行」。
2. 为当前用户安装后，从开始菜单启动 SpeakMore。在「设置 → 隐私和安全性 → 麦克风」（Windows 10 为「设置 → 隐私 → 麦克风」）允许桌面应用访问麦克风。

### 测试版说明

macOS 和 Windows 安装包自带 Node.js 和本机转写运行库。作者没有 Mac 或 Windows 电脑，未做真机验收。CI 只做编译、单测和小帮手协议冒烟，打包时另检查安装后的启动和状态。真实桌面上的热键、授权、录音和写入效果仍需验证。遇到问题可以让自己的 agent 协助修复，或按[问题模板](https://github.com/warrn666/Speak-more/issues/new?template=bug_report.yml)提 issue。提交前请删除密钥和私人内容。

## 快速上手

1. 首次启动默认启用「登录时启动」，可在设置页关闭。以后可从菜单栏、托盘或用 `speakmore settings` 打开设置页。
2. **推荐配置**　首次引导中可选阿里云百炼，用 `qwen3-asr-flash` 转写、`deepseek-v4.1-flash` 润色。选与密钥匹配的地域，两步共用一把 API 密钥。也可分别选择其他模型提供方，或在本机转写。
3. 把光标放进输入框，按下表中的听写热键开始说话。悬浮条显示场景和音量，不抢焦点。再按一次或点 ✓ 结束录音。SpeakMore 使用录音结束时的场景，整理完成后写入成品。

| 平台 | 听写 | 纠正 |
| --- | --- | --- |
| Fedora KDE（门户建议键） | `Meta+H` | `Meta+Shift+H` |
| Linux 跟手模式（默认键） | 右 Alt | 右 Alt+空格 |
| macOS | 右 Option | 右 Option+空格 |
| Windows | 右 Alt | 右 Alt+空格 |

![录音中的悬浮条，左侧取消，中间显示声波，右侧确认](docs/images/recording.png)

**锁定窗口**　三平台默认开启「热键 → 锁定开始听写时的窗口」。中途切窗，SpeakMore 会切回原窗口写入，再把焦点还给你。锁定只到窗口，无法固定窗口内的输入框。原窗口已关闭或写回失败时，成品会复制到剪贴板并通知你。关闭该项或系统不支持时，成品写入结束时有焦点的位置。

**取消听写**　录音时点 ✕。使用 KDE 门户热键时，也可在开始录音时按住听写热键满 2 秒再松开。macOS 录音时还可按 Esc。进入「正在整理」后无法取消。

**纠正**　先改好错词，只选中这一次听写的完整成品，再按纠正热键。看到「听错的写法 → 正确写法」时，核对右边的词。取不到选区或找不到对应成品时，也可以在「最近听写」里找到那一次，点「纠正」。

- **加入词典**　更新原听写场景的收录词典，供以后的听写使用。原成品保留。
- **稍后处理**　仅暂存到「待处理」。悬浮条 12 秒后也会自动暂存。在「待处理」核对两种写法和收录词典，点「加入词典」才会收录。
- **以后忽略**　不再提出这一对写法。可在「待处理 → 忽略名单」逐条恢复提示。

macOS 悬浮条和设置页使用以上按钮名称，Windows 和 Linux 悬浮条上对应「加入」「记录」「忽略」。

**热键**　以设置页「热键」显示的绑定为准。KDE 可在系统设置中另行绑定取消听写和切换场景。**跟手模式仅限 Linux**，macOS 和 Windows 原生支持单按修饰键。跟手模式下录音时按住听写键满 2 秒作废，同时按 `Esc+Backspace+Enter` 紧急退出跟手模式。

## 隐私与数据

在设置页打开「模型提供方」，顶部会显示录音和文字的去向。

- **录音**　云端转写会把录音发给所选的转写模型提供方。选择本机转写时，录音留在本机。支持专有词典的转写模型还可能收到词条的标准写法。
- **文字**　润色模型提供方会收到转写原文、润色风格指令和适用的词条。本机转写也要经过这一步。纠正时，若只改了标点或空白，可在本机认出 `Speak More → SpeakMore`、`C → C#` 等单个术语的改动。其余改动会把原成品和改后全文交给该次听写的润色模型比对，请勿一并选入其他文字。
- **本机存储**　API 密钥保存在系统钥匙串或 Windows 凭据管理器中。「最近听写」保留最近 20 次听写，含失败的听写。失败录音留在本机供重试。「用量」记录调用次数、音频时长、token 数和等待时间，不含听写文字。

## 团队共用专有词典

在设置页打开「专有词典」，点击词典旁的「导出 JSON」，把文件发给团队成员。一个文件就是一本专有词典，包含标准写法和常被听成的写法，命中数据仅存本机。

点击「导入」可下载 JSON 和 CSV 模板。在 Excel 里，第一列写标准写法，后面每列写一种常被听成的写法。也支持单列 CSV 和一行一个词的文本。选择已有词典或输入新词典名称，选择文件后点击「预览」。确认前核对新增、删除、改动数量和跳过的无效行。CSV 按行号、JSON 按词条序号列出，从 1 开始。

**导入会覆盖整本目标词典。** 文件中没有的词条会删除，标准写法未变的词条保留本机命中数据。点击「恢复备份」可恢复上次覆盖前的词条和命中数据，此后的修改也会撤销。新建的专有词典可在「场景」中启用。

```sh
speakmore dict export team.json --book 开发
speakmore dict import team.json --new 开发
speakmore dict import team.json --book 开发 --yes
```

命令行默认操作第一本专有词典。导出时省略文件名会在终端输出 JSON。导入总会显示预览，脚本中可加 `--yes` 跳过确认。

## 让 AI 整理专有词典

在导入窗口点击「复制给 AI 的说明」，或将以下内容发给自己的 AI。核对生成的 JSON 后再导入。

```text
请从当前项目的源码和文档中找出听写时容易听错的专有名词、产品名和术语，按项目中的标准写法去重，保留大小写和标点。只输出一本 SpeakMore 专有词典的 JSON，格式标识 format 为 "speakmore-dictionary"，版本号 version 为 1。entries 中每个词条的 standard 是标准写法，misheard 是常被听成的写法组成的字符串数组，没有把握时用空数组。最多 5000 个词条，每种写法最多 50 个字符。不要包含命中数据、密钥或个人信息。示例如下
{"format":"speakmore-dictionary","version":1,"entries":[{"standard":"SpeakMore","misheard":["Speak More","斯皮克莫"]},{"standard":"KDE","misheard":[]}]}
```

## 命令行

用 `speakmore status --json` 查看状态。按安装位置选择命令，下文的 `speakmore` 也可换成对应路径。

- Fedora　`speakmore status --json`
- macOS　`/Applications/SpeakMore.app/Contents/MacOS/speakmore status --json`
- Windows（PowerShell）　`& "$env:LOCALAPPDATA\Programs\SpeakMore\speakmore.cmd" status --json`

用 `speakmore key bailian` 在隐藏输入提示下填写密钥。运行 `speakmore help` 查看完整用法。

<details>
<summary>命令速查</summary>

| 命令 | 用途 |
| --- | --- |
| `speakmore` 或 `speakmore start` | 启动后台进程，已运行时显示状态 |
| `speakmore --desktop` | 从桌面入口启动，Linux 通过 systemd 用户服务启动 |
| `speakmore stop` / `speakmore restart` | 停止或重启后台进程 |
| `speakmore status [--json]` | 查看运行状态、密钥状态和小帮手能力 |
| `speakmore settings` | 在默认浏览器打开设置页 |
| `speakmore toggle` | 开始听写或结束录音 |
| `speakmore history [-n 条数] [--json]` | 按时间倒序查看最近听写，最多保留 20 次，含失败的听写 |
| `speakmore usage [--json]` | 按模型提供方和型号查看本月与累计用量 |
| `speakmore dict [--json]` | 查看专有词典中的标准写法 |
| `speakmore dict add <词>…` / `speakmore dict remove <词>…` | 添加或删除词条 |
| `speakmore dict export [<文件>] [--book <名称>]` | 导出一本专有词典为 JSON |
| `speakmore dict import <文件> [--book <名称>] [--yes]` | 预览 JSON、CSV 或文本并覆盖，改用 `--new <名称>` 可新建词典 |
| `speakmore transcriber [<模型>]` | 查看或切换转写模型，自建服务用 `custom/<模型> --url <地址>` |
| `speakmore transcriber download <模型>` / `speakmore transcriber cancel <模型>` | 下载本机模型或取消下载 |
| `speakmore transcriber delete <模型> [--yes]` | 删除未在使用的本机模型 |
| `speakmore transcriber check [<模型>] [--url <地址>]` | 检测转写模型 |
| `speakmore polish [<模型提供方>[/<模型>]]` | 查看或切换润色模型，自建服务用 `custom/<模型> --url <地址> [--params <JSON>]` |
| `speakmore polish check [<模型提供方>[/<模型>]]` | 检测润色模型，自建服务可带相同选项 |
| `speakmore key [<模型提供方>]` | 保存或更换密钥，默认使用当前润色模型提供方 |
| `speakmore key --forget [<模型提供方>]` | 删除已保存的密钥 |
| `speakmore config` | 查看设置和文件路径 |
| `speakmore config set <名称> <值>` / `speakmore config unset <名称>` | 修改一项设置或恢复默认值 |
| `speakmore theme [名称]` | 查看或切换主题 |
| `speakmore logs [-n 行数] [-f]` | 查看命令行启动的进程日志，`-f` 持续跟踪 |
| `speakmore purge` | **立即清除数据**。尝试删除钥匙串中的密钥，停止进程并删除配置和数据目录。若提示密钥可能残留，请在钥匙串中手动删除。 |
| `speakmore help` / `speakmore --version` | 查看帮助或版本 |

</details>

## 常见问题

**按热键没反应？** 运行 `speakmore status --json` 检查进程和热键状态。在设置页「热键」核对实际绑定，在 KDE 系统设置中补全绑定，或在 macOS 检查辅助功能和输入监控权限。

**输入框里没有文字？** 如果收到已复制的提示，在目标输入框手动粘贴。转写或润色失败且录音仍在时，可在「最近听写」点「重试」。重试使用当前场景和模型提供方，成功后将成品复制到剪贴板。

**登录后没有启动？** 先检查设置页的「登录时启动」。在 Fedora 上用 `systemctl --user status speakmore.service` 查看用户服务状态，用 `journalctl --user -u speakmore.service -b` 查看本次开机的日志。

## 开发与贡献

从[贡献指南](CONTRIBUTING.md)了解如何报告问题、提交改动。三平台的源码运行、测试和打包见[开发指南](docs/development.md)，桌面集成验证见 [Fedora 实机验收清单](docs/host-checklist.md)。

## 许可与致谢

SpeakMore 采用 [MIT 许可](LICENSE)。感谢 Zephyr Huang 和 [zephyr4123/speakmore](https://github.com/zephyr4123/speakmore) 的贡献者。本项目从上游 0.21.0（提交 `176d619`）分叉，独立开发。
