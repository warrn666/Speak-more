// 运行只要 package.json 的 engines，测试却要 .node-version 的版本：Node 22 的 --test-timeout
// 按整个文件计时，设置页和主进程的测试会整文件超时。版本不够时直接说清楚，不要等到超时。
import { readFileSync } from "node:fs";

const need = Number(readFileSync(new URL("../../.node-version", import.meta.url), "utf8").trim());
const have = Number(process.versions.node.split(".")[0]);
if (have < need) {
  console.error(`测试需要 Node ${need} 或更新版本，当前是 ${process.version}。`);
  process.exit(1);
}
