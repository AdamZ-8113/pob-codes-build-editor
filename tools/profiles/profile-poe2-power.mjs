// Compare two locally packed PoB2 payloads on the same release driver.
// See games/poe2/performance.md for the benchmark contract.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { poe2OneTreeCode } from "../../games/poe2/smoke-fixture.mjs";
import { decodeBuildCode } from "../../scripts/lib/fixture-loader.mjs";
import { loadBuildInput, readCorePackage, rewriteCorePackage, sha256 } from "./core-package-overlay.mjs";

const option = (name, fallback) => process.argv.find(arg => arg.startsWith("--" + name + "="))?.slice(name.length + 3) ?? fallback;
const origin = new URL(option("origin", "http://127.0.0.1:3010/"));
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname) && origin.protocol === "http:");
const metric = option("metric", "FullDPS");
const depth = option("depth", "All");
const rounds = Number(option("rounds", "3"));
assert.match(metric, /^[a-zA-Z0-9]+$/);
assert.match(depth, /^(All|[0-9]{1,3})$/);
assert.ok(Number.isSafeInteger(rounds) && rounds > 0);
const buildFile = option("build");
const code = buildFile ? (await loadBuildInput({ buildFile })).buildCode : poe2OneTreeCode;
const xml = decodeBuildCode(code);
assert.ok(xml.includes("<PathOfBuilding2"));
const hook = (await readFile(new URL("poe2-power-profile.lua", import.meta.url), "utf8"))
  .replace("METRIC", metric).replace("DEPTH", depth === "All" ? "nil" : depth);
async function prepare(directory) {
  assert.ok(directory, "Supply --baseline=<packed PoB2 directory>");
  const input = await readCorePackage(origin.href, directory);
  const overlay = rewriteCorePackage(input, [
    { path: "Classes/TreeTab.lua", transform: source => source + "\n" + hook },
  ]);
  return { ...overlay, directory };
}
const baseline = await prepare(option("baseline"));
const candidate = await prepare(option("candidate", ".runtime/payload-poe2"));
const browser = await chromium.launch({ channel: "chrome", headless: true });
let reference;
let reports = 0;

async function measure(name, payload, helpers, round) {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
  const timer = setTimeout(() => void context.close(), 900000);
  try {
    const errors = [];
    const page = await context.newPage();
    page.on("pageerror", () => errors.push("page"));
    // Seed Lua hash iteration consistently in foreground and helper interpreters.
    // GetTime uses the monotonic clock.
    let seeded = false;
    await context.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin.origin) return route.abort();
      if (/\/driver(?:-[\w-]+)?\.(?:mjs|js)$/.test(url.pathname)) {
        const response = await route.fetch();
        seeded = true;
        return route.fulfill({ response, body: "Date.now = () => 1790812800000;\n" + await response.text() });
      }
      if (url.pathname.endsWith("/payload-poe2/manifest.json")) {
        return route.fulfill({ json: payload.manifest });
      }
      const requested = /\/payload-poe2\/packages\/([a-f0-9]{64})\.zip$/.exec(url.pathname);
      if (requested) {
        const hash = requested[1];
        const body = hash === payload.core.sha256 ? payload.bytes : await readFile(join(payload.directory, "packages", hash + ".zip"));
        assert.equal(sha256(body), hash);
        return route.fulfill({ contentType: "application/octet-stream", body });
      }
      return route.continue();
    });
    const url = new URL(origin);
    url.searchParams.set("helpers", "3");
    url.searchParams.set("nodePowerHelpers", helpers ? "1" : "0");
    url.hash = "code=" + code;
    try {
      await page.goto(url.href, { waitUntil: "domcontentloaded" });
    } catch {
      throw Error("Local PoB2 launch failed");
    }
    await page.waitForFunction(() => window.__DESKTOP_POB__?.ready || window.__DESKTOP_POB__?.errors.length, null, { timeout: 120000 });
    assert.ok(seeded, "Expected the release driver to load");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+1");
    const profile = reset => page.evaluate(async reset => {
      const editor = window.__DESKTOP_POB__;
      const result = await editor.getRuntimeProfile(reset);
      if (editor.errors.length || result.helpers?.errors?.length) throw Error("Runtime or helper failure");
      return result.samples.benchmark;
    }, reset);
    await page.waitForFunction(async () => (await window.__DESKTOP_POB__.getRuntimeProfile()).samples.benchmark);
    await profile(true);
    do {
      await page.waitForTimeout(250);
    } while (!(await profile(false)).done);
    const { snapshot, main, full, nodes, done, paths, nodeStatus, pathStatus } = await profile(true);
    assert.deepEqual(errors, []);
    assert.ok(snapshot && nodes > 0 && done >= nodes);
    assert.ok(nodeStatus.metric);
    assert.equal(nodeStatus.mode, helpers ? "parallel" : "serial", "Use a workload with at least 200 calculations");
    if (helpers) assert.ok(nodeStatus.remoteCompleted > 0);
    if (helpers && paths >= 200) assert.ok(pathStatus.remoteCompleted > 0 && pathStatus.mode === "parallel");
    const result = { name, helpers, round, nodesMs: nodes, reportMs: done, paths,
      remoteNodes: nodeStatus.remoteCompleted, remotePaths: paths >= 200 ? pathStatus.remoteCompleted : 0,
      scoreHash: sha256(JSON.stringify([main, full, snapshot])) };
    console.log(JSON.stringify(result));
    reference ??= result.scoreHash;
    assert.equal(result.scoreHash, reference, "Different node, path, report or base calculation");
    reports++;
  } finally {
    clearTimeout(timer);
    await context.close();
  }
}

try {
  console.log(JSON.stringify({ browser: browser.version(), fixture: sha256(xml), depth, metric,
    baseline: baseline.sourceCoreHash, candidate: candidate.sourceCoreHash }));
  for (let round = 0; round < rounds; round++) {
    const order = Object.entries({ baseline, candidate });
    if (round % 2) order.reverse();
    for (const helpers of [false, true]) {
      for (const [name, payload] of order) await measure(name, payload, helpers, round);
    }
  }
  console.log("Exact parity across " + reports + " reports");
} finally {
  await browser.close();
}
