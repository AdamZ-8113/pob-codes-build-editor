import { applyPoe2SourcePatch } from "./apply-source-patch.mjs";

const patchUrl = new URL("./performance.patch", import.meta.url);
const patchSha256 = "606f9556f891f7ec6f33c54af5e68ad1a90365e764bdccab6dac98729dfd1aba";

export function applyPoe2Performance(sourceRoot) {
  return applyPoe2SourcePatch(sourceRoot, patchUrl, patchSha256);
}
