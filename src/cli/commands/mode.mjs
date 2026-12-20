import { msg } from "../../i18n/index.mjs";
import { UsageError } from "../common.mjs";

export function needCustom(route, changes) {
  const custom = route.polish.vendor === "custom";
  if (custom && !route.customPolishUrl) throw new UsageError(msg("cli.local.urlNeeded"));
  if (!custom && Object.hasOwn(changes, "customParams")) throw new UsageError(msg("cli.local.paramsCustomOnly"));
}
