import { Driver } from "../upstream/packages/driver/src/js/driver.ts";
import { assertDriverCapabilities } from "../upstream/packages/driver/src/js/capability.ts";
import { toggleFullscreen } from "../upstream/packages/driver/src/js/fullscreen.ts";
import type { PayloadProgress } from "../upstream/packages/driver/src/js/payload.ts";
import { createStartupPresenter, createStartupReadiness } from "./startup.ts";
import "./style.css";
import { createCharacterHostV1, createDisabledCharacterTransport, createPobCodesCharacterTransport } from "./character-host-v1.ts";
import type { CharacterTransportV1 } from "./character-host-v1.ts";
import { createTelemetryV1 } from "./telemetry-v1.ts";
import { createConfigurationBridgeV1 } from "./configuration-v1.ts";
import type { ConfigurationRequestV1 } from "./configuration-v1.ts";
import { createBuildTransferV1, desktopBuildUrl } from "./build-transfer-v1.ts";
import { fetchBoundedText } from "./bounded-response-v1.ts";
import { inflateBuildCode, payloadHintsForXml } from "./launch-payload-hints.ts";
import { editorGame, gameFromBuildXml, preferredGame, rememberGame } from "./editor-game.ts";
import { bindAboutDialog } from "./about-dialog.ts";
import { createDebugReportV1, sanitizeDiagnosticV1 } from "./debug-report.ts";
import type { SanitizedDiagnosticV1 } from "./debug-report.ts";
import { runtimeStatusNotice } from "./runtime-status.ts";
import type { RuntimeStatusNotice } from "./runtime-status.ts";
import { createBuildFolderImportSidecar } from "./build-folder-import.ts";
import type { BuildFolderImportSidecar } from "./build-folder-import.ts";
import type { BuildListState } from "../upstream/packages/driver/src/js/build-folder-import.ts";
declare const __IMPORT2_PREVIEW__: boolean;
declare const __IMPORT2_PAYLOAD_PREFIX__: string;
declare const __DESKTOP_DEV_LAN_HOSTS__: string[];
declare const __PUBLIC_PRODUCT_NAME__: string;
declare const __PUBLIC_REPOSITORY_URL__: string;
declare const __PUBLIC_SITE_ORIGIN__: string;
declare const __PUBLIC_API_BASE_URL__: string;
declare const __PUBLIC_TELEMETRY_ENDPOINT__: string;

const import2Preview = __IMPORT2_PREVIEW__;
const publicRuntime = Object.freeze({
  productName: __PUBLIC_PRODUCT_NAME__, repositoryUrl: __PUBLIC_REPOSITORY_URL__,
  siteOrigin: __PUBLIC_SITE_ORIGIN__, apiBaseUrl: __PUBLIC_API_BASE_URL__, telemetryEndpoint: __PUBLIC_TELEMETRY_ENDPOINT__,
});
const performancePrefix = "pob-import2";
const startupAt = performance.now();
const appVersion = __IMPORT2_PAYLOAD_PREFIX__.match(/[a-f0-9]{12,64}/)?.[0] ?? "";
const telemetry = createTelemetryV1({ endpoint: publicRuntime.telemetryEndpoint, appVersion });
telemetry.emit("build_editor_open_v1", { result: "opened", actionTarget: location.hash.includes("build=") ? "saved-build" : location.hash.includes("code=") ? "fragment" : "direct" });
if (import2Preview) performance.mark(`${performancePrefix}-shell-start`);

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const launchFragment = new URLSearchParams(location.hash.slice(1));
const hintedGame = editorGame(launchFragment.get("game"));
let game = hintedGame ?? editorGame(history.state?.editorGame) ?? preferredGame();
const gameButtons = element("editor-game").querySelectorAll("button");
function showSelectedGame() {
  for (const button of gameButtons) button.setAttribute("aria-pressed", String(button.value === game));
}
showSelectedGame();
for (const button of gameButtons) {
  button.onclick = () => {
    const next = editorGame(button.value);
    if (!next || next === game) return;
    if (buildListState?.mode === "BUILD" && !confirm("Close this build and switch games? Unsaved edits will be lost.")) return;
    rememberGame(next);
    history.replaceState({ editorGame: next }, "", location.pathname + location.search);
    location.reload();
  };
}
// Bind before startup so the legal notices stay reachable if PoB fails to start.
bindAboutDialog({ trigger: element<HTMLButtonElement>("about-legal"), dialog: element<HTMLDialogElement>("about-dialog") });
const fullscreenButton = element<HTMLButtonElement>("fullscreen");
const fullscreenIconPath = document.getElementById("fullscreen-icon-path") as unknown as SVGPathElement;
const syncFullscreenButton = () => {
  const active = Boolean(document.fullscreenElement);
  const label = active ? "Exit Fullscreen" : "Enter Fullscreen";
  fullscreenButton.setAttribute("aria-label", label);
  fullscreenButton.title = label;
  fullscreenButton.setAttribute("aria-pressed", String(active));
  fullscreenIconPath.setAttribute("d", active
    ? "M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"
    : "M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z");
};
fullscreenButton.onclick = () => void toggleFullscreen(document.documentElement);
document.addEventListener("fullscreenchange", syncFullscreenButton);
syncFullscreenButton();
const status = element<HTMLOutputElement>("status");
const calculationStatus = element<HTMLOutputElement>("calculation-status");
const startupReadiness = createStartupReadiness();
const startupPresenter = createStartupPresenter(element("startup-surface"), element("startup-detail"));
const payloadProgress = createPayloadProgressOverlay();
let driver: Driver | undefined;
let configuration: ReturnType<typeof createConfigurationBridgeV1> | undefined;
let buildTransfer: ReturnType<typeof createBuildTransferV1> | undefined;
let buildFolderImport: BuildFolderImportSidecar | undefined;
let buildListState: BuildListState | undefined;
let refreshBuildActions: (() => void) | undefined;
let ready = false;
let frames = 0;
let lastStats: unknown;
const frameSamples: { at: number; duration: number; render: number; reused: boolean }[] = [];
const errors: string[] = [];
const diagnostics: SanitizedDiagnosticV1[] = [];
let getDebugReport: (() => Promise<ReturnType<typeof createDebugReportV1>>) | undefined;
let statusTimer: number | undefined;
let statusRevision = 0;

function setHeaderStatus(message: string, tone: RuntimeStatusNotice["tone"] = "info", durationMs = 0) {
  const revision = ++statusRevision;
  clearTimeout(statusTimer);
  statusTimer = undefined;
  status.textContent = message;
  status.title = message;
  status.classList.toggle("status-warning", tone === "warning");
  status.classList.toggle("status-error", tone === "error");
  if (message && durationMs > 0) {
    statusTimer = setTimeout(() => {
      if (revision === statusRevision) setHeaderStatus("");
    }, durationMs);
  }
}

function report(error: unknown) {
  if (!ready) startupReadiness.fail(error);
  startupPresenter.error();
  telemetry.emit("build_editor_error_v1", { result: "error", actionTarget: "runtime", errorCode: "runtime" });
  calculationStatus.hidden = true;
  const message = error instanceof Error ? error.message : String(error);
  errors.push(message);
  setHeaderStatus(message, "error");
  payloadProgress.error(message);
  console.error(error);
}

async function loadBuildFromCode(value: string, actionTarget: "code" | "saved-build" = "code", startHelpers = true) {
  const started = performance.now();
  telemetry.emit("build_editor_import_v1", { result: "started", actionTarget });
  if (import2Preview) performance.mark(`${performancePrefix}-import-start`);
  try {
    await driver!.loadBuildFromCode(value, { startHelpers });
    telemetry.emit("build_editor_import_v1", { result: "success", actionTarget, durationMs: Math.round(performance.now() - started) });
    if (import2Preview) performance.mark(`${performancePrefix}-imported-build-ready`);
  } catch (error) {
    telemetry.emit("build_editor_import_v1", { result: "error", actionTarget, errorCode: "import", durationMs: Math.round(performance.now() - started) });
    throw error;
  }
}

async function exportBuildCode() {
  const started = performance.now(); telemetry.emit("build_editor_export_v1", { result: "started", actionTarget: "code" });
  try { const code = await driver!.getBuildCode(); telemetry.emit("build_editor_export_v1", { result: "success", actionTarget: "code", durationMs: Math.round(performance.now() - started) }); return code; }
  catch (error) { telemetry.emit("build_editor_export_v1", { result: "error", actionTarget: "code", errorCode: "export", durationMs: Math.round(performance.now() - started) }); throw error; }
}

async function authorize(url: string, timeoutMs: number) {
  void timeoutMs;
  return { error: "OAuth is disabled in the public build editor. Use public account import, a build code, or a build file.", state: new URL(url).searchParams.get("state") ?? "", port: 0 };
}

async function main() {
  document.title = `${publicRuntime.productName} · ${import2Preview ? "browser" : "localhost"}`;
  const lanDevelopment = import.meta.env.DEV && location.protocol === "https:" && __DESKTOP_DEV_LAN_HOSTS__.includes(location.hostname);
  if (!import2Preview && !["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) && !lanDevelopment) throw new Error("Use localhost or the HTTPS LAN address printed by dev:restart.");
  assertDriverCapabilities();
  if (!new OffscreenCanvas(1, 1).getContext("webgl2")) throw new Error("Path of Building requires WebGL2 graphics support.");
  payloadProgress.startup(0, "Downloading core data");
  const options = new URLSearchParams(location.search);
  const payloadPrefetchEnabled = import2Preview
    ? options.get("payloadPrefetch") === "1"
    : options.get("payloadPrefetch") !== "0";
  buildTransfer = createBuildTransferV1({ apiBaseUrl: publicRuntime.apiBaseUrl, getBuildCode: exportBuildCode });
  const initialCode = launchFragment.get("code");
  const initialBuild = launchFragment.get("build");
  const localId = import.meta.env.DEV && launchFragment.get("localBuild");
  const launchCode = import.meta.env.DEV && localId
    ? fetchBoundedText("/local-api/build", {
      method: "POST", headers: { "content-type": "application/json", "x-pob-local": "1" },
      body: JSON.stringify({ id: localId }), credentials: "omit", redirect: "error",
    }, { maxBytes: 8 * 1024 * 1024, timeoutMs: 25_000 }).then(({ response, text }) => {
      if (!response.ok) throw new Error(response.status === 404 ? "Saved build was not found." : "Saved build could not be resolved.");
      return text;
    })
    : initialCode || initialBuild ? buildTransfer.resolve(initialCode || initialBuild!) : undefined;
  const initialImport = launchCode?.then(async code => {
    const xml = await inflateBuildCode(code);
    const buildGame = gameFromBuildXml(xml);
    if (import2Preview) performance.mark(`${performancePrefix}-link-resolved`);
    return { code, game: buildGame, prefixes: payloadHintsForXml(xml, buildGame) };
  }).catch((error: unknown) => ({ error }));
  // Existing links carry only a build ID or code. Inspect their actual XML
  // before downloading a game. New links can overlap resolution with startup.
  if (initialImport && !hintedGame) {
    const resolved = await initialImport;
    if ("game" in resolved) game = resolved.game;
  }
  showSelectedGame();
  if (initialImport || hintedGame) history.replaceState({ editorGame: game }, "", location.pathname + location.search);
  const contributorMock = game === "poe1" && import.meta.env.DEV && options.get("characterMock") === "1";
  const characterTransport: CharacterTransportV1 = contributorMock ? {
    enabled: true,
    async request(request: { path: string }) {
      return request.path === "/api/poe/leagues"
        ? { ok: true as const, data: { leagues: [{ id: "Fixture League", realm: "pc" }] } }
        : request.path === "/api/poe/characters"
        ? { ok: true as const, data: { characters: [{ name: "FixtureRanger", class: "Ranger", level: 91, league: "Fixture League" }] } }
        : { ok: true as const, data: { items: { items: [], character: { name: "FixtureRanger" } }, passiveSkills: { hashes: [1, 2, 3], hashes_ex: [], mastery_effects: {} } } };
    },
  } : import2Preview && game === "poe1"
    ? createPobCodesCharacterTransport({ origin: publicRuntime.siteOrigin })
    : createDisabledCharacterTransport();
  const characterHost = createCharacterHostV1({ transport: characterTransport });
  let launchImportPending = Boolean(initialImport);
  let onNextFrame: (() => void) | undefined;
  const nextFrame = (timeoutMs: number) => new Promise<void>(resolve => {
    const timer = setTimeout(resolve, timeoutMs);
    onNextFrame = () => { clearTimeout(timer); resolve(); };
  });
  if (import2Preview && options.get("legacyPayload") === "1") {
    throw new Error("The legacy payload is unavailable in this browser-only preview.");
  }
  getDebugReport = async () => {
    const storage = await navigator.storage?.estimate().catch(() => undefined);
    const memory = (performance as Performance & { memory?: { usedJSHeapSize?: number } }).memory;
    const navigatorMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    return createDebugReportV1({
      generatedAt: new Date().toISOString(),
      uptimeMs: performance.now() - startupAt,
      productName: publicRuntime.productName,
      appVersion,
      mode: import2Preview ? "browser-preview" : "local-development",
      ready,
      errorCount: errors.length,
      browser: debugBrowserIdentity(navigator.userAgent, navigator.platform),
      capabilities: {
        hardwareConcurrency: navigator.hardwareConcurrency,
        deviceMemoryGiB: navigatorMemory,
        crossOriginIsolated,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio,
        jsHeapBytes: memory?.usedJSHeapSize,
        storageUsageBytes: storage?.usage,
        storageQuotaBytes: storage?.quota,
      },
      configuration: {
        calculationScheduling: options.get("synchronousCalculations") === "1" ? "synchronous" : "scheduled",
        renderReuse: options.get("renderReuse") !== "0",
        payloadPrefetch: payloadPrefetchEnabled,
      },
      runtimeProfile: await driver!.getRuntimeProfile(),
      renderStats: lastStats,
      frames: frameSamples,
      diagnostics,
    });
  };
  const handleDebugReport = async (action: "copy" | "download") => {
    try {
      const report = await getDebugReport!();
      const text = `${JSON.stringify(report, null, 2)}\n`;
      if (action === "copy") {
        await navigator.clipboard.writeText(text);
        setHeaderStatus("Sanitized debug report copied", "info", 4_000);
        return;
      }
      const blobUrl = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = `pob-codes-debug-${report.generatedAt.replaceAll(/[:.]/g, "-")}.json`;
      link.hidden = true;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 0);
      setHeaderStatus("Sanitized debug report downloaded", "info", 4_000);
    } catch (error) {
      setHeaderStatus("Could not create the debug report", "warning", 7_000);
      throw error;
    }
  };
  const payloadBase = import2Preview ? __IMPORT2_PAYLOAD_PREFIX__ : `${location.origin}/payload`;
  driver = new Driver("release", game === "poe2" ? `${payloadBase}-poe2` : payloadBase, {
    onError: report,
    onFrame: (at, duration, stats) => {
      frames++; lastStats = stats;
      frameSamples.push({ at, duration, render: stats?.lastFrameTime ?? 0, reused: stats?.reused ?? false });
      if (frameSamples.length > 600) frameSamples.shift();
      onNextFrame?.(); onNextFrame = undefined;
      if (startupReadiness.frame(stats?.backend.instances ?? 0)) {
        // Keep startup progress visible while a launch import is still running.
        if (!launchImportPending) startupPresenter.firstFrame();
        if (import2Preview) performance.mark(`${performancePrefix}-first-pob-frame`);
      }
    },
    onFetch: async (url, headers, body) => await buildTransfer!.onFetch(url, headers, body) ?? characterHost.onFetch(url, headers, body),
    onOAuthAuthorize: authorize,
    onOAuthLogout: () => setHeaderStatus("Path of Exile disconnected", "warning", 7_000),
    onTitleChange: (title) => { document.title = `${title} · ${publicRuntime.productName}`; },
  }, {
    onDiagnostic: (event) => {
      diagnostics.push(sanitizeDiagnosticV1(event, performance.now() - startupAt));
      if (diagnostics.length > 100) diagnostics.shift();
      if (event.event === "calculations-pending") calculationStatus.hidden = !event.data?.pending;
      if (event.level === "error" || event.event === "destroy") calculationStatus.hidden = true;
      const notice = runtimeStatusNotice(event);
      if (notice) {
        setHeaderStatus(notice.message, notice.tone, notice.durationMs);
        const log = notice.tone === "info" ? console.info : notice.tone === "warning" ? console.warn : console.error;
        log("[PoB runtime]", notice.message, event.data ?? {});
      }
    },
    onPayloadProgress: (progress) => payloadProgress.update(progress),
    onDebugReport: handleDebugReport,
    onBuildListState: (state) => {
      buildListState = state;
      refreshBuildActions?.();
      buildFolderImport?.update(state);
    },
  });
  // Start lazy packages the launch build will demand (for example a Timeless
  // Jewel table) while PoB boots, instead of during the import.
  const launchDriver = driver;
  void initialImport?.then(result => "prefixes" in result && result.game === game ? result.prefixes : [])
    .then(prefixes => launchDriver.prefetchPayloadPrefixes(prefixes)).catch(() => {});
  configuration = createConfigurationBridgeV1({
    getBuildCode: () => driver!.getBuildCode(), loadBuildFromCode: code => driver!.loadBuildFromCode(code),
    applyConfiguration: request => driver!.applyConfiguration(request),
  });
  const launchButton = element<HTMLButtonElement>("launch-build");
  const desktopButton = element<HTMLButtonElement>("desktop-pob");
  let shareBusy = true;
  refreshBuildActions = () => {
    const hasBuild = game === "poe1" || buildListState?.mode === "BUILD";
    launchButton.disabled = shareBusy || !hasBuild || !publicRuntime.apiBaseUrl;
    desktopButton.disabled = shareBusy || !hasBuild || (game === "poe1" && !publicRuntime.apiBaseUrl);
  };
  const setShareButtonsDisabled = (busy: boolean) => {
    shareBusy = busy;
    refreshBuildActions!();
  };
  const shareDisplayedBuild = () => buildTransfer!.hasPendingShare ? buildTransfer!.retry() : buildTransfer!.share();
  setShareButtonsDisabled(true);
  launchButton.title = publicRuntime.apiBaseUrl ? "Generate, share, and open this build on PoB.Codes" : "PoB.Codes sharing is not configured for this release";
  desktopButton.title = game === "poe2" ? "Download this build for Path of Building 2" :
    publicRuntime.apiBaseUrl ? "Generate, share, and open this build in the Path of Building desktop app" : "PoB.Codes sharing is not configured for this release";
  launchButton.onclick = async () => {
    const launched = window.open("about:blank", "_blank");
    if (launched) {
      launched.opener = null;
      launched.document.title = "Opening PoB.Codes…";
      launched.document.body.textContent = "Opening build in PoB.Codes…";
    }
    setShareButtonsDisabled(true); setHeaderStatus("Opening build on PoB.Codes...");
    try {
      const url = await shareDisplayedBuild();
      if (launched && !launched.closed) launched.location.replace(url);
      else location.assign(url);
      setHeaderStatus("Build opened in PoB.Codes", "info", 4_000);
    } catch (error) {
      launched?.close();
      setHeaderStatus(error instanceof Error ? error.message : "PoB.Codes launch failed", "error");
    } finally { setShareButtonsDisabled(!ready); }
  };
  desktopButton.onclick = async () => {
    setShareButtonsDisabled(true); setHeaderStatus("Opening build in Desktop PoB...");
    try {
      if (game === "poe2") {
        const xml = await inflateBuildCode(await exportBuildCode());
        const link = document.createElement("a");
        const url = URL.createObjectURL(new Blob([xml], { type: "application/xml" }));
        link.href = url;
        link.download = "PoB2 Build.xml";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
        setHeaderStatus("Build downloaded for Desktop PoB", "info", 4_000);
      } else {
        location.assign(desktopBuildUrl(await shareDisplayedBuild()));
        setHeaderStatus("Build sent to Desktop PoB", "info", 4_000);
      }
    } catch (error) {
      setHeaderStatus(error instanceof Error ? error.message : "Desktop PoB launch failed", "error");
    } finally { setShareButtonsDisabled(!ready); }
  };
  await driver.start({
    legacyPayload: options.get("legacyPayload") === "1",
    allowLegacyPayloadFallback: !import2Preview,
    eagerPayload: options.get("eagerPayload") === "1",
    game,
    userDirectory: game === "poe2" ? "Path of Building (PoE2)" : import2Preview ? "PoB Codes Import2 Preview v1" : "Path of Building",
    settingsRootElement: game === "poe2" ? "PathOfBuilding2" : "PathOfBuilding",
    cloudflareKvPrefix: "", cloudflareKvAccessToken: undefined, cloudflareKvUserNamespace: undefined,
  });
  payloadProgress.startup(84, "Starting Path of Building");
  if (options.get("synchronousCalculations") === "1") await driver.configureCalculationScheduling(false);
  if (options.get("renderReuse") === "0") await driver.configureRenderReuse(false);
  await driver.attachToDOM(element("editor-window"), element("editor-accessibility"));
  startupReadiness.attached();
  if (game === "poe1") buildFolderImport = createBuildFolderImportSidecar(driver);
  if (buildListState) buildFolderImport?.update(buildListState);
  // Import a launch build while the editor is attached (so PoB lays it out at
  // the real canvas size) but still hidden, so the first frame the user sees
  // is that build rather than the build selector.
  const initialResult = initialImport && await initialImport;
  let initialImportError: unknown;
  if (initialResult) {
    payloadProgress.startup(90, "Opening build");
    try {
      if ("error" in initialResult) throw initialResult.error;
      if (initialResult.game !== game) {
        // A stale or hand-edited hint must never import into the wrong engine.
        launchFragment.set("game", initialResult.game);
        history.replaceState(null, "", location.pathname + location.search + "#" + launchFragment);
        location.reload();
        return;
      }
      await loadBuildFromCode(initialResult.code, localId || (initialBuild && !initialCode) ? "saved-build" : "code", false);
      // Reveal only after a frame of the imported build replaced the hidden
      // selector. The import reply precedes that frame's callback.
      await nextFrame(1_000);
    } catch (error) { initialImportError = error; }
  }
  launchImportPending = false;
  await startupReadiness.wait();
  // A hidden selector frame may have latched readiness during the import.
  startupPresenter.firstFrame();
  startupReadiness.assertHealthy();
  ready = true;
  if (import2Preview) performance.mark(`${performancePrefix}-editor-ready`);
  element("editor-window").setAttribute("aria-busy", "false");
  startupPresenter.ready();
  // The driver's focus attempt happens while its surface is hidden. Restore
  // initial keyboard focus without stealing it from About or another control.
  if (document.activeElement === document.body) element("editor-window").querySelector<HTMLElement>('[contenteditable="true"]')?.focus();
  setShareButtonsDisabled(false);
  telemetry.emit("build_editor_ready_v1", { result: "ready", actionTarget: "cold", durationMs: Math.round(performance.now() - startupAt) });
  await driver.markPayloadReady();
  if (import2Preview) performance.mark(`${performancePrefix}-payload-ready`);
  payloadProgress.completeStartup();
  const beginBackgroundWork = () => {
    driver?.startHelpers();
    if (payloadPrefetchEnabled) void driver?.startPayloadPrefetch();
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(beginBackgroundWork);
  else setTimeout(beginBackgroundWork, 0);
  if (!errors.length) setHeaderStatus("");
  if (initialImportError !== undefined) throw initialImportError;
}

// Local acceptance harness: these methods address the same displayed Lua instance.
Object.defineProperty(window, "__DESKTOP_POB__", { value: {
  publicRuntime,
  get game() { return game; },
  get ready() { return ready; }, get frames() { return frames; }, get stats() { return lastStats; },
  get errors() { return [...errors]; },
  getRuntimeProfile: (reset = false) => driver!.getRuntimeProfile(reset),
  getDebugReport: () => getDebugReport!(),
  configureCalculationScheduling: (enabled: boolean) => driver!.configureCalculationScheduling(enabled),
  configureRenderReuse: (enabled: boolean) => driver!.configureRenderReuse(enabled),
  get frameSamples() { return [...frameSamples]; },
  get buildListState() { return buildListState ? { ...buildListState } : undefined; },
  clearFrameSamples: () => { frameSamples.length = 0; },
  loadBuildFromCode,
  applyConfiguration: (request: ConfigurationRequestV1) => configuration!.apply(request),
  undoConfiguration: () => configuration!.undo(),
  resolveBuildInput: (input: string) => buildTransfer!.resolve(input),
  shareBuild: () => buildTransfer!.share(), retryShare: () => buildTransfer!.retry(),
  getBuildCode: exportBuildCode, flushInput: () => driver!.flushInput(),
} });
window.addEventListener("pagehide", () => {
  startupPresenter.dispose();
  payloadProgress.dispose();
  startupReadiness.fail(new Error("Page closed during startup"));
  buildFolderImport?.destroy(); driver?.detachFromDOM(); driver?.destory(true);
});
void main().catch(report);

function debugBrowserIdentity(userAgent: string, platform: string) {
  const candidates: [string, RegExp][] = [
    ["Edge", /Edg\/(\d+)/],
    ["Chrome", /Chrome\/(\d+)/],
    ["Firefox", /Firefox\/(\d+)/],
    ["Safari", /Version\/(\d+).*Safari/],
  ];
  const match = candidates.map(([name, pattern]) => ({ name, match: userAgent.match(pattern) })).find((entry) => entry.match);
  const coarsePlatform = /android/i.test(userAgent) ? "Android" : /iphone|ipad/i.test(userAgent) ? "iOS"
    : /win/i.test(platform) ? "Windows" : /mac/i.test(platform) ? "macOS"
    : /linux/i.test(platform) ? "Linux" : "Other";
  return { name: match?.name ?? "Other", major: match?.match?.[1] ?? "unknown", platform: coarsePlatform };
}

function createPayloadProgressOverlay() {
  const squareCount = 15;
  const section = document.createElement("section");
  section.className = "panel payload-progress";
  section.hidden = true;
  section.setAttribute("aria-label", "Data loading progress");
  const label = document.createElement("div");
  label.className = "payload-progress-label";
  label.setAttribute("aria-live", "polite");
  const grid = document.createElement("div");
  grid.className = "payload-progress-grid";
  grid.setAttribute("role", "progressbar");
  grid.setAttribute("aria-label", "Data progress");
  grid.setAttribute("aria-valuemin", "0");
  grid.setAttribute("aria-valuemax", "100");
  const squares = Array.from({ length: squareCount }, () => {
    const square = document.createElement("span");
    square.className = "payload-progress-square";
    square.setAttribute("aria-hidden", "true");
    grid.append(square);
    return square;
  });
  const stage = document.createElement("div");
  stage.className = "payload-progress-stage";
  stage.setAttribute("aria-live", "polite");
  const alert = document.createElement("div");
  alert.className = "payload-progress-error";
  alert.setAttribute("role", "alert");
  alert.hidden = true;
  const alertMessage = document.createElement("span");
  const reload = document.createElement("button");
  reload.type = "button";
  reload.className = "btn btn-secondary";
  reload.textContent = "Reload";
  reload.addEventListener("click", () => location.reload());
  alert.append(alertMessage, reload);
  section.append(label, grid, stage, alert);
  document.body.append(section);

  let demandTimer: number | undefined;
  let pendingDemand: (() => void) | undefined;
  let dismissTimer: number | undefined;
  let startupComplete = false;
  let demandVisible = false;
  let failed = false;

  const render = (progress: number, text: string, stageText: string, busy: boolean) => {
    if (failed) return;
    const value = Math.max(0, Math.min(100, Math.round(progress)));
    section.hidden = false;
    label.textContent = text;
    grid.setAttribute("aria-valuenow", String(value));
    grid.setAttribute("aria-valuetext", `${stageText} (${value}%)`);
    stage.textContent = stageText;
    stage.hidden = !busy;
    alert.hidden = true;
    const filled = Math.floor(value * squareCount / 100);
    squares.forEach((square, index) => {
      square.toggleAttribute("data-filled", index < filled);
      square.toggleAttribute("data-active", busy && index === filled);
    });
  };

  const ready = () => {
    if (failed) return;
    clearTimeout(dismissTimer);
    render(100, "PoB Data Ready", "PoB Data Ready", false);
    dismissTimer = setTimeout(() => {
      section.hidden = true;
      demandVisible = false;
    }, 1_000);
  };

  return {
    startup(progress: number, stageText: string) {
      startupPresenter.update(progress, stageText);
    },
    update(event: PayloadProgress) {
      if (event.reason === "prefetch" || event.reason === "comparison") return;
      if (event.phase === "error") {
        const message = event.message ?? `${event.label} could not be loaded`;
        if (!startupComplete) {
          startupReadiness.fail(new Error(message));
          startupPresenter.error();
        }
        this.error(message);
        return;
      }
      if (failed) return;
      const ratio = event.totalBytes ? event.loadedBytes / event.totalBytes : 0;
      const loadingAtStartup = !startupComplete;
      const progress = loadingAtStartup
        ? event.phase === "download" ? ratio * 70 : event.phase === "verify" ? 76 : 80
        : event.phase === "download" ? ratio * 90 : event.phase === "verify" ? 95 : 100;
      const stageText = event.phase === "verify"
        ? `Verifying ${event.label}`
        : event.phase === "ready" ? `${event.label} ready`
        : `Downloading ${event.label} (${formatBytes(event.loadedBytes)} of ${formatBytes(event.totalBytes)})`;
      if (loadingAtStartup) {
        startupPresenter.update(progress, stageText);
        return;
      }
      pendingDemand = () => render(progress, "Loading PoB Data..", stageText, true);
      if (!demandVisible && demandTimer === undefined && event.phase !== "ready") {
        demandTimer = setTimeout(() => {
          demandTimer = undefined;
          demandVisible = true;
          clearTimeout(dismissTimer);
          pendingDemand?.();
        }, 150);
      } else if (demandVisible) {
        clearTimeout(dismissTimer);
        render(progress, "Loading PoB Data..", stageText, event.phase !== "ready");
      }
      if (event.phase === "ready") {
        clearTimeout(demandTimer);
        demandTimer = undefined;
        pendingDemand = undefined;
        if (demandVisible) ready();
      }
    },
    completeStartup() {
      startupComplete = true;
      if (failed) return;
      // Preserve the ready label used by demand consumers without a startup toast.
      render(100, "PoB Data Ready", "PoB Data Ready", false);
      section.hidden = true;
    },
    error(message: string) {
      failed = true;
      clearTimeout(demandTimer);
      clearTimeout(dismissTimer);
      pendingDemand = undefined;
      section.hidden = false;
      label.textContent = "PoB data needs attention";
      grid.setAttribute("aria-valuetext", "PoB data needs attention");
      stage.hidden = true;
      squares.forEach((square) => square.removeAttribute("data-active"));
      alertMessage.textContent = message;
      alert.hidden = false;
    },
    dispose() { clearTimeout(demandTimer); clearTimeout(dismissTimer); },
  };
}

function formatBytes(bytes: number) {
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}
