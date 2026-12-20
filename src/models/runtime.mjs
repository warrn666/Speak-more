import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import manifest from "../../package.json" with { type: "json" };
import { msg } from "../i18n/index.mjs";
import { hostPlatform } from "../platform.mjs";
import { recommendedTranscriber } from "./catalog.mjs";

// 与 transcribe-cpp 的加载器一致。设置和命令行只查文件，原生库及驱动只在子进程里装载。
const bundles = {
  "linux-x64": ["linux-x64-cpu-vulkan", "libtranscribe.so", "libggml-vulkan.so"],
  "darwin-arm64": ["darwin-arm64-metal", "libtranscribe.dylib"],
  "darwin-x64": ["darwin-x64-cpu", "libtranscribe.dylib"],
  "win32-x64": ["win32-x64-cpu-vulkan", "transcribe.dll", "ggml-vulkan.dll"],
};

export function localAsrInstallation(
  packageDir = resolve(import.meta.dirname, "../.."),
  { platform = hostPlatform, arch = process.arch } = {},
) {
  const bundle = bundles[`${platform}-${arch}`];
  if (!bundle) return { install: msg("localModels.unsupportedPlatform", { platform, arch }), installIsCommand: false };
  const [name, ...files] = bundle;
  const dir = join(packageDir, "node_modules/@transcribe-cpp", name);
  if (files.every((file) => existsSync(join(dir, file)))) return { install: null };
  return platform === "linux"
    ? { install: `sudo dnf install ${manifest.name}-local-asr` }
    : {
        install: msg("localModels.missingRuntime", { name, product: manifest.productName }),
        installIsCommand: false,
      };
}

export function localAsrInstallCommand(packageDir, options) {
  return localAsrInstallation(packageDir, options).install;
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
