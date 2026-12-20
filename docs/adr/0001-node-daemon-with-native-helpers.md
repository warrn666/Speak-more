# 外壳：Node 常驻进程加各平台的原生小帮手，不用 Electron

常驻部分是两个进程：一个无界面的 Node 主进程，跑从上游整块搬来的内核和听写状态机；每个平台一个原生小帮手，承担全部和平台相关的能力（热键、贴字、取选区、录音、悬浮条、托盘、密钥存储、系统通知）。两者之间用上游「一行一个 JSON」的协议通信，录音的 PCM 走单独的二进制通道，小帮手启动时报告每项能力能不能用、走哪一级降级。Linux 小帮手用 C++ 和 Qt 6 写，悬浮条用 Qt Quick 加 LayerShellQt 原生重画；Mac/Windows 从上游的 Swift/Go 小帮手改起。设置界面是 Node 在本机回环地址上提供的网页，按需用浏览器打开。

## Considered Options

- **裁剪后的 Electron**（上游的做法）：常驻约 160 MB、8 个进程，隐藏窗口录音第一次开麦要等 1.5 s，丢字。更要紧的是在 KDE Wayland 上，Chromium 不支持 layer-shell，悬浮条没法固定位置、也没法保证不抢焦点。
- **全部用 Go/Rust 重写**：常驻只比 Node 再省约 20 MB，却要重写约 5k 行内核，上游内核的修复也挑不过来了。
- **用系统 webview 原样显示上游的 `bar.html`**：三个平台一套画面，但要多带一个 webview 的常驻开销；作者接受悬浮条和上游不完全一样，所以改为各平台原生画。

## Consequences

- 上游的 `src/app/main.mjs` 和 `src/renderer/` 整块删除（设置页可从 `renderer/hub` 挑用）；`renderer/bar/machine.mjs` 挪到 Node。
- KDE 上没法全局截获 Esc，取消听写靠点悬浮条的 ✕、长按听写热键，或用户自己在 portal 里绑的「取消听写」快捷键。
- 依据：外壳资源实测、KDE Wayland 能力调研与实测、上游代码拆解（issue #7、#3、#12、#6），决定见 issue #9。
