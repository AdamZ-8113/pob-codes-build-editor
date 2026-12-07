import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:net";
import test from "node:test";
import { browserChannel } from "../../scripts/lib/browser-channel.mjs";
import { harnessEnvironment, main, selectHarnesses, validateRegistry } from "../../scripts/test-browser.mjs";

const registry = JSON.parse(await readFile(new URL("../browser-harnesses.json", import.meta.url), "utf8"));
const discovered = (await readdir(new URL("../browser/", import.meta.url))).filter(name => name.endsWith(".mjs"));

test("every browser harness is classified exactly once with local-only reasons", () => {
  validateRegistry(registry, discovered);
  for (const invalid of [
    { ci: [], localOnly: Object.fromEntries(discovered.map(name => [name, "manual"])) },
    { ...registry, ci: [...registry.ci, "test-new.mjs"] },
    { ...registry, ci: registry.ci.slice(1) },
    { ...registry, ci: [...registry.ci, registry.ci[0]] },
    { ...registry, localOnly: { ...registry.localOnly, [registry.ci[0]]: "overlap" } },
    { ...registry, localOnly: { ...registry.localOnly, "test-lan-dev.mjs": " " } },
  ]) assert.throws(() => validateRegistry(invalid, discovered), /Browser harness registry is stale/);
  assert.throws(() => validateRegistry(registry, [...discovered, "test-new.mjs"]), /Browser harness registry is stale/);
});

test("browser children cannot inherit an origin override", () => {
  const environment = { DESKTOP_POB_ORIGIN: "https://example.invalid", desktop_pob_origin: "", BUILD_EDITOR_BROWSER_CHANNEL: "", PATH: "tools" };
  assert.deepEqual(harnessEnvironment(environment), { BUILD_EDITOR_BROWSER_CHANNEL: "", PATH: "tools" });
  assert.equal(environment.DESKTOP_POB_ORIGIN, "https://example.invalid");
});

test("browser selection preserves manual Chrome and opts into bundled Chromium", () => {
  assert.equal(browserChannel({}), "chrome");
  assert.equal(browserChannel({ BUILD_EDITOR_BROWSER_CHANNEL: "" }), undefined);
  assert.equal(browserChannel({ BUILD_EDITOR_BROWSER_CHANNEL: "msedge" }), "msedge");
});

test("runner selects only registered harnesses", () => {
  assert.deepEqual(selectHarnesses(registry, []), registry.ci);
  assert.equal(selectHarnesses(registry, ["--all"]).length, discovered.length);
  assert.deepEqual(selectHarnesses(registry, ["--only", "test-header"]), ["test-header.mjs"]);
  assert.deepEqual(selectHarnesses(registry, ["--only", "test-lan-dev.mjs"]), ["test-lan-dev.mjs"]);
  for (const [group, files] of Object.entries(registry.groups)) assert.deepEqual(selectHarnesses(registry, ["--group", group]), files);
  for (const args of [["--only"], ["--only", "../test-unknown"], ["--all", "--only", "test-header"], ["--group", "missing"], ["--group", "__proto__"]]) {
    assert.throws(() => selectHarnesses(registry, args), /Usage:/);
  }
});

test("CI groups partition all required harnesses and exclude manual tests", () => {
  for (const groups of [undefined, {}, { one: [] }, { one: registry.ci.slice(1) },
    { one: registry.ci, duplicate: [registry.ci[0]] }, { one: [...registry.ci, "test-header.mjs"] }]) {
    assert.throws(() => validateRegistry({ ...registry, groups }, discovered), /partition/);
  }
});

test("runner rejects every origin override before starting a server", async () => {
  for (const name of ["DESKTOP_POB_ORIGIN", "desktop_pob_origin"]) {
    for (const value of ["", "http://127.0.0.1:3999", "https://example.invalid"]) {
      await assert.rejects(main([], { [name]: value }), /refuses DESKTOP_POB_ORIGIN/);
    }
  }
});

test("runner refuses an occupied loopback port without replacing its listener", async () => {
  const listener = createServer(socket => socket.end());
  const owned = await new Promise((resolve, reject) => {
    listener.once("error", error => error.code === "EADDRINUSE" ? resolve(false) : reject(error));
    listener.listen(3010, "127.0.0.1", () => resolve(true));
  });
  try {
    await assert.rejects(main(["--only", "test-browser"], harnessEnvironment()), /refuses an existing listener/);
    if (owned) assert.equal(listener.listening, true);
  } finally {
    if (owned) await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  }
});

test("CI discovers the registered browser command in an independently prepared job", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const viteConfig = await readFile(new URL("../../upstream/vite.local.config.ts", import.meta.url), "utf8");
  const jobStart = workflow.indexOf("\n  browser-harness-group:");
  assert.ok(jobStart > 0, "Dedicated browser harness job must exist");
  const harnessJob = workflow.slice(jobStart);
  assert.match(harnessJob, /persist-credentials: false/);
  assert.match(harnessJob, /npm ci --ignore-scripts/);
  for (const command of ["npm run prepare", "node scripts/build/build-runtime.mjs", "node scripts/build/pack.mjs", "playwright install --with-deps chromium"]) {
    assert.ok(harnessJob.indexOf(command) >= 0 && harnessJob.indexOf(command) < harnessJob.indexOf("npm run test:browser"), command);
  }
  assert.match(harnessJob, /BUILD_EDITOR_BROWSER_CHANNEL:\s*""/);
  assert.doesNotMatch(harnessJob, /continue-on-error:/, "The promoted harness job must block CI on failure");
  // Continue-on-error masks the API conclusion during rollout; outcome retains
  // the actual runner result and must be visible in the job log and summary.
  assert.match(harnessJob, /if: always\(\)[\s\S]*steps\.browser-harnesses\.outcome/);
  assert.match(harnessJob, /GITHUB_STEP_SUMMARY/);
  assert.doesNotMatch(harnessJob, /npm run test:native|build-runtime\.mjs --test/);
  assert.match(harnessJob, /fail-fast: false/);
  assert.match(harnessJob, /npm run test:browser -- --group \$\{\{ matrix.group \}\}/);
  assert.match(harnessJob, /group: \[comparisons, interaction-and-loading\]/);
  assert.deepEqual(Object.keys(registry.groups), ["comparisons", "interaction-and-loading"]);
  const dependencyAliases = [
    ["@zenfs/archives", "{ find: /^@zenfs\\/archives$/, replacement: join(upstream, \"node_modules/@zenfs/archives\") }"],
    ["@zenfs/core", "{ find: /^@zenfs\\/core$/, replacement: join(upstream, \"node_modules/@zenfs/core\") }"],
    ["@zenfs/dom", "{ find: /^@zenfs\\/dom$/, replacement: join(upstream, \"node_modules/@zenfs/dom\") }"],
    ...["comlink", "react", "react-dom", "react-icons"].map(dependency =>
      [dependency, `{ find: "${dependency}", replacement: join(upstream, "node_modules/${dependency}") }`]),
  ];
  for (const [dependency, alias] of dependencyAliases) {
    assert.ok(viteConfig.includes(alias),
      `Cold browser harnesses must resolve ${dependency} through the pinned Deno dependency tree`);
  }
  assert.match(viteConfig, /include:\s*\["@zenfs\/archives",\s*"@zenfs\/core",\s*"@zenfs\/dom",\s*"comlink"\]/,
    "The runtime filesystem and root-level comparison profiler must be optimized before their first request");
  const aggregate = workflow.slice(workflow.indexOf("\n  browser-harnesses:"));
  assert.match(aggregate, /if: always\(\)/);
  assert.match(aggregate, /needs: \[browser-harness-group\]/);
  assert.match(aggregate, /test "\$GROUP_RESULT" = success/);
  const nativeJob = workflow.slice(workflow.indexOf("\n  native-and-browser:"), jobStart);
  assert.match(nativeJob, /npm run test:e2e:release/);
  assert.match(nativeJob, /npm run test:native/);
  assert.doesNotMatch(nativeJob, /npm run test:browser/);
  const scripts = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8")).scripts;
  assert.equal(scripts["test:browser"], "node scripts/test-browser.mjs");
});
