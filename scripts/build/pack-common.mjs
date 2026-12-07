import { spawnSync } from "node:child_process";
import { access, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sha256 } from "./source-ledger.mjs";

export const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const runtimeDir = join(appDir, ".runtime");
export const exists = path => access(path).then(() => true, () => false);

const gitArgs = (cwd, args) => ["-c", `safe.directory=${cwd}`, "-c", "core.autocrlf=false", "-c", "core.eol=lf", ...args];

export function run(command, args, cwd = appDir) {
  const commandArgs = command === "git" ? gitArgs(cwd, args) : args;
  const result = spawnSync(command, commandArgs, { cwd, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error(`${command} ${commandArgs.join(" ")} failed:\n${result.error?.message ?? ""}${result.stdout ?? ""}${result.stderr ?? ""}`);
  return result.stdout.trim();
}

export function succeeds(command, args, cwd = appDir) {
  const commandArgs = command === "git" ? gitArgs(cwd, args) : args;
  return spawnSync(command, commandArgs, { cwd, stdio: "ignore", windowsHide: true }).status === 0;
}

export function packPayload(source, destination, option) {
  const packed = spawnSync(process.env.DENO ?? "deno", ["run", "--allow-read", `--allow-write=${resolve(destination)}`, "--allow-env",
    "packages/packer/src/pack.ts", source, destination, option], { cwd: join(appDir, "upstream"), stdio: "inherit" });
  if (packed.error || packed.status !== 0) throw new Error(packed.error?.message ?? `PoB packer exited ${packed.status}`);
}

export async function payloadIdentity(destination) {
  const manifest = await readFile(join(destination, "manifest.json"));
  return {
    manifestSha256: sha256(manifest),
    packages: JSON.parse(manifest).packages.map(p => p.sha256),
    rootZipSha256: sha256(await readFile(join(destination, "root.zip"))),
  };
}

export async function readProvenance(destination) {
  try {
    return JSON.parse(await readFile(join(destination, "provenance.json"), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT" || error instanceof SyntaxError) return undefined;
    throw error;
  }
}

export async function payloadMatches(destination, inputHash, previous) {
  if (previous?.inputSha256 !== inputHash || !Array.isArray(previous.packages) ||
      !(await exists(join(destination, "root"))) || !(await exists(join(destination, "root.zip"))) ||
      !(await exists(join(destination, "manifest.json")))) return false;
  const actual = await payloadIdentity(destination);
  return previous.manifestSha256 === actual.manifestSha256 && previous.rootZipSha256 === actual.rootZipSha256 &&
    JSON.stringify(previous.packages) === JSON.stringify(actual.packages) &&
    (await Promise.all(actual.packages.map(async hash => /^[a-f0-9]{64}$/.test(hash) &&
      await exists(join(destination, "packages", `${hash}.zip`)) &&
      hash === sha256(await readFile(join(destination, "packages", `${hash}.zip`)))))).every(Boolean);
}
