import { publicConfig } from "../../scripts/lib/public-config.mjs";
const basePath = publicConfig().basePath;
import { expect, test as base } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { deflateSync, inflateSync } from "node:zlib";
import { createReleaseDiagnostics } from "./release-diagnostics.mjs";
import { watchWorkerStacks } from "./worker-stacks.mjs";
import { checkPoe2Export, poe2OneTreeCode, poe2PassiveScalingCode, poe2SmokeCode, poe2WarbandCode } from "../../games/poe2/smoke-fixture.mjs";

// A new context alone shares Chromium's GPU process across tests. Repeated
// editor loads can exhaust WebGL2 before later cases start. Keep the full
// navigation, persistence and game-switch sequence inside each browser.
const test = base.extend({
  context: async ({ playwright, browserName, headless, channel, baseURL, viewport, serviceWorkers }, use) => {
    const browser = await playwright[browserName].launch({ headless, channel });
    try {
      const context = await browser.newContext({ baseURL, viewport, serviceWorkers });
      await use(context);
    } finally {
      await browser.close();
    }
  },
});

const origin = "http://127.0.0.1:3011";
const fixture = (await readFile(new URL("../../fixtures/guided import parity desktop 329.txt", import.meta.url), "utf8")).trim();
const decode = code => inflateSync(Buffer.from(code, "base64url")).toString();
const buildTag = xml => xml.match(/<Build\s[^>]*>/)?.[0] ?? "Missing Build element";
const life = xml => xml.match(/<PlayerStat\b[^>]*\bstat="Life"[^>]*>/)?.[0].match(/\bvalue="([^"]+)"/)?.[1];
// Public synthetic character data; these fixture hashes connect to Duelist's start.
const characterPassives = [33795, 47389];
const characterData = {
  itemsJson: JSON.stringify({ items: [{
    id: "synthetic-release-ring", inventoryId: "Ring", frameType: 2,
    name: "Synthetic Acceptance", typeLine: "Iron Ring", ilvl: 1,
    implicitMods: ["Adds 1 to 4 Physical Damage to Attacks"], explicitMods: ["+17 to maximum Life"],
  }] }),
  passiveSkillsJson: JSON.stringify({ hashes: characterPassives, hashes_ex: [], mastery_effects: {} }),
};
const importedItem = xml => xml.match(/<Item\b[^>]*>[\s\S]*?<\/Item>/g)?.find(item => item.includes("Synthetic Acceptance")) ?? "";
const passiveNodes = xml => (xml.match(/<Spec\b[^>]*\bnodes="([^"]*)"/)?.[1] ?? "").split(",").filter(Boolean).map(Number).sort((a, b) => a - b);

async function ready(page) {
  await page.waitForFunction(() => window.__DESKTOP_POB__?.ready || window.__DESKTOP_POB__?.errors?.length, null, { timeout: 120_000 });
  expect(await page.evaluate(() => window.__DESKTOP_POB__.errors)).toEqual([]);
  expect(await page.evaluate(() => window.__DESKTOP_POB__.ready)).toBe(true);
}

test("failure diagnostics capture and resume a busy worker", async ({ page, context }) => {
  test.setTimeout(15_000);
  await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort("blockedbyclient"));
  let workers;
  try {
    await page.goto("/404.html");
    await page.evaluate(() => {
      const blob = new Blob(["onmessage = function diagnosticBusyWorker() { postMessage('running'); const end = performance.now() + 3500; while (performance.now() < end) Math.sqrt(Math.random()); postMessage('finished'); };"], { type: "text/javascript" });
      window.__STACK_WORKER__ = new Worker(URL.createObjectURL(blob));
    });
    await new Promise(resolve => setTimeout(resolve, 200));
    await page.evaluate(() => new Promise(resolve => {
      window.__STACK_WORKER__.onmessage = ({ data }) => {
        if (data === "running") resolve();
        if (data === "finished") window.__STACK_WORKER_FINISHED__ = true;
      };
      window.__STACK_WORKER__.postMessage("start");
    }));
    workers = await watchWorkerStacks(context, page);
    const stacks = await workers.capture();
    expect(stacks.some(worker => worker.stack?.some(frame => frame.function === "diagnosticBusyWorker"))).toBe(true);
    expect(stacks.some(worker => worker.heap?.usedSize > 0)).toBe(true);
    await page.waitForFunction(() => window.__STACK_WORKER_FINISHED__, null, { timeout: 5_000 });
  } finally {
    await page.evaluate(() => window.__STACK_WORKER__?.terminate()).catch(() => {});
    await workers?.close();
  }
});

test("pagehide releases runtime workers when graceful shutdown cannot reply", async ({ page, context }) => {
  await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort("blockedbyclient"));
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    const state = window.__SHUTDOWN_TEST__ = { created: 0, terminated: 0, heldDestroy: 0, block: false };
    window.Worker = class extends NativeWorker {
      constructor(...args) { super(...args); state.created++; }
      postMessage(...args) {
        const message = args[0];
        if (state.block && message?.type === "APPLY" && message.path?.join(".") === "destroy") {
          state.heldDestroy++;
          return;
        }
        super.postMessage(...args);
      }
      terminate() { state.terminated++; super.terminate(); }
    };
  });
  await page.goto(`${basePath}/?helpers=0`);
  await ready(page);
  const state = await page.evaluate(() => {
    window.__SHUTDOWN_TEST__.block = true;
    // A departing document cannot rely on its timers or Comlink replies.
    window.dispatchEvent(new PageTransitionEvent("pagehide"));
    return window.__SHUTDOWN_TEST__;
  });
  expect(state.created).toBeGreaterThanOrEqual(2);
  expect(state.terminated).toBe(state.created);
  expect(state.heldDestroy).toBe(0);
});

test("homepage build links open the build directly and failed links keep the selector usable", async ({ page, context }) => {
  const cors = { "access-control-allow-origin": origin, "cache-control": "no-store" };
  const raw = [];
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === origin) { await route.continue(); return; }
    if (url.origin === "https://api.pob.codes" && request.method() === "GET" && /^\/(fixture-build|missing-build)\/raw$/.test(url.pathname)) {
      raw.push(url.pathname);
      await route.fulfill(url.pathname.startsWith("/fixture-build")
        ? { status: 200, headers: cors, contentType: "text/plain", body: fixture }
        : { status: 404, headers: cors, contentType: "text/plain", body: "" });
      return;
    }
    await route.abort("blockedbyclient");
  });
  // Record what the document showed at the moment the startup surface left.
  await page.addInitScript(() => {
    new MutationObserver((_, observer) => {
      if (document.readyState === "loading" || document.getElementById("startup-surface")) return;
      window.__REVEALED_TITLE__ = document.title;
      observer.disconnect();
    }).observe(document, { subtree: true, childList: true });
  });

  await page.goto(`${basePath}/#build=${encodeURIComponent("https://pob.codes/b/fixture-build")}`);
  await ready(page);
  expect(raw).toEqual(["/fixture-build/raw"]);
  expect(await page.evaluate(() => location.hash)).toBe("");
  expect(await page.evaluate(() => window.__REVEALED_TITLE__)).toContain("Imported build");
  // PoB re-exports attributes in its own order and records the open tab.
  const exported = decode(await page.evaluate(() => window.__DESKTOP_POB__.getBuildCode()));
  const identity = xml => ["className", "ascendClassName", "level"].map(name => buildTag(xml).match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]);
  expect(identity(exported)).toEqual(identity(decode(fixture)));
  expect(passiveNodes(exported)).toEqual(passiveNodes(decode(fixture)));

  // A query keeps this a document navigation rather than a fragment change.
  await page.goto(`${basePath}/?launch=missing#build=${encodeURIComponent("https://pob.codes/b/missing-build")}`);
  await page.waitForFunction(() => window.__DESKTOP_POB__?.ready && window.__DESKTOP_POB__.errors.length, null, { timeout: 120_000 });
  expect(await page.evaluate(() => window.__DESKTOP_POB__.errors)).toEqual(["Saved build was not found."]);
  expect(await page.evaluate(() => window.__DESKTOP_POB__.buildListState?.mode)).toBe("LIST");
});

test("candidate imports, edits, recalculates, shares and persists the displayed native build", async ({ page, context }, testInfo) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  // Use the real browser paste path for text fields. Zero-delay keydown/up
  // floods force a native frame per input boundary and queue expensive software
  // WebGL draws, starving the next interpreter during reload on Linux runners.
  // The level edit below still exercises individual keystrokes and recalculation.
  const pasteNativeText = async text => {
    await page.evaluate(text => navigator.clipboard.writeText(text), text);
    await page.keyboard.press("Control+v");
    // DOM paste dispatch precedes consumption of the native input queue.
    await page.evaluate(() => window.__DESKTOP_POB__.flushInput());
  };
  const faults = [], blocked = [], assetPaths = [], uploads = [], resolutions = [], characterRequests = [];
  const browserConsole = [];
  const pendingRequests = new Set();
  context.on("request", request => pendingRequests.add(request));
  context.on("requestfinished", request => pendingRequests.delete(request));
  context.on("requestfailed", request => pendingRequests.delete(request));
  page.on("console", message => {
    browserConsole.push(message.text().slice(0, 1000));
    if (browserConsole.length > 100) browserConsole.shift();
  });
  let importMode = "empty", releaseImport;
  let prefix, exported;
  const diagnostics = createReleaseDiagnostics(testInfo);
  const canvas = page.locator("canvas");
  const exportCode = () => page.evaluate(() => window.__DESKTOP_POB__.getBuildCode());
  const requestsFor = path => characterRequests.filter(request => request.path === `/api/poe/${path}`);
  page.on("pageerror", error => faults.push(error.message));
  const cors = { "access-control-allow-origin": origin, "access-control-allow-headers": "content-type,x-pobcodes-client", "access-control-allow-methods": "GET,POST,OPTIONS", "cache-control": "no-store" };
  // Context routes cover workers and newly opened tabs as well as this page.
  // Every external URL is either an explicit fixture or rejected before I/O.
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === origin) { assetPaths.push(url.pathname); await route.continue(); return; }
    if (url.origin === "https://api.pob.codes" && ["/pob/plain", "/pob", "/fixture-build/raw"].includes(url.pathname)) {
      if (request.method() === "OPTIONS") { await route.fulfill({ status: 204, headers: cors }); return; }
      if (url.pathname === "/pob/plain" && request.method() === "POST") {
        uploads.push(request.postData());
        await route.fulfill({ status: 200, headers: cors, contentType: "text/plain", body: "fixture-build" }); return;
      }
      if (url.pathname === "/pob" && request.method() === "POST") {
        resolutions.push(request.postData());
        await route.fulfill({ status: 201, headers: cors, json: { id: "fixture-build" } }); return;
      }
      if (url.pathname === "/fixture-build/raw" && request.method() === "GET") {
        await route.fulfill({ status: 200, headers: cors, contentType: "text/plain", body: fixture }); return;
      }
    }
    if (url.href === "https://pob.codes/b/fixture-build" && request.isNavigationRequest()) {
      await route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Fixture shared build</title><link rel=icon href='data:,'>" }); return;
    }
    if (url.origin === "https://pob.codes" && ["/api/poe/characters", "/api/poe/import-character"].includes(url.pathname)) {
      if (request.method() === "OPTIONS") { await route.fulfill({ status: 204, headers: cors }); return; }
      if (request.method() === "POST") {
        characterRequests.push({ path: url.pathname, body: request.postDataJSON() });
        if (url.pathname.endsWith("/characters")) {
          await route.fulfill({ headers: cors, json: { characters: [{ name: "FixtureDuelist", class: "Duelist", level: 91, league: "Standard", realm: "pc" }] } });
          return;
        }
        const mode = importMode;
        importMode = "fixture";
        if (mode === "fail") {
          await route.fulfill({ status: 429, headers: cors, json: { error: "Synthetic rate limit. Please retry.", code: "RATE_LIMITED" } });
          return;
        }
        if (mode === "hold") await new Promise(resolve => { releaseImport = resolve; });
        await route.fulfill({ headers: cors, json: mode === "empty"
          ? { itemsJson: JSON.stringify({ items: [] }), passiveSkillsJson: JSON.stringify({ hashes: [], hashes_ex: [], mastery_effects: {} }) }
          : characterData });
        return;
      }
    }
    blocked.push(request.url()); await route.abort("blockedbyclient");
  });

  try {
  await diagnostics.phase("startup and immutable release identity", 120_000, async () => {
  const response = await page.goto(`${basePath}/`);
  expect(response.status()).toBe(200);
  expect(response.headers()["cross-origin-opener-policy"]).toBe("same-origin");
  expect(response.headers()["cross-origin-embedder-policy"]).toBe("require-corp");
  expect(response.headers()["cache-control"]).toBe("public, max-age=0, must-revalidate");
  await ready(page);
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  expect(await page.evaluate(async () => (await window.__DESKTOP_POB__.getRuntimeProfile()).filesystem.payload.packagesBeforeReady)).toBeGreaterThan(0);
  expect(await page.title()).toContain("PoB Codes Build Editor");
  const metadata = await (await context.request.get(`${origin}${basePath}/release.json`)).json();
  prefix = `${basePath}/releases/${metadata.current}/`;
  expect(metadata.current).toMatch(/^[a-f0-9]{24}$/);
  const shellScript = await page.locator("script[type=module]").getAttribute("src");
  expect(shellScript.startsWith(`${prefix}shell/`)).toBe(true);
  const shellResponse = await context.request.get(`${origin}${shellScript}`);
  expect(shellResponse.headers()["cache-control"]).toBe("public, max-age=31536000, immutable");
  });

  await diagnostics.phase("native import, edit, recalculation, export and sharing", 120_000, async () => {
  const resolved = await page.evaluate(() => window.__DESKTOP_POB__.resolveBuildInput("https://pobb.in/fixture"));
  expect(resolved).toBe(fixture);
  expect(resolutions).toEqual(["https://pobb.in/fixture"]);
  await page.evaluate(code => window.__DESKTOP_POB__.loadBuildFromCode(code), resolved);
  const initialXml = decode(await exportCode());
  expect(buildTag(initialXml)).toMatch(/className="Duelist"/);
  // Pinned native Build.lua character-level input in the displayed PoB header.
  await canvas.click({ position: { x: (await canvas.boundingBox()).width / 2 + 135, y: 16 } });
  await page.keyboard.press("Control+a");
  await page.keyboard.type("73");
  await page.keyboard.press("Enter");
  await page.evaluate(() => window.__DESKTOP_POB__.flushInput());
  const editedXml = decode(await exportCode());
  expect(buildTag(editedXml)).toMatch(/level="73"/);
  expect(life(initialXml)).toBeTruthy();
  expect(life(editedXml)).toBeTruthy();
  expect(life(editedXml)).not.toBe(life(initialXml));

  // Exercise an actual padded native export, not a substituted getBuildCode.
  // XML attribute ordering can vary; adjust a real note until compression needs padding.
  exported = await exportCode();
  if (!exported.endsWith("=")) {
    await page.keyboard.press("Control+6");
    await canvas.click({ position: { x: 400, y: 200 } });
    for (let attempt = 0; attempt < 20 && !exported.endsWith("="); attempt++) {
      await pasteNativeText(` release-${attempt}`);
      exported = await exportCode();
    }
  }
  expect(exported).toMatch(/=$/);
  const popupPromise = context.waitForEvent("page");
  await page.getByRole("button", { name: "Open Build" }).click();
  const popup = await popupPromise;
  await expect(page.locator("#status")).toHaveText("Build opened in PoB.Codes");
  await expect(popup).toHaveURL("https://pob.codes/b/fixture-build");
  expect(uploads).toHaveLength(1);
  expect(decode(uploads[0])).toBe(decode(exported));
  await popup.close();
  await page.bringToFront();
  await page.evaluate(code => window.__DESKTOP_POB__.loadBuildFromCode(code), exported);
  expect(buildTag(decode(await exportCode()))).toMatch(/level="73"/);
  });

  await diagnostics.phase("native save, reload and persisted reopen", 90_000, async () => {
  await canvas.click({ position: { x: 120, y: 16 } });
  await page.evaluate(() => window.__DESKTOP_POB__.flushInput());
  await page.keyboard.press("Control+a");
  await pasteNativeText("Release browser acceptance");
  const bounds = await canvas.boundingBox();
  await canvas.click({ position: { x: bounds.width / 2 - 45, y: (bounds.height - 555) / 2 + 535 } });
  await page.evaluate(() => window.__DESKTOP_POB__.flushInput());
  const savedXml = () => page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    // Native PoB currently persists here even though the host configuration
    // retains the Import2 preview namespace. Preserve existing users' files.
    const namespace = await root.getDirectoryHandle("Path of Building");
    const builds = await namespace.getDirectoryHandle("Builds");
    return (await (await builds.getFileHandle("Release browser acceptance.xml")).getFile()).text();
  });
  await expect.poll(async () => buildTag(await savedXml().catch(() => "")), { timeout: 15_000 }).toMatch(/level="73"/);
  await test.step("reload saved editor document", () => page.reload());
  await test.step("wait for reloaded native runtime", () => ready(page));
  expect(buildTag(await savedXml())).toMatch(/level="73"/);
  // Reopen the persisted document through the same native driver's importer.
  const persisted = await savedXml();
  await page.evaluate(code => window.__DESKTOP_POB__.loadBuildFromCode(code), fixture);
  expect(buildTag(decode(await exportCode()))).not.toMatch(/level="73"/);
  await page.evaluate(code => window.__DESKTOP_POB__.loadBuildFromCode(code), deflateSync(persisted).toString("base64url"));
  expect(buildTag(decode(await exportCode()))).toMatch(/level="73"/);
  const directories = await page.evaluate(async () => {
    const result = [];
    for await (const [name] of (await navigator.storage.getDirectory()).entries()) result.push(name);
    return result;
  });
  expect(directories).toContain("Path of Building");
  });

  await diagnostics.phase("mocked character listing and first import", 60_000, async () => {
  // Pinned Build.lua sidebar (322 px); browser adapter hides the OAuth section
  // and anchors the public-account section at y=18 within the import viewport.
  // Use native UI so this also proves the release selects the production host adapter.
  await page.keyboard.press("Control+i");
  await page.evaluate(() => window.__DESKTOP_POB__.flushInput());
  expect(buildTag(decode(await exportCode()))).toMatch(/viewMode="IMPORT"/);
  await canvas.click({ position: { x: 508, y: 124 } });
  await page.evaluate(() => window.__DESKTOP_POB__.flushInput());
  await pasteNativeText("FixtureAccount#1234");
  await canvas.click({ position: { x: 646, y: 124 } });
  await page.evaluate(() => window.__DESKTOP_POB__.flushInput());
  await expect.poll(() => characterRequests.length).toBe(1);
  // The intercepted HTTP request precedes the native response callback. Its
  // saved account hash proves PoB processed the list and populated the selector.
  await expect.poll(async () => decode(await exportCode())).toMatch(/<Import\b[^>]*\blastAccountHash="[a-f0-9]{40}"/);
  await canvas.click({ position: { x: 450, y: 188 } });
  await page.evaluate(() => window.__DESKTOP_POB__.flushInput());
  await expect.poll(() => characterRequests.length).toBe(2);
  await expect.poll(async () => buildTag(decode(await exportCode()))).toMatch(/level="91"/);
  expect(characterRequests).toEqual([
    { path: "/api/poe/characters", body: { accountName: "FixtureAccount#1234", realm: "pc" } },
    { path: "/api/poe/import-character", body: { accountName: "FixtureAccount#1234", characterName: "FixtureDuelist", realm: "pc" } },
  ]);
  });

  const flushInput = () => page.evaluate(() => window.__DESKTOP_POB__.flushInput());
  const clickNative = async (x, y) => { await canvas.click({ position: { x, y } }); await flushInput(); };
  const relist = async expectedLists => {
    const accountName = `FixtureAccount#${1233 + expectedLists}`;
    // PoB's profile callback leaves the discriminator URL-encoded in the input.
    // Restore the synthetic account through the native field before Start.
    await clickNative(370, 258);
    await clickNative(508, 124);
    await page.keyboard.press("Control+a");
    await flushInput();
    await pasteNativeText(accountName);
    await clickNative(646, 124);
    await expect.poll(() => requestsFor("characters").length).toBe(expectedLists);
    // A distinct synthetic discriminator changes the saved hash only when
    // the native profile callback has populated SELECTCHAR for this listing.
    const accountHash = createHash("sha1").update(encodeURIComponent(accountName)).digest("hex");
    await expect.poll(async () => decode(await exportCode())).toContain(`lastAccountHash="${accountHash}"`);
  };
  const clickItemsUntilRequest = async expectedImports => {
    // A failure request can precede its native callback. Repeated clicks
    // are ignored while IMPORTING; the held retry proves SELECTCHAR returned.
    await expect.poll(async () => {
      if (requestsFor("import-character").length < expectedImports) await clickNative(450, 188);
      return requestsFor("import-character").length;
    }, { timeout: 5_000 }).toBe(expectedImports);
  };

  await diagnostics.phase("failure, held response cleanup and retry", 60_000, async () => {
  await relist(2);
  const beforeFailure = decode(await exportCode());
  expect(importedItem(beforeFailure)).toBe("");
  importMode = "fail";
  await clickNative(450, 188);
  await expect.poll(() => requestsFor("import-character").length).toBe(2);
  importMode = "hold";
  try {
    await clickItemsUntilRequest(3);
    expect(typeof releaseImport).toBe("function");
    expect(decode(await exportCode())).toBe(beforeFailure);
  } finally {
    // Also release on assertion failure so route cleanup cannot hang the suite.
    releaseImport?.();
  }
  await expect.poll(async () => importedItem(decode(await exportCode()))).toContain("+17 to maximum Life");
  expect(requestsFor("characters")).toHaveLength(2);
  expect(requestsFor("import-character")).toHaveLength(3);
  });

  await diagnostics.phase("synthetic relisting and full item/passive import", 60_000, async () => {
  await relist(3);
  // siteCharImportAll is 32 px below Items; Enter activates the native
  // OpenConfirmPopup's confirm control. Click once after the list callback.
  await clickNative(450, 220);
  await page.keyboard.press("Enter");
  await flushInput();
  await expect.poll(() => requestsFor("import-character").length).toBe(4);
  // PoB also serializes the automatically allocated Duelist class start (50986).
  await expect.poll(async () => passiveNodes(decode(await exportCode()))).toEqual([...characterPassives, 50986]);
  expect(importedItem(decode(await exportCode()))).toContain("+17 to maximum Life");
  expect(requestsFor("characters")).toEqual([1234, 1235, 1236].map(discriminator => ({
    path: "/api/poe/characters", body: { accountName: `FixtureAccount#${discriminator}`, realm: "pc" },
  })));
  expect(requestsFor("import-character")).toEqual([1234, 1235, 1235, 1236].map(discriminator => ({
    path: "/api/poe/import-character", body: { accountName: `FixtureAccount#${discriminator}`, characterName: "FixtureDuelist", realm: "pc" },
  })));
  expect(assetPaths.some(path => path.startsWith(`${prefix}payload/`))).toBe(true);
  expect(assetPaths.every(path => path === `${basePath}/` || path.startsWith(prefix))).toBe(true);
  expect(await page.evaluate(() => window.__DESKTOP_POB__.errors)).toEqual([]);
  expect(faults).toEqual([]);
  expect(blocked).toEqual([]);
  });
  } catch (error) {
    let workerStacks;
    try {
      const workers = await watchWorkerStacks(context, page);
      try { workerStacks = await workers.capture(); } finally { await workers.close(); }
    } catch (diagnosticError) { workerStacks = { error: String(diagnosticError).slice(0, 500) }; }
    console.error("Release browser diagnostics:", JSON.stringify({ console: browserConsole,
      workers: workerStacks,
      pendingRequests: [...pendingRequests].slice(-20).map(request => request.url()),
      startup: await page.evaluate(() => ({ ready: window.__DESKTOP_POB__?.ready,
        frames: window.__DESKTOP_POB__?.frames, errors: window.__DESKTOP_POB__?.errors,
        visibility: document.visibilityState, focused: document.hasFocus(),
        deviceMemory: navigator.deviceMemory, cpus: navigator.hardwareConcurrency,
        heapLimit: performance.memory?.jsHeapSizeLimit,
        status: document.querySelector("#status")?.textContent })).catch(() => null) }));
    throw error;
  } finally {
    releaseImport?.();
    await diagnostics.finish();
  }
});


test("canonical document redirects and static prefix boundaries", async ({ request }) => {
  for (const path of [basePath, "/import2", "/import2/"]) {
    const response = await request.get(`${origin}${path}`, { maxRedirects: 0 });
    expect(response.status()).toBe(308);
    expect(response.headers().location).toBe(`${basePath}/`);
  }
  for (const path of [`${basePath}0`, "/import20", `${basePath}/missing.js`, `${basePath}/releases/missing/app.js.map`]) {
    expect((await request.get(`${origin}${path}`)).status()).toBe(404);
  }
});

test("both games share the viewport and open the correct build across switches and fresh visits", async ({ page, context }) => {
  const paths = [];
  const uploads = [];
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      paths.push(url.pathname);
      return route.continue();
    }
    if (url.href === "https://api.pob.codes/poe2-fixture/raw") {
      return route.fulfill({ status: 200, headers: { "access-control-allow-origin": origin }, contentType: "text/plain", body: poe2SmokeCode });
    }
    if (url.href === "https://api.pob.codes/pob/plain") {
      const headers = { "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "content-type, x-pobcodes-client", "cache-control": "no-store" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      uploads.push(route.request().postData());
      return route.fulfill({ status: 200, headers, contentType: "text/plain", body: "poe2-shared" });
    }
    if (url.href === "https://pob.codes/b/poe2-shared") return route.fulfill({ status: 200, contentType: "text/html", body: "<title>Shared build</title>" });
    return route.abort("blockedbyclient");
  });
  await page.goto(basePath + "/");
  await ready(page);
  const gameSwitch = page.getByRole("group", { name: "Game mode" });
  const poe1 = gameSwitch.getByRole("button", { name: "PoE 1" });
  const poe2 = gameSwitch.getByRole("button", { name: "PoE 2" });
  await expect(poe1).toHaveAttribute("aria-pressed", "true");
  await expect(poe2).toHaveAttribute("aria-pressed", "false");
  expect(paths.some(path => path.includes("/payload-poe2/"))).toBe(false);
  const frame = () => page.evaluate(() => ["header", "#window", "#fullscreen", "#about-legal"].map(selector => {
    const el = document.querySelector(selector);
    const style = getComputedStyle(el);
    return [el.getBoundingClientRect().toJSON(), style.color, style.backgroundColor, style.font];
  }));
  const poe1Frame = await frame();
  paths.length = 0;
  await poe1.focus();
  await page.keyboard.press("Tab");
  await expect(poe2).toBeFocused();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.__DESKTOP_POB__?.game === "poe2" && window.__DESKTOP_POB__?.ready);
  await expect(poe1).toHaveAttribute("aria-pressed", "false");
  await expect(poe2).toHaveAttribute("aria-pressed", "true");
  expect(await frame()).toEqual(poe1Frame);
  expect(paths.some(path => path.endsWith("/payload-poe2/manifest.json"))).toBe(true);
  expect(paths.some(path => path.includes("/payload/"))).toBe(false);
  await page.getByRole("button", { name: "Enter Fullscreen" }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true);
  await page.getByRole("button", { name: "Exit Fullscreen" }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await page.locator("#about-legal").click();
  await expect(page.getByRole("dialog", { name: "About PoB Codes Build Editor" })).toContainText("Path of Building Community for Path of Exile 2");
  await page.locator("#about-dialog-close").click();

  const returning = await context.newPage();
  await returning.goto(basePath + "/");
  await ready(returning);
  expect(await returning.evaluate(() => window.__DESKTOP_POB__.game)).toBe("poe2");
  await returning.close();

  // Prefer PoE1 to prove that an unhinted PoE2 build link selects its engine.
  await poe1.click();
  await page.waitForFunction(() => window.__DESKTOP_POB__?.game === "poe1" && window.__DESKTOP_POB__?.ready);
  await page.goto(basePath + "/?from=build#build=" + encodeURIComponent("https://pob.codes/b/poe2-fixture"));
  await ready(page);
  await expect(poe2).toHaveAttribute("aria-pressed", "true");
  expect(new URL(page.url()).hash).toBe("");
  const exported = await page.evaluate(() => window.__DESKTOP_POB__.getBuildCode());
  const life = checkPoe2Export(exported);
  const confirmSwitch = page.waitForEvent("dialog").then(async dialog => {
    const prompt = dialog.message();
    await dialog.dismiss();
    return prompt;
  });
  await poe1.click();
  await expect(confirmSwitch).resolves.toMatch(/Close this build and switch games/);
  await expect(poe2).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => window.__DESKTOP_POB__.getBuildCode())).toBe(exported);
  await page.evaluate(code => window.__DESKTOP_POB__.loadBuildFromCode(code), exported);
  expect(checkPoe2Export(await page.evaluate(() => window.__DESKTOP_POB__.getBuildCode()))).toBe(life);
  const downloading = page.waitForEvent("download");
  await page.locator("#desktop-pob").click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/\.xml$/);
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  expect(checkPoe2Export(deflateSync(Buffer.concat(chunks)).toString("base64url"))).toBe(life);
  const opening = page.waitForEvent("popup");
  await page.locator("#launch-build").click();
  const shared = await opening;
  await shared.waitForURL("https://pob.codes/b/poe2-shared");
  expect(uploads).toHaveLength(1);
  expect(checkPoe2Export(uploads[0])).toBe(life);
  await shared.close();
  const fresh = await context.newPage();
  await fresh.goto(basePath + "/");
  await ready(fresh);
  expect(await fresh.evaluate(() => window.__DESKTOP_POB__.game)).toBe("poe1");
  await fresh.close();
});

test("PoE2 opens and exports a build with the 1.0 tree", async ({ page }) => {
  await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort("blockedbyclient"));
  await page.goto(basePath + "/#game=poe2");
  await ready(page);
  await page.evaluate(code => window.__DESKTOP_POB__.loadBuildFromCode(code), poe2OneTreeCode);
  const exported = decode(await page.evaluate(() => window.__DESKTOP_POB__.getBuildCode()));
  expect(exported).toMatch(/<Spec\s[^>]*\btreeVersion="1_0"/);
  // Candlemass' Essence is detached from the path to the Witch start.
  expect(exported.match(/<Spec\s[^>]*\bnodes="([^"]+)"/)?.[1].split(",")).toContain("17386");
  expect(exported).toMatch(/<PlayerStat\b(?=[^>]*\bstat="Life")(?=[^>]*\bvalue="751(?:\.0+)?")/);
  expect(exported).toMatch(/<PlayerStat\b(?=[^>]*\bstat="sharedGuardAbsorb")(?=[^>]*\bvalue="456(?:\.0+)?")/);
  expect(exported).toMatch(/<Build\s[^>]*\bclassName="Witch"/);
});

test("PoE2 retains the selected Master at Arms Warband on export and reopen", async ({ page }) => {
  await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort("blockedbyclient"));
  await page.goto(basePath + "/#game=poe2");
  await ready(page);
  await page.evaluate(code => window.__DESKTOP_POB__.loadBuildFromCode(code), poe2WarbandCode);
  const check = code => {
    const xml = decode(code);
    const attributes = xml.match(/<Spec\s[^>]*\bnodes="([^"]+)"/)?.[1];
    expect(attributes?.split(",")).toContain("52449");
    expect(attributes?.split(",")).not.toContain("40578");
    expect(xml).toMatch(/<VariantOverride\s(?=[^>]*\bnodeId="635")(?=[^>]*\beffectId="19007")/);
  };
  const exported = await page.evaluate(() => window.__DESKTOP_POB__.getBuildCode());
  check(exported);
  await page.evaluate(code => window.__DESKTOP_POB__.loadBuildFromCode(code), exported);
  check(await page.evaluate(() => window.__DESKTOP_POB__.getBuildCode()));
});

test("PoE2 calculates capped 1.0 passive wording in the browser", async ({ page }) => {
  await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort("blockedbyclient"));
  await page.goto(basePath + "/#game=poe2");
  await ready(page);
  const speed = async (withScaling, dexterity) => {
    await page.evaluate(code => window.__DESKTOP_POB__.loadBuildFromCode(code), poe2PassiveScalingCode(withScaling, dexterity));
    const xml = decode(await page.evaluate(() => window.__DESKTOP_POB__.getBuildCode()));
    const value = Number(xml.match(/<PlayerStat\b(?=[^>]*\bstat="Speed")(?=[^>]*\bvalue="([^"]+)")/)?.[1]);
    expect(value).toBeGreaterThan(0);
    return value;
  };
  const baseline = await speed(false, 100);
  expect(await speed(true, 100)).toBeCloseTo(baseline * 1.05, 3);
  const cappedBaseline = await speed(false, 400);
  expect(await speed(true, 400)).toBeCloseTo(cappedBaseline * 1.12, 3);
});

test("PoE1 and PoE2 render the same loading bar on desktop and phone", async ({ page }) => {
  let pending;
  await page.route("**/manifest.json", route => { pending = route; });
  for (const width of [1600, 390]) {
    await page.setViewportSize({ width, height: 800 });
    let reference;
    for (const game of ["poe1", "poe2"]) {
      pending = undefined;
      await page.goto(`${basePath}/?viewport=${width}-${game}#game=${game}`);
      await expect.poll(() => Boolean(pending)).toBe(true);
      const bar = page.locator("#startup-detail");
      await expect(bar).toBeVisible();
      await expect(bar.locator(".payload-progress-square")).toHaveCount(15);
      const appearance = await page.evaluate(() =>
        ["#startup-surface", "#startup-title", "#startup-detail", "#startup-detail > span"].map(selector => {
          const el = document.querySelector(selector);
          const css = getComputedStyle(el);
          return { bounds: el.getBoundingClientRect().toJSON(), color: css.color,
            bg: css.backgroundColor, font: css.font, gap: css.gap, border: css.border };
        }));
      if (reference) expect(appearance).toEqual(reference);
      else reference = appearance;
      await pending.abort();
    }
  }
});

test("3.30 passive trees serve their jewel sprite atlases", async ({ request }) => {
  const { current } = await (await request.get(`${origin}${basePath}/release.json`)).json();
  const payload = `${origin}${basePath}/releases/${current}/payload`;
  const { packages } = await (await request.get(`${payload}/manifest.json`)).json();
  for (const tree of ["3_30", "3_30_ruthless"]) {
    expect(packages.some(pkg => pkg.id === `tree-${tree}`)).toBe(true);
    for (const name of ["jewel-3.png", "jewel-radius.png"]) {
      const response = await request.get(`${payload}/root/TreeData/${tree}/${name}`);
      expect(response.status(), `${tree}/${name}`).toBe(200);
      expect(response.headers()["content-type"]).toBe("image/png");
    }
  }
});
