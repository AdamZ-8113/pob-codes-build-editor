import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { poe2SourcePath, validatePoe2BackportHistory, validatePoe2Pin } from "../../games/poe2/pack.mjs";

const pin = JSON.parse(await readFile(new URL("../../games/poe2/source-pin.json", import.meta.url), "utf8"));

test("PoE2 backports bind each reviewed head and intermediate tree", () => {
  assert.deepEqual(validatePoe2Pin(pin).map(pr => pr.number), [2715, 2709, 2710]);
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
