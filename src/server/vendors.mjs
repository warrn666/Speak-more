// 以模型提供方为单位定义密钥，云端转写、润色和 purge 共用这份清单。
export const VENDORS = Object.freeze(
  [
    { id: "deepseek", name: "DeepSeek", keyEnv: "DEEPSEEK_API_KEY", keyPage: "https://platform.deepseek.com/api_keys" },
    {
      id: "bailian",
      name: "Bailian",
      keyEnv: "BAILIAN_API_KEY",
      keyPage: "https://bailian.console.aliyun.com/?tab=model#/api-key",
    },
    { id: "openai", name: "OpenAI", keyEnv: "OPENAI_API_KEY", keyPage: "https://platform.openai.com/api-keys" },
    {
      id: "openrouter",
      name: "OpenRouter",
      keyEnv: "OPENROUTER_API_KEY",
      keyPage: "https://openrouter.ai/settings/keys",
    },
    {
      id: "custom",
      name: "Custom polish",
      keyEnv: "SPEAKMORE_CUSTOM_POLISH_API_KEY",
      keyPage: null,
      secretId: "custom-polish",
    },
    {
      id: "custom-transcriber",
      name: "Custom transcription",
      keyEnv: "SPEAKMORE_CUSTOM_TRANSCRIBER_API_KEY",
      keyPage: null,
    },
    { id: "groq", name: "Groq", keyEnv: "GROQ_API_KEY", keyPage: "https://console.groq.com/keys" },
    {
      id: "siliconflow",
      name: "SiliconFlow",
      keyEnv: "SILICONFLOW_API_KEY",
      keyPage: "https://cloud.siliconflow.cn/account/ak",
    },
  ].map(Object.freeze),
);

/** @returns {(typeof VENDORS)[number] | null} 大小写不论；不认识的是 null */
export function findVendor(id) {
  const wanted = String(id).toLowerCase();
  return VENDORS.find((vendor) => vendor.id === wanted || vendor.secretId === wanted) ?? null;
}

export function environmentKey(env, { id, keyEnv }) {
  const legacy = id === "custom" || id === "custom-transcriber";
  return env[keyEnv]?.trim() || (legacy ? env.SPEAKMORE_CUSTOM_API_KEY?.trim() : undefined);
}
