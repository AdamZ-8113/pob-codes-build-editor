import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fileSha256 } from "../../scripts/release/release-common.mjs";

// Verify the exact documents and packages behind the shared shell's PoE2 option.
export async function poe2ReleaseIdentity(generationRoot, { verifyPackages = false } = {}) {
  const payload = join(generationRoot, "payload-poe2");
  const pinPath = join(generationRoot, "legal", "POE2_SOURCE_PIN.json");
  const pin = JSON.parse(await readFile(pinPath, "utf8"));
  const manifestPath = join(payload, "manifest.json");
  const provenancePath = join(payload, "provenance.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const provenance = JSON.parse(await readFile(provenancePath, "utf8"));
  const identity = {
    sourceRevision: pin.revision,
    ledgerSha256: await fileSha256(pinPath),
    manifestSha256: await fileSha256(manifestPath),
    provenanceSha256: await fileSha256(provenancePath),
    licenseSha256: await fileSha256(join(generationRoot, "legal", "POE2_LICENSE.md")),
  };
  if (pin.game !== "poe2" || !/^[a-f0-9]{40}$/.test(pin.revision) ||
      manifest.sourceRevision !== pin.revision || provenance.sourceRevision !== pin.revision ||
      provenance.game !== "poe2" || provenance.sourceTree !== pin.tree ||
      !isDeepStrictEqual(provenance.backports, pin.backports) ||
      provenance.licenseSha256 !== identity.licenseSha256 || pin.licenseSha256 !== identity.licenseSha256 ||
      provenance.manifestSha256 !== identity.manifestSha256 || !manifest.packages?.length) {
    throw new Error("PoE2 source, license or payload identity mismatch");
  }
  if (verifyPackages) {
    for (const entry of manifest.packages) {
      if (!/^[a-f0-9]{64}$/.test(entry.sha256) ||
          await fileSha256(join(payload, "packages", entry.sha256 + ".zip")) !== entry.sha256) {
        throw new Error("PoE2 release package identity mismatch: " + entry.id);
      }
    }
  }
  return identity;
}
