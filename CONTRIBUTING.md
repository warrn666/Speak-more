# 参与 SpeakMore

请在 [GitHub Issues](https://github.com/warrn666/Speak-more/issues) 报告问题或讨论新功能。按[问题模板](https://github.com/warrn666/Speak-more/issues/new?template=bug_report.yml)填写系统和版本、芯片、安装方式、SpeakMore 版本、脱敏后的 `speakmore status --json` 输出、复现步骤、预期和实际结果。请用测试样文复现，分享日志或截图前移除密钥、设置链接、令牌和私人听写内容。

## 本地开发

推荐 Fedora KDE Wayland（x86_64），Node.js 版本见 [.node-version](.node-version)。按[开发指南](docs/development.md)准备 npm、CMake、C++17、Qt 6 和无头测试依赖。可在 [CI 配置](.github/workflows/ci.yml)查看完整的 Fedora 软件包列表。

macOS 和 Windows 的构建与测试命令见[开发指南](docs/development.md)。在 Fedora 上，在新克隆的仓库根目录中以普通用户运行以下命令。

```sh
npm ci
npm run build:native
npm run lint
TMPDIR=/tmp npm test
TMPDIR=/tmp npm run test:native
```

最后三步也可用 `TMPDIR=/tmp npm run check` 一次执行。想在推送前复现 CI（同一个 Fedora 容器、官方 Node、普通用户），运行 `bash scripts/dev/ci-local.sh`，需要 Podman。热键、录音和文字写入等桌面行为还需按[实机清单](docs/host-checklist.md)验证。

## 提交与 PR

- 每个提交聚焦一项改动，标题写清改了什么。修复缺陷时附上能复现问题的测试。
- PR 关联相关 Issue，说明用户能看到的变化、验证命令和结果，标明未测的桌面环境。界面改动请附浅色和深色截图，术语按[术语表](GLOSSARY.md)统一。
