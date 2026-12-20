// 在对应平台编译并测试小帮手后运行。npm ci 只在临时目录里执行。
import assert from "node:assert/strict";
import { execFileSync, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import manifest from "../../package.json" with { type: "json" };
import { localAsrInstallation } from "../../src/models/runtime.mjs";

process.chdir(resolve(import.meta.dirname, "../.."));
const major = readFileSync(".node-version", "utf8").trim();
assert.equal(process.versions.node.split(".")[0], major, `请先切换到 Node ${major}`);
const run = (command, ...args) => execFileSync(command, args, { stdio: "inherit" });
const name = `SpeakMore-${manifest.version}`;
const work = mkdtempSync(join(tmpdir(), "speakmore-"));
const dist = resolve("dist");

function dependencies(dir, arch) {
  mkdirSync(dir, { recursive: true });
  for (const file of ["package.json", "package-lock.json"]) cpSync(file, join(dir, file));
  execSync(
    `npm ci --cpu=${arch} --omit=dev --include=optional --prefer-offline --ignore-scripts --no-audit --no-fund`,
    {
      cwd: dir,
      stdio: "inherit",
    },
  );
  // npm 可以静默略过可选依赖。转写运行库和加载它的 koffi 都必须随包。
  const { install } = localAsrInstallation(dir, { arch });
  assert.equal(install, null, install);
  const koffi = join(dir, "node_modules/@koromix", `koffi-${process.platform}-${arch}`);
  assert.ok(statSync(join(koffi, "package.json")).isFile());
}

function application(dir, arch) {
  dependencies(dir, arch);
  for (const file of ["LICENSE", "bin", "src", "assets"]) cpSync(file, join(dir, file), { recursive: true });
  assert.ok(statSync(join(dir, "assets/probe.wav")).size > 0);
  mkdirSync(join(dir, "build"));
}

// Actions 已按 .node-version 选择大版本，固定到同一补丁版并核对官方校验和。
function download(file, dest) {
  run("curl", "-fsSL", "--retry", "3", "-o", dest, `https://nodejs.org/dist/${process.version}/${file}`);
}

function runtime(file, dest) {
  const sums = readFileSync(join(work, "SHASUMS256.txt"), "utf8");
  const line = sums.split("\n").find((row) => row.endsWith(`  ${file}`));
  assert.ok(line, `官方清单里没有 ${file}`);
  download(file, dest);
  assert.equal(createHash("sha256").update(readFileSync(dest)).digest("hex"), line.slice(0, 64), file);
}

function macOS() {
  const volume = join(work, "volume");
  const contents = join(volume, "SpeakMore.app/Contents");
  const bin = join(contents, "MacOS");
  const app = join(contents, "Resources/app");
  application(app, "arm64");
  const intel = join(work, "intel");
  dependencies(intel, "x64");
  for (const pkg of ["@transcribe-cpp/darwin-x64-cpu", "@koromix/koffi-darwin-x64"]) {
    const path = join("node_modules", pkg);
    cpSync(join(intel, path), join(app, path), { recursive: true });
  }
  cpSync("build/SpeakMoreHelper.app", join(app, "build/SpeakMoreHelper.app"), { recursive: true });
  symlinkSync("SpeakMoreHelper.app/Contents/MacOS/key-helper", join(app, "build/key-helper"));
  mkdirSync(bin);
  cpSync("scripts/build/speakmore", join(bin, "speakmore"));
  const nodes = ["arm64", "x64"].map((arch) => {
    const dir = `node-${process.version}-darwin-${arch}`;
    const archive = join(work, `${dir}.tar.gz`);
    runtime(`${dir}.tar.gz`, archive);
    run("tar", "-xzf", archive, "-C", work, `${dir}/bin/node`, `${dir}/LICENSE`);
    return join(work, dir, "bin/node");
  });
  cpSync(join(work, `node-${process.version}-darwin-arm64/LICENSE`), join(app, "LICENSE.node"));
  run("xcrun", "lipo", "-create", ...nodes, "-output", join(bin, "node"));
  for (const binary of [join(bin, "node"), join(app, "build/key-helper")]) {
    run("xcrun", "lipo", binary, "-verify_arch", "arm64", "x86_64");
  }
  const plist = join(contents, "Info.plist");
  writeFileSync(
    plist,
    `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>speakmore</string>
  <key>CFBundleIdentifier</key><string>io.github.warrn666.VoiceInput</string>
  <key>CFBundleName</key><string>SpeakMore</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>${manifest.version}</string>
  <key>CFBundleShortVersionString</key><string>${manifest.version}</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSUIElement</key><true/>
  <key>NSMicrophoneUsageDescription</key><string>SpeakMore 在听写时使用麦克风录音，供转写使用。</string>
</dict></plist>
`,
  );
  run("plutil", "-lint", plist);
  symlinkSync("/Applications", join(volume, "Applications"));
  run(
    "hdiutil",
    "create",
    "-ov",
    "-format",
    "UDZO",
    "-volname",
    "SpeakMore",
    "-srcfolder",
    volume,
    join(dist, `${name}-universal.dmg`),
  );
}

function windows() {
  const app = join(work, "app");
  application(app, "x64");
  cpSync("build/key-helper.exe", join(app, "build/key-helper.exe"));
  cpSync("scripts/build/speakmore.cmd", join(app, "speakmore.cmd"));
  const dir = `node-${process.version}-win-x64`;
  const archive = join(work, `${dir}.zip`);
  runtime(`${dir}.zip`, archive);
  // Git 自带的 GNU tar 不解 ZIP，使用 Windows 的 bsdtar。
  const tar = join(process.env.SystemRoot, "System32/tar.exe");
  run(tar, "-xf", archive, "-C", work, `${dir}/node.exe`, `${dir}/LICENSE`);
  cpSync(join(work, dir, "node.exe"), join(app, "node.exe"));
  cpSync(join(work, dir, "LICENSE"), join(app, "LICENSE.node"));
  const compiler = join(process.env["ProgramFiles(x86)"], "Inno Setup 6/ISCC.exe");
  run(compiler, `/DVersion=${manifest.version}`, `/DSourceRoot=${app}`, `/O${dist}`, "scripts/build/windows.iss");
}

try {
  mkdirSync(dist, { recursive: true });
  const build = { darwin: macOS, win32: windows }[process.platform];
  assert.ok(build, "请在 macOS 或 Windows 上构建");
  download("SHASUMS256.txt", join(work, "SHASUMS256.txt"));
  build();
} finally {
  rmSync(work, { recursive: true, force: true });
}
