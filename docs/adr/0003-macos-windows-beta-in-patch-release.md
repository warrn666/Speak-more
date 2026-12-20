# macOS 和 Windows 以测试版随 v0.1.1 发布：不签名、自带 Node、不做真机验收

v0.1.1 起同时发 macOS（14+，Apple Silicon 与 Intel）和 Windows（10/11 x64）版，和 Linux 版用同一个版本号，不另开大版本。两个新平台的安装包标为测试版，发在 GitHub Releases：macOS 是 `.dmg`，Windows 是安装程序，都随包附带 Node 运行时。不做代码签名和公证，README 写清首次打开时如何放行。作者没有 Mac 和 Windows 真机，发布门槛是 GitHub Actions 上编译通过、单测通过、小帮手能启动并报告能力；运行问题请用户让自己的 agent 修或提 issue。小帮手按 ADR 0001 从上游的 Swift 和 Go 版改起。Fedora 照旧从 GitHub Releases 下载 RPM，属于正式版。

## Considered Options

- **跨平台另开 v0.2.0**：作者认为三个平台本来就该支持，不值得为此开大版本。
- **签名并公证**：苹果开发者账号每年 99 美元，Windows 证书也要付费；开源项目不愿为此花钱，用户多了再议。
- **等有真机验收再发**：作者没有设备，也不打算花时间测；与其不发，不如标测试版收反馈。
- **Mac/Windows 也用系统 Node**：两个平台上没有统一的包管理器提供 Node，要求用户自装门槛太高，所以和 ADR 0002 的 Linux 做法相反，随包附带。

## Consequences

- 首次打开会被 Gatekeeper 和 SmartScreen 拦截，用户要手动放行。
- 新平台的缺陷主要靠用户反馈发现，issue 模板要问清系统版本和芯片。
- 跟手模式只在 Linux 上有：Mac 和 Windows 的系统热键本来就能单按修饰键。
- 本机转写在三个平台都用 transcribe-cpp 的预编译包（`darwin-arm64-metal`、`darwin-x64-cpu`、`win32-x64-cpu-vulkan`）。
- Mac 和 Windows 包里的 Node 安全更新要随发版跟进。
