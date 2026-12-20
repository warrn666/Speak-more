# 本机模型检测语音

`probe.wav` 使用 Flite 2.2 自带的 `slt` 声音在本机离线合成，原文沿用 SpeakMore 的英文检测句。样本不含用户录音，按仓库的 [MIT 许可](../LICENSE) 分发。

在仓库根目录运行以下命令可重新生成 16 kHz、单声道、16 位 PCM 样本。构建和运行 SpeakMore 都无需安装 Flite。

```sh
flite -voice slt -t 'The meeting starts at three this afternoon.' -o assets/probe.wav
```
