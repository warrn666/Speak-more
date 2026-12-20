// 只记录实际调用。请求失败时仍有型号和等待时间，不估算未返回的 token。
export function createMeter({ provider, model, log, onCall }) {
  return async function metered(purpose, audioId, call, audioSeconds = 0) {
    const startedAt = performance.now();
    let reply;
    try {
      reply = await call();
      return reply;
    } finally {
      const { model: actual = model, inputTokens = 0, outputTokens = 0 } = reply?.usage ?? {};
      const latencyMs = Math.round(performance.now() - startedAt);
      log.info("model_call", {
        purpose,
        audio_id: audioId,
        model: actual,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        audio_seconds: audioSeconds,
        latency_ms: latencyMs,
      });
      try {
        onCall({
          ...reply?.usage,
          purpose,
          audioId,
          provider,
          model: actual,
          inputTokens,
          outputTokens,
          succeeded: reply != null && !reply.problem,
          audioSeconds,
          latencyMs,
          createdAt: new Date().toISOString(),
        });
      } catch (error) {
        // 记用量失败不能影响听写或覆盖原来的模型错误。
        log.error("model_call_not_recorded", { audio_id: audioId, error: String(error?.stack ?? error) });
      }
    }
  };
}
