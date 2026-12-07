import { applyPoe2SourcePatch } from "./apply-source-patch.mjs";

const patchUrl = new URL("./performance.patch", import.meta.url);
const patchSha256 = "6f50f4a6b3d3455f05aaebac5c8f5b50b874e3b70b5c6ce67de4b9fdb96ff83c";

export function applyPoe2Performance(sourceRoot) {
  return applyPoe2SourcePatch(sourceRoot, patchUrl, patchSha256);
}
