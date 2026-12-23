import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { publicConfig, documentRedirects, legacyBasePath } from "../lib/public-config.mjs";
import { poe2ReleaseIdentity } from "../../games/poe2/release.mjs";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const runtimeDir = join(appDir, ".runtime");
const payloadDir = join(runtimeDir, "payload");
const poe2PayloadDir = join(runtimeDir, "payload-poe2");
const releaseDir = join(runtimeDir, "import2-release");
const MAX_BYTES = 1_275 * 1024 * 1024;
const MAX_FILES = 18_500;
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const publicRuntime = publicConfig();
const publicDirectory = publicRuntime.basePath.slice(1);

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function exists(path) {
  return stat(path).then(() => true, () => false);
}

async function fileHash(path) {
  return hash(await readFile(path));
}

async function walkFiles(root) {
  const files = [];
  const visit = async (directory) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile()) files.push(path);
    }
  };
  await visit(root);
  return files;
}

async function hashedFiles(root, paths) {
  const entries = [];
  for (const path of paths.sort()) {
    entries.push([relative(root, path).replaceAll("\\", "/"), await fileHash(path)]);
  }
  return Object.fromEntries(entries);
}

export function generationIdentityHash(identity) {
  return hash(JSON.stringify(identity)).slice(0, 24);
}

export const GENERATION_CONTRACT_INPUTS = Object.freeze([
  "source-pin.json",
  "games/poe2/source-pin.json",
  "games/poe2/LICENSE.md",
  "games/poe2/release.mjs",
  "scripts/release/materialize-import2.mjs",
  "scripts/lib/public-config.mjs",
  "index.html",
  "upstream/deno.lock",
  "upstream/deno.json",
  "upstream/vite.import2.config.ts",
  "upstream/image-asset.ts",
  "upstream/packages/driver/dist/release/driver.mjs",
  "upstream/packages/driver/dist/release/driver.wasm",
  "LICENSE",
  "THIRD_PARTY_NOTICES.md",
  "PATH_OF_BUILDING_LICENSE.md",
  "PATH_OF_BUILDING_LICENSE.provenance.json",
  "upstream/LICENSE",
  "upstream/NOTICE.md",
  "upstream/PROVENANCE.md",
]);
export const GENERATION_SHELL_ROOTS = Object.freeze([
  "src",
  "upstream/packages/dds/src",
  "upstream/packages/game/src",
  "upstream/packages/driver/src/js",
  "upstream/packages/driver/public",
  "upstream/node_modules",
]);

export async function releaseFingerprint(runtimeConfig = publicConfig(), {
  root = appDir,
  payloadRoot = payloadDir,
  poe2PayloadRoot = join(dirname(payloadRoot), "payload-poe2"),
} = {}) {
  const shellRoots = GENERATION_SHELL_ROOTS.map((path) => join(root, path));
  const payloadFiles = [...await walkFiles(payloadRoot), ...await walkFiles(poe2PayloadRoot)];
  const identity = {
    buildRuntime: { node: process.version, platform: process.platform, arch: process.arch },
    publicConfig: runtimeConfig,
    contractInputs: await hashedFiles(root, GENERATION_CONTRACT_INPUTS.map((path) => join(root, path))),
    shellInputs: await hashedFiles(root, (await Promise.all(shellRoots.map(walkFiles))).flat()),
    payloadInputs: await hashedFiles(root, payloadFiles),
  };
  return generationIdentityHash(identity);
}

function run(command, args, cwd = appDir, env = process.env) {
  const result = spawnSync(command, args, { cwd, env, stdio: "inherit", windowsHide: true });
  if (result.error || result.status !== 0) throw new Error(result.error?.message ?? `${command} exited ${result.status}`);
}

// Old development sessions may still use files that the current image index
// aliases. Leave the development root intact and omit those copies on release.
export function treeImageAliases(index) {
  const images = new Map();
  for (const line of index.split("\n")) {
    const [name, width, height, alias] = line.split("\t");
    if (name.startsWith("TreeData/")) images.set(name, { width, height, alias });
  }
  const aliases = new Set();
  for (const [name, { width, height, alias }] of images) {
    if (!alias) continue;
    const target = images.get(alias);
    if (!target || target.alias || target.width !== width || target.height !== height) {
      throw new Error('Invalid tree image alias: ' + name);
    }
    aliases.add(name);
  }
  return aliases;
}

async function copyPayload(sourceDir, target) {
  const manifest = JSON.parse(await readFile(join(sourceDir, "manifest.json"), "utf8"));
  await mkdir(join(target, "packages"), { recursive: true });
  const root = join(sourceDir, "root");
  const core = manifest.packages.find(entry => entry.id === "core");
  const AdmZip = createRequire(join(appDir, "upstream/deno.json"))("adm-zip");
  const index = new AdmZip(join(sourceDir, "packages", core.sha256 + ".zip")).readAsText(".image.tsv");
  if (!index) throw new Error("Missing packaged image index");
  const aliases = treeImageAliases(index);
  await cp(root, join(target, "root"), {
    recursive: true,
    filter: path => !aliases.has(relative(root, path).replaceAll("\\", "/")),
  });
  for (const entry of manifest.packages) {
    const name = `${entry.sha256}.zip`;
    const source = join(sourceDir, "packages", name);
    if (await fileHash(source) !== entry.sha256) throw new Error(`Payload package hash mismatch: ${name}`);
    await cp(source, join(target, "packages", name));
  }
  for (const name of ["manifest.json", "provenance.json"]) await cp(join(sourceDir, name), join(target, name));
}

async function inventory(root, maxBytes) {
  let files = 0;
  let bytes = 0;
  let largest = { path: "", bytes: 0 };
  const visit = async (directory) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile()) {
        const size = (await stat(path)).size;
        files += 1;
        bytes += size;
        if (size > largest.bytes) largest = { path: relative(root, path).replaceAll("\\", "/"), bytes: size };
        if (size > MAX_FILE_BYTES) throw new Error(`Import2 asset exceeds 25 MiB: ${relative(root, path)} (${size} bytes)`);
      }
    }
  };
  await visit(root);
  if (files >= MAX_FILES) throw new Error(`Import2 release has ${files} files; limit is below ${MAX_FILES}`);
  if (bytes > maxBytes) throw new Error(`Editor release exceeds its ${maxBytes / 1024 / 1024} MiB budget`);
  return { files, bytes, largest };
}

export async function materializeImport2({ retainDirectory } = {}) {
  for (const required of [
    join(payloadDir, "manifest.json"),
    join(payloadDir, "provenance.json"),
    join(poe2PayloadDir, "manifest.json"),
    join(poe2PayloadDir, "provenance.json"),
    join(appDir, "upstream/packages/driver/dist/release/driver.wasm"),
  ]) {
    if (!(await exists(required))) throw new Error(`Missing Import2 build input: ${required}`);
  }
  const release = await releaseFingerprint(publicRuntime);
  const vite = join(appDir, "upstream/node_modules/vite/bin/vite.js");
  if (!(await exists(vite))) throw new Error("Run npm run prepare:runtime first");
  run(process.execPath, [vite, "build", "--config", join(appDir, "upstream/vite.import2.config.ts")], appDir, {
    ...process.env,
    POB_IMPORT2_RELEASE: release,
  });

  const shellDir = join(runtimeDir, `import2-shell-${release}`);
  const staging = join(runtimeDir, `import2-release-${release}.next`);
  const import2Root = join(staging, publicDirectory);
  const immutableRoot = join(import2Root, "releases", release);
  await rm(staging, { recursive: true, force: true });
  await mkdir(immutableRoot, { recursive: true });
  await cp(shellDir, join(immutableRoot, "shell"), { recursive: true });
  await copyPayload(payloadDir, join(immutableRoot, "payload"));
  await copyPayload(poe2PayloadDir, join(immutableRoot, "payload-poe2"));
  await mkdir(join(immutableRoot, "legal"), { recursive: true });
  await cp(join(appDir, "games/poe2/LICENSE.md"), join(immutableRoot, "legal/POE2_LICENSE.md"));
  await cp(join(appDir, "games/poe2/source-pin.json"), join(immutableRoot, "legal/POE2_SOURCE_PIN.json"));
  await cp(join(appDir, "LICENSE"), join(immutableRoot, "legal", "LICENSE"));
  await cp(join(appDir, "THIRD_PARTY_NOTICES.md"), join(immutableRoot, "legal", "THIRD_PARTY_NOTICES.md"));
  await cp(join(appDir, "upstream", "LICENSE"), join(immutableRoot, "legal", "POB_WEB_LICENSE"));
  await cp(join(appDir, "upstream", "NOTICE.md"), join(immutableRoot, "legal", "POB_WEB_NOTICE.md"));
  await cp(join(appDir, "upstream", "PROVENANCE.md"), join(immutableRoot, "legal", "PROVENANCE.md"));
  await cp(join(appDir, "PATH_OF_BUILDING_LICENSE.md"), join(immutableRoot, "legal", "PATH_OF_BUILDING_LICENSE.md"));
  await cp(join(appDir, "PATH_OF_BUILDING_LICENSE.provenance.json"), join(immutableRoot, "legal", "PATH_OF_BUILDING_LICENSE.provenance.json"));
  await cp(join(shellDir, "index.html"), join(import2Root, "index.html"));
  const shellHtml = await readFile(join(shellDir, "index.html"), "utf8");
  const landingHtml = shellHtml
    .replace(/<meta name="robots" content="noindex,\s*nofollow"\s*\/?>(?:\s*)/i, "")
    .replace("</head>", `<link rel="canonical" href="${publicRuntime.siteOrigin}/import/"><meta name="description" content="Edit Path of Building builds in your browser."></head>`)
    .replace("<body>", `<body><main id="import-landing"><h1>Path of Building Build Editor</h1><p>Edit a build in your browser. Public-account character import, build-code paste, and file import are available.</p><p><a href="/guided-import">Use guided import instead</a></p></main><noscript>This editor requires JavaScript. <a href="/guided-import">Use guided import</a>.</noscript>`);
  await mkdir(join(staging, "import"), { recursive: true });
  await writeFile(join(staging, "import", "index.html"), landingHtml);

  const retained = [];
  const retainedPoe2 = {};
  let retainedRedirect = "";
  if (retainDirectory) {
    const previousDirectory = await exists(join(retainDirectory, publicDirectory, "release.json")) ? publicDirectory : legacyBasePath.slice(1);
    const previous = JSON.parse(await readFile(join(retainDirectory, previousDirectory, "release.json"), "utf8"));
    if (previous.current === release) throw new Error("Retained Import2 release is the current release");
    if (!/^[a-f0-9]{24}$/.test(previous.current)) throw new Error("Retained Import2 release identity is invalid");
    await cp(
      join(retainDirectory, previousDirectory, "releases", previous.current),
      join(import2Root, "releases", previous.current),
      { recursive: true },
    );
    const original = join(retainDirectory, previousDirectory, "releases", previous.current);
    const copied = join(import2Root, "releases", previous.current);
    if (JSON.stringify(await hashedFiles(original, await walkFiles(original))) !==
        JSON.stringify(await hashedFiles(copied, await walkFiles(copied)))) {
      throw new Error("Retained generation changed during prefix migration");
    }
    retained.push(previous.current);
    if (previous.poe2) retainedPoe2[previous.current] = previous.poe2;
    if (previousDirectory !== publicDirectory) {
      retainedRedirect = `${legacyBasePath}/releases/${previous.current}/* ${publicRuntime.basePath}/releases/${previous.current}/:splat 308\n`;
    }
  }

  const releaseMetadata = {
    schemaVersion: 1,
    contractVersion: 1,
    current: release,
    retained,
    retainedPoe2,
    predecessor: retained[0] ?? null,
    publicCommit: process.env.GITHUB_SHA ?? (() => {
      try { return execFileSync("git", ["rev-parse", "HEAD"], { cwd: appDir, encoding: "utf8" }).trim(); }
      catch { return "uncommitted-snapshot"; }
    })(),
    sourceRevision: JSON.parse(await readFile(join(appDir, "source-pin.json"), "utf8")).revision,
    pobLedgerSha256: await fileHash(join(appDir, "source-pin.json")),
    binaryIdentities: {
      driverMjsSha256: await fileHash(join(appDir, "upstream/packages/driver/dist/release/driver.mjs")),
      driverWasmSha256: await fileHash(join(appDir, "upstream/packages/driver/dist/release/driver.wasm")),
    },
    payloadManifestSha256: await fileHash(join(payloadDir, "manifest.json")),
    poe2: await poe2ReleaseIdentity(immutableRoot),
    payloadProvenanceSha256: await fileHash(join(payloadDir, "provenance.json")),
    publicConfig: publicRuntime,
    deployment: { resource: "pob-codes-import2", routes: [`pob.codes${publicRuntime.basePath}*`, "pob.codes/import2*"], basePath: publicRuntime.basePath },
  };
  await writeFile(join(import2Root, "release.json"), `${JSON.stringify(releaseMetadata, null, 2)}\n`);
  const unavailable = "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"robots\" content=\"noindex,nofollow\"><title>Build Editor unavailable</title><body><main><h1>Build Editor unavailable</h1><p>This Build Editor page is unavailable. Return to <a href=\"https://pob.codes/\">PoB Codes</a>.</p></main></body></html>\n";
  await writeFile(join(staging, "404.html"), unavailable);
  await writeFile(join(import2Root, "404.html"), unavailable);
  await writeFile(join(staging, "_redirects"), `/import /import/ 308\n${documentRedirects(publicRuntime.basePath)}${retainedRedirect}`);
  await writeFile(join(staging, "_headers"), [
    "/*",
    "  Cross-Origin-Opener-Policy: same-origin",
    "  Cross-Origin-Embedder-Policy: require-corp",
    "  Cross-Origin-Resource-Policy: same-origin",
    "  X-Content-Type-Options: nosniff",
    "",
    "/404.html",
    "  X-Robots-Tag: noindex, nofollow",
    "",
    `${publicRuntime.basePath}/*`,
    "  X-Robots-Tag: noindex, nofollow",
    "",
    `${publicRuntime.basePath}/`,
    "  Cache-Control: public, max-age=0, must-revalidate",
    "",
    `${publicRuntime.basePath}/releases/*`,
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
  ].join("\n"));

  const inventoryFile = join(import2Root, "asset-inventory.json");
  await writeFile(inventoryFile, "{}\n");
  let measured;
  const maxBytes = retained.length ? 2020 * 1024 * 1024 : MAX_BYTES;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    measured = await inventory(staging, maxBytes);
    await writeFile(inventoryFile, `${JSON.stringify({ ...measured, limits: {
      maxBytes, maxFilesExclusive: MAX_FILES, maxFileBytes: MAX_FILE_BYTES,
    } }, null, 2)}\n`);
  }
  measured = await inventory(staging, maxBytes);
  await rm(releaseDir, { recursive: true, force: true });
  try {
    await rename(staging, releaseDir);
  } catch (error) {
    if (error?.code !== "EPERM" && error?.code !== "EXDEV") throw error;
    await cp(staging, releaseDir, { recursive: true });
    await rm(staging, { recursive: true, force: true });
  }
  console.log(`Import2 release ${release}: ${measured.files} files, ${(measured.bytes / 1024 / 1024).toFixed(1)} MiB`);
  return { release, directory: releaseDir, ...measured };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const retainAt = process.argv.indexOf("--retain");
  const retainDirectory = retainAt >= 0 ? resolve(process.argv[retainAt + 1] ?? "") : undefined;
  await materializeImport2({ retainDirectory });
}
