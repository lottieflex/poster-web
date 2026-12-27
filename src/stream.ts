/*
 * @lottieflex/poster — the poster of a file that is still arriving.
 *
 * LottieFlex — https://lottieflex.com/ · MIT License
 *
 * The LottieFlex Editor writes the poster at the START of a file: in Lottie JSON `metadata` comes before the layers and the
 * images, and in a dotLottie archive `lottieflex/poster.webp` comes before the animation. So the first kilobytes are
 * enough to show it, however large the rest is. A file that keeps its poster further on is known by its first bytes too:
 * the animation comes first, and the poster is then read from the whole file.
 */
import { posterFromAnimation, POSTER_ARCHIVE_PATH } from './index.js';

/** Given a file's bytes in order. The image once it is whole; `null` when it is not at the start; `undefined`: not known yet. */
export type EarlyPoster = (chunk: Uint8Array) => Blob | null | undefined;

/** The most of a file that is looked at: the largest poster accepted, as base64, and a little around it. */
const MAX_LOOK = 23 * 1024 * 1024;
const QUOTE = 0x22, BACKSLASH = 0x5c, COMMA = 0x2c, OPEN = 0x7b, CLOSE = 0x7d, OPEN_LIST = 0x5b, CLOSE_LIST = 0x5d;
const text = new TextDecoder();

const isWebp = (b: Uint8Array): boolean => b.length > 12 && text.decode(b.subarray(0, 4)) === 'RIFF' && text.decode(b.subarray(8, 12)) === 'WEBP';

/** The archive's entries one after the other, from the first (APPNOTE 4.3.7). */
function fromArchive(bytes: Uint8Array, from: { at: number }): Blob | null | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (;;) {
    const at = from.at;
    if (at + 30 > bytes.length) return undefined;
    if (view.getUint32(at, true) !== 0x04034b50) return null;
    const flags = view.getUint16(at + 6, true), method = view.getUint16(at + 8, true), size = view.getUint32(at + 18, true);
    const nameEnd = at + 30 + view.getUint16(at + 26, true), start = nameEnd + view.getUint16(at + 28, true);
    if (nameEnd > bytes.length) return undefined;
    const name = text.decode(bytes.subarray(at + 30, nameEnd));
    /* An entry whose size is said only after it (bit 3), or the animation itself: the poster is not at the start. */
    if (flags & 0x8 || /^(?:a|animations)\//.test(name) || start + size > MAX_LOOK) return null;
    if (start + size > bytes.length) return undefined;
    if (name === POSTER_ARCHIVE_PATH) {
      const image = bytes.slice(start, start + size);
      return method === 0 && isWebp(image) ? new Blob([image as BlobPart], { type: 'image/webp' }) : null;
    }
    from.at = start + size;
  }
}

/** Walks the JSON's own keys until `metadata` is whole. Each byte is looked at once. */
function jsonWalk(): (bytes: Uint8Array) => Blob | null | undefined {
  let at = 0, depth = 0, inText = false, escaped = false, textFrom = 0, wantsKey = false, key = '', valueFrom = 0;
  return (bytes) => {
    for (; at < bytes.length; at++) {
      const c = bytes[at]!;
      if (inText) {
        if (escaped) escaped = false;
        else if (c === BACKSLASH) escaped = true;
        else if (c === QUOTE) {
          inText = false;
          if (depth === 1 && wantsKey) {
            key = text.decode(bytes.subarray(textFrom, at));
            wantsKey = false;
            if (key === 'layers' || key === 'assets') return null; // the animation: what comes after it comes late
          }
        }
      } else if (c === QUOTE) {
        inText = true;
        textFrom = at + 1;
      } else if (c === OPEN || c === OPEN_LIST) {
        if (depth === 0 && c !== OPEN) return null;
        if (depth === 1) valueFrom = at;
        if (++depth === 1) wantsKey = true;
      } else if (c === CLOSE || c === CLOSE_LIST) {
        depth--;
        if (depth === 1 && key === 'metadata') {
          try {
            return posterFromAnimation({ metadata: JSON.parse(text.decode(bytes.subarray(valueFrom, at + 1))) })?.image ?? null;
          } catch {
            return null;
          }
        }
        if (depth <= 0) return null;
      } else if (c === COMMA && depth === 1) wantsKey = true;
      else if (depth === 0 && c > 0x20 && c !== 0xef && c !== 0xbb && c !== 0xbf) return null; // not JSON (a byte order mark is let through)
    }
    return undefined;
  };
}

/** Finds the poster at the start of a file, from its bytes as they arrive. Once it has answered, it answers the same. */
export function earlyPoster(): EarlyPoster {
  let bytes = new Uint8Array(32 * 1024), length = 0, answer: Blob | null | undefined;
  let look: ((bytes: Uint8Array) => Blob | null | undefined) | undefined;
  return (chunk) => {
    if (answer !== undefined) return answer;
    if (length + chunk.length > MAX_LOOK) return (answer = null);
    if (length + chunk.length > bytes.length) {
      const larger = new Uint8Array(Math.max(bytes.length * 2, length + chunk.length));
      larger.set(bytes.subarray(0, length));
      bytes = larger;
    }
    bytes.set(chunk, length);
    length += chunk.length;
    if (length < 4) return undefined;
    if (!look) {
      const from = { at: 0 };
      look = bytes[0] === 0x50 && bytes[1] === 0x4b ? (b) => fromArchive(b, from) : jsonWalk();
    }
    answer = look(bytes.subarray(0, length));
    if (answer !== undefined) bytes = new Uint8Array(0);
    return answer;
  };
}

/**
 * The poster's image from a file that is being downloaded, as soon as it has arrived; the rest of the download is then
 * stopped. `whole`: when the poster is not at the start, read the rest and give it to `fromWhole`; without it, stop and give `null`.
 */
export async function posterFromStream(response: Response, fromWhole?: (bytes: Uint8Array) => Promise<Blob | null>): Promise<Blob | null> {
  const reader = response.body?.getReader();
  if (!reader) return fromWhole ? fromWhole(new Uint8Array(await response.arrayBuffer())) : null;
  const early = earlyPoster(), parts: Uint8Array[] = [];
  let found: Blob | null | undefined;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (fromWhole) parts.push(value);
    if (found === undefined) found = early(value);
    if (found || (found === null && !fromWhole)) {
      reader.cancel().catch(() => {});
      return found;
    }
  }
  return fromWhole ? fromWhole(new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer())) : null;
}
