# 在 Fedora KDE、macOS 和 Windows 上开发

Node 主进程管理听写、转写、润色、设置页和存储。各平台的原生小帮手通过 JSON 行和独立的 PCM 通道接入。进程分工见 [ADR 0001](adr/0001-node-daemon-with-native-helpers.md)，消息格式见[小帮手协议](helper-protocol.md)。

## 准备环境

使用 [.node-version](../.node-version) 指定的 Node.js 大版本和 npm，与 [CI](../.github/workflows/ci.yml) 一致。运行时版本范围见 [package.json](../package.json) 的 `engines`。在独立检出的仓库根目录以普通用户运行 `npm ci`。若 `node_modules` 链接到已准备好的共享依赖目录，跳过这一步，避免覆盖共享依赖。以下命令均从仓库根目录执行。

### Fedora KDE Wayland（x86_64）

小帮手需要 CMake 3.21 以上、C++17 编译器、Make、内核头文件、pkg-config、Qt 6.5 以上（Gui、Widgets、DBus、Quick）、LayerShellQt 6.6 以上和 Wayland、PipeWire、libei（至少 1.6）、libsecret 的开发包。完整构建依赖见 [RPM spec](../packaging/rpm/speakmore.spec)。

```sh
npm run build:native       # 编译到 build/key-helper
TMPDIR=/tmp npm run check  # Biome、Node 单测、Linux 原生测试
```

桌面调试前先停止已安装的 `speakmore.service`。portal 注册需要安装与应用 ID 匹配的 `io.github.warrn666.VoiceInput.desktop`，可通过开发版 RPM 安装。

### macOS 14 及以上（Apple Silicon 和 Intel）

安装 Xcode 或命令行工具，需要 Swift 编译器和 macOS 14 以上 SDK。与 CI 一样使用短临时目录，避免控制套接字路径过长。macOS 使用下面三条原生命令，`npm run test:native` 在此平台会调用 Linux 脚本。

```sh
export TMPDIR=/tmp
npm run lint
npm test
bash native/mac/build.sh
bash native/mac/tests/core.sh
node --test native/mac/tests/smoke.mjs
```

构建脚本用 `lipo` 合并 arm64 和 x86_64。保留 `build/SpeakMoreHelper.app` 和指向其中可执行文件的 `build/key-helper` 符号链接。协议冒烟检查启动报告、回执和 EOF，无需授予桌面权限。手动调试时放行辅助功能、输入监控和麦克风。详见 [macOS 小帮手说明](../native/mac/README.md)。

### Windows 10/11（x64）

安装 Go 1.22 或更高版本，确保 `go` 在 PATH 中。CI 在检出前关闭 Git 的自动换行转换（`core.autocrlf=false`）。在 PowerShell 中运行以下命令。

```powershell
npm run lint
npm test
node scripts/dev/test-win.mjs
```

脚本依次运行 Go 测试、`go vet`、编译 `build/key-helper.exe`，并在 Windows 上通过 Node 管道验证启动报告、热键绑定和 EOF。Linux 上可用同一脚本交叉编译，实际子进程冒烟会跳过。

## 从源码运行

编译本平台的小帮手后，退出已安装的 SpeakMore，运行 `node src/app/main.mjs` 在前台调试。另开终端，从同一目录调用命令行。

```sh
npm start -- status --json  # 查看主进程、八项基础能力和锁定窗口支持
npm start -- settings       # 在默认浏览器打开一次性设置链接
npm start -- toggle         # 开始听写，再执行一次结束
npm start -- history        # 最近听写
npm start -- usage          # 用量
npm start -- stop           # 退出常驻进程
```

Linux 配置在 `${XDG_CONFIG_HOME:-$HOME/.config}/speakmore/`，最近听写、失败录音、模型和 `run/control.sock` 在 `${XDG_DATA_HOME:-$HOME/.local/share}/speakmore/`。若要隔离 Linux 文件，给两个终端设置相同的绝对路径。系统钥匙串仍由桌面会话共享，密钥和卸载验收请使用独立测试账号。

macOS 的配置和数据在 `~/Library/Application Support/SpeakMore/`，日志在 `~/Library/Logs/SpeakMore/`。Windows 的配置在 `%APPDATA%\SpeakMore`，数据和日志在 `%LOCALAPPDATA%\SpeakMore`，控制通道使用命名管道。用 `npm start -- config` 核对路径。

## 测试范围

- Node 测试运行 `test/**/*.test.mjs`。其中主进程集成测试使用临时用户目录、假小帮手和模拟的模型请求，覆盖听写、设置页接口和命令行。可用 `TMPDIR=/tmp node --test test/app/daemon.test.mjs test/app/settings.test.mjs` 单独验证前两项。
- Linux 原生测试（`TMPDIR=/tmp npm run test:native`）按需编译小帮手，检查无桌面时的协议和降级、跟手模式按键处理，并用独立 D-Bus 会话测试钥匙串、热键、托盘、通知和取选区。另需 `dbus-run-session`、`gdbus`、`gnome-keyring-daemon`、`xvfb-run`、`xauth` 和带 gi、Gio 的 Python 3。
- 真实麦克风、贴字、双屏悬浮条、键盘接管等按[宿主机清单](host-checklist.md)验收。

## 本地 RPM

安装 rpmbuild 和 spec 中的构建依赖后运行 `npm run rpm`。脚本从 `package.json` 取版本，在临时副本中用 `npm ci --omit=dev` 准备运行依赖。产物放在 `dist/rpm/`，主包为 `speakmore`，可选子包为 `speakmore-local-asr` 和 `speakmore-follow-mode`。同版本升级测试可用 `RPM_RELEASE=2 npm run rpm`。

有 Podman 时，用 `scripts/dev/rpm-smoke.sh ./dist/rpm/<主包文件名>.rpm` 在 Fedora 容器内验证安装、文件路径、版本和数据清除。用户服务的启动、升级和卸载见[宿主机清单](host-checklist.md)。打包决策见 [ADR 0002](adr/0002-fedora-rpm-via-copr.md)。

## macOS 和 Windows 测试版打包

在上述对应平台完成编译和测试后，在干净的测试账号中运行以下命令。打包脚本使用 `curl` 下载与当前 Node 补丁版一致的官方运行时，校验后随包附带，并在临时目录安装本机转写依赖。安装和卸载冒烟会实际修改测试账号的应用目录。

| 平台 | 构建与安装冒烟（按顺序） | v0.1.1 产物 |
| --- | --- | --- |
| macOS | `node scripts/build/installer.mjs`、`bash scripts/dev/smoke-macos.sh` | `dist/SpeakMore-0.1.1-universal.dmg` |
| Windows | `node scripts/build/installer.mjs`、`./scripts/dev/smoke-windows.ps1` | `dist/SpeakMore-0.1.1-x64-setup.exe` |

macOS 用 `hdiutil` 生成磁盘映像，冒烟脚本挂载后复制到 `~/Applications/SpeakMore.app`，同名应用已存在时退出。Windows 需在默认位置安装 Inno Setup 6，脚本用 `ISCC.exe` 构建当前用户安装程序。冒烟脚本检查开始菜单快捷方式，并在最后卸载和核对清理结果。两者都用随包 CLI 检查版本、启动、`status --json` 和停止。

## 发布

发版前可在 GitHub Actions 的 **CI → Run workflow** 选择待验证的分支，手动触发 `workflow_dispatch`。检查三个平台的安装冒烟和以下 artifact。手动触发不会创建 Release。

| Artifact | 内容 |
| --- | --- |
| `fedora-x86_64` | `speakmore`、`speakmore-local-asr`、`speakmore-follow-mode` 三个 RPM |
| `macos-universal` | Apple Silicon 和 Intel 通用的 `.dmg` |
| `windows-x64` | x64 安装程序 `.exe` |

Fedora 44 任务在一次性容器内运行，基础镜像不含 Podman。`scripts/dev/rpm-smoke.sh --in-container` 直接用 dnf 安装主包，检查文件路径和数据清除，确认可选子包没有随主包安装，并用系统 Node 核对命令行版本和 RPM 版本。此选项会修改当前系统，本地请用上面的 Podman 方式。

推送与 `package.json` 版本一致的 `vX.Y.Z` 标签即可发布。CI 去掉标签的 `v` 作为 RPM 版本，版本不一致时停止构建。三个平台的任务都通过后，CI 将全部安装包附到同一个 GitHub 正式版 **SpeakMore vX.Y.Z**。macOS 和 Windows 安装包仍为未签名的测试版，macOS 未公证。CI 不验证真实桌面的授权、录音和写回，见 [ADR 0003](adr/0003-macos-windows-beta-in-patch-release.md)。

## 目录

| 路径 | 职责 |
| --- | --- |
| `bin/`、`src/cli/` | 命令行入口与子命令 |
| `src/app/` | 常驻进程、听写状态机、小帮手通信与密钥管理 |
| `src/app/settings-server.mjs`、`src/app/settings-api.mjs` | 本机回环地址上的设置页服务、一次性令牌和设置接口 |
| `src/renderer/settings/` | 设置页的 HTML、样式和交互 |
| `src/server/`、`src/models/` | 转写、润色、模型提供方和本机模型 |
| `src/storage/`、`src/vocabulary/`、`src/usage/` | 本机存储、专有词典和用量 |
| `native/linux/` | C++ 和 Qt 6 小帮手、悬浮条 QML 与 CMake 配置 |
| `native/mac/`、`native/win/` | macOS Swift 小帮手与 Windows Go 小帮手 |
| `packaging/rpm/` | spec、用户服务、桌面入口和跟手模式 udev 规则 |
| `scripts/build/`、`scripts/dev/`、`test/` | 构建脚本、开发验证工具和 Node 测试 |
