import { findVendor } from "../../server/vendors.mjs";
import { displayWidth, paint } from "./text.mjs";

const GAP = "   ";

/**
 * 几行几列排整齐：每列按最宽的那格补空格，align 里写 "right" 的列靠右（数字），其余靠左。
 * 行尾不留空格
 */
function columns(rows, align) {
  const widths = align.map((_, i) => Math.max(...rows.map((cells) => displayWidth(cells[i]))));
  return rows.map((cells) =>
    cells
      .map((cell, i) => {
        const pad = " ".repeat(widths[i] - displayWidth(cell));
        return align[i] === "right" ? pad + cell : cell + pad;
      })
      .join(GAP)
      .trimEnd(),
  );
}

function period(values, t) {
  const parts = [];
  if (values.transcriptions) {
    const duration = t("units.seconds", { value: Number(values.audioSeconds.toFixed(3)) });
    parts.push(t("cli.usage.transcribe", { count: values.transcriptions, duration }));
  }
  if (values.polishes) {
    parts.push(
      t("cli.usage.polish", { count: values.polishes, input: values.inputTokens, output: values.outputTokens }),
    );
  }
  return parts.join(" · ") || "—";
}

function providerName(provider, t) {
  if (provider === "local") return t("cli.usage.local");
  return findVendor(provider) ? t(`providers.${provider}.name`) : provider;
}

export function renderUsage({ models }, { color, t }) {
  if (!models.length) return `${t("cli.usage.empty")}\n`;
  const c = paint(color);
  const [header, ...lines] = columns(
    [
      [t("cli.usage.model"), t("periods.month"), t("periods.total"), t("cli.usage.median")],
      ...models.map(({ provider, model, month, total, medianMs }) => [
        `${providerName(provider, t)} ${model}`,
        period(month, t),
        period(total, t),
        medianMs === null ? "—" : `${medianMs} ms`,
      ]),
    ],
    ["left", "left", "left", "right"],
  );
  return [c.bold(header), ...lines, c.dim(t("cli.usage.note")), ""].join("\n");
}
