import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { poe2SourcePath } from "./pack.mjs";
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
];

test("PoE2 performance overlay checks every pinned source and leaves the checkout untouched", async t => {
  const original = await Promise.all(expectedPaths.map(path => readFile(join(checkout, path))));
  const overlay = await applyPoe2Performance(checkout);
  assert.deepEqual([...overlay.keys()], expectedPaths);
  assert.deepEqual(await Promise.all(expectedPaths.map(path => readFile(join(checkout, path)))), original);

  const stage = await mkdtemp(join(tmpdir(), "browser-poe2-performance-"));
  t.after(() => rm(stage, { force: true, recursive: true }));
  for (const [path, bytes] of overlay) {
    const target = join(stage, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes);
  }
  await assert.rejects(applyPoe2Performance(stage), /source differs from pinned patch/);

  if (process.env.POB2_PERFORMANCE_BUSTED === "1") {
    const specPath = fileURLToPath(new URL("./performance.spec.lua", import.meta.url));
    const powerReportSpec = "spec/System/TestPowerReport_spec.lua";
    const upstreamSpec = await readFile(join(checkout, powerReportSpec), "utf8");
    // Upstream now supplies the radius-jewel-aware power cache fixture.
    assert.match(upstreamSpec, /mainEnv = \{ grantedPassives = \{ \}, radiusJewelList = \{ \} \}/);
    const patchedSpecPath = join(stage, powerReportSpec);
    await mkdir(dirname(patchedSpecPath), { recursive: true });
    await writeFile(patchedSpecPath, upstreamSpec);
    const mounts = [...expectedPaths, powerReportSpec].flatMap(path => ["-v", join(stage, path) + ":/pob/" + path + ":ro"]);
    const result = spawnSync("docker", [
      "run", "--rm", "--network", "none", "-v", checkout + ":/pob:ro", ...mounts,
      "-v", specPath + ":/evidence/performance_spec.lua:ro", "--workdir", "/pob",
      "ghcr.io/pathofbuildingcommunity/pathofbuilding-tests:latest",
      "busted", "--lua=luajit", "../spec/System/TestPowerReport_spec.lua",
      "../spec/System/TestItemDBControl_spec.lua", "../spec/System/TestImportTab_spec.lua",
      "../spec/System/TestTreeTab_spec.lua", "../spec/System/TestPassiveScaling_spec.lua",
      "../spec/System/TestPassiveWording_spec.lua", "/evidence/performance_spec.lua",
    ], { encoding: "utf8" });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /[1-9]\d* successes \/ 0 failures \/ 0 errors/);
  }
});
