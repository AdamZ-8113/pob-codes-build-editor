import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import {
  GENERATION_CONTRACT_INPUTS,
  GENERATION_SHELL_ROOTS,
  releaseFingerprint,
  treeImageAliases,
} from "../../scripts/release/materialize-import2.mjs";
import { materializeImport2Disabled } from "../../scripts/release/materialize-import2-disabled.mjs";
import { verifyImport2Release } from "../../scripts/release/verify-import2-release.mjs";

test("release omits only direct tree image duplicates with matching dimensions", () => {
  const original = "TreeData/3_29/mastery-active-effect-3.png";
  const alias = "TreeData/3_30/mastery-active-effect-3.png";
  const row = alias + "\t1024\t512\t" + original;
  const index = original + "\t1024\t512\n" + row + "\nTreeData/3_30/jewel-3.png\t32\t32";
  assert.deepEqual([...treeImageAliases(index)], [alias]);
  assert.throws(() => treeImageAliases(row), /Invalid tree image alias/);
  assert.throws(() => treeImageAliases(index.replace("1024", "512")), /Invalid tree image alias/);
  assert.throws(() => treeImageAliases(index + "\nTreeData/other.png\t1024\t512\t" + alias), /Invalid tree image alias/);
});

const config = Object.freeze({
  basePath: "/browserpob",
  siteOrigin: "https://pob.codes",
  productName: "PoB Codes Build Editor",
  repositoryUrl: "https://github.com/AdamZ-8113/pob-codes-build-editor",
  apiBaseUrl: "",
  telemetryEndpoint: "",
});

test("generation identity covers public config, materializer, shell, payload, and legal inputs", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "build-editor-identity-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const path of GENERATION_CONTRACT_INPUTS) {
    const absolute = join(root, path);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, `contract:${path}\n`);
  }
  for (const path of GENERATION_SHELL_ROOTS) {
    await mkdir(join(root, path), { recursive: true });
    await writeFile(join(root, path, "input.txt"), `shell:${path}\n`);
  }
  const payloadRoot = join(root, ".runtime/payload");
  const poe2PayloadRoot = join(root, ".runtime/payload-poe2");
  await mkdir(poe2PayloadRoot, { recursive: true });
  await writeFile(join(poe2PayloadRoot, "manifest.json"), "{}\n");
  await mkdir(join(payloadRoot, "root"), { recursive: true });
  await writeFile(join(payloadRoot, "manifest.json"), "{}\n");
  await writeFile(join(payloadRoot, "root/input.lua"), "return true\n");

  const fingerprint = () => releaseFingerprint(config, { root, payloadRoot });
  const baseline = await fingerprint();
  await writeFile(join(poe2PayloadRoot, "manifest.json"), "changed\n");
  assert.notEqual(await fingerprint(), baseline);
  await writeFile(join(poe2PayloadRoot, "manifest.json"), "{}\n");
  assert.notEqual(await releaseFingerprint({ ...config, telemetryEndpoint: "https://api.pob.codes/events" }, { root, payloadRoot }), baseline);

  await writeFile(join(root, "scripts/release/materialize-import2.mjs"), "changed materializer\n");
  assert.notEqual(await fingerprint(), baseline);
  await writeFile(join(root, "scripts/release/materialize-import2.mjs"), "contract:scripts/release/materialize-import2.mjs\n");

  await writeFile(join(root, "src/input.txt"), "changed shell\n");
  assert.notEqual(await fingerprint(), baseline);
  await writeFile(join(root, "src/input.txt"), "shell:src\n");

  await writeFile(join(root, "PATH_OF_BUILDING_LICENSE.md"), "changed legal bytes\n");
  assert.notEqual(await fingerprint(), baseline);
  await writeFile(join(root, "PATH_OF_BUILDING_LICENSE.md"), "contract:PATH_OF_BUILDING_LICENSE.md\n");

  await writeFile(join(payloadRoot, "root/input.lua"), "return false\n");
  assert.notEqual(await fingerprint(), baseline);
});

test("disabled release materializes and passes the production release verifier", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "build-editor-disabled-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const releaseDirectory = join(root, "release");
  await materializeImport2Disabled({ releaseDirectory, stagingDirectory: join(root, "staging") });
  const verified = await verifyImport2Release(releaseDirectory);
  assert.equal(verified.release.mode, "disabled");
  assert.equal(verified.release.current, null);
  assert.match(await readFile(join(releaseDirectory, "browserpob/index.html"), "utf8"), /Build Editor temporarily unavailable/);
});
