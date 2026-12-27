/*
 * @lottieflex/poster/auto — import once, and every lottie-web animation on the page shows its file's poster.
 * LottieFlex — https://lottieflex.com/ · MIT License
 *
 *   import '@lottieflex/poster/auto';
 *
 * What it does, for each `lottie.loadAnimation(...)` whose file carries a poster:
 *   · from the moment the file is read until the animation has drawn (its DOM built and its images loaded), the
 *     poster covers the container, so there is no empty box while images load;
 *   · it does not wait for the whole file: LottieFlex writes the poster at the start of a file, so its first kilobytes are
 *     read here as they arrive, and the poster is shown while the rest is still on its way;
 *   · for a file on a LottieFlex asset link, the image published beside it (`poster.webp`) is shown, so also when the file
 *     itself never arrives;
 *   · when the animation cannot be drawn (lottie-web reports a failure), the poster stays — the file's fallback;
 *   · `destroy()` removes it.
 * A file without a poster is untouched, and so is the animation itself: the poster is an `<img>` laid over it.
 *
 * It wraps the `loadAnimation` of the lottie-web your app imports (one copy per app, through the peer dependency),
 * once, however many times this module is imported.
 */
import lottie from 'lottie-web';
import { linkedPosterUrl, posterFromAnimation } from './index.js';
import { posterFromStream } from './stream.js';

type LottieItem = ReturnType<typeof lottie.loadAnimation> & {
  animationData?: { assets?: Array<{ p?: unknown; w?: unknown }> };
  isLoaded?: boolean;
  imagePreloader?: { loadedImages?(): boolean };
};

const WRAPPED = Symbol.for('lottieflex.poster.auto');

function hasImages(item: LottieItem): boolean {
  return (item.animationData?.assets ?? []).some((asset) => typeof asset?.p === 'string' && asset.w !== undefined);
}

/** `path`: the address the animation is loaded from, when it is loaded from one. */
export function attachPoster(item: LottieItem, container: Element | null | undefined, path?: string): void {
  if (!container || typeof document === 'undefined') return;
  let image: HTMLImageElement | undefined;
  let drawn = false;
  let failed = false;
  let gone = false;
  let stop: AbortController | undefined;

  const place = (poster: HTMLImageElement) => {
    image = poster;
    image.alt = '';
    image.setAttribute('aria-hidden', 'true');
    image.setAttribute('data-lottieflex-poster', '');
    Object.assign(image.style, {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      objectFit: 'contain',
      pointerEvents: 'none',
    });
    if (getComputedStyle(container).position === 'static') (container as HTMLElement).style.position = 'relative';
    container.appendChild(image);
  };
  const wanted = () => !image && !gone && (!drawn || failed);
  const showImage = (poster: Blob) => {
    const inside = document.createElement('img');
    inside.src = URL.createObjectURL(poster);
    place(inside);
  };
  const show = () => {
    const poster = wanted() ? posterFromAnimation(item.animationData) : null;
    if (poster) showImage(poster.image);
  };
  const hide = () => {
    if (!image) return;
    if (image.src.startsWith('blob:')) URL.revokeObjectURL(image.src);
    image.remove();
    image = undefined;
  };
  const ready = () => {
    if (failed) return;
    const imagesLoaded = !hasImages(item) || item.imagePreloader?.loadedImages?.() !== false;
    if (!item.isLoaded || !imagesLoaded) return;
    drawn = true;
    stop?.abort();
    /* Wait one frame so the animation's first frame is on screen before the poster goes. */
    requestAnimationFrame(() => {
      if (!failed) hide();
    });
  };
  const fail = (error?: { type?: string } | null) => {
    /* lottie-web still draws a frame when one property fails (`renderFrameError`); only a real failure keeps it. */
    if (error?.type === 'renderFrameError') return;
    failed = true;
    show();
  };

  item.addEventListener('data_ready', show);
  item.addEventListener('DOMLoaded', ready);
  item.addEventListener('loaded_images', ready);
  item.addEventListener('error', fail as () => void);
  item.addEventListener('data_failed', fail as () => void);
  item.addEventListener('destroy', () => {
    gone = true;
    stop?.abort();
    hide();
  });
  item.addEventListener('data_ready', () => stop?.abort());
  /* The start of the file, read beside lottie-web's own download of it and stopped as soon as the poster is found. */
  const start = async (address: string) => {
    if (typeof fetch !== 'function' || !wanted()) return;
    stop = new AbortController();
    try {
      const response = await fetch(address, { signal: stop.signal });
      const poster = response.ok ? await posterFromStream(response) : null;
      if (poster && wanted()) showImage(poster);
    } catch {
      /* Stopped, or not reachable: the poster is then read from the file lottie-web loads. */
    }
  };
  /* The image beside a published file does not wait for the file. It is placed only once it has loaded. */
  const linked = linkedPosterUrl(path);
  if (linked) {
    const beside = document.createElement('img');
    beside.onload = () => {
      if (wanted()) place(beside);
    };
    beside.onerror = () => void start(path!);
    beside.src = linked;
  } else if (path) void start(path);
  /* Data passed inline is read before `loadAnimation` returns. */
  if (item.animationData) {
    show();
    ready();
  }
}

const target = lottie as typeof lottie & { [WRAPPED]?: true };
if (!target[WRAPPED]) {
  const load = target.loadAnimation.bind(target);
  target.loadAnimation = ((params: Parameters<typeof lottie.loadAnimation>[0]) => {
    const item = load(params) as LottieItem;
    const { path, animationData } = params as { path?: string; animationData?: unknown };
    attachPoster(item, params.container ?? null, animationData ? undefined : path);
    return item;
  }) as typeof lottie.loadAnimation;
  target[WRAPPED] = true;
}
