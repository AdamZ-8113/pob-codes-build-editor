import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { poe2SourcePath, validatePoe2BackportHistory, validatePoe2Pin } from "../../games/poe2/pack.mjs";

const release = JSON.parse(await readFile(new URL("../../games/poe2/source-pin.json", import.meta.url), "utf8"));

test("a tagged PoE2 release pins an unmodified tree with no beta backports", () => {
  const tagged = { ...release, backports: undefined };
  assert.equal(tagged.branch, "master");
  assert.deepEqual(validatePoe2Pin(tagged), []);
  assert.ok(poe2SourcePath(tagged).endsWith("source-poe2-" + tagged.revision.slice(0, 12)));
  for (const mismatch of [
    { branch: "beta" }, { branch: "dev" }, { backports: pin.backports },
    { revision: "HEAD" }, { tree: "bad" }, { version: "0.26.0-beta" },
  ]) assert.throws(() => validatePoe2Pin({ ...tagged, ...mismatch }), /Invalid PoB2/);
});

test("the PoE2 release includes exactly the reviewed linear dev history", () => {
  assert.deepEqual(validatePoe2Pin(release), []);
  const { commits, devRevision } = release.backports;
  assert.equal(commits.length, 7);
  assert.equal(commits.at(-1), devRevision);
  assert.ok(poe2SourcePath(release).endsWith(release.revision.slice(0, 12) + "-" + devRevision.slice(0, 12)));
  for (const mismatch of [
    { base: devRevision }, { devRevision: release.revision }, { mergedTree: "bad" },
    { baseRevision: commits[0] }, { pullRequests: [] }, { commits: [] },
    { commits: undefined }, { commits: ["bad", devRevision] }, { commits: [...commits, devRevision] },
  ]) assert.throws(() => validatePoe2Pin({ ...release, backports: { ...release.backports, ...mismatch } }), /Invalid PoB2/);
  assert.throws(() => validatePoe2Pin({ ...release, branch: "beta" }), /Invalid PoB2/);
});

// Synthetic beta pin keeps the independent backport checks runnable on stable releases.
const pin = {
  ...release,
  branch: "beta",
  backports: {
    base: "1".repeat(40), devRevision: "2".repeat(40), mergedTree: "8".repeat(40),
    pullRequests: [
      { number: 11, revision: "3".repeat(40), mergedTree: "4".repeat(40) },
      { number: 12, revision: "5".repeat(40), mergedTree: "6".repeat(40) },
      { number: 13, revision: "7".repeat(40), mergedTree: "8".repeat(40) },
    ],
  },
};

test("PoE2 backports bind each reviewed head and intermediate tree", () => {
  assert.deepEqual(validatePoe2Pin(pin).map(pr => pr.number), [11, 12, 13]);
  for (const mutate of [
    value => { value.backports.pullRequests[0].revision = "bad"; },
    value => { value.backports.pullRequests[1].number = value.backports.pullRequests[0].number; },
    value => { value.backports.pullRequests[1].mergedTree = "bad"; },
    value => { value.backports.mergedTree = "0".repeat(40); },
  ]) {
    const invalid = structuredClone(pin);
    mutate(invalid);
    assert.throws(() => validatePoe2Pin(invalid), /Invalid PoB2/);
  }
  const differentHead = structuredClone(pin);
  differentHead.backports.pullRequests[1].revision = "a".repeat(40);
  assert.notEqual(poe2SourcePath(pin), poe2SourcePath(differentHead));
  const longStack = structuredClone(pin);
  for (let number = 1; number <= 10; number++) {
    longStack.backports.pullRequests.push({ number, revision: String(number).padStart(40, "0"), mergedTree: "a".repeat(40) });
  }
  assert.ok(poe2SourcePath(longStack).length < poe2SourcePath(pin).length + 10);
  const differentStack = structuredClone(longStack);
  differentStack.backports.pullRequests.at(-1).revision = "f".repeat(40);
  assert.notEqual(poe2SourcePath(longStack), poe2SourcePath(differentStack));
});

test("PoE2 backports bind every commit in a linear upstream stack", async () => {
  const dir = await mkdtemp(join(tmpdir(), "poe2-backport-test-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  try {
    git("init", "-q");
    const commit = message => {
      git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--allow-empty", "-qm", message);
      return git("rev-parse", "HEAD");
    };
    const base = commit("base");
    const first = commit("first");
    const second = commit("second");
    const third = commit("third");
    const stage = { revision: third, commits: [first, second, third] };
    assert.doesNotThrow(() => validatePoe2BackportHistory(dir, stage, base));
    assert.doesNotThrow(() => validatePoe2BackportHistory(dir, { revision: first }, base));
    assert.throws(() => validatePoe2BackportHistory(dir, { revision: third }, base), /reviewed commit chain/);
    assert.throws(() => validatePoe2BackportHistory(dir, { revision: third, commits: [first, third] }, base), /reviewed commit chain/);
    assert.throws(() => validatePoe2BackportHistory(dir, stage, first), /reviewed commit chain/);
    assert.doesNotThrow(() => validatePoe2BackportHistory(dir, { revision: first, baseRevision: base }, second));
    const tree = git("rev-parse", "HEAD^{tree}");
    const other = git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit-tree", tree, "-m", "unrelated");
    const otherHead = git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit-tree", tree, "-p", other, "-m", "unrelated head");
    assert.throws(() => validatePoe2BackportHistory(dir, { revision: otherHead, baseRevision: other }, second), /not an ancestor/);

    const candidate = structuredClone(pin);
    candidate.backports.pullRequests[0].revision = third;
    candidate.backports.pullRequests[0].commits = [first, second, third];
    candidate.backports.pullRequests[0].baseRevision = base;
    assert.doesNotThrow(() => validatePoe2Pin(candidate));
    candidate.backports.pullRequests[0].baseRevision = "bad";
    assert.throws(() => validatePoe2Pin(candidate), /Invalid PoB2/);
    candidate.backports.pullRequests[0].baseRevision = base;
    for (const commits of [[], ["bad"], [first, first, third], [first, second]]) {
      candidate.backports.pullRequests[0].commits = commits;
      assert.throws(() => validatePoe2Pin(candidate), /Invalid PoB2/);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
