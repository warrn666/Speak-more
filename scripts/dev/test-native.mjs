#!/usr/bin/env node
if (process.platform === "win32") await import("./test-win.mjs");
else await import("./test-linux.mjs");
