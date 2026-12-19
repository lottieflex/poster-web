/*
 * @lottieflex/poster/auto — import once, and every lottie-web animation on the page shows its file's poster.
 * LottieFlex — https://lottieflex.com/ · MIT License
 *
 *   import '@lottieflex/poster/auto';
 *
 * What it does, for each `lottie.loadAnimation(...)` whose file carries a poster:
 *   · from the moment the file is read until the animation has drawn (its DOM built and its images loaded), the
 *     poster covers the container, so there is no empty box while images load;
 *   · when the animation cannot be drawn (lottie-web reports a failure), the poster stays — the file's fallback;
 *   · `destroy()` removes it.
 * A file without a poster is untouched, and so is the animation itself: the poster is an `<img>` laid over it.
 *
 * It wraps the `loadAnimation` of the lottie-web your app imports (one copy per app, through the peer dependency),
 * once, however many times this module is imported.
 */
import lottie from 'lottie-web';
import { posterFromAnimation } from './index.js';

type LottieItem = ReturnType<typeof lottie.loadAnimation> & {
  animationData?: { assets?: Array<{ p?: unknown; w?: unknown }> };
  isLoaded?: boolean;
  imagePreloader?: { loadedImages?(): boolean };
};

const WRAPPED = Symbol.for('lottieflex.poster.auto');

function hasImages(item: LottieItem): boolean {
  return (item.animationData?.assets ?? []).some((asset) => typeof asset?.p === 'string' && asset.w !== undefined);
}

export function attachPoster(item: LottieItem, container: Element | null | undefined): void {
  if (!container || typeof document === 'undefined') return;
  let image: HTMLImageElement | undefined;
  let drawn = false;
  let failed = false;

  const show = () => {
    if (image || (drawn && !failed)) return;
    const poster = posterFromAnimation(item.animationData);
    if (!poster) return;
    image = document.createElement('img');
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
    image.src = URL.createObjectURL(poster.image);
    container.appendChild(image);
  };
  const hide = () => {
    if (!image) return;
    URL.revokeObjectURL(image.src);
    image.remove();
    image = undefined;
  };
  const ready = () => {
    if (failed) return;
    const imagesLoaded = !hasImages(item) || item.imagePreloader?.loadedImages?.() !== false;
    if (!item.isLoaded || !imagesLoaded) return;
    drawn = true;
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
  item.addEventListener('destroy', hide);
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
    attachPoster(item, params.container ?? null);
    return item;
  }) as typeof lottie.loadAnimation;
  target[WRAPPED] = true;
}
