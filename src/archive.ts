/*
 * @lottieflex/poster — the hardened ZIP reader behind the poster reader.
 *
 * LottieFlex — https://lottieflex.com/ · MIT License
 *
 * A damaged or hostile archive gives `null`, never an error or a flooded memory. Every offset is checked against the
 * file's length before it is read; an entry that says it inflates past its limit is refused before anything is
 * inflated, and the inflating itself stops at that limit whatever the entry says (a "ZIP bomb").
 * Not a public entry point of @lottieflex/poster: it is not in the package's `exports`.
 */

export function isZip(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/** The most an animation entry may inflate to (a Lottie JSON with its images inside stays far below it). */
export const MAX_ANIMATION_BYTES = 128 * 1024 * 1024;
/** The most the poster image may inflate to (the Editor's are tens of kilobytes). */
export const MAX_POSTER_BYTES = 16 * 1024 * 1024;
/** The most entries an archive may list before it is refused as hostile (a dotLottie holds a handful). */
export const MAX_ENTRIES = 4096;

export async function inflateRaw(bytes: Uint8Array, limit: number): Promise<Uint8Array | null> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        return null;
      }
      parts.push(value);
    }
  } catch {
    return null;
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
}

export interface ZipEntry {
  readonly name: string;
  readonly method: number;
  readonly compressed: number;
  readonly size: number;
  readonly local: number;
}

/** The archive's directory: every entry's name and where its data is, or `null` when it is not a readable ZIP. */
export function zipDirectory(bytes: Uint8Array): ZipEntry[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const count = view.getUint16(end + 10, true);
  if (count > MAX_ENTRIES) return null;
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return null;
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    if (at + 46 + nameLength > bytes.length) return null;
    entries.push({
      name: decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength)),
      method: view.getUint16(at + 10, true),
      compressed: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      local: view.getUint32(at + 42, true),
    });
    at += 46 + nameLength + extra + comment;
  }
  return entries;
}

/** One entry's data, at most `limit` bytes once inflated, or `null`. Stored (0) and deflated (8) entries are read. */
export async function zipData(bytes: Uint8Array, entry: ZipEntry, limit: number): Promise<Uint8Array | null> {
  if (entry.size > limit) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (entry.local + 30 > bytes.length || view.getUint32(entry.local, true) !== 0x04034b50) return null;
  const start = entry.local + 30 + view.getUint16(entry.local + 26, true) + view.getUint16(entry.local + 28, true);
  if (start + entry.compressed > bytes.length) return null;
  const data = bytes.subarray(start, start + entry.compressed);
  if (entry.method === 0) return data.byteLength > limit ? null : data;
  if (entry.method === 8) return inflateRaw(data, limit);
  return null;
}

