#!/usr/bin/env node
import { resolve } from "node:path";
import { buildHelper, helperPaths } from "../../src/cli/native-helper.mjs";

const packageDir = resolve(import.meta.dirname, "../..");
try {
  buildHelper(packageDir);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
console.log(`编好了：${helperPaths(packageDir).binary}`);
