# 在 Fedora KDE 上开发

Node 主进程管理听写、转写、润色、设置页和存储。Linux 小帮手通过 JSON 行和独立的 PCM 通道接入 KDE Wayland。进程分工见 [ADR 0001](adr/0001-node-daemon-with-native-helpers.md)，消息格式见[小帮手协议](helper-protocol.md)。

## 从源码运行

在 Fedora x86_64 上准备 Node.js 和 npm。运行 SpeakMore 要 Node 22.13 以上；跑测试要 [.node-version](../.node-version) 写的版本，CI 也读这个文件。小帮手需要 CMake 3.21 以上、C++17 编译器、Make、内核头文件、pkg-config、Qt 6.5 以上（Gui、Widgets、DBus、Quick）、LayerShellQt 6.6 以上和 Wayland、PipeWire、libei（至少 1.6）、libsecret 的开发包。完整构建依赖见 [RPM spec](../packaging/rpm/speakmore.spec)。

在独立检出的仓库根目录执行以下命令。若 `node_modules` 链接到共享依赖目录，跳过第一步，避免覆盖共享依赖。

```sh
npm ci
npm run build:native       # 编译到 build/key-helper
node src/app/main.mjs      # 在前台运行常驻进程
```

桌面调试前先停止已安装的 `speakmore.service`，确保只运行一份主进程。portal 注册需要安装与应用 ID 匹配的 `io.github.warrn666.VoiceInput.desktop`，可通过开发版 RPM 安装。另开终端，从同一目录调用命令行。

```sh
npm start -- status --json  # 查看主进程和八项能力
npm start -- settings       # 在默认浏览器打开一次性设置链接
npm start -- toggle         # 开始听写，再执行一次结束
npm start -- history        # 最近听写
npm start -- usage          # 用量
npm start -- stop           # 退出常驻进程
```

配置在 `${XDG_CONFIG_HOME:-$HOME/.config}/speakmore/`，最近听写、失败录音、模型和 `run/control.sock` 在 `${XDG_DATA_HOME:-$HOME/.local/share}/speakmore/`。若要隔离文件，给两个终端设置相同的绝对路径。系统钥匙串仍由桌面会话共享，密钥和卸载验收请使用独立测试账号。

## 测试

```sh
TMPDIR=/tmp npm run check         # 依次执行下列三项，遇到失败即停止
npm run lint                      # biome check .
TMPDIR=/tmp npm run test:unit     # npm test 也运行这一组
TMPDIR=/tmp npm run test:native   # 等价于 TMPDIR=/tmp node scripts/dev/test-linux.mjs
```

- Node 测试运行 `test/**/*.test.mjs`。其中主进程集成测试使用临时 XDG 目录、假小帮手和模拟的模型请求，覆盖听写、设置页接口和命令行。可用 `TMPDIR=/tmp node --test test/app/daemon.test.mjs test/app/settings.test.mjs` 单独验证前两项。
- Linux 测试按需编译小帮手，检查无桌面时的协议和降级、跟手模式按键处理，并用独立 D-Bus 会话测试钥匙串、热键、托盘、通知和取选区。另需 `dbus-run-session`、`gdbus`、`gnome-keyring-daemon`、`xvfb-run`、`xauth` 和带 gi、Gio 的 Python 3。
- 真实麦克风、贴字、双屏悬浮条、键盘接管等按[宿主机清单](host-checklist.md)验收。

## 本地 RPM

安装 rpmbuild 和 spec 中的构建依赖后运行 `npm run rpm`。脚本从 `package.json` 取版本，在临时副本中用 `npm ci --omit=dev` 准备运行依赖。产物放在 `dist/rpm/`，主包为 `speakmore`，可选子包为 `speakmore-local-asr` 和 `speakmore-follow-mode`。同版本升级测试可用 `RPM_RELEASE=2 npm run rpm`。

有 Podman 时，用 `scripts/dev/rpm-smoke.sh ./dist/rpm/<主包文件名>.rpm` 在 Fedora 容器内验证安装、文件路径、版本和数据清除。用户服务的启动、升级和卸载见[宿主机清单](host-checklist.md)。打包决策见 [ADR 0002](adr/0002-fedora-rpm-via-copr.md)。

## 目录

| 路径 | 职责 |
| --- | --- |
| `bin/`、`src/cli/` | 命令行入口与子命令 |
| `src/app/` | 常驻进程、听写状态机、小帮手通信与密钥管理 |
| `src/app/settings-server.mjs`、`src/app/settings-api.mjs` | 本机回环地址上的设置页服务、一次性令牌和设置接口 |
| `src/renderer/settings/` | 设置页的 HTML、样式和交互 |
| `src/server/`、`src/models/` | 转写、润色、模型提供方和本机模型 |
| `src/storage/`、`src/vocabulary/`、`src/usage/` | XDG 存储、专有词典和用量 |
| `native/linux/` | C++ 和 Qt 6 小帮手、悬浮条 QML 与 CMake 配置 |
| `packaging/rpm/` | spec、用户服务、桌面入口和跟手模式 udev 规则 |
| `scripts/build/`、`scripts/dev/`、`test/` | 构建脚本、开发验证工具和 Node 测试 |
