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
  if (!pin.backports) return join(runtimeDir, `source-poe2-${pin.revision.slice(0, 12)}`);
  const revisions = pin.backports.pullRequests?.map(pr => pr.revision.slice(0, 12)).join("-") || pin.backports.devRevision.slice(0, 12);
  // Long PR stacks otherwise exceed Windows' path limit in .git/objects/pack.
  // Full commit and tree identities are still verified when opening the source.
  const backport = revisions.length > 40
    ? createHash("sha256").update(JSON.stringify(pin.backports)).digest("hex").slice(0, 20)
    : revisions;
  return join(runtimeDir, `source-poe2-${pin.revision.slice(0, 12)}-${backport}`);
}

function validCommitList(commits, head) {
  return Array.isArray(commits) && commits.length > 0 &&
    commits.every(sha => /^[a-f0-9]{40}$/.test(sha)) &&
    new Set(commits).size === commits.length && commits.at(-1) === head;
}

export function validatePoe2Pin(pin) {
  const { backports } = pin;
  const pullRequests = backports?.pullRequests ?? [];
  const master = pin.branch === "master" && /^\d+\.\d+\.\d+$/.test(pin.version);
  const tagged = master && backports === undefined;
  const linear = master && backports?.base === pin.revision && backports?.pullRequests === undefined &&
    backports?.baseRevision === undefined &&
    validCommitList(backports?.commits, backports?.devRevision);
  const beta = pin.branch === "beta" && backports?.commits === undefined;
  if (pin.schemaVersion !== 1 || pin.game !== "poe2" || !(tagged || linear || beta) ||
      pin.repository !== "https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git" ||
      ![pin.revision, pin.tree].every(sha => /^[a-f0-9]{40}$/.test(sha)) ||
      !tagged && ![backports?.base, backports?.devRevision, backports?.mergedTree]
        .every(sha => /^[a-f0-9]{40}$/.test(sha)) ||
      !Array.isArray(pullRequests) || pullRequests.some(pr => !Number.isSafeInteger(pr.number) || pr.number < 1 ||
        !/^[a-f0-9]{40}$/.test(pr.revision) || !/^[a-f0-9]{40}$/.test(pr.mergedTree) ||
        (pr.baseRevision !== undefined && !/^[a-f0-9]{40}$/.test(pr.baseRevision)) ||
        (pr.commits !== undefined && !validCommitList(pr.commits, pr.revision))) ||
      new Set(pullRequests.map(pr => pr.number)).size !== pullRequests.length ||
      (pullRequests.length && pullRequests.at(-1).mergedTree !== backports.mergedTree)) {
    throw new Error("Invalid PoB2 release or backport source pin");
  }
  return pullRequests;
}

// Each multi-commit pull request records its complete linear history. Verify
// every parent, rather than accepting an arbitrary descendant of the base.
export function validatePoe2BackportHistory(source, stage, devRevision) {
  let parent = stage.baseRevision ?? devRevision;
  if (parent !== devRevision && !succeeds("git", ["merge-base", "--is-ancestor", parent, devRevision], source)) {
    throw new Error("PoB2 pull request base is not an ancestor of the pinned dev revision");
  }
  for (const revision of stage.commits ?? [stage.revision]) {
    if (run("git", ["show", "-s", "--format=%P", revision], source) !== parent) {
      throw new Error("PoB2 pull request history differs from the reviewed commit chain");
    }
    parent = revision;
  }
}

export async function packPoe2() {
  const pinBytes = await readFile(new URL("./source-pin.json", import.meta.url));
  const pin = JSON.parse(pinBytes);
  const pullRequests = validatePoe2Pin(pin);
  const { backports } = pin;
  // A reviewed linear descendant already has the exact tree we want. Only
  // divergent beta backports need synthetic merges.
  const linear = backports?.commits;
  const stages = !backports || linear ? [] : pullRequests.length ? pullRequests : [{ revision: backports.devRevision, mergedTree: backports.mergedTree }];
  const source = poe2SourcePath(pin);
  await mkdir(source, { recursive: true });
  if (!(await exists(join(source, ".git")))) run("git", ["init", source]);
  if (!succeeds("git", ["rev-parse", "--verify", "HEAD"], source)) {
    // A backport based on an older upstream revision needs enough dev history
    // to prove its base is an ancestor. Missing history fails closed below.
    const depth = pullRequests.some(pr => pr.baseRevision && pr.baseRevision !== backports.devRevision) ? 128 : 2;
    if (!backports) {
      run("git", ["fetch", "--depth=1", "--no-tags", pin.repository, `refs/tags/v${pin.version}`], source);
      if (run("git", ["rev-parse", "FETCH_HEAD^{commit}"], source) !== pin.revision) {
        throw new Error("PoB2 release tag differs from the pinned commit");
      }
    } else if (linear) {
      run("git", ["fetch", `--depth=${linear.length + 1}`, "--no-tags", pin.repository, backports.devRevision], source);
    } else run("git", ["fetch", `--depth=${depth}`, "--no-tags", pin.repository, pin.revision, backports.base, backports.devRevision,
      ...pullRequests.flatMap(pr => [...(pr.baseRevision ? [pr.baseRevision] : []), ...(pr.commits ?? [pr.revision])])], source);
    let commit = linear ? backports.devRevision : pin.revision;
    for (const [index, stage] of stages.entries()) {
      if (pullRequests.length) validatePoe2BackportHistory(source, stage, backports.devRevision);
      const tree = run("git", ["merge-tree", "--write-tree", "--no-messages",
        `--merge-base=${stage.baseRevision ?? (index === 0 ? backports.base : backports.devRevision)}`, commit, stage.revision], source);
      if (tree !== stage.mergedTree) throw new Error("PoB2 backport merge differs from the reviewed tree");
      // Preserve every reviewed stage as a parent of the local synthetic merge chain.
      commit = run("git", ["-c", "user.name=Browser PoB", "-c", "user.email=browser-pob@localhost",
        "commit-tree", tree, "-p", commit, "-p", stage.revision, "-m", "Assemble PoB2 beta with reviewed backports"], source);
    }
    run("git", ["checkout", "--detach", commit], source);
  }
  let chain = run("git", ["rev-parse", "HEAD"], source);
  if (linear) validatePoe2BackportHistory(source, { commits: linear }, pin.revision);
  for (const stage of [...stages].reverse()) {
    const parents = run("git", ["show", "-s", "--format=%P", chain], source).split(" ");
    if (parents.length !== 2 || parents[1] !== stage.revision ||
        run("git", ["rev-parse", `${chain}^{tree}`], source) !== stage.mergedTree) {
      throw new Error("Local PoB2 source does not match the reviewed backport chain");
    }
    if (pullRequests.length) validatePoe2BackportHistory(source, stage, backports.devRevision);
    chain = parents[0];
  }
  if (run("git", ["rev-parse", `${pin.revision}^{tree}`], source) !== pin.tree ||
      run("git", ["rev-parse", "HEAD^{tree}"], source) !== (backports?.mergedTree ?? pin.tree) ||
      chain !== (linear ? backports.devRevision : pin.revision) ||
      run("git", ["rev-parse", "HEAD:manifest.xml"], source) !== run("git", ["rev-parse", `${pin.revision}:manifest.xml`], source) ||
      run("git", ["status", "--porcelain", "--untracked-files=all", "--ignored"], source)) {
    throw new Error(`Local PoB2 source does not match the pinned source. Preserve any edits and move ${source} aside.`);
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
    const additions = linear ? `${linear.length} reviewed dev commits` : `${pullRequests.length} reviewed pull requests`;
    console.log(`Packing PoB2 ${pin.version} ${pin.revision} with ${additions}`);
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
