// SHELL-SPEED (Cam 2026-11-30): the course dashboard's sidebar is drawn once by the layout, on the paths
// src/components/dashboard/shell-paths.ts names. This pins that list:
//  1. no public path (src/middleware.ts DASHBOARD_PUBLIC, and anything under one) ever gets the rail;
//  2. nor do the sign page, the printable starter sheet or the old redirect stubs;
//  3. each of the 12 rail pages gets its tab, and each has a page file;
//  4. a path not on the list (a new page) gets no rail until it is named.
// Pure. Run: npx tsx scripts/shell-paths-test.ts
import { readFileSync, existsSync } from 'fs';
import { shellPathKey } from '../src/components/dashboard/shell-paths';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };

const mw = readFileSync('src/middleware.ts', 'utf8');
const list = mw.slice(mw.indexOf('const DASHBOARD_PUBLIC'), mw.indexOf('];', mw.indexOf('const DASHBOARD_PUBLIC')));
const PUBLIC = [...list.matchAll(/'(\/dashboard\/[^']+)'/g)].map(m => m[1]);
ok('read the public paths from src/middleware.ts', PUBLIC.length >= 6 && PUBLIC.includes('/dashboard/login'), PUBLIC);
for (const p of PUBLIC) {
  ok(`public ${p}: no rail`, shellPathKey(p) === null, shellPathKey(p));
  ok(`public ${p}/x: no rail`, shellPathKey(p + '/x') === null, shellPathKey(p + '/x'));
}
for (const p of ['/dashboard/sign', '/dashboard/starter', '/dashboard/payments', '/dashboard/cancellations', '/dashboard/messages', '/dashboard/outings', '/dashboard/tournaments', '/dashboard/golfers', '/dashboard/some-new-page', '/dashboarding', '/', '/admin', null]) {
  ok(`${p}: no rail`, shellPathKey(p) === null, shellPathKey(p));
}

const RAIL: [string, string, string][] = [
  ['/dashboard', 'teesheet', 'src/app/dashboard/page.tsx'],
  ['/dashboard/home', 'home', 'src/app/dashboard/home/page.tsx'],
  ['/dashboard/money', 'money', 'src/app/dashboard/money/page.tsx'],
  ['/dashboard/analytics', 'analytics', 'src/app/dashboard/analytics/page.tsx'],
  ['/dashboard/members', 'members', 'src/app/dashboard/members/page.tsx'],
  ['/dashboard/events', 'events', 'src/app/dashboard/events/page.tsx'],
  ['/dashboard/schedules', 'schedule', 'src/app/dashboard/schedules/page.tsx'],
  ['/dashboard/settings', 'settings', 'src/app/dashboard/settings/page.tsx'],
  ['/dashboard/shop', 'shop', 'src/app/dashboard/shop/page.tsx'],
  ['/dashboard/team', 'team', 'src/app/dashboard/team/page.tsx'],
  ['/dashboard/support', 'messages', 'src/app/dashboard/support/page.tsx'],
  ['/dashboard/golfers/abc', 'teesheet', 'src/app/dashboard/golfers/[key]/page.tsx'],
];
for (const [p, nav, file] of RAIL) {
  ok(`${p}: the rail, ${nav} lit`, shellPathKey(p)?.nav === nav, shellPathKey(p));
  ok(`${p}/ (trailing slash): the same`, shellPathKey(p + '/')?.nav === nav, shellPathKey(p + '/'));
  ok(`${file} exists and no longer draws its own sidebar`, existsSync(file) && !readFileSync(file, 'utf8').includes('<OperatorSidebar'));
}
ok('a page of a rail page (/dashboard/money/x) is not a rail page', shellPathKey('/dashboard/money/x') === null);

if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
console.log('\nALL PASS');
