import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { imageAssetsMatch } from "../../games/poe2/pack.mjs";
import { STATIC_ASSET_LIMIT, TEXTURE_PART_BYTES, readTextureBytes, texturePartHeader } from "../../upstream/image-asset.ts";

test("texture transport preserves inline data and reassembles oversized DDS bytes in order", async () => {
  const inline = Uint8Array.of(0x28, 0xb5, 0x2f, 0xfd);
  assert.strictEqual(await readTextureBytes(inline, () => assert.fail("Inline texture asked for a part")), inline);

  const source = new Uint8Array(STATIC_ASSET_LIMIT + 1);
  source.fill(1, 0, TEXTURE_PART_BYTES);
  source.fill(2, TEXTURE_PART_BYTES);
  const requested = [];
  const restored = await readTextureBytes(texturePartHeader(source.byteLength), (index) => {
    requested.push(index);
    const start = index * TEXTURE_PART_BYTES;
    return source.subarray(start, start + TEXTURE_PART_BYTES);
  });
  assert.deepEqual(requested, [0, 1]);
  assert.deepEqual(restored, source);
  await assert.rejects(readTextureBytes(texturePartHeader(source.byteLength), () => inline), /part 0 size/);
});

test("PoB2 image cache rejects a missing, modified or extra texture part", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pob2-image-cache-"));
  try {
    const asset = "Assets/test.dds.zst.part0";
    const path = join(directory, asset);
    const original = "part";
    const inventory = [{ path: asset, bytes: original.length, sha256: createHash("sha256").update(original).digest("hex") }];
    await mkdir(join(directory, "Assets"));
    assert.equal(await imageAssetsMatch(directory, inventory), false);
    await writeFile(path, original);
    assert.equal(await imageAssetsMatch(directory, inventory), true);
    await writeFile(path, "copy");
    assert.equal(await imageAssetsMatch(directory, inventory), false);
    await writeFile(path, original);
    await writeFile(`${path}.extra`, "extra");
    assert.equal(await imageAssetsMatch(directory, inventory), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
