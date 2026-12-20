// 月初按本机时区确定，再与库中的 UTC 时间比较。
export function usageReport(history, { now = new Date() } = {}) {
  const year = now.getFullYear();
  const month = now.getMonth();
  const rows = history.usage({
    start: new Date(year, month, 1).toISOString(),
    end: new Date(year, month + 1, 1).toISOString(),
  });
  const models = [];
  // 查询按模型提供方、型号排列，每组先返回累计，再返回本月（如果有）。
  for (const { provider, model, period, medianMs, ...values } of rows) {
    if (period === "total") {
      models.push({
        provider,
        model,
        total: values,
        month: { transcriptions: 0, audioSeconds: 0, polishes: 0, inputTokens: 0, outputTokens: 0 },
        medianMs: null,
      });
    } else {
      Object.assign(models.at(-1), { month: values, medianMs });
    }
  }
  return { models };
}
