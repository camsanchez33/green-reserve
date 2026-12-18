// #777: logo and banner framing maths (lib/image-crop). Pure. Run: npx tsx scripts/image-crop-test.ts
import { readFileSync } from 'fs';
import { clampCrop, placement, encodeCrop, decodeCrop, outputType, FRAME, MAX_ZOOM } from '../src/lib/image-crop';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

// Banner: a 4000x3000 photo in a 3:1 frame. At zoom 1 it covers the frame exactly in width.
{
  const { outW, outH } = FRAME.hero;
  const p = placement('hero', { x: 0, y: 0, zoom: 1 }, 4000, 3000, outW, outH);
  ok('banner zoom 1 fills the width', near(p.width, outW) && near(p.left, 0), p);
  ok('banner zoom 1 is centred vertically', near(p.top, (outH - p.height) / 2), p);
  const c = clampCrop('hero', { x: 1, y: 0, zoom: 1 }, 4000, 3000);
  ok('banner cannot slide sideways at zoom 1 (it would show an edge)', near(c.x, 0), c);
  const v = clampCrop('hero', { x: 0, y: 5, zoom: 1 }, 4000, 3000);
  const pv = placement('hero', v, 4000, 3000, outW, outH);
  ok('banner slides down only until its top edge meets the frame', near(pv.top, 0), pv);
  const z = clampCrop('hero', { x: -9, y: -9, zoom: 2 }, 4000, 3000);
  const pz = placement('hero', z, 4000, 3000, outW, outH);
  ok('zoomed banner stops at its right and bottom edges', near(pz.left + pz.width, outW) && near(pz.top + pz.height, outH), pz);
}

// Logo: a wide 1000x250 logo in a square frame. Zoom 1 fits it whole; it can move only inside the frame.
{
  const { outW, outH } = FRAME.logo;
  const p = placement('logo', { x: 0, y: 0, zoom: 1 }, 1000, 250, outW, outH);
  ok('logo zoom 1 fits the whole logo', near(p.width, outW) && p.height < outH, p);
  const c = clampCrop('logo', { x: 0, y: 1, zoom: 1 }, 1000, 250);
  const pc = placement('logo', c, 1000, 250, outW, outH);
  ok('a small logo moves down only until it reaches the bottom', near(pc.top + pc.height, outH), pc);
}

ok('zoom is held to 1..MAX_ZOOM', clampCrop('hero', { x: 0, y: 0, zoom: 99 }, 100, 100).zoom === MAX_ZOOM && clampCrop('hero', { x: 0, y: 0, zoom: 0.2 }, 100, 100).zoom === 1);
ok('a bad number becomes the centre', clampCrop('hero', { x: NaN, y: Infinity, zoom: NaN }, 100, 100).x === 0);
const c = { x: -0.1234, y: 0.05, zoom: 1.75 };
ok('the crop survives the file name', JSON.stringify(decodeCrop(`courses/c1/hero-original-1700-${encodeCrop(c)}.jpg`)) === JSON.stringify(c), encodeCrop(c));
ok('no crop in a name reads as none', decodeCrop('courses/c1/hero-1700.jpg') === null);
ok('a PNG logo stays PNG, a banner is JPEG', outputType('logo', 'image/png') === 'image/png' && outputType('logo', 'image/jpeg') === 'image/jpeg' && outputType('hero', 'image/png') === 'image/jpeg');

// Every place a logo or banner is set renders the framer and offers Adjust.
const up = readFileSync('src/components/dashboard/ImageUpload.tsx', 'utf8');
const look = readFileSync('src/components/dashboard/setup/LookPage.tsx', 'utf8');
ok('ImageUpload renders the framer and Adjust', up.includes('{framer}') && up.includes('onClick={adjust}'));
ok('setup Logo and photos renders the framer and Adjust', look.includes('{framer}') && look.includes('onClick={adjust}'));
const route = readFileSync('src/app/api/operator/upload/route.ts', 'utf8');
ok('originals are listed only under the session course', route.includes('originalPrefix(session.courseId'));

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
