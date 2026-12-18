// SHELL-SPEED (Cam 2026-11-30): the course dashboard's sidebar is drawn once by the layout, on the paths
// src/components/dashboard/shell-paths.ts names. This pins that list:
//  1. no public path (src/middleware.ts DASHBOARD_PUBLIC, and anything under one) ever gets the rail;
//  2. nor do the sign page, the printable starter sheet or the old redirect stubs;
//  3. each of the 12 rail pages gets its tab, and each has a page file;
//  4. a path not on the list (a new page) gets no rail until it is named.
// Pure. Run: npx tsx scripts/shell-paths-test.ts
import { readFileSync, existsSync } from 'fs';
import { shellPathKey } from '../src/components/dashboard/shell-paths';
import { DASHBOARD_PUBLIC, isDashboardPublic, isGatedDashboardPath } from '../src/lib/dashboard-public';
import { readdirSync, statSync } from 'fs';
import { join } from 'path';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };

const mw = readFileSync('src/middleware.ts', 'utf8');
// #794: the public list lives in src/lib/dashboard-public.ts; the middleware gates with it and keeps no list of its own.
const PUBLIC = [...DASHBOARD_PUBLIC];
ok('read the public paths (lib/dashboard-public, the middleware\'s gate)', PUBLIC.length >= 6 && PUBLIC.includes('/dashboard/login') && /import \{ isDashboardPublic \} from '@\/lib\/dashboard-public'/.test(mw) && /!isDashboardPublic\(pathname\)/.test(mw) && !/const DASHBOARD_PUBLIC/.test(mw), PUBLIC);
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


// ── #794 (review of #798): the counter tablet's idle lock runs on EVERY session-gated page, rail or not ──
{
  const pages: string[] = [];
  const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (f === 'page.tsx') pages.push(p); } };
  walk('src/app/dashboard');
  const routeOf = (file: string) => ('/' + file.replace(/^src\/app\//, '').replace(/\/?page\.tsx$/, '')).replace(/\[[^\]]+\]/g, 'x').replace(/\/\([^)]+\)/g, '');
  const gated = pages.map(routeOf).filter(r => !isDashboardPublic(r));
  ok('found the dashboard pages', pages.length >= 20 && gated.includes('/dashboard') && gated.includes('/dashboard/setup'), pages.length);
  ok('every gated page gets the idle lock (isGatedDashboardPath)', gated.every(isGatedDashboardPath), gated.filter(r => !isGatedDashboardPath(r)));
  ok('…including the pages without the rail: setup, sign, starter', ['/dashboard/setup', '/dashboard/sign', '/dashboard/starter'].every(p => isGatedDashboardPath(p) && shellPathKey(p) === null));
  ok('…and never a public page (the PIN pad, sign-in, 2fa, …)', PUBLIC.every(p => !isGatedDashboardPath(p) && !isGatedDashboardPath(p + '/x')) && !isGatedDashboardPath('/dashboarding') && !isGatedDashboardPath('/') && !isGatedDashboardPath(null));
  const shell = readFileSync('src/components/dashboard/DashboardShell.tsx', 'utf8');
  ok('DashboardShell mounts TabletIdle on gated pages in both branches (with the rail and without)', /const gated = isGatedDashboardPath\(pathname\);/.test(shell) && /if \(!key\) return <>\{gated && <TabletIdle \/>\}\{children\}<\/>;/.test(shell) && /\{gated && <TabletIdle \/>\}\s*<OperatorSidebar/.test(shell));
  ok('the dashboard layout wraps every page in DashboardShell', /<DashboardShell>\{children\}<\/DashboardShell>/.test(readFileSync('src/app/dashboard/layout.tsx', 'utf8')) && !pages.some(p => p !== 'src/app/dashboard/page.tsx' && existsSync(join(p, '..', 'layout.tsx')) && /<html/.test(readFileSync(join(p, '..', 'layout.tsx'), 'utf8'))));
  const side = readFileSync('src/components/OperatorSidebar.tsx', 'utf8');
  ok('the rail no longer runs its own idle timer (one per page, in TabletIdle)', !side.includes('useCounterIdle') && !side.includes('/api/counter/activity') && readFileSync('src/components/dashboard/TabletIdle.tsx', 'utf8').includes('/api/counter/activity'));
}

if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
console.log('\nALL PASS');
