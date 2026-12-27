// Reads the files in test/fixtures, made by the LottieFlex Editor's own export code. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { linkedPosterUrl, readLottieFlexPoster, posterFromAnimation } from '../dist/index.js';
import { earlyPoster } from '../dist/stream.js';

const fixture = (name) => readFile(new URL(`./fixtures/${name}`, import.meta.url));
const webp = await fixture('poster.webp');
const bytesOf = async (blob) => Buffer.from(await blob.arrayBuffer());

test('Lottie JSON: the poster and its facts', async () => {
  const poster = await readLottieFlexPoster(await fixture('with-poster.json'));
  assert.deepEqual(await bytesOf(poster.image), webp);
  assert.equal(poster.frame, 12);
  assert.ok(Math.abs(poster.time - 0.4) < 1e-9);
  assert.equal(poster.lossless, true);
});

test('dotLottie: stored, and deflated with the animation named by the manifest', async () => {
  for (const name of ['with-poster.lottie', 'manifest-named.lottie']) {
    const poster = await readLottieFlexPoster(await fixture(name));
    assert.deepEqual(await bytesOf(poster.image), webp, name);
  }
});

test('every source form: bytes, Blob, Response, text and parsed JSON', async () => {
  const file = await fixture('with-poster.json');
  const text = file.toString('utf8');
  for (const source of [file, new Blob([file]), new Response(file), text, JSON.parse(text)]) {
    assert.ok(await readLottieFlexPoster(source));
  }
  assert.ok(posterFromAnimation(JSON.parse(text)));
});

test('no poster, not Lottie, or damaged: null, never an error', async () => {
  assert.equal(await readLottieFlexPoster(await fixture('no-poster.json')), null);
  assert.equal(await readLottieFlexPoster(await fixture('no-poster.lottie')), null);
  assert.equal(await readLottieFlexPoster('not json'), null);
  const file = await fixture('with-poster.lottie');
  for (let length = 0; length < file.length; length += 7) await readLottieFlexPoster(file.subarray(0, length));
  for (let i = 0; i < file.length; i++) {
    const bad = Buffer.from(file);
    bad[i] ^= 0xff;
    await readLottieFlexPoster(bad);
  }
});

test('a ZIP bomb is refused', async () => {
  assert.equal(await readLottieFlexPoster(await fixture('bomb.lottie')), null);
});

test('the poster beside a file: only for the names an assets link has', () => {
  for (const name of ['animation.json', 'animation-optimized.json', 'animation.lottie', 'animation-optimized.lottie']) {
    assert.equal(linkedPosterUrl(`https://cdn.example/a/${name}?v=2`), 'https://cdn.example/a/poster.webp');
  }
  for (const other of ['https://site.example/hero.json', '{"v":"5.7.0"}', '', undefined, null, {}]) assert.equal(linkedPosterUrl(other), null);
});

test('a poster at the start is found in the first bytes, and one further on is known not to be there', async () => {
  const { metadata, ...rest } = JSON.parse(await fixture('with-poster.json'));
  const first = Buffer.from(JSON.stringify({ metadata, ...rest, nm: 'x'.repeat(5000) }));
  const look = earlyPoster();
  let read = 0, found;
  while (found === undefined && read < first.length) found = look(first.subarray(read, (read += 100)));
  assert.deepEqual(await bytesOf(found), webp);
  assert.ok(read < 1000);
  assert.equal(earlyPoster()(Buffer.from(JSON.stringify({ ...rest, metadata }))), null);
});
