import { applyPoe2SourcePatch } from "./apply-source-patch.mjs";

const patchUrl = new URL("./performance.patch", import.meta.url);
const patchSha256 = "5796b9f1227f6672582b06c0ab05f32630080b468dd402655dc205020b11069c";

export function applyPoe2Performance(sourceRoot) {
  return applyPoe2SourcePatch(sourceRoot, patchUrl, patchSha256);
}
