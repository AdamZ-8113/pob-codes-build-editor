import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseDriftPatch, transformDriftPatch } from "../../scripts/build/drift-patch.mjs";

const blobHash = text => createHash("sha1")
  .update(`blob ${Buffer.byteLength(text)}\0`)
  .update(text)
  .digest("hex");

export async function applyPoe2SourcePatch(sourceRoot, patchUrl, patchSha256) {
  const patch = await readFile(patchUrl, "utf8");
  if (createHash("sha256").update(patch).digest("hex") !== patchSha256) {
    throw new Error(`PoB2 patch identity changed: ${patchUrl.pathname}`);
  }
  const sections = parseDriftPatch(patch);
  const identities = Array.from(patch.matchAll(/^index ([a-f0-9]{40})\.\.([a-f0-9]{40}) 100644$/gm));
  if (sections.length !== identities.length) throw new Error("PoB2 patch requires a source and result hash for each file");
  const original = Object.fromEntries(await Promise.all(sections.map(async ({ path }, index) => {
    const source = await readFile(join(sourceRoot, path), "utf8");
    if (blobHash(source) !== identities[index][1]) throw new Error(`PoB2 source differs from pinned patch: ${path}`);
    return [path, source];
  })));
  const updated = transformDriftPatch(original, sections);
  return new Map(sections.map(({ path }, index) => {
    if (blobHash(updated[path]) !== identities[index][2]) throw new Error(`PoB2 result differs from pinned patch: ${path}`);
    return [path, new TextEncoder().encode(updated[path])];
  }));
}
