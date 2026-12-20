# SpeakMore 开发指引

[SpeakMore](https://github.com/warrn666/Speak-more) 把成品写回开始听写时的窗口，支持 Fedora KDE Wayland、macOS 和 Windows（后两者为测试版）。先读[术语表](GLOSSARY.md)，在代码、测试和界面中区分「转写」「润色」与「整理」。涉及架构取舍时，先查[决策记录](docs/adr/)，术语与决策的维护约定见[领域文档](docs/agents/domain.md)。

## 按改动定位入口

- **听写流程**从 `src/app/dictation.mjs` 开始。Node.js 主进程在录音结束时确定场景，`src/server/` 负责转写和润色，`src/app/delivery.mjs` 负责投递成品。改命令行从 `bin/speakmore.mjs` 和 `src/cli/` 进入。
- **设置页**由 `src/app/settings-server.mjs` 在回环地址提供，页面在 `src/renderer/settings/`。改交互前读[产品原则](docs/PRODUCT.md)和[界面规范](docs/desktop-ui-spec.md)，颜色复用 `src/themes/`。
- **桌面集成**由 `native/linux/`（C++17、Qt 6）、`native/mac/`（Swift）和 `native/win/`（Go）的小帮手负责。改热键、录音或 QML 悬浮条时，对照[小帮手协议](docs/helper-protocol.md)核对 Node 和原生两端的消息及能力降级。
- **打包**见 [RPM spec](packaging/rpm/speakmore.spec) 和[测试版安装包脚本](scripts/build/installer.mjs)。三个平台的安装包（Fedora RPM、macOS `.dmg`、Windows `.exe`）都由 CI 在打 `v*` tag 时发到 GitHub Releases，没有 COPR。保持应用 ID `io.github.warrn666.VoiceInput` 不变，已有的热键绑定和桌面授权依赖它。

## 运行与验证

首次配置环境、查目录或打 RPM 时读[开发指南](docs/development.md)。下表命令适用于 Fedora，macOS 和 Windows 的构建与测试见开发指南。

| 任务 | 命令 |
| --- | --- |
| 编译小帮手后前台调试 | `npm run build:native`，再运行 `node src/app/main.mjs` |
| 从另一终端检查能力 | `npm start -- status --json` |
| 单测设置页接口 | `TMPDIR=/tmp node --test test/app/settings.test.mjs` |
| 检查格式并运行 Node 和原生测试 | `TMPDIR=/tmp npm run check` |

本机只能验证 Linux。改了 `native/mac`、`native/win` 或按平台分派的代码，就把 `ticket/` 开头的分支推到 GitHub，它会自动跑三平台检查；要连安装包冒烟一起验证，用 `gh workflow run ci.yml --ref <分支>`。

行为改动先用可复现的测试覆盖，再验证修复。涉及真实设备或桌面授权时，按 [Fedora 验收清单](docs/host-checklist.md)记录实测结果和未测项。

提交和 PR 见[贡献指南](CONTRIBUTING.md)。读写 GitHub Issues 时按[工单指南](docs/agents/issue-tracker.md)确认目标仓库，分类时查[标签表](docs/agents/triage-labels.md)。
