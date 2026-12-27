/*
 * @lottieflex/poster/dotlottie — the poster for the dotLottie player (`@lottiefiles/dotlottie-web`), which plays
 * `.lottie` and `.json` files on a <canvas>. LottieFlex — https://lottieflex.com/ · MIT License
 *
 *   import { DotLottie } from '@lottiefiles/dotlottie-web';
 *   import { withPoster } from '@lottieflex/poster/dotlottie';
 *
 *   const config = { canvas, src: '/animation.lottie', autoplay: true, loop: true };
 *   withPoster(new DotLottie(config), config);
 *
 * What it does, when the file carries a poster:
 *   · until the player has drawn its first frame, the poster fills the canvas (as its background, `contain`), so there
 *     is no empty box while the player and the file load;
 *   · when the file cannot be played (`loadError`), the poster stays — the file's fallback;
 *   · `destroy()`, or the function `withPoster` returns, takes it away and puts the canvas back as it was.
 * A file without a poster is untouched. Nothing is drawn on the canvas: the poster is the canvas's CSS background, and
 * the player's first frame covers it.
 *
 * Where the poster comes from: for a file on a LottieFlex asset link, the image published beside it (`poster.webp`).
 * Else the file: `config.data` when the player was given its bytes or JSON, or `config.src`, read here as it arrives.
 * LottieFlex writes the poster at the start of a file, so its first kilobytes are enough: the poster is shown while the
 * rest is still on its way, and this second reading stops there. Nothing else is ever fetched.
 *
 * No import of the player itself: any object with `addEventListener` / `removeEventListener` and dotLottie's
 * events (`load`, `render`, `loadError`, `destroy`) works, so it takes no dependency and no version of the player.
 */
import { linkedPosterUrl, readLottieFlexPoster } from './index.js';
import { posterFromStream } from './stream.js';

/** The part of a dotLottie player this needs. */
export interface DotLottieLike {
  addEventListener(type: string, listener: (event: unknown) => void): void;
  removeEventListener?(type: string, listener: (event: unknown) => void): void;
  readonly isLoaded?: boolean;
}

/** The player's own config (what was passed to `new DotLottie`): where the file is, and the canvas it draws on. */
export interface DotLottieSource {
  readonly canvas?: unknown;
  readonly src?: string;
  readonly data?: string | ArrayBuffer | Record<string, unknown>;
}

const imageOf = async (file: Parameters<typeof readLottieFlexPoster>[0]): Promise<Blob | null> => (await readLottieFlexPoster(file))?.image ?? null;

async function insideFile(source: DotLottieSource): Promise<Blob | null> {
  if (source.data !== undefined) return imageOf(source.data as Parameters<typeof readLottieFlexPoster>[0]);
  if (typeof source.src !== 'string' || typeof fetch !== 'function') return null;
  const response = await fetch(source.src);
  return response.ok ? posterFromStream(response, imageOf) : null;
}

/** The address of the image published beside the file, once it has loaded; `null` when there is none. */
function besideFile(source: DotLottieSource): Promise<string | null> {
  const url = source.data === undefined ? linkedPosterUrl(source.src) : null;
  if (!url) return Promise.resolve(null);
  return new Promise((done) => {
    const image = new Image();
    image.onload = () => done(url);
    image.onerror = () => done(null);
    image.src = url;
  });
}

/**
 * Shows the poster of the player's file on its canvas until the animation draws, and keeps it when the file cannot
 * play. Returns a function that removes it (the player's `destroy` does too).
 */
export function withPoster<T extends DotLottieLike>(player: T, source: DotLottieSource): () => void {
  const canvas = source.canvas;
  if (typeof HTMLCanvasElement === 'undefined' || !(canvas instanceof HTMLCanvasElement)) return () => {};
  const style = canvas.style;
  const before = {
    backgroundImage: style.backgroundImage,
    backgroundSize: style.backgroundSize,
    backgroundPosition: style.backgroundPosition,
    backgroundRepeat: style.backgroundRepeat,
  };
  let url: string | undefined;
  let drawn = false;
  let failed = false;
  let removed = false;

  const hide = () => {
    if (!url) return;
    Object.assign(style, before);
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    url = undefined;
  };
  const show = (image: Blob | string) => {
    if (removed || url || (drawn && !failed)) return;
    url = typeof image === 'string' ? image : URL.createObjectURL(image);
    Object.assign(style, {
      backgroundImage: `url("${url}")`,
      backgroundSize: 'contain',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
    });
  };
  const onRender = () => {
    if (failed || drawn) return;
    drawn = true;
    /* One more frame, so the animation's first frame is on screen before the poster goes. */
    requestAnimationFrame(() => {
      if (!failed) hide();
    });
  };
  const onLoadError = () => {
    failed = true;
    void poster.then((image) => image && show(image));
  };
  const remove = () => {
    removed = true;
    hide();
    player.removeEventListener?.('render', onRender);
    player.removeEventListener?.('loadError', onLoadError);
    player.removeEventListener?.('destroy', remove);
  };

  player.addEventListener('render', onRender);
  player.addEventListener('loadError', onLoadError);
  player.addEventListener('destroy', remove);

  const poster: Promise<Blob | string | null> = besideFile(source)
    .then<Blob | string | null>((beside) => beside ?? insideFile(source))
    .catch(() => null);
  void poster.then((image) => {
    if (image) show(image);
  });
  return remove;
}
