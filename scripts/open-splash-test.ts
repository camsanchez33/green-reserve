// OPEN-SMOOTH (Cam 2026-12-04, "the loading screen bugs out and shows different shit, it should be smooth — for both
// admin and the course"): the dashboard and the admin open on ONE sequence: the native launch screen, then the shared
// in-page splash (src/components/OpenSplash.tsx) drawing the same picture, then a fade into the page.
// Source guards on files. Pure. Run: npx tsx scripts/open-splash-test.ts
import { existsSync, readFileSync } from 'fs';
import { splashFor } from '../src/components/open-splash-paths';
import { SPLASH_BG, SPLASH_LOGO_FRACTION, SPLASH_LOGO_MAX, SPLASH_LOGO_RATIO, SPLASH_LOGO_SVG, SPLASH_SCREENS } from '../src/components/open-splash-art';
import { PWA_SPLASH } from '../src/lib/pwa-splash';
import { PWA_THEME_COLOR } from '../src/lib/pwa-shared';

let failed = 0;
const check = (label: string, ok: boolean, extra?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) { failed++; if (extra !== undefined) console.log('   ', extra); } };
const read = (f: string) => readFileSync(f, 'utf8');

// 1. When it shows: only a full load of a page that wears the shell; never a sign-in page.
const cases: [Parameters<typeof splashFor>[0], string | null, boolean][] = [
  ['dashboard', '/dashboard', true], ['dashboard', '/dashboard/', true], ['dashboard', '/dashboard/money', true], ['dashboard', '/dashboard/settings', true],
  ['dashboard', '/dashboard/golfers/abc', true], ['dashboard', '/dashboard/login', false], ['dashboard', '/dashboard/forgot-password', false],
  ['dashboard', '/dashboard/verify', false], ['dashboard', '/dashboard/onboarding', false], ['dashboard', null, false],
  ['admin', '/admin', true], ['admin', '/admin/', true], ['admin', '/admin/courses', true], ['admin', '/admin/courses/abc', true], ['admin', '/admin/profile', true],
  ['admin', '/admin/login', false], ['admin', '/admin/login/', false], ['admin', '/admin/cam', false], ['admin', '/admin/forgot-password', false],
  ['admin', '/admin/set-password', false], ['admin', '/admin/set-password/x', false], ['admin', '/cam', false], ['admin', '/administrator', false], ['admin', null, false],
];
const wrong = cases.filter(([a, p, want]) => splashFor(a, p) !== want);
check('splashFor: shell pages only, never the sign-in pages', wrong.length === 0, wrong);

// 2. One component, used by both layouts; the old dashboard-only one is gone.
const dash = read('src/app/dashboard/layout.tsx'), admin = read('src/app/admin/layout.tsx'), comp = read('src/components/OpenSplash.tsx');
check('the dashboard-only splash is gone', !existsSync('src/components/dashboard/OpenSplash.tsx'));
check('both layouts use the shared splash', dash.includes("from '@/components/OpenSplash'") && dash.includes('<OpenSplash area="dashboard"') && admin.includes("from '@/components/OpenSplash'") && admin.includes('<OpenSplash area="admin"'));
check('the admin keeps it down with no session (on the way to sign-in)', /<OpenSplash area="admin" off=\{!session/.test(admin));
check('the splash comes before the shell in both layouts (nothing of the page paints ahead of it)',
  dash.indexOf('<OpenSplash') < dash.indexOf('<DashboardShell') && dash.indexOf('<OpenSplash') < dash.indexOf('className="op-look"') && admin.indexOf('<OpenSplash') < admin.indexOf('className={glass.shell}'));

// 3. One picture: the launch screens' charcoal in every look, the lockup with no fetch, the CSS in <head>.
check('no image fetch for the lockup (no next/image, no /brand/ URL)', !comp.includes('next/image') && !/["']\/brand\//.test(comp));
check('one background in every look: SPLASH_BG, not the page colour', comp.includes('${SPLASH_BG}') && !comp.includes('--color-page') && !comp.includes('data-theme'));
check('the CSS is hoisted into <head> (React precedence) so the first paint already has it', /<style href="gr-open-splash" precedence="[a-z]+">\{CSS\}<\/style>/.test(comp));
check('body::before carries the picture until the splash fades (data-gr-opened)', comp.includes('html:not([data-gr-opened]) body::before') && comp.includes("setAttribute('data-gr-opened'"));
check('data-gr-opened is also set in the effect cleanup (leaving the layout mid-load never leaves body::before up)', /return \(\) => \{[^}]*setAttribute\('data-gr-opened', ''\); \};/.test(comp));
check('only the server-rendered splash ever shows (a soft navigation that mounts the layout finds none)', comp.includes('document.querySelector(`.gr-splash[data-area="${area}"]`) !== null') && comp.includes('data-area={area}'));
check('the lockup data URL is in the CSS once, through --gr-splash-img', (comp.match(/\$\{LOGO_URL\}/g) || []).length === 1 && comp.includes('--gr-splash-img: ${LOGO_URL}') && comp.includes('var(--gr-splash-img)'));
check('timing kept: 900ms from navigation start, 2.5s CSS fallback, reduced motion, nothing blocks once gone',
  comp.includes('const MIN_MS = 900') && comp.includes('performance.now()') && comp.includes('gr-splash-fallback .35s ease 2.5s forwards') && comp.includes('prefers-reduced-motion: reduce') && comp.includes('pointer-events: none'));
check('one moving thing: the loading line (the only @keyframes besides the fallback)', [...comp.matchAll(/@keyframes ([a-z-]+)/g)].map(m => m[1]).sort().join() === 'gr-splash-fallback,gr-splash-line');

// 4. The in-page picture is the launch screens' picture, from the same numbers.
const cream = read('public/brand/lockup-stacked-cream.svg').trim();
check('the lockup constant is public/brand/lockup-stacked-cream.svg (marked decorative)', SPLASH_LOGO_SVG === cream.replace(' role="img" aria-label="GreenReserve"', ' aria-hidden="true" focusable="false"'));
const vb = (cream.match(/viewBox="([^"]+)"/) as RegExpMatchArray)[1].split(/\s+/).map(Number);
check('the lockup ratio matches the file', Math.abs(SPLASH_LOGO_RATIO - vb[3] / vb[2]) < 1e-5, [SPLASH_LOGO_RATIO, vb[3] / vb[2]]);
const brand = read('scripts/brand/build-brand.py');
check('build-brand.py: both apps on SPLASH_BG, no label, the same fraction', brand.includes(`SPLASH_BG = '${SPLASH_BG}'`) && brand.includes("SPLASH_APPS = {'dashboard': (SPLASH_BG, False), 'admin': (SPLASH_BG, False)}") && brand.includes(`SPLASH_LOGO_FRACTION = ${SPLASH_LOGO_FRACTION}`) && brand.includes('min(w, h) * SPLASH_LOGO_FRACTION'));
check('the desktop cap is the widest launch screen lockup', Math.abs(SPLASH_LOGO_MAX - Math.max(...SPLASH_SCREENS.map(([w, h]) => Math.round(Math.min(w, h) * SPLASH_LOGO_FRACTION * 100) / 100))) < 0.01);
const media = (app: 'dashboard' | 'admin') => PWA_SPLASH[app].map(s => s.media.replace(/ and \(-webkit-device-pixel-ratio: \d\)/, '')).sort();
const fromScreens = [...new Set(SPLASH_SCREENS.flatMap(([w, h, both]) => (both ? ['portrait', 'landscape'] : ['portrait']).map(o => `(device-width: ${w}px) and (device-height: ${h}px) and (orientation: ${o})`)))].sort();
check('the splash places the lockup for exactly the screens that have a launch screen', JSON.stringify([...new Set(media('dashboard'))].sort()) === JSON.stringify(fromScreens) && JSON.stringify(media('dashboard')) === JSON.stringify(media('admin')));
const same = PWA_SPLASH.dashboard.filter(d => { const a = PWA_SPLASH.admin.find(x => x.media === d.media); return !a || !readFileSync('public' + a.href).equals(readFileSync('public' + d.href)); }).map(d => d.href);
check('the admin launch screens are the dashboard ones, pixel for pixel', same.length === 0 && PWA_SPLASH.admin.length === PWA_SPLASH.dashboard.length, same);

// 5. The colours around it agree: manifests and the browser bar.
for (const m of ['public/dashboard.webmanifest', 'public/admin.webmanifest', 'public/admin-owner.webmanifest']) {
  const j = JSON.parse(read(m));
  check(`${m}: background and theme colour are SPLASH_BG`, j.background_color === SPLASH_BG && j.theme_color === SPLASH_BG, [j.background_color, j.theme_color]);
}
check('theme-color: the admin and the dashboard dark look are SPLASH_BG', PWA_THEME_COLOR.admin === SPLASH_BG && PWA_THEME_COLOR.dark === SPLASH_BG);

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
