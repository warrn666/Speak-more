import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../../src/server/config.mjs";

test("第一跳交给云端、润色交给另一家：两家的 key 都要有，缺哪个说哪个", () => {
  const env = {
    SPEAKMORE_POLISH: "deepseek",
    SPEAKMORE_TRANSCRIBER: "bailian/qwen3-asr-flash",
    DEEPSEEK_API_KEY: "sk-d",
  };
  assert.throws(() => loadConfig(env), /BAILIAN_API_KEY/);
  const config = loadConfig({ ...env, BAILIAN_API_KEY: "sk-ws-b" });
  assert.equal(config.route.transcriber, "bailian/qwen3-asr-flash");
  assert.deepEqual(config.keys, { bailian: "sk-ws-b", deepseek: "sk-d" });
  assert.equal(config.apiKey, "sk-d");
});

test("环境变量可以换端口", () => {
  const config = loadConfig({
    BAILIAN_API_KEY: "k",
    PORT: "9001",
  });
  assert.equal(config.port, 9001);
});

test("没有密钥时报错，并说明怎么给", () => {
  assert.throws(() => loadConfig({}), /BAILIAN_API_KEY/);
  assert.throws(() => loadConfig({ BAILIAN_API_KEY: "  " }), /BAILIAN_API_KEY/);
});

test("端口写错时报错，说清是哪个环境变量，不悄悄用默认值", () => {
  for (const PORT of ["abc", "0", "70000", "80.5"]) {
    assert.throws(() => loadConfig({ BAILIAN_API_KEY: "k", PORT }), /PORT/);
  }
});

test("样子不对的 key 直接拒绝，不交给 SDK：它报错时会把整段输入带出来", () => {
  assert.throws(
    () => loadConfig({ BAILIAN_API_KEY: "line-one-SECRET\nline-two-SECRET" }),
    (error) => /BAILIAN_API_KEY/.test(error.message) && !/SECRET/.test(error.message),
  );
});

test("默认百炼转写和润色共用一个环境变量", () => {
  assert.deepEqual(loadConfig({ BAILIAN_API_KEY: "sk-d" }), {
    host: "127.0.0.1",
    port: 8790,
    route: {
      mode: "local",
      bailianRegion: "beijing",
      transcriber: "bailian/qwen3-asr-flash",
      polish: { vendor: "bailian", model: "deepseek-v4.1-flash" },
      customTranscriberUrl: null,
      customPolishUrl: null,
      customParams: null,
    },
    apiKey: "sk-d",
    keys: { bailian: "sk-d" },
    modelSource: "cn",
  });
});

test("本地转写链路：换模型、换润色的那家；自定义服务要给地址，可以带额外参数", () => {
  const config = loadConfig({
    SPEAKMORE_TRANSCRIBER: "sensevoice-small-q8",
    SPEAKMORE_POLISH: "custom/qwen3:8b",
    SPEAKMORE_CUSTOM_URL: "http://127.0.0.1:11434/v1/",
    SPEAKMORE_CUSTOM_PARAMS: '{"think": false}',
    SPEAKMORE_CUSTOM_API_KEY: "ollama",
  });
  assert.deepEqual(config.route, {
    mode: "local",
    bailianRegion: "beijing",
    transcriber: "sensevoice-small-q8",
    polish: { vendor: "custom", model: "qwen3:8b" },
    customTranscriberUrl: "http://127.0.0.1:11434/v1",
    customPolishUrl: "http://127.0.0.1:11434/v1",
    customParams: { think: false },
  });
  assert.equal(config.apiKey, "ollama");
  assert.throws(
    () => loadConfig({ SPEAKMORE_POLISH: "custom/m", SPEAKMORE_CUSTOM_API_KEY: "k" }),
    /SPEAKMORE_CUSTOM_POLISH_URL/,
  );
  assert.throws(
    () =>
      loadConfig({
        SPEAKMORE_POLISH: "custom/m",
        SPEAKMORE_CUSTOM_URL: "https://x.example/v1",
        SPEAKMORE_CUSTOM_PARAMS: "{think: false}",
        SPEAKMORE_CUSTOM_API_KEY: "k",
      }),
    /SPEAKMORE_CUSTOM_PARAMS/,
  );
});

test("链路、本地模型、润色写错时说清是哪个环境变量", () => {
  assert.throws(
    () => loadConfig({ SPEAKMORE_TRANSCRIBER: "whisper-9", BAILIAN_API_KEY: "k" }),
    /SPEAKMORE_TRANSCRIBER.*qwen3-asr-0\.6b-q8/,
  );
  assert.throws(() => loadConfig({ SPEAKMORE_POLISH: "nobody/x", BAILIAN_API_KEY: "k" }), /SPEAKMORE_POLISH/);
});

test("下载源：SPEAKMORE_MODEL_SOURCE 选先从哪下，写错了说能填什么", () => {
  const env = { BAILIAN_API_KEY: "k" };
  assert.equal(loadConfig({ ...env, SPEAKMORE_MODEL_SOURCE: "original" }).modelSource, "original");
  assert.throws(() => loadConfig({ ...env, SPEAKMORE_MODEL_SOURCE: "s3" }), /SPEAKMORE_MODEL_SOURCE.*cn \/ original/);
});
