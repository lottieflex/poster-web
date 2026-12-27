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

import { isZip, MAX_ANIMATION_BYTES, MAX_POSTER_BYTES, zipData, zipDirectory, type ZipEntry } from './archive.js';

export { MAX_ANIMATION_BYTES, MAX_POSTER_BYTES } from './archive.js';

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
    let meta: PosterMetadata | undefined;
    try {
      meta = json ? metadataOf(JSON.parse(new TextDecoder().decode(json))) : {};
    } catch {
      meta = {}; // the animation is damaged: its poster, from the place the Editor puts it, is all that is left to show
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

/* ── Beside a published file ────────────────────────────────────────────────────────────────────────────────── */

/**
 * The poster published beside a file on the LottieFlex asset link: `poster.webp` in the same folder as
 * `animation.json`, `animation-optimized.json`, `animation.lottie` or `animation-optimized.lottie`. `null` for any other
 * address, so a site's own files cause no extra request.
 */
export function linkedPosterUrl(file: unknown): string | null {
  const address = file instanceof URL ? file.href : file;
  if (typeof address !== 'string' || /^\s*[{[]/.test(address)) return null;
  try {
    const url = new URL(address, typeof location !== 'undefined' ? location.href : undefined);
    if (!/\/animation(?:-optimized)?\.(?:json|lottie)$/.test(url.pathname)) return null;
    return new URL('poster.webp', url).href;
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
