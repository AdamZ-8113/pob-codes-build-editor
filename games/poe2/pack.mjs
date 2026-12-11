import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { appDir, runtimeDir, exists, run, succeeds, packPayload, payloadIdentity, payloadMatches, readProvenance } from "../../scripts/build/pack-common.mjs";
import { sha256 } from "../../scripts/build/source-ledger.mjs";

async function listImageAssets(directory) {
  if (!(await exists(directory))) return new Map();
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  if (entries.some(entry => !entry.isDirectory() && !entry.isFile())) throw new Error(`Unexpected entry in ${directory}`);
  return new Map(entries.filter(entry => entry.isFile()).map(entry => {
    const path = join(entry.parentPath, entry.name);
    return [relative(directory, path).split(sep).join("/"), path];
  }));
}

async function imageAssetMatches(path, entry) {
  if (!path || (await stat(path)).size !== entry.bytes) return false;
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex") === entry.sha256;
}

export async function imageAssetsMatch(directory, inventory) {
  if (!Array.isArray(inventory) || !inventory.length) return false;
  const files = await listImageAssets(directory);
  if (files.size !== inventory.length) return false;
  for (const entry of inventory) {
    if (!(await imageAssetMatches(files.get(entry.path), entry))) return false;
    files.delete(entry.path);
  }
  return files.size === 0;
}

async function publishImageAssets(pending, root, inventory) {
  if (!(await imageAssetsMatch(pending, inventory))) throw new Error("Packed PoB2 image assets differ from their inventory");
  const live = await listImageAssets(root);
  for (const entry of inventory) {
    if (!(await imageAssetMatches(live.get(entry.path), entry))) {
      const target = join(root, entry.path);
      await mkdir(dirname(target), { recursive: true });
      // Update one verified file at a time. Windows cannot replace a whole
      // directory while the local editor is serving any file from it.
      await rename(join(pending, entry.path), target);
    }
    live.delete(entry.path);
  }
  for (const obsolete of live.values()) await rm(obsolete);
}

export function poe2SourcePath(pin) {
  return join(runtimeDir, `source-poe2-${pin.revision.slice(0, 12)}-${pin.backports.devRevision.slice(0, 12)}`);
}

export async function packPoe2() {
  const pinBytes = await readFile(new URL("./source-pin.json", import.meta.url));
  const pin = JSON.parse(pinBytes);
  const { backports } = pin;
  if (pin.schemaVersion !== 1 || pin.game !== "poe2" || pin.branch !== "beta" ||
      pin.repository !== "https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git" ||
      ![pin.revision, pin.tree, backports?.base, backports?.devRevision, backports?.mergedTree]
        .every(sha => /^[a-f0-9]{40}$/.test(sha))) {
    throw new Error("Invalid PoB2 beta or backport source pin");
  }
  const source = poe2SourcePath(pin);
  await mkdir(source, { recursive: true });
  if (!(await exists(join(source, ".git")))) run("git", ["init", source]);
  if (!succeeds("git", ["rev-parse", "--verify", "HEAD"], source)) {
    run("git", ["fetch", "--depth=1", "--no-tags", pin.repository, pin.revision, backports.base, backports.devRevision], source);
    const tree = run("git", ["merge-tree", "--write-tree", "--no-messages",
      `--merge-base=${backports.base}`, pin.revision, backports.devRevision], source);
    if (tree !== backports.mergedTree) throw new Error("PoB2 backport merge differs from the reviewed tree");
    // Use a local merge commit so Git can verify the checkout on subsequent runs.
    const commit = run("git", ["-c", "user.name=Browser PoB", "-c", "user.email=browser-pob@localhost",
      "commit-tree", tree, "-p", pin.revision, "-p", backports.devRevision, "-m", "Assemble PoB2 beta with reviewed backports"], source);
    run("git", ["checkout", "--detach", commit], source);
  }
  if (run("git", ["rev-parse", `${pin.revision}^{tree}`], source) !== pin.tree ||
      run("git", ["rev-parse", "HEAD^{tree}"], source) !== backports.mergedTree ||
      run("git", ["show", "-s", "--format=%P", "HEAD"], source) !== `${pin.revision} ${backports.devRevision}` ||
      run("git", ["rev-parse", "HEAD:manifest.xml"], source) !== run("git", ["rev-parse", `${pin.revision}:manifest.xml`], source) ||
      run("git", ["status", "--porcelain", "--untracked-files=all", "--ignored"], source)) {
    throw new Error(`Local PoB2 source does not match the pinned beta and backports. Preserve any edits and move ${source} aside.`);
  }
  const licenseSha256 = sha256(await readFile(join(source, "LICENSE.md")));
  if (licenseSha256 !== pin.licenseSha256) throw new Error("PoB2 license hash changed");

  const inputs = [
    "games/poe2/apply-source-patch.mjs",
    "games/poe2/browser-compat.patch",
    "games/poe2/performance.mjs",
    "games/poe2/performance.patch",
    "scripts/build/drift-patch.mjs",
    "scripts/build/pack-common.mjs",
    "upstream/packages/packer/src/pack.ts",
    "upstream/packages/packer/src/packages.ts",
    "upstream/image-asset.ts",
    "upstream/payload-manifest.ts",
    "upstream/deno.json",
    "upstream/deno.lock",
  ];
  const inputSha256 = sha256(Buffer.concat([
    pinBytes,
    await readFile(fileURLToPath(import.meta.url)),
    ...await Promise.all(inputs.map(path => readFile(join(appDir, path)))),
  ]));
  const destination = join(runtimeDir, "payload-poe2");
  const root = join(destination, "root");
  const pending = join(destination, "root.next");
  const inventoryFile = join(destination, "image-assets.next.json");
  const provenance = await readProvenance(destination);
  if (!(await payloadMatches(destination, inputSha256, provenance)) || !(await imageAssetsMatch(root, provenance?.imageAssets))) {
    console.log(`Packing PoB2 ${pin.version} beta ${pin.revision} with backports through ${backports.devRevision}`);
    await mkdir(destination, { recursive: true });
    const removeDirectoryOptions = { recursive: true, force: true, maxRetries: 5 };
    await rm(pending, removeDirectoryOptions);
    try {
      packPayload(source, destination, "--poe2");
      const imageAssets = JSON.parse(await readFile(inventoryFile, "utf8"));
      await publishImageAssets(pending, root, imageAssets);
      await writeFile(join(destination, "provenance.next.json"), `${JSON.stringify({
        schema: 2,
        game: "poe2",
        sourceRevision: pin.revision,
        sourceTree: pin.tree,
        sourceVersion: pin.version,
        backports,
        licenseSha256,
        inputSha256,
        ...await payloadIdentity(destination),
        imageAssets,
      }, null, 2)}\n`);
      await rename(join(destination, "provenance.next.json"), join(destination, "provenance.json"));
    } finally {
      await rm(pending, removeDirectoryOptions);
      await rm(inventoryFile, { force: true });
    }
  }
  console.log(`Pinned PoB2 payload ready: ${destination}`);
}
