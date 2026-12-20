import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { helperPaths } from "../app/helper.mjs";
import { hostPlatform } from "../platform.mjs";

export { helperPaths };

function readOrNull(file) {
  try {
    return readFileSync(file);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EISDIR") return null;
    throw error;
  }
}

/** 目录里的文件名；不是目录（或者不在）是 null */
function listOrNull(dir) {
  try {
    return readdirSync(dir);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
    throw error;
  }
}

const sourceFiles = (names) => names.filter((name) => name === "CMakeLists.txt" || /\.(cpp|h|qml)$/.test(name)).sort();

/** 源码的内容，用来算指纹：要编进去的文件带着名字拼在一起。源码不在是 null */
function sourceContent(source, read, list) {
  const names = list(source);
  if (names === null) return null;
  const parts = sourceFiles(names).flatMap((name) => [
    Buffer.from(`${name}\0`),
    read(join(source, name)) ?? Buffer.alloc(0),
    Buffer.from("\0"),
  ]);
  return parts.length === 0 ? null : Buffer.concat(parts);
}

const fingerprint = (content) => createHash("sha256").update(content).digest("hex");

/**
 * 要不要（重新）编译：没有可执行文件，或者它不是从现在这份源码编出来的。
 * 不比文件的修改时间：解包、git 检出都会把时间改成当时，实测装好的包里源码反而比可执行文件"新"，
 * 结果在没装编译工具的机器上白白去编一次然后失败。
 */
export function helperNeedsBuild({ source, binary, stamp }, read = readOrNull, list = listOrNull) {
  if (read(binary) === null) return true;
  if (!stamp) return false;
  const written = sourceContent(source, read, list);
  if (written === null) return false;
  return read(stamp)?.toString().trim() !== fingerprint(written);
}

/** 用 CMake 编译 Linux 小帮手，记录构建所用源码的指纹。 */
export function buildHelper(
  packageDir,
  {
    platform = hostPlatform,
    run = execFileSync,
    mkdir = mkdirSync,
    read = readOrNull,
    list = listOrNull,
    write = writeFileSync,
  } = {},
) {
  const { source, binary, stamp } = helperPaths(packageDir, platform);
  if (!stamp) throw new Error(`请提供已编译的原生小帮手：${binary}`);
  mkdir(dirname(binary), { recursive: true });
  const dir = join(dirname(binary), "linux");
  run("cmake", ["-S", source, "-B", dir, "-DCMAKE_BUILD_TYPE=Release"], { stdio: "inherit" });
  run("cmake", ["--build", dir, "--parallel", "2"], { stdio: "inherit" });
  write(stamp, `${fingerprint(sourceContent(source, read, list))}\n`);
}

/**
 * 需要的话编译一次。编译要十几秒，所以动手之前先调 onBuild，让调用方有机会说一声。
 * @returns {boolean} 这次有没有编
 */
export function ensureHelper(
  packageDir,
  { platform = hostPlatform, read = readOrNull, list = listOrNull, onBuild = () => {}, ...buildOptions } = {},
) {
  if (!helperNeedsBuild(helperPaths(packageDir, platform), read, list)) return false;
  onBuild();
  buildHelper(packageDir, { platform, read, list, ...buildOptions });
  return true;
}
