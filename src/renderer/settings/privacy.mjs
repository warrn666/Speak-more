// 预览和保存后的说明共用。自建服务以实际主机名标识。
export function privacy(audio, text, customTranscriberUrl, customPolishUrl) {
  function destination(provider, customUrl) {
    let name = provider.name;
    if ((provider.id === "custom" || provider.id === "custom-transcriber") && customUrl) {
      try {
        name = new URL(customUrl).host || name;
      } catch {
        // 正在输入地址。
      }
    }
    return name.charCodeAt(0) < 128 ? ` ${name}` : name;
  }
  const recording = audio.id === "local" ? "录音不离开本机" : `录音发往${destination(audio, customTranscriberUrl)}`;
  return `${recording}、文字发往${destination(text, customPolishUrl)}`;
}
