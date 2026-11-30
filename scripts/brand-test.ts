// Brand assets (BRAND-2, Cam 2026-11-30): the one-colour "GreenReserve" wordmark (capital G and R, Cam 2026-11-30) in Young Serif and the Solid golfer.
// Source guards on files. Pure. Run: npx tsx scripts/brand-test.ts
import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
let failed = 0;
const check = (label: string, ok: boolean, extra?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) { failed++; if (extra !== undefined) console.log('   ', extra); } };

const FOREST = '#173B2A', CREAM = '#F3EEDF';
const walk = (dir: string, out: string[] = []): string[] => {
  for (const n of readdirSync(dir)) {
    if (n === 'node_modules' || n === '.next') continue;
    const p = join(dir, n);
    statSync(p).isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
};

// 1. Every /brand/... and /pwa/... path the source, the manifests and the email layout name exists under public/.
const srcFiles = walk('src').filter(f => /\.(ts|tsx|css)$/.test(f)).concat(['public/dashboard.webmanifest', 'public/admin.webmanifest']);
const missing: string[] = [];
const refs = new Set<string>();
for (const f of srcFiles) {
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/["'`(]\/((?:brand|pwa)\/[A-Za-z0-9._-]+\.(?:svg|png|ico|jpg))/g)) {
    refs.add(m[1]);
    if (!existsSync(join('public', m[1]))) missing.push(`${f} -> ${m[1]}`);
  }
}
check('every /brand and /pwa asset a source file names exists', missing.length === 0 && refs.size > 8, missing);
check('the lockup, the stacked lockup and the wordmark are all used somewhere', ['brand/lockup.svg', 'brand/lockup-cream.svg', 'brand/wordmark.svg', 'brand/golfer.svg', 'brand/golfer-bold.svg', 'brand/mark.svg'].every(r => refs.has(r)), [...refs]);

// 2. Nothing names a file that BRAND-2 deleted.
// Old brand files, deleted (Cam 2026-11-30: no real courses or golfers yet, so no sent mail needs them).
const DELETED = ['email-logo-3x.png', 'logo.svg', 'logo-cream.svg', 'golfer.png', 'golfer-coin.png', 'email-golfer-3x.png', 'email-mark-2x.png', 'logo-lockup.png', 'logo-lockup-cream.png', 'logo-lockup-900.png', 'logo-lockup-cream-900.png'];
const stale: string[] = [];
for (const f of srcFiles.concat(walk('scripts').filter(f => /\.(ts|tsx|mjs|js)$/.test(f) && !f.endsWith('brand-test.ts')))) {
  const text = readFileSync(f, 'utf8');
  for (const d of DELETED) if (new RegExp(`/brand/${d.replace('.', '\\.')}`).test(text)) stale.push(`${f}: ${d}`);
}
check('no source or script names a deleted brand file', stale.length === 0, stale);
check('the deleted files are gone', DELETED.every(d => !existsSync(join('public/brand', d))));

// 3. The brand SVGs hold only forest and cream, and the one-colour marks hold exactly one.
const brandSvgs = readdirSync('public/brand').filter(n => n.endsWith('.svg') && !n.startsWith('birdie') && !DELETED.includes(n)).map(n => join('public/brand', n)).concat(['src/app/icon.svg']);
const hexOf = (s: string) => [...new Set([...s.matchAll(/#[0-9A-Fa-f]{6}\b/g)].map(m => m[0].toUpperCase()))];
const offPalette: string[] = [];
for (const f of brandSvgs) for (const h of hexOf(readFileSync(f, 'utf8'))) if (h !== FOREST && h !== CREAM) offPalette.push(`${f}: ${h}`);
check('brand SVGs use only #173B2A and #F3EEDF', offPalette.length === 0 && brandSvgs.length >= 12, offPalette);
const oneColour = brandSvgs.filter(f => /(wordmark|golfer|lockup)/.test(f) || f.endsWith('icon.svg'));
const twoColour = oneColour.filter(f => hexOf(readFileSync(f, 'utf8')).length !== (f.endsWith('icon.svg') ? 2 : 1));
check('wordmark, golfer and lockup files are one colour each (the tab icon adds its dark-mode cream)', twoColour.length === 0, twoColour);
check('cream files are cream and the others forest', oneColour.filter(f => /cream/.test(f)).every(f => hexOf(readFileSync(f, 'utf8'))[0] === CREAM) && oneColour.filter(f => !/cream/.test(f) && !f.endsWith('icon.svg')).every(f => hexOf(readFileSync(f, 'utf8'))[0] === FOREST));
check('brand SVGs are outlines: no <text>, no font-family, no gradients', brandSvgs.every(f => !/<text|font-family|Gradient/i.test(readFileSync(f, 'utf8'))));
check('the tab icon is the bold golfer, cream in a dark browser', /prefers-color-scheme:\s*dark/.test(readFileSync('src/app/icon.svg', 'utf8')) && readFileSync('src/app/icon.svg', 'utf8').includes(readFileSync('scripts/brand/golfer-bold.path', 'utf8').trim()));
check('the wordmark is Young Serif and its licence ships with the font', existsSync('scripts/brand/YoungSerif-Regular.ttf') && /SIL OPEN FONT LICENSE/i.test(readFileSync('scripts/brand/OFL.txt', 'utf8')) && readFileSync('scripts/brand/build-brand.py', 'utf8').includes("TEXT = 'GreenReserve'"));

// 4. Manifests point at icons that exist, with the sizes they claim.
for (const m of ['public/dashboard.webmanifest', 'public/admin.webmanifest']) {
  const j = JSON.parse(readFileSync(m, 'utf8'));
  const bad = (j.icons as { src: string; sizes: string }[]).filter(i => !existsSync(join('public', i.src)));
  check(`${m}: every icon exists and the maskable one is listed`, bad.length === 0 && j.icons.some((i: { purpose?: string }) => i.purpose === 'maskable'), bad);
  check(`${m}: no GR monogram in the names`, !/\bGR\b/.test(`${j.name} ${j.short_name}`), `${j.name} / ${j.short_name}`);
}
const pngSize = (f: string) => { const b = readFileSync(f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
check('PWA, apple-touch and tab icons are the sizes they say', pngSize('public/pwa/icon-192.png').join() === '192,192' && pngSize('public/pwa/icon-512.png').join() === '512,512' && pngSize('public/pwa/icon-maskable-512.png').join() === '512,512' && pngSize('public/apple-touch-icon.png').join() === '180,180' && pngSize('src/app/apple-icon.png').join() === '180,180' && pngSize('src/app/icon.png').join() === '32,32');
{
  const ico = readFileSync('src/app/favicon.ico');
  const n = ico.readUInt16LE(4);
  const sizes = Array.from({ length: n }, (_, i) => ico[6 + i * 16]).sort((a, b) => a - b);
  check('favicon.ico holds 16, 32 and 48', sizes.join() === '16,32,48', sizes);
}

// 5. Emails use the PNG lockup and wordmark, which exist; the email PNG names are the ones the layout writes.
const layout = readFileSync('src/lib/email-layout.ts', 'utf8');
// PWA-SPLASH: every launch screen listed exists at the pixel size its media query names, and both layouts pass theirs.
{
  const sp = readFileSync('src/lib/pwa-splash.ts', 'utf8');
  const rows = [...sp.matchAll(/href: "([^"]+)", media: "\(device-width: (\d+)px\) and \(device-height: (\d+)px\) and \(-webkit-device-pixel-ratio: (\d)\) and \(orientation: (\w+)\)"/g)];
  const bad = rows.filter(r => { const f = 'public' + r[1]; if (!existsSync(f)) return true; const [w, h] = pngSize(f); const [cw, ch, d] = [+r[2], +r[3], +r[4]]; const [ew, eh] = r[5] === 'portrait' ? [cw * d, ch * d] : [ch * d, cw * d]; return w !== ew || h !== eh; }).map(r => r[1]);
  check('launch screens: each listed file is the size its media query names', bad.length === 0, bad);
  // Every iPhone/iPad Safari reports (CSS width x height @ ratio). A screen missing here opens to a blank screen.
  const PHONES = ['440x956@3', '430x932@3', '420x912@3', '402x874@3', '393x852@3', '428x926@3', '390x844@3', '375x812@3', '414x896@3', '414x896@2', '414x736@3', '375x667@2'];
  const IPADS = ['1032x1376@2', '1024x1366@2', '834x1210@2', '834x1194@2', '834x1112@2', '820x1180@2', '810x1080@2', '768x1024@2', '756x1158@2', '744x1133@2'];
  const want = [...PHONES.map(d => d + ' portrait'), ...IPADS.flatMap(d => [d + ' portrait', d + ' landscape'])].sort();
  for (const app of ['dashboard', 'admin']) {
    const got = rows.filter(r => r[1].startsWith(`/pwa/splash/${app}-`)).map(r => `${r[2]}x${r[3]}@${r[4]} ${r[5]}`).sort();
    check(`launch screens (${app}): exactly the expected devices`, JSON.stringify(got) === JSON.stringify(want), { missing: want.filter(w => !got.includes(w)), extra: got.filter(g => !want.includes(g)) });
  }
  check('launch screens: the dashboard and admin layouts both pass theirs', readFileSync('src/app/dashboard/layout.tsx', 'utf8').includes('splash="dashboard"') && readFileSync('src/app/admin/layout.tsx', 'utf8').includes('splash="admin"') && readFileSync('src/components/pwa/PwaRegister.tsx', 'utf8').includes('rel="apple-touch-startup-image"'));
}
// Consumers of the generated shapes follow the files (a rebuilt wordmark changes its proportions).
const vb = (f: string) => (readFileSync(f, 'utf8').match(/viewBox="([^"]+)"/) as RegExpMatchArray)[1].split(/\s+/).map(Number);
const [, , wmW, wmH] = vb('public/brand/wordmark.svg');
const wmRatio = Number((readFileSync('src/app/globals.css', 'utf8').match(/\.gr-wm \{[^}]*width: calc\(var\(--wm-h, 11px\) \* ([\d.]+)\)/) || [])[1]);
check('.gr-wm width ratio matches wordmark.svg', Math.abs(wmRatio - wmW / wmH) < 0.01, { wmRatio, file: wmW / wmH });
const [pw, ph] = pngSize('public/brand/email-wordmark-3x.png');
check('email-layout width maths matches email-wordmark-3x.png', layout.includes(`h * ${pw} / ${ph}`), [pw, ph]);
const [, , stW, stH] = vb('public/brand/lockup-stacked-cream.svg');
const og = readFileSync('src/app/opengraph-image.tsx', 'utf8').match(/LOCKUP_STACKED_CREAM\} alt="" width=\{(\d+)\} height=\{(\d+)\}/);
check('Open Graph lockup box keeps the stacked lockup shape', !!og && Math.abs(Number(og[2]) - Number(og[1]) * stH / stW) <= 1, og && [og[1], og[2], Number(og[1]) * stH / stW]);
check('emails: the layout uses the wordmark PNG only (no golfer in emails) and it exists', layout.includes('/brand/email-wordmark-3x.png') && !layout.includes('email-logo-3x') && !/logoImg\(/.test(layout) && existsSync('public/brand/email-wordmark-3x.png') && existsSync('public/brand/email-avatar-3x.png'));
check('the Open Graph card carries the cream stacked lockup on forest', readFileSync('src/app/opengraph-image.tsx', 'utf8').includes('LOCKUP_STACKED_CREAM') && readFileSync('src/app/opengraph-image.tsx', 'utf8').includes(FOREST) && readFileSync('src/app/opengraph-art.ts', 'utf8').includes(Buffer.from(readFileSync('public/brand/lockup-stacked-cream.svg')).toString('base64')));

// 6. No GR monogram: no such asset, no "GR" tile in the brand files.
const monogram = walk('public').concat(walk('src/app')).filter(f => /(^|[\\/_.-])(gr|monogram)([_.-]|\.[a-z]+$)/i.test(f.split(/[\\/]/).pop() as string) && /\.(svg|png|ico|webp|jpg)$/.test(f));
check('no GR monogram asset', monogram.length === 0, monogram);


// Both dashboard looks and both golfer looks set the wordmark colour the .gr-wm mask paints with (LIGHT-PARITY).
{
  const css = readFileSync('src/app/globals.css', 'utf8');
  const look = readFileSync('src/components/golfer/look.ts', 'utf8');
  check('--op-wordmark is set for the Light, Charcoal and band looks', (css.match(/--op-wordmark\s*:/g) ?? []).length >= 3);
  check('--g-wordmark is set by the golfer look', /--g-wordmark/.test(look) && /\.gr-wm\s*\{/.test(css));
}

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
