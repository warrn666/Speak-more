import { createCloudTranscriber } from "./asr/cloud/transcriber.mjs";
import { cloudTranscriberOf, findCloudTranscriber } from "./asr/cloud/vendors.mjs";
import { findChatVendor, formatChatChoice } from "./chat/vendors.mjs";
import { createLocalRefiner } from "./refine/local.mjs";
import { createChatPolisher } from "./refine/polisher.mjs";
export const DEFAULT_POLISH = "bailian";
export const DEFAULT_TRANSCRIBER = "bailian/qwen3-asr-flash";

export function keyVendorsOf(route) {
  const cloud = cloudTranscriberOf(route.transcriber);
  const polish = findChatVendor(route.polish.vendor);
  return cloud && cloud.vendor !== polish.id ? [findCloudTranscriber(cloud.vendor), polish] : [polish];
}
export const keyVendorOf = (route) => keyVendorsOf(route).at(-1);
export const usesLocalModel = (route) => cloudTranscriberOf(route.transcriber) === null;
export const describeRoute = (route) => `${route.transcriber} → ${formatChatChoice(route.polish)}`;

export async function createModeRefiner({ route, keys = {}, apiKey, transcriber, log, onCall, decode, fetch }) {
  if (apiKey !== undefined) keys = { ...keys, [keyVendorOf(route).id]: apiKey };
  const cloud = cloudTranscriberOf(route.transcriber);
  if (!cloud && !transcriber) throw new Error(`本地转写链路要先装好转写器（${route.transcriber}）`);
  const firstHop = cloud
    ? await createCloudTranscriber({
        choice: cloud,
        customUrl: route.customTranscriberUrl,
        bailianRegion: route.bailianRegion,
        apiKey: keys[cloud.vendor],
        log,
        onCall,
        fetch,
      })
    : transcriber;
  const polisher = await createChatPolisher({
    choice: route.polish,
    bailianRegion: route.bailianRegion,
    customUrl: route.customPolishUrl,
    customParams: route.customParams,
    apiKey: keys[route.polish.vendor],
    log,
    onCall,
    fetch,
  });
  const refiner = createLocalRefiner({
    transcriber: firstHop,
    polisher,
    log,
    // 云端转写自己记账，本机转写这一笔由 local.mjs 记
    model: cloud ? null : route.transcriber,
    onCall,
    ...(decode ? { decode } : {}),
  });
  if (!cloud) return refiner;
  // 第一跳在云端：预览等于每隔几秒把录音再传一次，不做，也不让上层误以为能做
  return {
    ...refiner,
    preview: null,
    // 验证时两跳都要验：第一跳的 key、模型也可能不对
    warmUp: () => Promise.all([firstHop.warmUp(), refiner.warmUp()]).then(() => {}),
  };
}
