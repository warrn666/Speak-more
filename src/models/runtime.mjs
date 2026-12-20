import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import manifest from "../../package.json" with { type: "json" };
import { recommendedTranscriber } from "./catalog.mjs";

// 设置和命令行只查文件。原生库及驱动只在子进程里装载。
export function localAsrInstallCommand(packageDir = resolve(import.meta.dirname, "../..")) {
  const dir = join(packageDir, "node_modules/@transcribe-cpp/linux-x64-cpu-vulkan");
  return existsSync(join(dir, "libtranscribe.so")) && existsSync(join(dir, "libggml-vulkan.so"))
    ? null
    : `sudo dnf install ${manifest.name}-local-asr`;
}

// 驱动初始化可能崩溃或卡住，探测也交给短命的子进程，不加载模型。
export async function probeTranscriber() {
  const worker = fileURLToPath(new URL("../server/asr/worker.mjs", import.meta.url));
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [worker, "--devices"], {
      timeout: 5000,
      killSignal: "SIGKILL",
    });
    return recommendedTranscriber(JSON.parse(stdout));
  } catch {
    return recommendedTranscriber([]);
  }
}
