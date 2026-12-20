import { encodeWav } from "../../audio/pcm.mjs";
import { readResponse } from "../../chat/openai-chat.mjs";
import { chatEndpoint } from "../../chat/vendors.mjs";

export { classifyError } from "../../chat/openai-chat.mjs";

const SILENCE = encodeWav(new Float32Array(16_000), 16_000);

export function createClient({ vendor, customUrl, apiKey, model, fetch = globalThis.fetch }) {
  // 硅基流动接口要求带组织名的完整模型 ID。
  const wireModel = vendor.id === "siliconflow" && model === "SenseVoiceSmall" ? "FunAudioLLM/SenseVoiceSmall" : model;
  const { baseUrl } = chatEndpoint(vendor, { customUrl });
  async function transcribe({ wav, signal }) {
    const body = new FormData();
    body.set("model", wireModel);
    body.set("file", new Blob([wav], { type: "audio/wav" }), "audio.wav");
    const response = await fetch(`${baseUrl}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body,
      signal,
    });
    const payload = await readResponse(response, vendor.name, apiKey);
    if (typeof payload?.text !== "string") throw new Error(`${vendor.name} 的回话里没有转写原文`);
    const usage = payload.usage;
    return {
      text: payload.text,
      usage: {
        model,
        inputTokens: usage?.input_tokens ?? 0,
        audioTokens: usage?.input_token_details?.audio_tokens ?? 0,
        outputTokens: usage?.output_tokens ?? 0,
        thinkingTokens: 0,
        cachedTokens: 0,
      },
    };
  }
  return { transcribe, ping: ({ signal }) => transcribe({ wav: SILENCE, signal }) };
}
