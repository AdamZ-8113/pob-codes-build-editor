import { applyPoe2SourcePatch } from "./apply-source-patch.mjs";

const patchUrl = new URL("./performance.patch", import.meta.url);
const patchSha256 = "40cc2cd8ed74704be6e0256537acb36db64d0d9070a1a7fbb3e1e5d30df04061";

export function applyPoe2Performance(sourceRoot) {
  return applyPoe2SourcePatch(sourceRoot, patchUrl, patchSha256);
}
