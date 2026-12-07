// Cloudflare's static-asset ceiling is 25 MiB per file. Keep each texture's
// original byte stream, and address any oversized texture by a small header.
export const STATIC_ASSET_LIMIT = 25 * 1024 * 1024;
export const TEXTURE_PART_BYTES = 16 * 1024 * 1024;
const magic = new TextEncoder().encode("PoB texture parts v1\n");

export function texturePartHeader(bytes: number): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(bytes) || bytes <= STATIC_ASSET_LIMIT || bytes > 0xffffffff) {
    throw new Error("Invalid split texture size");
  }
  const header = new Uint8Array(magic.length + 4);
  header.set(magic);
  new DataView(header.buffer).setUint32(magic.length, bytes);
  return header;
}

function splitTextureSize(header: Uint8Array<ArrayBuffer>): number | undefined {
  if (!magic.every((byte, i) => header[i] === byte)) return undefined;
  if (header.byteLength !== magic.length + 4) throw new Error("Invalid split texture header");
  const size = new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(magic.length);
  if (size <= STATIC_ASSET_LIMIT) throw new Error("Invalid split texture size");
  return size;
}

export async function readTextureBytes(
  file: Uint8Array<ArrayBuffer>,
  fetchPart: (index: number) => Promise<Uint8Array<ArrayBuffer>>,
): Promise<Uint8Array<ArrayBuffer>> {
  const size = splitTextureSize(file);
  if (size === undefined) return file;

  const texture = new Uint8Array(size);
  for (let start = 0, part = 0; start < size; start += TEXTURE_PART_BYTES, part++) {
    const bytes = await fetchPart(part);
    if (bytes.byteLength !== Math.min(TEXTURE_PART_BYTES, size - start)) {
      throw new Error(`Invalid split texture part ${part} size`);
    }
    texture.set(bytes, start);
  }
  return texture;
}
