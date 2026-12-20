import "./desktop.mjs";
import { createHash } from "node:crypto";
import fs, { appendFileSync, existsSync, readFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { mock } from "node:test";

if (process.env.FAKE_TIME) mock.timers.enable({ apis: ["Date"], now: Number(process.env.FAKE_TIME) });

// 只在这次测试的主进程里把模型清单换成小文件，仍走完整的下载、校验与落盘。
if (process.env.FAKE_MODEL) {
  const { findModel } = await import("../../../src/models/catalog.mjs");
  const file = findModel("sensevoice-small-q8").files.gguf;
  file.size = 8;
  file.sha256 = createHash("sha256").update("testgguf").digest("hex");
}

globalThis.fetch = async (url, init) => {
  if (process.env.FAKE_MODEL && url.endsWith(".gguf")) {
    const path = join(process.env.HOME, "model-response");
    const mode = existsSync(path) && readFileSync(path, "utf8");
    if (mode === "fail") return new Response(null, { status: 503 });
    if (mode === "ok") return new Response("testgguf");
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(Buffer.from("test"));
          init.signal.addEventListener("abort", () => controller.error(init.signal.reason), { once: true });
        },
      }),
    );
  }
  if (process.env.FAKE_TIME) {
    const file = join(process.env.HOME, "time");
    if (existsSync(file)) mock.timers.setTime(Number(readFileSync(file)));
  }
  const audio = init.body instanceof FormData;
  const body = audio
    ? {
        model: init.body.get("model"),
        file: Buffer.from(await init.body.get("file").arrayBuffer()).toString("base64"),
        type: init.body.get("file").type,
      }
    : JSON.parse(init.body);
  const auth = createHash("sha256")
    .update(new Headers(init.headers).get("authorization") ?? "")
    .digest("hex");
  appendFileSync(join(process.env.HOME, "requests.jsonl"), `${JSON.stringify({ url, body, auth })}\n`);
  if (process.env.REJECT_AUDIO && body.file && Buffer.from(body.file, "base64").readInt16LE(44) !== 0) {
    return Response.json({ error: { message: `Access denied for ${init.headers.Authorization}` } }, { status: 403 });
  }
  if (process.env.REJECT_FIRST_POLISH && body.messages?.at(-1).content?.includes?.("<原文>\n嗯明天见")) {
    const truncated = process.env.REJECT_FIRST_POLISH === "truncated";
    delete process.env.REJECT_FIRST_POLISH;
    if (truncated) {
      return Response.json({
        model: body.model,
        choices: [{ message: { content: "明天" }, finish_reason: "length" }],
        usage: { prompt_tokens: 11, completion_tokens: 2 },
      });
    }
    return Response.json({ error: { message: "润色不可用" } }, { status: 403 });
  }
  if (audio) return Response.json({ text: "嗯明天见" });
  if (body.input) return Response.json({ output: { text: "嗯明天见" } });
  const correction = body.messages?.at(-1).content?.startsWith?.("{");
  const content =
    body.model === "qwen3-asr-flash"
      ? (process.env.FAKE_TRANSCRIPT ?? "嗯明天见")
      : correction
        ? process.env.FAKE_CORRECTION
        : (process.env.FAKE_POLISH ?? "明天见 👋");
  if (process.env.NEXT_POLISH && body.messages?.at(-1).content?.includes?.("<原文>"))
    process.env.FAKE_POLISH = process.env.NEXT_POLISH;
  return Response.json({
    model: body.model,
    choices: [{ message: { content }, finish_reason: (correction && process.env.FAKE_CORRECTION_FINISH) || "stop" }],
    usage: { prompt_tokens: 11, completion_tokens: 3 },
  });
};

if (process.env.NO_LOCAL_ASR) {
  const exists = fs.existsSync;
  mock.method(fs, "existsSync", (path) => !String(path).includes("@transcribe-cpp") && exists(path));
  syncBuiltinESMExports();
}

// 只在这个守护进程里从临时目录读取检测样本，避免改动其他测试共用的随包文件。
if (process.env.FAKE_PROBE) {
  const read = fs.promises.readFile;
  mock.method(fs.promises, "readFile", (path, options) =>
    read(String(path).endsWith("probe.wav") ? join(process.env.HOME, "probe.wav") : path, options),
  );
  syncBuiltinESMExports();
}
