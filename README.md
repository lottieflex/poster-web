<div align="center">

# @lottieflex/poster

**A still image inside your Lottie file — shown while the animation loads, kept if it fails.**

[![npm](https://img.shields.io/npm/v/@lottieflex/poster?color=0099ff&label=npm)](https://www.npmjs.com/package/@lottieflex/poster)
[![types](https://img.shields.io/npm/types/@lottieflex/poster?color=0099ff)](https://www.npmjs.com/package/@lottieflex/poster)
[![license](https://img.shields.io/npm/l/@lottieflex/poster?color=0099ff)](#license)

[Website](https://lottieflex.com/) · [Install](#install) · [For creators](#for-creators) · [Web](#web) · [iOS](#ios) · [Android](#android) · [API](#api) · [File format](#file-format)

</div>

---

> **LottieFlex is launching soon.** The website and the editor open at launch; this library already works today.
>
> **[Get early access →](https://lottieflex.com/)** Leave your email and we'll send you an invitation.

A Lottie animation shows nothing until its player has loaded, read the file and drawn the first frame — an empty box
on a slow connection, and for good if the file cannot play. A **LottieFlex poster** fixes that: one frame of the
animation, saved as a WebP image **at the start of the file itself**. This library shows it from the first kilobytes, while
the rest of the file is still downloading, removes it once the animation is on screen, and keeps it if the animation fails.

- **One file.** The poster travels inside the Lottie JSON or dotLottie file. Nothing extra to host, name or keep in sync.
- **Does not wait for the file.** The poster comes first in the file, so a 2 MB animation shows it as soon as a 20 kB one.
- **Plays everywhere as before.** Every Lottie player ignores the poster, so the same file still works in any app.
- **Web, iOS and Android.** For [lottie-web](#lottie-web), the [dotLottie player](#dotlottie-player),
  [lottie-ios](#ios) and [lottie-compose](#android) — or [read the image yourself](#your-own-player) for any other player.
- **Two lines of code.** Install the library, swap in its view or import it once; the poster appears on its own.
- **Small and dependency-free.** About 17 kB on npm, no runtime dependencies, TypeScript types included.
- **Safe with any file.** A file without a poster is left untouched; a damaged or hostile file gives `null`, never an error.

Made by [LottieFlex](https://lottieflex.com/), the editor that writes these files.

## Install

| Platform | Install | Works with |
|---|---|---|
| **Web** | `npm i @lottieflex/poster` | lottie-web ≥ 5.7, the dotLottie player, or any player |
| **iOS** | Swift Package Manager: `https://github.com/lottieflex/poster-ios` | lottie-ios 4.5+, iOS 14+ |
| **Android** | `implementation("com.lottieflex:poster:0.1.0")` | lottie-compose 6.5+, API 21+ |

On the web, the library works with the player you already have — it does not install one:

| Your player | Import |
|---|---|
| lottie-web (`lottie-web` ≥ 5.7) | `@lottieflex/poster/auto` |
| dotLottie player (`@lottiefiles/dotlottie-web`) | `@lottieflex/poster/dotlottie` |
| Any other player, or your own | `@lottieflex/poster` |

Source and releases: [lottieflex/poster-ios](https://github.com/lottieflex/poster-ios) on GitHub (iOS) and
[lottieflex/poster-android](https://github.com/lottieflex/poster-android) on GitHub, published to Maven Central (Android).

## For creators

For everyone who makes or ships animations — designers, motion designers and developers. The poster is set in the
[LottieFlex Editor](https://lottieflex.com/) and saved when you export:

1. **Choose the frame.** Move the playhead to the moment that best shows the animation, then click
   **Set as Poster** in the Timeline. You can also type the time in **Poster** under the Artboard properties.
   Pick a frame where the design is complete — not the empty first frame of an intro.
2. **Export.** Choose **Lottie** (JSON or dotLottie) and turn on **Poster / Fallback**. The Frame and Time fields
   under it show and change the same moment.
3. **Ship one file.** The poster is inside it, and the same file works on the web, iOS and Android. The app adds
   this library once; there is no separate image to send or keep in sync.

The poster is the artboard's size, up to 1024 px on its longer side, with transparency kept. It is lossless WebP
unless a much smaller lossy image looks the same (photographs and soft gradients), and usually weighs a few
kilobytes to a few tens of kilobytes.

> Some tools that rewrite dotLottie archives drop files they do not know, including the poster. The animation is
> not affected; the file then simply has no poster. Re-export from LottieFlex to put it back.

## Web

### lottie-web

```js
import lottie from 'lottie-web';
import '@lottieflex/poster/auto';

lottie.loadAnimation({
  container: document.querySelector('#hero'),
  path: '/animations/hero.json',
  renderer: 'svg',
  autoplay: true,
  loop: true,
});
```

Import it **once**, anywhere in your app. From then on every `lottie.loadAnimation(...)` whose file has a poster:

- shows the poster over the container from the first kilobytes of the file, so there is no empty box while the rest of the
  file and its images load;
- removes it one frame after the animation has drawn (its DOM built and its images loaded);
- keeps it if lottie-web reports the animation failed;
- removes it on `destroy()`.

A file on a **LottieFlex assets link** shows its poster even sooner: see [Files on an assets link](#files-on-an-assets-link).

The poster is an `<img>` laid over the container (`object-fit: contain`, `aria-hidden`, no pointer events). The
animation itself is not touched. Works with `path` and with inline `animationData`.

### dotLottie player

```js
import { DotLottie } from '@lottiefiles/dotlottie-web';
import { withPoster } from '@lottieflex/poster/dotlottie';

const config = {
  canvas: document.querySelector('#hero'),
  src: '/animations/hero.lottie', // .lottie or .json
  autoplay: true,
  loop: true,
};

withPoster(new DotLottie(config), config);
```

Pass the player and the **same config** you gave it. The poster fills the canvas (as its CSS background,
`contain`, centred) until the player draws its first frame, stays if the file cannot be played (`loadError`), and is
removed on `destroy()` — or earlier, by calling the function `withPoster` returns. Nothing is drawn on the canvas,
and its previous inline background is put back.

The poster is read from `config.data` when you passed the bytes or JSON, otherwise from the start of `config.src`; that
second reading stops as soon as the poster has arrived.

### Show it with the page's own pictures

A script can only ask for the file once it runs. One line in the page's `<head>` lets the browser ask for it at once, with the
pictures of the page:

```html
<link rel="preload" as="fetch" crossorigin href="/animations/hero.lottie">
```

Use it for an animation at the top of a page, with the dotLottie player or your own. With lottie-web it does not help: the
player's own script is what the poster waits for.

> **The poster comes first in files exported since 27 December 2026.** In a file exported before, it is at the end, and is shown
> once the whole file has arrived. Export the file again to put it first.

### Files on an assets link

LottieFlex also publishes the poster **beside** every file on an assets link, as `poster.webp`. For those files both `@lottieflex/poster/auto` and `withPoster` ask for that image at
once, so the poster is there even if the file itself never arrives. There is nothing to set up.

You get the same from your own server: name the file `animation.json` or `animation.lottie`, and put the poster next to it as
`poster.webp`. With any other file name nothing extra is requested, and without a `poster.webp` the poster inside the file is used.

### Your own player

Read the poster and show it however you like:

```js
import { readLottieFlexPoster } from '@lottieflex/poster';

const poster = await readLottieFlexPoster(await fetch('/animations/hero.lottie'));

if (poster) {
  placeholder.src = URL.createObjectURL(poster.image);
  placeholder.width = poster.width;
  placeholder.height = poster.height;
}
```

It also runs on a server (Node.js 22 and later) — for example to write the poster out as a static image for social previews
or an `<img>` in emails:

```js
import { readFile, writeFile } from 'node:fs/promises';
import { readLottieFlexPoster } from '@lottieflex/poster';

const poster = await readLottieFlexPoster(await readFile('hero.lottie'));
if (poster) await writeFile('hero-poster.webp', Buffer.from(await poster.image.arrayBuffer()));
```

## iOS

`LottieFlexPoster` — a Swift package built on [lottie-ios](https://github.com/airbnb/lottie-ios). iOS 14+ and
macOS 11+, for Lottie JSON and dotLottie files.

**Install.** In Xcode choose **File › Add Package Dependencies…**, enter `https://github.com/lottieflex/poster-ios`
and add the **LottieFlexPoster** product to your app. Or, in `Package.swift`:

```swift
.package(url: "https://github.com/lottieflex/poster-ios", from: "0.1.0")
```

lottie-ios comes with it (through `lottie-spm`, 4.5 or later).

**Show an animation with its poster.** Use `LottieFlexView` where you would use lottie-ios's `LottieView`:

```swift
import SwiftUI
import LottieFlexPoster

struct HeroView: View {
  var body: some View {
    LottieFlexView("hero")   // hero.lottie or hero.json in the app bundle
      .looping()
      .resizable()
      .frame(width: 240, height: 240)
  }
}
```

`LottieFlexView` is `LottieView` with the poster as its placeholder: the poster shows while the animation loads and
stays if it cannot load. Every `LottieView` modifier (`.looping()`, `.resizable()`, `.playing()`, …) works on it. A
file without a poster shows nothing extra.

**Read the poster yourself:**

```swift
import LottieFlexPoster

if let poster = LottieFlexPoster.named("hero") {   // or LottieFlexPoster.read(from: data)
  imageView.image = poster.image                      // UIImage
}
```

`LottieFlexPoster` holds `data` (the WebP file), `mimeType`, `frame`, `time`, `width`, `height` and `lossless`.
`LottieFlexPosterImage(poster)` is the same image as a SwiftUI view, fitted to its frame.

## Android

`com.lottieflex:poster` — a Kotlin library built on
[lottie-compose](https://github.com/airbnb/lottie-android). Android 5.0 (API 21) and later, Jetpack Compose, for
Lottie JSON and dotLottie files.

**Install.** From Maven Central, in your module's `build.gradle.kts`:

```kotlin
dependencies {
    implementation("com.lottieflex:poster:0.1.0")
}
```

**Show an animation with its poster.** Use `LottieFlexAnimation` where you would use lottie-compose's
`LottieAnimation`:

```kotlin
import com.airbnb.lottie.compose.LottieConstants
import com.lottieflex.poster.LottieFlexAnimation

@Composable
fun Hero() {
    LottieFlexAnimation(
        "hero.json",                                   // or "hero.lottie", in src/main/assets
        modifier = Modifier.size(240.dp),
        iterations = LottieConstants.IterateForever,
    )
}
```

The poster shows while the animation loads and stays if it cannot load. Parameters: `assetName`, `modifier`,
`iterations` (default `1`), `isPlaying` (default `true`) and `contentScale` (default `ContentScale.Fit`).
`LottieConstants` belongs to lottie-compose — add `com.airbnb.android:lottie-compose` to your app to use it directly.

**Read the poster yourself:**

```kotlin
import com.lottieflex.poster.LottieFlexPoster

val poster = LottieFlexPoster.fromAsset(context, "hero.json")   // or LottieFlexPoster.read(bytes)
imageView.setImageBitmap(poster?.bitmap())
```

`LottieFlexPoster` holds `data` (the WebP file), `mimeType`, `frame`, `time`, `width`, `height` and `lossless`;
`bitmap()` decodes it.

## API

The JavaScript API. For iOS and Android, see [iOS](#ios) and [Android](#android).

### `readLottieFlexPoster(source)`

```ts
function readLottieFlexPoster(source: PosterSource): Promise<LottieFlexPoster | null>;

type PosterSource = ArrayBuffer | ArrayBufferView | Blob | Response | string | object;
```

Reads the poster from a Lottie JSON or dotLottie file. `source` is the file's bytes, a `Blob` or `Response`, its
JSON text, or the parsed animation. Returns the poster, or `null` when the file has none, is not a Lottie file, or
is damaged. It never throws.

### `posterFromAnimation(animation)`

```ts
function posterFromAnimation(animation: unknown): LottieFlexPoster | null;
```

The same, synchronous, for an animation that is already parsed (what a player holds). Only Lottie JSON keeps its
poster inline; for a dotLottie archive use `readLottieFlexPoster`.

### `linkedPosterUrl(file)`

```ts
function linkedPosterUrl(file: unknown): string | null;
```

The address of the poster beside a file on an [assets link](#files-on-an-assets-link), or `null` for any other address. It
asks for nothing itself: use it to show that image in your own player.

### `LottieFlexPoster`

| Field | Type | Meaning |
|---|---|---|
| `image` | `Blob` | The poster, a WebP image — ready for `URL.createObjectURL` or `createImageBitmap` |
| `width`, `height` | `number` | Its size in pixels |
| `frame` | `number` | The frame it shows, at the file's frame rate |
| `time` | `number` | The same moment in seconds from the start |
| `lossless` | `boolean` | Whether the WebP is lossless |

### `withPoster(player, config)` — `@lottieflex/poster/dotlottie`

```ts
function withPoster<T extends DotLottieLike>(player: T, config: DotLottieSource): () => void;
```

Shows the poster on the player's canvas as described [above](#dotlottie-player) and returns a function that removes
it. It does not import the player: any object with `addEventListener` and the dotLottie events `render`, `loadError`
and `destroy` works, so it fits every version of the player.

### `@lottieflex/poster/auto`

A side-effect import for lottie-web (see [above](#lottie-web)). It wraps the `loadAnimation` of the lottie-web your
app imports, once, however many times it is imported. It also exports `attachPoster(animation, container, path)` for an
animation created by another copy of lottie-web (for example `lottie-web/build/player/lottie_light`); `path` is the address
the animation is loaded from, if it is loaded from one.

### Constants

| Name | Value | Meaning |
|---|---|---|
| `POSTER_VERSION` | `1` | The poster metadata version this library reads |
| `POSTER_ARCHIVE_PATH` | `'lottieflex/poster.webp'` | Where a dotLottie archive keeps the image |
| `MAX_POSTER_BYTES` | 16 MB | The largest poster image accepted |
| `MAX_ANIMATION_BYTES` | 128 MB | The largest animation entry read from an archive |

## File format

The poster is ordinary metadata, open for any tool to read or write.

| File | Where the image is |
|---|---|
| Lottie JSON | `metadata.lottieflex.poster.data` — a `data:image/webp;base64,…` URL |
| dotLottie | The archive entry `lottieflex/poster.webp`, named by `metadata.lottieflex.poster.path` in the animation's JSON |

```json
"metadata": {
  "lottieflex": {
    "poster": {
      "version": 1,
      "frame": 36,
      "time": 1.2,
      "mimeType": "image/webp",
      "width": 512,
      "height": 512,
      "lossless": true,
      "data": "data:image/webp;base64,…"
    }
  }
}
```

`metadata` is written before `layers` and `assets`, and in a dotLottie archive `lottieflex/poster.webp` is before the images and
the animation, stored as it is: a reader finds the poster in the first bytes. The order means nothing to a player.

In a dotLottie file `data` is replaced by `"path": "lottieflex/poster.webp"`. The image is kept outside `images/` on
purpose: dotLottie readers treat every file there as an image of the animation, while `lottieflex/` is outside every
folder the format defines, so players and readers skip it.

## Compatibility

| | |
|---|---|
| Browsers | Current Chrome, Edge, Firefox and Safari (compressed dotLottie entries use the built-in `DecompressionStream`) |
| Node.js | 22 and later, for reading posters |
| lottie-web | 5.7 and later (optional peer dependency) |
| dotLottie player | `@lottiefiles/dotlottie-web` (`DotLottie`) |
| Module format | ES modules with TypeScript declarations |
| iOS | iOS 14+ and macOS 11+, Swift Package Manager, lottie-ios 4.5+ |
| Android | API 21+, Jetpack Compose, lottie-compose 6.5+ |

## Security and limits

For the web library:

- **Only your own addresses.** It asks only where your player already loads the file: for the start of that file, stopped once
  the poster is found or known not to be there, and for the `poster.webp` beside a file on an [assets link](#files-on-an-assets-link).
- **No dependencies.** The dotLottie archive is read by the library itself, with every offset checked against the
  file's length.
- **Bounded memory.** An archive whose poster would inflate past 16 MB, or whose animation would pass 128 MB, is
  refused before it is inflated, and inflating stops at the limit whatever the archive claims (a "ZIP bomb").
- **Images only.** A poster whose type is not `image/*` is treated as WebP; it is never run or inserted as HTML.
- **Never throws on bad input.** A truncated, altered or non-Lottie file returns `null`.

## Development

```bash
npm install
npm test     # builds, then reads the files in test/fixtures
```

The library has no runtime dependencies; TypeScript is the only build tool.

## License

MIT © [LottieFlex](https://lottieflex.com/)

The LottieFlex and NeoLottie names and logos belong to LottieFlex. The MIT License covers the code only, not the names or logos.
