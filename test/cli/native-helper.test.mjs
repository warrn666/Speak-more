import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { ensureHelper, helperPaths } from "../../src/cli/native-helper.mjs";

function project(t) {
  const root = mkdtempSync(join(tmpdir(), "speakmore-build-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { source, binary, stamp } = helperPaths(root, "linux");
  mkdirSync(source, { recursive: true });
  const write = (name, content) => writeFileSync(join(source, name), content);
  write("CMakeLists.txt", "project(key-helper)");
  write("main.cpp", "int main() {}");
  write("bar.h", "class Bar {};");
  write("Bar.qml", "Item {}");

  // 这里只代替外部编译器。test:native 会运行真实的 CMake 和小帮手。
  const run = (command, args) => {
    assert.equal(command, "cmake");
    if (args.includes("--build")) writeFileSync(binary, "key-helper");
  };
  const build = (options) => ensureHelper(root, { platform: "linux", run, ...options });
  return { source, binary, stamp, write, build };
}

test("Linux 小帮手使用 native/linux 源码和 build/key-helper 可执行文件", () => {
  assert.deepEqual(helperPaths("/pkg", "linux"), {
    source: join("/pkg", "native/linux"),
    binary: join("/pkg", "build/key-helper"),
    stamp: join("/pkg", "build/key-helper.source-sha256"),
  });
});

test("只有可执行文件、没有源码的 RPM 不需要编译工具", (t) => {
  const { source, binary, build } = project(t);
  rmSync(source, { recursive: true });
  mkdirSync(dirname(binary));
  writeFileSync(binary, "key-helper");
  assert.equal(build({ run: assert.fail }), false);
});

test("首次编译后复用小帮手，丢失可执行文件或指纹时重新编译", (t) => {
  const { binary, stamp, write, build } = project(t);
  let notices = 0;
  const onBuild = () => notices++;
  assert.equal(build({ onBuild }), true);
  write("README.md", "开发说明");
  write("unused.swift", "不参与构建");
  write("unused.go", "不参与构建");
  assert.equal(build({ onBuild, run: assert.fail }), false);
  assert.equal(notices, 1);
  for (const file of [binary, stamp]) {
    rmSync(file);
    assert.equal(build(), true);
  }
});

for (const file of ["CMakeLists.txt", "main.cpp", "bar.h", "Bar.qml", "new.cpp"]) {
  test(`Linux 小帮手的 ${file} 改动后需要重新编译`, (t) => {
    const { build, write } = project(t);
    build();
    write(file, "新内容");
    assert.equal(build(), true);
    assert.equal(build({ run: assert.fail }), false);
  });
}

test("编译出错时保留错误信息，下次仍会重试", (t) => {
  const { build, write } = project(t);
  build();
  write("main.cpp", "错误的源码");
  const run = () => {
    throw new Error("编译失败");
  };
  assert.throws(() => build({ run }), /编译失败/);
  assert.equal(build(), true);
});

for (const [platform, folder, filename] of [
  ["darwin", "mac", "key-helper"],
  ["win32", "win", "key-helper.exe"],
]) {
  test(`${platform} 复用随包附带的小帮手，缺失时报告路径，不调用 Linux 编译器`, (t) => {
    const root = mkdtempSync(join(tmpdir(), "sm-helper-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const binary = join(root, "build", filename);
    const paths = helperPaths(root, platform);
    assert.equal(paths.source, join(root, "native", folder));
    assert.equal(paths.binary, binary);
    const ensure = () => ensureHelper(root, { platform, run: assert.fail });
    assert.throws(ensure, (error) => error.message.includes(binary));
    mkdirSync(dirname(binary));
    writeFileSync(binary, "prebuilt");
    assert.equal(ensure(), false);
  });
}
