// Feature films (Cam 2026-11-29): the films draw the real screenshots inside a moving laptop or phone, so they ship
// pre-sized WebP, not the capture PNGs. For every picture a film uses, public/home/shots/features/film/<shot>.webp is the
// full-size picture and <shot>-m.webp the smaller one a phone (<= 760px) loads. Run after capturing:
//   node scripts/screenshots/film-images.mjs
import sharp from 'sharp';
import { readdirSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const SRC = 'public/home/shots/features';
const OUT = path.join(SRC, 'film');
mkdirSync(OUT, { recursive: true });
// Not used by a film: the tee sheet film is a live page, and these captures are in no scene.
const SKIP = /^(try-|tee-sheet-(?!2\.png$)|analytics-golfers|events-new-3|memberships-new-2|memberships-new-3|payments-2-card|payments-2-agree|.*-crop\.png$)/;
for (const f of readdirSync(SRC).filter(n => n.endsWith('.png') && !SKIP.test(n))) {
  const name = f.replace(/\.png$/, '');
  const img = sharp(path.join(SRC, f));
  const { width, height } = await img.metadata();
  const phone = height > width;
  await img.clone().webp({ quality: 78, effort: 5 }).toFile(path.join(OUT, `${name}.webp`));
  await img.clone().resize({ width: phone ? 780 : 1440 }).webp({ quality: 74, effort: 5 }).toFile(path.join(OUT, `${name}-m.webp`));
}
console.log('film images written to', OUT);

// Crops for the plain version (FilmStatic): the booking page's policy text ("$10 fee", "$25 no-show fee", "$3.00 booking fee")
// and the check-in page's service-fee line are never shown, so those pages appear as crops of the screenshot (feature-pages.ts
// SHOTS[...].from has the same rectangles; scripts/feature-films-test.ts checks they match). Each is written as a PNG (what the
// plain page draws, through next/image) and as a WebP beside the film's pictures.
const CROPS = {
  'pro-shop-4-total': ['pro-shop-4', [0, 1760, 1170, 2532]], // the old phone total crop; no film uses it since BOOKING-FILM-2
  'payments-1-crop': ['payments-1', [0, 1250, 1170, 2330]],
  'payments-2-card': ['payments-2', [0, 660, 1170, 1245]],
  'payments-2-agree': ['payments-2', [0, 1700, 1170, 2030]],
  'pro-shop-4-crop': ['pro-shop-4', [0, 920, 1170, 1480]],
  'booking-3-crop': ['booking-3', [0, 562, 2160, 1132]], // the booking-page film's total and Book step, below its Fees row (the plain version's picture)
};
for (const [name, [from, [l, t, r, b]]] of Object.entries(CROPS)) {
  const crop = () => sharp(path.join(SRC, `${from}.png`)).extract({ left: l, top: t, width: r - l, height: b - t });
  await crop().png({ compressionLevel: 9 }).toFile(path.join(SRC, `${name}.png`));
  await crop().webp({ quality: 80, effort: 5 }).toFile(path.join(OUT, `${name}.webp`));
}
console.log('cropped pictures written for', Object.keys(CROPS).join(', '));
