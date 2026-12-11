// DASH-D (Cam 2026-11-01/02): the dashboard's look is ONLY a token swap. CHARCOAL-ONLY (Cam 2026-12-11, "Charcoal only"):
// charcoal is the only screen look; the Light look and its switch are gone.
//  1. every colour token the dashboard scope sets has a charcoal twin (the base tokens are what print gets);
//  2. the layout always renders data-theme="dark" and no longer reads the old look cookie, and nothing offers a switch;
//  3. Stripe's card frame and the golfer-page preview stay light;
//  4. dashboard pages don't gain typed hex colours (they wouldn't follow the theme) — a ratchet.
// Pure. Run: npx tsx scripts/op-theme-test.ts
import { readFileSync, readdirSync, statSync, existsSync } from 'fs';
import { join } from 'path';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');

const css = read('src/app/globals.css');
const block = (sel: string) => { const i = css.indexOf(sel + ' {'); return i < 0 ? '' : css.slice(i, css.indexOf('}', i)); };
const light = block('.op-look:has(.op-rail)');
const dark = block('.op-look[data-theme="dark"]:has(.op-rail)');
const vars = (b: string) => new Set([...b.matchAll(/(--color-[a-z-]+):/g)].map(m => m[1]));
const themeVars = [...css.slice(css.indexOf('@theme {'), css.indexOf('}', css.indexOf('@theme {'))).matchAll(/(--color-[a-z-]+):/g)].map(m => m[1]);
const darkVars = vars(dark);
const missing = [...new Set([...vars(light), ...themeVars])].filter(v => !darkVars.has(v));
ok('every colour token has a dark twin', dark.length > 0 && missing.length === 0, missing);
ok('bg-white is a panel in dark (card colour), dark knows its own scheme', dark.includes('--color-white: #262626') && dark.includes('color-scheme: dark'));
// Final review 2026-11-02: a dark dashboard printed near-white text on white paper.
const screenAt = css.indexOf('@media screen {');
ok('dark mode is screen-only — print always gets the light tokens', screenAt > 0 && [...css.matchAll(/\[data-theme="dark"\]/g)].every(m => m.index! > screenAt && m.index! < css.indexOf('/* FB-2:')));
ok('white text on a solid fill turns dark in dark mode', css.includes('.bg-pine:not(button, a, [role="button"]), .bg-ink:not(button, a, [role="button"])) .text-white { color: #141414; }'));

const layout = read('src/app/dashboard/layout.tsx');
ok('charcoal only: the layout always renders data-theme="dark"', layout.includes('<div className="op-look" data-theme="dark">') && !layout.includes('data-theme={'));
ok('an old Light choice renders charcoal: the layout no longer reads the look cookie', !layout.includes('OP_THEME_COOKIE') && !layout.includes('readOpTheme') && !layout.includes('cookies()'));
ok('the browser bar is charcoal', layout.includes('themeColor: PWA_THEME_COLOR.dark'));
ok('the site type, not Geist (CHARCOAL-1)', !layout.includes('Geist(') && !css.includes('var(--font-geist)'));

const dashFiles: string[] = [];
const walkAll = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walkAll(p); else if (/\.(tsx?|css)$/.test(f)) dashFiles.push(p); } };
walkAll('src/app/dashboard'); walkAll('src/components/dashboard'); dashFiles.push('src/components/OperatorSidebar.tsx', 'src/app/globals.css');
ok('no look switch anywhere (the file is gone; the rail, phone menu and setup rail offer none)', !existsSync('src/components/dashboard/ThemeSwitch.tsx') && dashFiles.every(f => !/ThemeSwitch|setOpTheme/.test(read(f))), dashFiles.filter(f => /ThemeSwitch|setOpTheme/.test(read(f))));
ok('no Light-look selector or value on the dashboard', dashFiles.every(f => !/data-theme=["']?light/.test(read(f))), dashFiles.filter(f => /data-theme=["']?light/.test(read(f))));

ok('Stripe\'s card frame stays light', /op-keep-light[^"]*"[^]*?<CardElement/.test(read('src/app/dashboard/page.tsx')));
ok('the golfer-page preview stays light', read('src/components/dashboard/settings/BookingPagePreview.tsx').includes('op-keep-light'));

// 4. typed hex on dashboard surfaces — a ratchet: lower these numbers, never raise them.
const BASE: Record<string, number> = {
  'src/app/dashboard/page.tsx': 3,              // Stripe card frame style (an iframe — can't read CSS vars; its box is op-keep-light)
  'src/components/dashboard/members/DuesPay.tsx': 3, // the same Stripe card frame style, for dues by card (COUNTER-MODE part 4c)
  'src/components/dashboard/settings/CourseArea.tsx': 1, // the brand colour picker's default (SETTINGS-6; was 4 in settings/page.tsx)
  'src/app/dashboard/members/page.tsx': 8,      // membership swatch palette (reads on both)
  'src/app/dashboard/onboarding/page.tsx': 2,   // Stripe's own button colours (no rail: site look)
  'src/components/dashboard/money/SalesPanel.tsx': 3, // chart fills
  'src/components/OperatorSidebar.tsx': 2,      // default course colour before the course loads
};
const files: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) files.push(p); } };
walk('src/app/dashboard'); walk('src/components/dashboard'); files.push('src/components/OperatorSidebar.tsx');
const over = files.map(f => [f, (read(f).match(/#[0-9A-Fa-f]{6}\b/g) || []).length] as const).filter(([f, n]) => n > (BASE[f] ?? 0));
ok('no new typed hex colours on the dashboard (use the tokens)', over.length === 0, over);

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
