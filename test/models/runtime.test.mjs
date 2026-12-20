import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createTranslator } from "../../src/i18n/index.mjs";
import { localAsrInstallCommand } from "../../src/models/runtime.mjs";

for (const [platform, arch, bundle, files] of [
  ["linux", "x64", "linux-x64-cpu-vulkan", ["libtranscribe.so", "libggml-vulkan.so"]],
  ["darwin", "arm64", "darwin-arm64-metal", ["libtranscribe.dylib"]],
  ["darwin", "x64", "darwin-x64-cpu", ["libtranscribe.dylib"]],
  ["win32", "x64", "win32-x64-cpu-vulkan", ["transcribe.dll", "ggml-vulkan.dll"]],
]) {
  test(`本机转写检测 ${bundle} 的运行库，缺失时提示对应的安装方式`, (t) => {
    const root = mkdtempSync(join(tmpdir(), "runtime-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const dir = join(root, "node_modules/@transcribe-cpp", bundle);
    mkdirSync(dir, { recursive: true });
    const check = () => localAsrInstallCommand(root, { platform, arch });
    for (const file of files) {
      if (platform === "linux") assert.equal(check(), "sudo dnf install speakmore-local-asr");
      else {
        const hint = createTranslator("en").text(check());
        assert.ok(hint.includes(bundle) && !hint.includes("dnf"));
        assert.match(hint, /reinstall SpeakMore/i);
      }
      writeFileSync(join(dir, file), "");
    }
    assert.equal(check(), null);
  });
}

test("不支持本机转写的平台按界面语言说明系统和架构", () => {
  const problem = localAsrInstallCommand(undefined, { platform: "win32", arch: "arm64" });
  assert.match(createTranslator("en").text(problem), /not supported.*win32-arm64/i);
  assert.match(createTranslator("zh-TW").text(problem), /不支援.*win32-arm64/);
});
