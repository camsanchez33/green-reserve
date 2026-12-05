// OWNER-DOOR-IN-APP (Cam 2026-12-04): the owner's sign-in lives at /admin/cam, inside the installable admin app.
// Source checks, in the repo's style: each one fails if the move is undone or the owner can be stranded in the app.
// Run: npx tsx scripts/owner-door-test.ts
import { readFileSync, existsSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { middleware } from '../src/middleware';

let failed = 0;
const check = (name: string, cond: boolean) => { if (cond) console.log(`PASS  ${name}`); else { failed++; console.log(`FAIL  ${name}`); } };
const read = (p: string) => readFileSync(p, 'utf8');

const ctx = read('src/lib/admin-session-context.tsx');
check('the owner sign-in is an auth path the admin provider renders ungated', /OWNER_SIGN_IN = '\/admin\/cam'/.test(ctx) && /AUTH_PATHS = \[[^\]]*OWNER_SIGN_IN[^\]]*\]/.test(ctx));
check('a signed-out approved owner device goes to the owner sign-in', /router\.replace\(signedOutHref \?\? LOGIN_SESSION_ENDED\)/.test(ctx));
check('the owner at the employee login is sent on (stale owner session or approved device)', /ownerAtEmployeeDoor = [^;]*pathname === '\/admin\/login'[^;]*session\?\.role === 'owner' \|\| !!signedOutHref/.test(ctx) && /else if \(ownerAtEmployeeDoor\) router\.replace\(signedOutHref \?\? OWNER_SIGN_IN\)/.test(ctx));

const layout = read('src/app/admin/layout.tsx');
check('signedOutHref only for a signed-out, APPROVED owner device (looked up, not just present)', /const signedOutHref = !session && !unavailable && \(await isApprovedOwnerDevice\(\)\) \? '\/admin\/cam' : undefined;/.test(layout) && /signedOutHref=\{signedOutHref\}/.test(layout));
const sess = read('src/lib/owner-session.ts');
check('isApprovedOwnerDevice requires approved, not revoked, and still an active owner; a failed read is false', /return !!d\?\.approvedAt && !d\.revokedAt && d\.admin\.role === 'owner' && d\.admin\.active;/.test(sess) && /catch \{\s*return false;/.test(sess));
const camPage = read('src/app/admin/cam/page.tsx');
const mw = read('src/middleware.ts');
check('middleware marks only /admin/cam?source=app (exactly one source=app) and drops a client-sent copy', /headers\.delete\(APP_LAUNCH_HEADER\)/.test(mw) && /pathname === '\/admin\/cam' && source\.length === 1 && source\[0\] === 'app'\) headers\.set\(APP_LAUNCH_HEADER, '1'\)/.test(mw) && /matcher: \[[^\]]*'\/admin\/:path\*'/.test(mw));
check('the admin layout redirects only a live owner session on that launch (above the Suspense boundary)', /if \(session\?\.role === 'owner' && \(await headers\(\)\)\.get\('x-gr-app-launch'\) === '1'\) redirect\('\/admin'\);/.test(layout));
check('the owner sign-in page itself never redirects', !/redirect\(/.test(camPage));
check('the sign-in form itself is the client component', /^'use client'/.test(read('src/app/admin/cam/CamSignIn.tsx')));
check("the owner manifest reaches the layout's HTML only for the owner", /const manifest = session\?\.role === 'owner' \? PWA_APPS\.adminOwner\.manifest : PWA_APPS\.admin\.manifest;/.test(layout) && /manifest=\{manifest\}/.test(layout));
check('the layout passes no other owner prop (nothing for an employee page to serialise)', !/ownerManifest|ownerDevice|admin-owner/.test(layout));

const reg = read('src/components/pwa/PwaRegister.tsx');
check('the owner manifest on /admin/cam pages, chosen in the client (no prop)', /pathname\.startsWith\('\/admin\/cam\/'\)\) \? PWA_APPS\.adminOwner\.manifest : manifest/.test(reg) && /<link rel="manifest" href=\{href\} \/>/.test(reg) && !/ownerManifest/.test(reg));

const om = JSON.parse(read('public/admin-owner.webmanifest'));
const am = JSON.parse(read('public/admin.webmanifest'));
check('owner manifest: opens at /admin/cam, admin scope, its own id', om.start_url === '/admin/cam?source=app' && om.scope === '/admin' && om.id === '/admin/cam' && am.id === '/admin' && am.start_url === '/admin');

check("the owner's Sign out goes to the owner sign-in", /window\.location\.assign\(role === 'owner' \? '\/admin\/cam' : '\/admin\/login'\)/.test(read('src/components/admin/AdminSidebar.tsx')));

check('device-approval emails link to /admin/cam/approve', /approvalUrl: `\$\{origin\}\/admin\/cam\/approve\?token=\$\{approvalToken\}`/.test(read('src/app/api/cam/login/route.ts')));

const oldDoor = read('src/app/cam/page.tsx');
const oldApprove = read('src/app/cam/approve/page.tsx');
check('/cam redirects to /admin/cam', /redirect\('\/admin\/cam'\)/.test(oldDoor));
check('/cam/approve passes the token on, encoded, to a fixed path', /redirect\(token \? `\/admin\/cam\/approve\?token=\$\{encodeURIComponent\(token\)\}` : '\/admin\/cam'\)/.test(oldApprove));
check('the moved pages exist', existsSync('src/app/admin/cam/page.tsx') && existsSync('src/app/admin/cam/approve/page.tsx'));

// AW-1: the employee door never points at the owner's.
for (const f of ['src/app/admin/login/page.tsx', 'src/app/api/admin/login/route.ts', 'src/app/admin/forgot-password/page.tsx']) {
  // Comments aside (server-only notes); what is served or answered must never name it.
  const code = read(f).split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  check(`${f} never mentions the owner's door`, !/\/admin\/cam|\/cam\b/.test(code));
}

// Behaviour: what middleware hands the admin layout (Next passes request-header overrides as x-middleware-request-*).
const launchFlag = async (url: string, spoof?: string) => {
  const res = await middleware(new NextRequest(url, spoof ? { headers: { 'x-gr-app-launch': spoof } } : undefined));
  return res.headers.get('x-middleware-request-x-gr-app-launch');
};
(async () => {
  check('middleware: /admin/cam?source=app is flagged', (await launchFlag('https://greenreserve.test/admin/cam?source=app')) === '1');
  check('middleware: a spoofed header elsewhere is dropped', (await launchFlag('https://greenreserve.test/admin/profile', '1')) !== '1');
  check('middleware: /admin/cam without source=app, with a spoofed header, is not flagged', (await launchFlag('https://greenreserve.test/admin/cam', '1')) !== '1' && (await launchFlag('https://greenreserve.test/admin/cam?source=web', '1')) !== '1');
  check('middleware: a doubled source is not flagged', (await launchFlag('https://greenreserve.test/admin/cam?source=app&source=app')) !== '1');
  console.log(failed ? `owner-door: ${failed} FAILED` : 'owner-door: all passed');
  process.exit(failed ? 1 : 0);
})();
