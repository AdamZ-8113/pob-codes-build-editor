// Adapted from atty303/pob-web packages/packer/src/pack.ts (MIT).
// This entry point consumes an already pinned/patched local checkout; it never
// chooses a release or writes the existing headless Browser-PoB assets.
import { ensureDir, walk } from "@std/fs";
import { dirname, relative, resolve } from "@std/path";
import * as zstd from "@bokuweb/zstd-wasm";
import AdmZip from "adm-zip";
import { parseDDSDX10 } from "dds";
import { imageDimensionsFromData } from "image-dimensions";
import { Buffer } from "node:buffer";
import { createPackages, sourceKind } from "./packages.ts";
import { exposeExactRebuild } from "./calculation-adapter.ts";
import { guardJewelInflate, sparseTimelessSeeds } from "./timeless-adapter.ts";
import { disableAnimationsByDefault } from "./ui-defaults-adapter.ts";
import { applyGemHoverPatch } from "../../../../scripts/patches/gem-hover-patch.mjs";
import { applyItemComparisonPatch } from "../../../../scripts/patches/item-comparison-patch.mjs";
import { applyJewelSpecPatch } from "../../../../scripts/patches/jewel-spec-patch.mjs";
import { applyNodePowerPatch } from "../../../../scripts/patches/node-power-patch.mjs";
import { applyStatusTextPatch } from "../../../../scripts/patches/status-text-patch.mjs";
import { applyUniqueSortPatch } from "../../../../scripts/patches/unique-sort-patch.mjs";
import { applyImportTabHostPatch } from "../../../../scripts/patches/importtab-host-patch.mjs";
import { applyPreferredExportSitePatch } from "../../../../scripts/patches/preferred-export-site-patch.mjs";
import { applyBuildListPendingPatch } from "../../../../scripts/patches/build-list-pending-patch.mjs";
import { applyPowerNodeDepthPatch } from "../../../../scripts/patches/power-node-depth-patch.mjs";
import { applyTreeConnectorCullingPatch } from "../../../../scripts/patches/tree-connector-culling-patch.mjs";
import { appendModCacheSupplement } from "../../../../scripts/patches/mod-cache-supplement-patch.mjs";
import { sha256, stalePackageHashes, validatePayloadManifest } from "../../../payload-manifest.ts";
import { STATIC_ASSET_LIMIT, TEXTURE_PART_BYTES, texturePartHeader } from "../../../image-asset.ts";

const [source, destination, option] = Deno.args;
const poe2 = option === "--poe2";
// --stage writes the adapted sources to <destination>/root for the ModCache
// supplement generator (scripts/build/mod-cache); a payload requires its output.
const stage = option === "--stage";
const supplementPath = option?.startsWith("--mod-cache-supplement=")
  ? option.slice("--mod-cache-supplement=".length)
  : undefined;
if (!source || !destination || Deno.args.length !== 3 || !(stage || supplementPath || poe2)) {
  throw new Error(
    "Usage: pack.ts <pinned-source-directory> <payload-directory> --mod-cache-supplement=<file>\n" +
      "       pack.ts <pinned-source-directory> <stage-directory> --stage\n" +
      "       pack.ts <pinned-poe2-source-directory> <payload-directory> --poe2",
  );
}
const repoDir = resolve(source);
const payloadDir = resolve(destination);
const pin = JSON.parse(await Deno.readTextFile(new URL(
  `../../../../${poe2 ? "games/poe2/" : ""}source-pin.json`, import.meta.url,
)));
const poe2Overrides = new Map<string, Uint8Array>();
if (poe2) {
  const { applyPoe2Performance } = await import("../../../../games/poe2/performance.mjs");
  const { applyPoe2SourcePatch } = await import("../../../../games/poe2/apply-source-patch.mjs");
  const patch = new URL("../../../../games/poe2/browser-compat.patch", import.meta.url);
  for (const overlays of [
    await applyPoe2Performance(repoDir),
    await applyPoe2SourcePatch(repoDir, patch, pin.compatibilityPatchSha256),
  ]) {
    for (const [path, content] of overlays) {
      if (poe2Overrides.has(path)) throw new Error(`PoB2 overlays overlap: ${path}`);
      poe2Overrides.set(path, content);
    }
  }
}
const modCacheSupplement = supplementPath ? await Deno.readFile(supplementPath) : undefined;
const readPoe1Patch = (id: string) => poe2
  ? Promise.resolve(new Uint8Array())
  : Deno.readFile(new URL(`../../../../${pin.adapters[id].patchFile}`, import.meta.url));
const gemHoverPatch = await readPoe1Patch("gemDropdownHover");
const itemComparisonPatch = await readPoe1Patch("limitedUniqueItemComparisons");
const jewelSpecPatch = await readPoe1Patch("calculationOnlyJewelSpecs");
const nodePowerPatch = await readPoe1Patch("nodePowerDelegation");
const statusTextPatch = await readPoe1Patch("compactStatusText");
const uniqueSortPatch = await readPoe1Patch("uniqueSortDelegation");
const importTabHostPatch = await readPoe1Patch("importTabHostCapabilities");
const preferredExportSitePatch = await readPoe1Patch("preferredExportSite");
const buildListPendingPatch = await readPoe1Patch("buildListPendingFolders");
const powerNodeDepthPatch = await readPoe1Patch("powerNodeDepthDefault");
const treeConnectorCullingPatch = await readPoe1Patch("treeConnectorCulling");
await ensureDir(payloadDir);
await zstd.init();

const zip = new AdmZip();
const imageIndex: string[] = [];
const sharedTreeImages = new Map<string, string>();
const imageAssets: { path: string; bytes: number; sha256: string }[] = [];
const basePath = `${repoDir}/src`;
const imageRoot = `${payloadDir}/${poe2 ? "root.next" : "root"}`;
const timelessSeedHelper = poe2 ? "" : await Deno.readTextFile(new URL("./timeless-seeds.lua", import.meta.url));
const timelessInflateHelper = poe2 ? "" : await Deno.readTextFile(new URL("./timeless-inflate.lua", import.meta.url));

async function writeImageAsset(path: string, content: Uint8Array<ArrayBuffer>) {
  await Deno.writeFile(`${imageRoot}/${path}`, content);
  if (poe2) imageAssets.push({ path, bytes: content.byteLength, sha256: await sha256(content) });
}

async function addImage(relPath: string, content: Uint8Array<ArrayBuffer>) {
  const dimensions = relPath.endsWith(".dds.zst") ? ddsSize(content) : imageDimensionsFromData(content);
  if (!dimensions) throw new Error(`Unsupported or invalid image: ${relPath}`);
  // Keep every Lua-facing name and dimension. Only the stored bytes are shared.
  let alias: string | undefined;
  // PoE1's jewel atlases also have direct static consumers. Limit sharing
  // there to the large backgrounds and mastery effects loaded by the driver.
  const shareable = poe2 || /\/(?:ascendancy-background|mastery-active-effect)-\d+\.png$/.test(relPath);
  if (shareable && relPath.startsWith("TreeData/") && content.byteLength <= STATIC_ASSET_LIMIT) {
    const digest = await sha256(content);
    alias = sharedTreeImages.get(digest);
    if (!alias) sharedTreeImages.set(digest, relPath);
  }
  imageIndex.push([relPath, dimensions.width, dimensions.height, ...(alias ? [alias] : [])].join("\t"));
  zip.addFile(relPath, Buffer.alloc(0));
  if (alias) return;
  if (!stage) {
    await ensureDir(dirname(`${imageRoot}/${relPath}`));
    if (poe2 && content.byteLength > STATIC_ASSET_LIMIT) {
      if (!relPath.endsWith(".dds.zst")) throw new Error(`Oversized non-texture asset: ${relPath}`);
      for (let start = 0, part = 0; start < content.byteLength; start += TEXTURE_PART_BYTES, part++) {
        await writeImageAsset(`${relPath}.part${part}`, content.subarray(start, start + TEXTURE_PART_BYTES));
      }
      await writeImageAsset(relPath, texturePartHeader(content.byteLength));
    } else {
      await writeImageAsset(relPath, content);
    }
  }
}

// Stable traversal makes the metadata and archive ordering reproducible.
const entries = [];
for await (const entry of walk(basePath, { includeDirs: true, followSymlinks: false })) entries.push(entry);
entries.sort((a, b) => a.path.localeCompare(b.path));
for (const entry of entries) {
  const relPath = relative(basePath, entry.path).replaceAll("\\", "/");
  if (relPath === "Export" || relPath.startsWith("Export/")) continue;
  if (entry.isDirectory) {
    if (relPath) zip.addFile(`${relPath}/`, Buffer.alloc(0));
    continue;
  }
  const kind = sourceKind(relPath);
  if (kind === "image") {
    await addImage(relPath, await Deno.readFile(entry.path));
  }
  if (kind === "data") {
    const content = poe2Overrides.get(`src/${relPath}`) ?? await Deno.readFile(entry.path);
    poe2Overrides.delete(`src/${relPath}`);
    const newRelPath = relPath.replaceAll("Specific_Skill_Stat_Descriptions", "specific_skill_stat_descriptions");
    const newContent = relPath.endsWith("StatDescriber.lua")
      ? new TextEncoder().encode(
        new TextDecoder().decode(content).replaceAll(
          "Specific_Skill_Stat_Descriptions",
          "specific_skill_stat_descriptions",
        ),
      )
      : content;
    if (poe2) {
      zip.addFile(newRelPath, Buffer.from(newContent));
      continue;
    }
    const comparisonInput = relPath === "Classes/ItemsTab.lua"
      ? new TextEncoder().encode(applyItemComparisonPatch(new TextDecoder().decode(newContent), Buffer.from(itemComparisonPatch), pin.adapters.limitedUniqueItemComparisons))
      : newContent;
    const adapted = relPath === "Modules/Build.lua"
      ? new TextEncoder().encode(exposeExactRebuild(new TextDecoder().decode(newContent)))
      : relPath === "Modules/Main.lua"
      ? new TextEncoder().encode(disableAnimationsByDefault(new TextDecoder().decode(newContent), pin.adapters.browserUiDefaults))
      : relPath === "Classes/GemSelectControl.lua"
      ? new TextEncoder().encode(applyStatusTextPatch(
        applyGemHoverPatch(new TextDecoder().decode(newContent), Buffer.from(gemHoverPatch), pin.adapters.gemDropdownHover),
        Buffer.from(statusTextPatch), pin.adapters.compactStatusText, `src/${relPath}`,
      ))
      : relPath === "Classes/TreeTab.lua"
      ? new TextEncoder().encode(applyPowerNodeDepthPatch(
        applyStatusTextPatch(
          new TextDecoder().decode(newContent), Buffer.from(statusTextPatch), pin.adapters.compactStatusText, `src/${relPath}`,
        ),
        Buffer.from(powerNodeDepthPatch), pin.adapters.powerNodeDepthDefault, `src/${relPath}`,
      ))
      : relPath === "Classes/PassiveTree.lua" || relPath === "Classes/PassiveTreeView.lua"
      ? new TextEncoder().encode(applyTreeConnectorCullingPatch(
        new TextDecoder().decode(newContent), Buffer.from(treeConnectorCullingPatch), pin.adapters.treeConnectorCulling, `src/${relPath}`,
      ))
      : relPath === "Modules/ToastNotification.lua"
      ? new TextEncoder().encode(applyStatusTextPatch(
        new TextDecoder().decode(newContent), Buffer.from(statusTextPatch), pin.adapters.compactStatusText, `src/${relPath}`,
      ))
      : relPath === "Classes/CalcsTab.lua"
      ? new TextEncoder().encode(applyPowerNodeDepthPatch(
        applyNodePowerPatch(new TextDecoder().decode(newContent), Buffer.from(nodePowerPatch), pin.adapters.nodePowerDelegation),
        Buffer.from(powerNodeDepthPatch), pin.adapters.powerNodeDepthDefault, `src/${relPath}`,
      ))
      : relPath === "Classes/ItemDBControl.lua"
      ? new TextEncoder().encode(applyUniqueSortPatch(new TextDecoder().decode(newContent), Buffer.from(uniqueSortPatch), pin.adapters.uniqueSortDelegation))
      : relPath === "Classes/ItemsTab.lua"
      ? new TextEncoder().encode(applyJewelSpecPatch(new TextDecoder().decode(comparisonInput), Buffer.from(jewelSpecPatch), pin.adapters.calculationOnlyJewelSpecs, `src/${relPath}`))
      : relPath === "Classes/PassiveSpec.lua"
      ? new TextEncoder().encode(applyJewelSpecPatch(new TextDecoder().decode(newContent), Buffer.from(jewelSpecPatch), pin.adapters.calculationOnlyJewelSpecs, `src/${relPath}`))
      : relPath === "Classes/ImportTab.lua"
      ? new TextEncoder().encode(applyPreferredExportSitePatch(
        applyImportTabHostPatch(new TextDecoder().decode(newContent), Buffer.from(importTabHostPatch), pin.adapters.importTabHostCapabilities),
        Buffer.from(preferredExportSitePatch),
        pin.adapters.preferredExportSite,
      ))
      : relPath === "Modules/BuildListHelpers.lua"
      ? new TextEncoder().encode(applyBuildListPendingPatch(
        new TextDecoder().decode(newContent),
        Buffer.from(buildListPendingPatch),
        pin.adapters.buildListPendingFolders,
      ))
      : relPath === "Modules/DataLegionLookUpTableHelper.lua"
      ? new TextEncoder().encode(sparseTimelessSeeds(new TextDecoder().decode(newContent), timelessSeedHelper))
      : relPath === "Modules/DataJewelFileLoader.lua"
      ? new TextEncoder().encode(guardJewelInflate(new TextDecoder().decode(newContent), timelessInflateHelper))
      : relPath === "Data/ModCache.lua" && modCacheSupplement
      ? appendModCacheSupplement(newContent, modCacheSupplement, pin.generated.masteryModCacheSupplement)
      : newContent;
    zip.addFile(newRelPath, Buffer.from(adapted));
  }
}
// This checked addition has no upstream directory entry until PoB2 absorbs #3080.
const passiveReuse = "src/Modules/CalcPassiveReuse.lua";
if (poe2Overrides.has(passiveReuse)) {
  zip.addFile(passiveReuse.slice("src/".length), Buffer.from(poe2Overrides.get(passiveReuse)!));
  poe2Overrides.delete(passiveReuse);
}
if (poe2Overrides.size) throw new Error("PoB2 overlay files were not included in the payload");
// PoB 2.69.0's 3.30 trees declare these same CDN atlases as 3.29 but
// omit the PNGs. Use the exact matching upstream bytes from the same checkout.
for (const [file, version, hash] of poe2 ? [] : [
  ["jewel-3.png", "b4c992ca", "c2a3134f8e0ece177c46cfc531937038e4448cd4185a80243acb04d72bac7525"],
  ["jewel-radius.png", "1011b076", "84dfda13fd672dd02a56bb6d6a031ddcc079691c8a2c1a4002a3bb6c124d1b87"],
]) {
  const url = `https://web.poecdn.com/image/passive-skill/${file}?${version}`;
  const declaration = `["filename"]= "${url}"`;
  for (const tree of ["3_30", "3_30_ruthless"]) {
    const targetDir = `TreeData/${tree}`;
    const targetPath = `${targetDir}/${file}`;
    if (zip.getEntry(targetPath) || !zip.getEntry(`${targetDir}/sprites.lua`)) continue;
    if (!zip.readAsText(`${targetDir}/sprites.lua`).includes(declaration)) continue;
    const content = await Deno.readFile(`${basePath}/TreeData/3_29/${file}`);
    if (!zip.readAsText("TreeData/3_29/sprites.lua").includes(declaration) || await sha256(content) !== hash) {
      throw new Error(`Cannot restore ${targetPath}: the 3.29 source does not match ${url}`);
    }
    await addImage(targetPath, content);
  }
}
if (modCacheSupplement && !zip.getEntry("Data/ModCache.lua")) {
  throw new Error("ModCache supplement: Data/ModCache.lua is missing from the packed sources");
}
const luaPath = `${repoDir}/runtime/lua`;
for await (const entry of walk(luaPath, { includeDirs: false, exts: [".lua"] })) {
  zip.addFile(
    `lua/${relative(luaPath, entry.path).replaceAll("\\", "/")}`,
    Buffer.from(await Deno.readFile(entry.path)),
  );
}
zip.addFile(".image.tsv", Buffer.from(imageIndex.join("\n")));
if (poe2) zip.addFile("lua/browser-poe2.lua", Buffer.from("return true\n"));
let versionElements = 0;
const manifest = (await Deno.readTextFile(`${repoDir}/manifest.xml`)).replace(
  /<Version\b([^>]*?)\s*\/>/g,
  (_tag, attributes: string) => {
    versionElements++;
    const number = /\bnumber\s*=\s*(?:"([^"]+)"|'([^']+)')/.exec(attributes);
    if (!number) {
      throw new Error("PoB manifest Version is missing its version number");
    }
    if (poe2 && (number[1] ?? number[2]) !== pin.version) throw new Error("Unexpected PoB2 manifest version");
    // Keep the upstream version and mark the payload as installed.
    // PoB then uses /app/user for saves and leaves developer mode disabled.
    const preserved = attributes.replace(/\s+(?:platform|branch)\s*=\s*(?:"[^"]*"|'[^']*')/g, "").trim();
    return `<Version ${preserved} platform="win32" branch="${poe2 ? pin.branch : "beta"}" />`;
  },
);
if (versionElements !== 1) throw new Error(`Expected one PoB manifest Version element, found ${versionElements}`);
zip.addFile("installed.cfg", Buffer.alloc(0));
zip.addFile("manifest.xml", Buffer.from(manifest));
for (const file of ["changelog.txt", "help.txt", "LICENSE.md"]) {
  zip.addFile(file, Buffer.from(await Deno.readFile(`${repoDir}/${file}`)));
}
// AdmZip otherwise records the wall clock for every entry.
for (const entry of zip.getEntries()) entry.header.time = new Date(2000, 0, 1);
if (stage) {
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const target = `${payloadDir}/root/${entry.entryName}`;
    await ensureDir(dirname(target));
    await Deno.writeFile(target, entry.getData());
  }
  console.log(`Staged ${zip.getEntries().length} entries for the ModCache supplement in ${payloadDir}`);
  Deno.exit(0);
}
const { manifest: payloadManifest, archives } = await createPackages(
  zip.getEntries().filter((entry) => !entry.isDirectory).map((entry) => ({
    path: entry.entryName,
    data: entry.getData(),
  })),
  pin.revision,
  zip.getEntries().filter((entry) => entry.isDirectory).map((entry) => entry.entryName.replace(/\/$/, "")),
);
let previous, predecessor;
try {
  previous = validatePayloadManifest(JSON.parse(await Deno.readTextFile(`${payloadDir}/manifest.json`)));
} catch (error) {
  if (!(error instanceof Deno.errors.NotFound)) throw error;
}
try {
  predecessor = validatePayloadManifest(JSON.parse(await Deno.readTextFile(`${payloadDir}/manifest.previous.json`)));
} catch (error) {
  if (!(error instanceof Deno.errors.NotFound)) throw error;
}
await ensureDir(`${payloadDir}/packages`);
for (const [hash, bytes] of archives) {
  const target = `${payloadDir}/packages/${hash}.zip`;
  try {
    if (await sha256(await Deno.readFile(target)) === hash) continue;
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  // Do not truncate a content-addressed object an existing session may read.
  const next = `${payloadDir}/packages/${hash}.next.zip`;
  await Deno.writeFile(next, bytes);
  await Deno.rename(next, target);
}
// Keep the explicit legacy regeneration path until migration acceptance is complete.
await Deno.writeFile(`${payloadDir}/root.next.zip`, zip.toBuffer());
await Deno.rename(`${payloadDir}/root.next.zip`, `${payloadDir}/root.zip`);
await Deno.writeTextFile(`${payloadDir}/manifest.next.json`, JSON.stringify(payloadManifest));
if (previous) await Deno.writeTextFile(`${payloadDir}/manifest.previous.json`, JSON.stringify(previous));
await Deno.rename(`${payloadDir}/manifest.next.json`, `${payloadDir}/manifest.json`);
// Only previous manifest-owned hashes are eligible; never enumerate/delete the directory.
for (const hash of stalePackageHashes(payloadManifest, previous, predecessor)) {
  await Deno.remove(`${payloadDir}/packages/${hash}.zip`).catch((error) => {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  });
}
if (poe2) {
  imageAssets.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  await Deno.writeTextFile(`${payloadDir}/image-assets.next.json`, JSON.stringify(imageAssets));
}
console.log(`Packed ${zip.getEntries().length} entries and ${imageIndex.length} local images into ${payloadDir}`);

function ddsSize(bytes: Uint8Array) {
  const texture = parseDDSDX10(zstd.decompress(bytes));
  return { width: texture.extent[0], height: texture.extent[1] };
}
