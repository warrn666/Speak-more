# Linux 上只出 RPM，经 COPR 发布，不用 Flatpak

> Fedora RPM 目前通过 GitHub Releases 分发。

本文仅涉及 Linux。macOS 和 Windows 的测试版分发见 [ADR 0003](0003-macos-windows-beta-in-patch-release.md)。

Fedora 上只发 x86_64 的 RPM，放在自己的 COPR 仓库里，用户启用一次后跟着 dnf 更新；程序本身不检查新版本。Node 用系统的 `nodejs`，npm 依赖在构建时打进包里。本机转写的原生库和跟手模式的 udev 规则各拆成一个可选子包，默认都不装：前者体积大且本机转写默认不启用，后者会让会话里任何程序都能读写所有按键。

## Considered Options

- **Flatpak / Flathub**（桌面应用常见的默认做法）：沙盒里拿不到 ext-data-control 和 evdev，跟手模式的 udev 规则也装不进去；本机转写要用宿主机的 Vulkan 与 NVIDIA 驱动，在 Flatpak 里要靠 GL 扩展另行匹配驱动版本。
- **AppImage 或 tarball 加 `install.sh`**（上游的做法）：绕开 dnf，依赖、udev 规则、自更新都得自己做，上游的自更新与发布脚本正是这部分负担。
- **随包附带 Node**：每个包多约 100 MB，Node 的安全更新要自己追；`transcribe-cpp` 走 N-API，换系统 Node 的大版本不需要重新编译。

## Consequences

- 只照顾 Fedora（当前版本和上一版）；其他发行版的用户要自己从源码装，以后要扩展时再议。
- COPR 上的包和构建日志都是公开的，并且从 Git 构建要求仓库公开，所以 COPR 项目等仓库开源时再建；在那之前，开发版用本地打的 RPM 安装。
- 上游的自更新、版本通道、`~/.speakmore` 单目录与定位文件在 Linux 上整块去掉，用户文件按 XDG 目录放。
- 决定见 issue #19（Fedora 上的打包与安装）。
