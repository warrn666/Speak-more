import { readFile } from "node:fs/promises";
import { decodeWav, SPEECH_SAMPLE_RATE } from "../audio/pcm.mjs";

/** 三个平台共用随包的检测语音和原文，不受界面语言影响。 */
export async function speechSample() {
  const wav = await readFile(new URL("../../../assets/probe.wav", import.meta.url));
  const { samples, sampleRate } = decodeWav(wav);
  if (sampleRate !== SPEECH_SAMPLE_RATE) {
    throw new Error(`样本采样率为 ${sampleRate} Hz，需要 ${SPEECH_SAMPLE_RATE} Hz`);
  }
  return { samples, said: "The meeting starts at three this afternoon." };
}
