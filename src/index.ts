/*
 * @lottieflex/poster — reads the poster a LottieFlex file carries: one still image of the animation (WebP), kept in the
 * file itself so it travels with it.
 *
 * LottieFlex — https://lottieflex.com/ · MIT License
 *
 * Where it is (written by the LottieFlex Editor when Poster / Fallback is on in Export):
 *   · Lottie JSON — `metadata.lottieflex.poster.data`, a `data:image/webp;base64,…` URL;
 *   · dotLottie   — the archive entry `lottieflex/poster.webp`, named by `metadata.lottieflex.poster.path`.
 * Every Lottie player ignores both, so a file with a poster plays everywhere as before.
 *
 * A file without a poster, or whose poster was dropped by a tool that re-wrote it, gives `null`.
 * No dependencies: the dotLottie archive is read here (stored entries directly, compressed ones with the browser's
 * `DecompressionStream`).
 */

/** The poster's metadata version this reader understands. */
export const POSTER_VERSION = 1;
/** Where a dotLottie archive keeps the poster. */
export const POSTER_ARCHIVE_PATH = 'lottieflex/poster.webp';

export interface LottieFlexPoster {
  /** The image, ready for `URL.createObjectURL` or `createImageBitmap`. */
  readonly image: Blob;
  /** The poster's frame, in the file's frame rate. */
  readonly frame: number;
  /** The same moment, in seconds from the start. */
  readonly time: number;
  readonly width: number;
  readonly height: number;
  /** Whether the image is lossless WebP. */
  readonly lossless: boolean;
}

/** What `readLottieFlexPoster` accepts: the file's bytes, a Blob or Response, its JSON text, or the parsed animation. */
export type PosterSource = ArrayBuffer | ArrayBufferView | Blob | Response | string | object;

interface PosterMetadata {
  version?: unknown;
  frame?: unknown;
  time?: unknown;
  mimeType?: unknown;
  width?: unknown;
  height?: unknown;
  lossless?: unknown;
  data?: unknown;
  path?: unknown;
}

/** The poster entry an animation's JSON declares, when it is one this reader understands. */
function metadataOf(animation: unknown): PosterMetadata | undefined {
  const poster = (animation as { metadata?: { lottieflex?: { poster?: unknown } } } | null)?.metadata?.lottieflex?.poster;
  if (!poster || typeof poster !== 'object') return undefined;
  const p = poster as PosterMetadata;
  return p.version === POSTER_VERSION ? p : undefined;
}

function withImage(meta: PosterMetadata, image: Blob): LottieFlexPoster {
  return {
    image,
    frame: Number(meta.frame) || 0,
    time: Number(meta.time) || 0,
    width: Number(meta.width) || 0,
    height: Number(meta.height) || 0,
    lossless: meta.lossless === true,
  };
}

function base64Bytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const comma = dataUrl.indexOf(',');
  if (!dataUrl.startsWith('data:') || comma < 0) return null;
  const header = dataUrl.slice(5, comma);
  const declared = header.split(';')[0] ?? '';
  /* Only an image type is kept: the Blob is shown in an <img>, and nothing else is the poster. */
  const type = /^image\/[a-z0-9.+-]+$/i.test(declared) ? declared : 'image/webp';
  if (!header.endsWith(';base64')) return null;
  if (dataUrl.length - comma > (MAX_POSTER_BYTES * 4) / 3 + 4) return null;
  try {
    return new Blob([base64Bytes(dataUrl.slice(comma + 1)) as BlobPart], { type });
  } catch {
    return null; // not base64
  }
}

/**
 * The poster in an already-parsed Lottie JSON animation (what a player holds), or `null`. Synchronous: only a Lottie
 * JSON file carries its image inline; a dotLottie archive's poster is read from the archive (`readLottieFlexPoster`).
 */
export function posterFromAnimation(animation: unknown): LottieFlexPoster | null {
  const meta = metadataOf(animation);
  if (!meta || typeof meta.data !== 'string') return null;
  const image = dataUrlToBlob(meta.data);
  return image ? withImage(meta, image) : null;
}

/* ── dotLottie (a ZIP archive) ──────────────────────────────────────────────────────────────────────────────── */

function isZip(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/*
 * A damaged or hostile archive gives `null`, never an error or a flooded memory. Every offset is
 * checked against the file's length before it is read; an entry that says it inflates past its limit is refused before
 * anything is inflated, and the inflating itself stops at that limit whatever the entry says (a "ZIP bomb").
 */
/** The most an animation entry may inflate to (a Lottie JSON with its images inside stays far below it). */
export const MAX_ANIMATION_BYTES = 128 * 1024 * 1024;
/** The most the poster image may inflate to (the Editor's are tens of kilobytes). */
export const MAX_POSTER_BYTES = 16 * 1024 * 1024;
/** The most entries an archive may list before it is refused as hostile (a dotLottie holds a handful). */
const MAX_ENTRIES = 4096;

async function inflateRaw(bytes: Uint8Array, limit: number): Promise<Uint8Array | null> {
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

interface ZipEntry {
  readonly name: string;
  readonly method: number;
  readonly compressed: number;
  readonly size: number;
  readonly local: number;
}

/** The archive's directory: every entry's name and where its data is, or `null` when it is not a readable ZIP. */
function zipDirectory(bytes: Uint8Array): ZipEntry[] | null {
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
async function zipData(bytes: Uint8Array, entry: ZipEntry, limit: number): Promise<Uint8Array | null> {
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

/**
 * The archive's animation: the one its manifest names first (`animations/<id>.json`), else `animations/main.json`
 * (what the Editor writes), else the first animation in it — so a file another tool re-packed still reads.
 */
async function animationEntry(bytes: Uint8Array, entries: readonly ZipEntry[]): Promise<ZipEntry | undefined> {
  const byName = new Map(entries.map((e) => [e.name, e]));
  const manifest = byName.get('manifest.json');
  if (manifest) {
    try {
      const data = await zipData(bytes, manifest, 1024 * 1024);
      const first = data ? (JSON.parse(new TextDecoder().decode(data)) as { animations?: { id?: unknown }[] }).animations?.[0]?.id : undefined;
      const named = typeof first === 'string' ? byName.get(`animations/${first}.json`) : undefined;
      if (named) return named;
    } catch {
      /* A manifest that does not parse names nothing: fall through. */
    }
  }
  return byName.get('animations/main.json') ?? entries.find((e) => /^animations\/[^/]+\.json$/.test(e.name));
}

async function posterFromArchive(bytes: Uint8Array): Promise<LottieFlexPoster | null> {
  try {
    const entries = zipDirectory(bytes);
    if (!entries) return null;
    const main = await animationEntry(bytes, entries);
    const json = main ? await zipData(bytes, main, MAX_ANIMATION_BYTES) : null;
    if (!json) return null;
    let meta: PosterMetadata | undefined;
    try {
      meta = metadataOf(JSON.parse(new TextDecoder().decode(json)));
    } catch {
      meta = undefined;
    }
    if (!meta) return null;
    const path = typeof meta.path === 'string' ? meta.path : POSTER_ARCHIVE_PATH;
    const entry = entries.find((e) => e.name === path);
    const image = entry ? await zipData(bytes, entry, MAX_POSTER_BYTES) : null;
    if (!image || image.length === 0) return null;
    const type = typeof meta.mimeType === 'string' && /^image\/[a-z0-9.+-]+$/i.test(meta.mimeType) ? meta.mimeType : 'image/webp';
    return withImage(meta, new Blob([image as BlobPart], { type }));
  } catch {
    return null;
  }
}

/* ── Any source ─────────────────────────────────────────────────────────────────────────────────────────────── */

async function bytesOf(source: PosterSource): Promise<Uint8Array | null> {
  if (source instanceof Uint8Array) return source;
  if (source instanceof ArrayBuffer) return new Uint8Array(source);
  if (ArrayBuffer.isView(source)) return new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
  if (typeof Blob !== 'undefined' && source instanceof Blob) return new Uint8Array(await source.arrayBuffer());
  if (typeof Response !== 'undefined' && source instanceof Response) return new Uint8Array(await source.arrayBuffer());
  return null;
}

/**
 * The poster a LottieFlex file carries, or `null` when it has none.
 *
 *   const poster = await readLottieFlexPoster(await fetch('/animation.json'));
 *   if (poster) img.src = URL.createObjectURL(poster.image);
 */
export async function readLottieFlexPoster(source: PosterSource): Promise<LottieFlexPoster | null> {
  if (typeof source === 'string') {
    try {
      return posterFromAnimation(JSON.parse(source));
    } catch {
      return null;
    }
  }
  const bytes = await bytesOf(source);
  if (!bytes) return posterFromAnimation(source);
  if (isZip(bytes)) return posterFromArchive(bytes);
  try {
    return posterFromAnimation(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}
