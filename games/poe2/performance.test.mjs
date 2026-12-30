import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { poe2SourcePath } from "./pack.mjs";
import { applyPoe2SourcePatch } from "./apply-source-patch.mjs";
import { applyPoe2Performance } from "./performance.mjs";

const pin = JSON.parse(await readFile(new URL("./source-pin.json", import.meta.url), "utf8"));
const checkout = process.env.POB2_SOURCE_ROOT
  ? resolve(process.env.POB2_SOURCE_ROOT)
  : poe2SourcePath(pin);
const expectedPaths = [
  "src/Classes/CalcsTab.lua",
  "src/Classes/ItemDBControl.lua",
  "src/Classes/ItemsTab.lua",
  "src/Classes/PassiveTreeView.lua",
  "src/Classes/CompareEntry.lua",
  "src/Modules/Build.lua",
  "src/Modules/CalcPassiveReuse.lua",
  "src/Modules/CalcSetup.lua",
  "src/Modules/CalcTriggers.lua",
  "src/Modules/Calcs.lua",
];

test("PoE2 performance overlay checks every pinned source and leaves the checkout untouched", async t => {
  const added = "src/Modules/CalcPassiveReuse.lua";
  const existing = expectedPaths.filter(path => path !== added);
  const original = await Promise.all(existing.map(path => readFile(join(checkout, path))));
  const overlay = await applyPoe2Performance(checkout);
  assert.deepEqual([...overlay.keys()], expectedPaths);
  assert.deepEqual(await Promise.all(existing.map(path => readFile(join(checkout, path)))), original);
  await assert.rejects(readFile(join(checkout, added)), { code: "ENOENT" });

  const stage = await mkdtemp(join(tmpdir(), "browser-poe2-performance-"));
  t.after(() => rm(stage, { force: true, recursive: true }));
  // Docker cannot mount a new file inside a read-only checkout. Stage its
  // containing directory, preserving every other upstream module.
  if (process.env.POB2_PERFORMANCE_BUSTED === "1") {
    await cp(join(checkout, "src/Modules"), join(stage, "src/Modules"), { recursive: true });
  }
  for (const [i, path] of existing.entries()) {
    await mkdir(dirname(join(stage, path)), { recursive: true });
    await writeFile(join(stage, path), original[i]);
  }
  await writeFile(join(stage, added), overlay.get(added));
  await assert.rejects(applyPoe2Performance(stage), /added file already exists/);
  await rm(join(stage, added));
  await writeFile(join(stage, existing[0]), "changed");
  await assert.rejects(applyPoe2Performance(stage), /source differs from pinned patch/);

  for (const [path, bytes] of overlay) {
    const target = join(stage, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes);
  }

  const triggerSpec = "spec/System/TestTriggers_spec.lua";
  const triggers = await applyPoe2SourcePatch(checkout, new URL("./triggers.spec.patch", import.meta.url),
    "7a51d8ffcd36b5325b986c404920269ede007b07d702b6119e20c3682f0e05f0");
  if (process.env.POB2_PERFORMANCE_BUSTED === "1") {
    const specPath = fileURLToPath(new URL("./performance.spec.lua", import.meta.url));
    const powerReportSpec = "spec/System/TestPowerReport_spec.lua";
    const upstreamSpec = await readFile(join(checkout, powerReportSpec), "utf8");
    // Upstream now supplies the radius-jewel-aware power cache fixture.
    assert.match(upstreamSpec, /mainEnv = \{ grantedPassives = \{ \}, radiusJewelList = \{ \} \}/);
    const patchedSpecPath = join(stage, powerReportSpec);
    await mkdir(dirname(patchedSpecPath), { recursive: true });
    await writeFile(patchedSpecPath, upstreamSpec);
    await writeFile(join(stage, triggerSpec), triggers.get(triggerSpec));
    const mounts = [...expectedPaths.filter(path => !path.startsWith("src/Modules/")),
      "src/Modules", powerReportSpec, triggerSpec].flatMap(path => ["-v", join(stage, path) + ":/pob/" + path + ":ro"]);
    const result = spawnSync("docker", [
      "run", "--rm", "--network", "none", "-v", checkout + ":/pob:ro", ...mounts,
      "-v", specPath + ":/evidence/performance_spec.lua:ro", "--workdir", "/pob",
      "ghcr.io/pathofbuildingcommunity/pathofbuilding-tests:latest",
      "busted", "--lua=luajit", "../spec/System/TestPowerReport_spec.lua", "../spec/System/TestTriggers_spec.lua",
      "../spec/System/TestItemDBControl_spec.lua", "../spec/System/TestImportTab_spec.lua",
      "../spec/System/TestImportReimport_spec.lua", "../spec/System/TestItemParse_spec.lua",
      "../spec/System/TestMinionRage_spec.lua", "../spec/System/TestSkillLevelStats_spec.lua",
      "../spec/System/TestDefence_spec.lua", "../spec/System/TestMiscCalculator_spec.lua",
      "../spec/System/TestTreeTab_spec.lua", "../spec/System/TestPassiveScaling_spec.lua",
      "../spec/System/TestPassiveWording_spec.lua", "/evidence/performance_spec.lua",
    ], { encoding: "utf8" });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /[1-9]\d* successes \/ 0 failures \/ 0 errors/);
  }
});

async function packedCore() {
  const AdmZip = createRequire(new URL("../../upstream/deno.json", import.meta.url))("adm-zip");
  const payload = fileURLToPath(new URL("../../.runtime/payload-poe2/", import.meta.url));
  const manifest = JSON.parse(await readFile(join(payload, "manifest.json"), "utf8"));
  assert.equal(manifest.sourceRevision, pin.revision);
  const core = manifest.packages.find(entry => entry.id === "core");
  const zip = new AdmZip(join(payload, "packages", core.sha256 + ".zip"));
  assert.match(zip.readAsText("manifest.xml"), /<Version [^>]*branch="master"/);
  return { manifest, payload, zip };
}

test("the packed PoE2 core preserves every performance patch and both worker paths", async () => {
  const { zip } = await packedCore();
  const overlay = await applyPoe2Performance(checkout);
  for (const path of expectedPaths) {
    assert.ok(zip.readFile(path.slice("src/".length))?.equals(overlay.get(path)), path);
  }
  const source = zip.readAsText("Classes/CalcsTab.lua");
  assert.match(source, /self:evaluateNodePowerBatch\(items, calcFunc, calcBase\)/);
  assert.match(source, /self:evaluateNodePowerBatch\(items, queue\.calcFunc, queue\.calcBase, true\)/);
  assert.match(source, /fullDPSOnly = true, reusePassives = true, prepareMeleeHits = true/);
});

test("PoE2 shared tree images match the original files and retain all virtual names", async () => {
  const { manifest, payload, zip } = await packedCore();
  const rows = zip.readAsText(".image.tsv").split("\n").map(line => line.split("\t"));
  const indexed = new Map(rows.map(([path, ...details]) => [path, details]));
  const names = new Set(manifest.packages.flatMap(entry => entry.files.map(file => file.path)));
  let saved = 0;
  for (const [path, width, height, target] of rows) {
    if (!target) continue;
    assert.match(path, /^TreeData\//);
    assert.match(target, /^TreeData\//);
    assert.ok(names.has(path) && names.has(target));
    assert.deepEqual(indexed.get(target), [width, height]);
    const original = await readFile(join(checkout, "src", path));
    assert.ok(original.equals(await readFile(join(payload, "root", target))), path);
    await assert.rejects(readFile(join(payload, "root", path)), { code: "ENOENT" });
    saved += original.length;
  }
  assert.ok(saved > 0, "Expected shared PoE2 tree assets");
});
