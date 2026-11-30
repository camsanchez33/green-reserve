// Draws one SVG to a PNG with sharp: node scripts/brand/raster.mjs in.svg out.png width height [background] [padding]
// width or height 0 means "follow the other". background '' means transparent. Used by build-brand.py.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const sharp = createRequire(join(root, 'package.json'))('sharp');
const [inp, out, w, h, bg, , palette] = process.argv.slice(2);
const W = Number(w) || null;
const H = Number(h) || null;
const svg = readFileSync(inp);
// Render at 4x the target density so the downscale is smooth, then resize with Lanczos.
let img = sharp(svg, { density: 72 * 4 });
const meta = await img.metadata();
const tw = W || Math.round((H / meta.height) * meta.width);
const th = H || Math.round((W / meta.width) * meta.height);
let buf = await img.resize(tw, th, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer();
if (bg) buf = await sharp(buf).flatten({ background: bg }).png().toBuffer();
// palette: flat artwork (launch screens) as a 64-colour palette PNG, a fifth of the size, visually identical.
if (palette) buf = await sharp(buf).removeAlpha().png({ palette: true, colours: 64, compressionLevel: 9 }).toBuffer();
writeFileSync(out, buf);
