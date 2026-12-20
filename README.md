# SpeakMore

SpeakMore 是一款适用于 Fedora KDE（Wayland）的语音输入工具，能把口述内容转写、润色并写入光标处。

[English](README.en.md) · [下载 RPM](https://github.com/warrn666/Speak-more/releases) · [参与开发](CONTRIBUTING.md)

| 模型提供方 · 浅色 | 润色风格 · 深色 |
| :---: | :---: |
| ![在设置页分别选择转写和润色模型，查看录音和文字的去向](docs/images/settings-light.png) | ![在设置页查看聊天、正式书面、笔记和技术语境四种润色风格预设](docs/images/settings-dark.png) |

## 功能亮点

- **按场景切换写法。** 回消息时保留口语，写会议笔记时分条列出要点。每个场景都能搭配一种润色风格和多本专有词典。
- **纠正专有词。** 人名或产品名写错了，改好后选中整段成品，按热键纠正。由你决定哪些写法加入词典。
- **自己选模型。** 可以在本机或云端转写，单独选择润色模型，也可以填入兼容的自建服务地址。

## 安装

在 **Fedora KDE Wayland（x86_64）** 上，从 [GitHub Releases](https://github.com/warrn666/Speak-more/releases) 下载主包 `speakmore`。把本次发布的 RPM 放进一个空目录，在该目录打开终端，运行以下命令。

```sh
sudo dnf install ./speakmore-[0-9]*.x86_64.rpm
```

主包支持云端转写。需要以下功能时，从同一次发布下载版本和发行号都与主包一致的子包，用 `sudo dnf install ./子包文件名.rpm` 安装。

| 可选子包 | 用途 |
| --- | --- |
| `speakmore-local-asr` | 安装 CPU 和 Vulkan 库。在「模型提供方 → 转写」选择「本机转写」，下载模型并保存。 |
| `speakmore-follow-mode` | 安装键盘和 uinput 的 udev 规则。**当前座位用户运行的所有程序都能读取和模拟按键，关闭跟手模式也不会撤销权限。** 安装后重新插拔键盘或重新登录，再在设置页开启「跟手模式」。 |

## 快速上手

1. 从应用菜单启动 **SpeakMore**。按 KDE 提示确认全局热键，并允许远程桌面门户使用键盘来写入文字。首次启动默认启用「登录时启动」，可在设置页关闭。
2. 按首次引导填写自己的 API 密钥。转写和润色默认都用阿里云百炼，选择与密钥匹配的区域，一把密钥即可。以后可从托盘选择「打开设置页」，或运行 `speakmore settings`。
3. 把光标放进输入框，按 `Meta+H` 开始说话。屏幕底部的悬浮条显示场景和音量，不抢走输入焦点。再按一次热键或点右侧 ✓ 结束录音。SpeakMore 使用录音结束时的场景。悬浮条从「正在整理」变为「已写好」时，成品就写进了输入框。

![录音中的悬浮条，左侧取消，中间显示声波，右侧确认](docs/images/recording.png)

**取消听写**　录音时点左侧 ✕，或在开始录音时按住听写热键满 2 秒再松开。进入「正在整理」后无法取消。默认情况下 Esc 仍由当前应用处理。

**纠正**　选中改好的整段成品，按 `Meta+Shift+H`。对每项纠错选择「加入」「记录」或「忽略」。「加入」会更新这次听写所用场景的收录词典，「记录」会留到「待处理」中供你稍后决定。

**热键**　以上是 KDE 全局快捷键门户的建议键，以设置页「热键」显示的绑定为准。取消听写和切换场景可在 KDE 系统设置中另行绑定。开启跟手模式后，默认单按右 Alt 听写，右 Alt+空格纠正，录音时按住右 Alt 满 2 秒作废。遇到键盘异常，同时按 `Esc+Backspace+Enter` 紧急退出跟手模式。

## 隐私与数据

在设置页打开「模型提供方」，顶部会显示录音和文字的去向。

- **录音**　云端转写会把录音发给所选的转写模型提供方。选择本机转写时，录音留在本机。支持专有词典的转写模型还可能收到词条的标准写法。
- **文字**　润色模型提供方会收到转写原文、润色风格指令和适用的词条。本机转写也要经过这一步。纠正时，原成品和改好的文字会交给该次听写使用的润色模型比对。
- **本机存储**　API 密钥保存在系统钥匙串中。「最近听写」保留最近 20 次听写，含失败的听写。失败录音留在本机供重试。「用量」记录调用次数、音频时长、token 数和等待时间，不含听写文字。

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

安装 RPM 后可直接运行 `speakmore`。用 `speakmore status --json` 查看状态，用 `speakmore key bailian` 在隐藏输入提示下填写密钥。运行 `speakmore help` 查看完整用法。

<details>
<summary>命令速查</summary>

| 命令 | 用途 |
| --- | --- |
| `speakmore` 或 `speakmore start` | 启动后台进程，已运行时显示状态 |
| `speakmore --desktop` | 通过 systemd 启动用户服务，与应用菜单入口相同 |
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

**按热键没反应？** 运行 `speakmore status --json` 检查进程和热键状态。在设置页「热键」核对实际绑定，缺少的绑定可在 KDE 系统设置中补上。

**输入框里没有文字？** 如果收到已复制的提示，在目标输入框手动粘贴。转写或润色失败且录音仍在时，可在「最近听写」点「重试」。重试使用当前场景和模型提供方，成功后将成品复制到剪贴板。

**登录后没有启动？** 用 `systemctl --user status speakmore.service` 查看用户服务状态，用 `journalctl --user -u speakmore.service -b` 查看本次开机的日志。

## 开发与贡献

从[贡献指南](CONTRIBUTING.md)了解如何报告问题、提交改动。源码运行、测试和 RPM 构建见[开发指南](docs/development.md)，桌面集成验证见 [Fedora 实机验收清单](docs/host-checklist.md)。

## 许可与致谢

SpeakMore 采用 [MIT 许可](LICENSE)。感谢 Zephyr Huang 和 [zephyr4123/speakmore](https://github.com/zephyr4123/speakmore) 的贡献者。本项目从上游 0.21.0（提交 `176d619`）分叉，独立开发 Fedora KDE 版。
