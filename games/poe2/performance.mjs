import { applyPoe2SourcePatch } from "./apply-source-patch.mjs";

const patchUrl = new URL("./performance.patch", import.meta.url);
const patchSha256 = "4ba94be3da9b8e74a78ec37a2f2b3d14f42d6723f49c557bf9735289134f6380";

export function applyPoe2Performance(sourceRoot) {
  return applyPoe2SourcePatch(sourceRoot, patchUrl, patchSha256);
}
