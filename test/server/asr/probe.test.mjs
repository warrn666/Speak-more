import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { speechSample } from "../../../src/server/asr/probe.mjs";
import { isSilent } from "../../../src/server/asr/segment.mjs";
import { decodeWav } from "../../../src/server/audio/pcm.mjs";

test("检测本机模型用随包的 16 kHz 单声道语音，转写分段时不会当作静音跳过", async () => {
  const { samples, said } = await speechSample();
  const wav = await readFile(new URL("../../../assets/probe.wav", import.meta.url));
  const mono = decodeWav(wav);
  assert.equal(mono.sampleRate, 16_000);
  assert.deepEqual(samples, mono.samples);
  assert.equal(isSilent(samples), false);
  assert.equal(said, "The meeting starts at three this afternoon.");
});
