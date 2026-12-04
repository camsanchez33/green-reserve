// OWNER-DOOR-IN-APP (Cam 2026-12-04): the owner's sign-in lives at /admin/cam, inside the installable admin app.
// Source checks, in the repo's style: each one fails if the move is undone or the owner can be stranded in the app.
// Run: npx tsx scripts/owner-door-test.ts
import { readFileSync, existsSync } from 'node:fs';

let failed = 0;
const check = (name: string, cond: boolean) => { if (cond) console.log(`PASS  ${name}`); else { failed++; console.log(`FAIL  ${name}`); } };
const read = (p: string) => readFileSync(p, 'utf8');

const ctx = read('src/lib/admin-session-context.tsx');
check('the owner sign-in is an auth path the admin provider renders ungated', /OWNER_SIGN_IN = '\/admin\/cam'/.test(ctx) && /AUTH_PATHS = \[[^\]]*OWNER_SIGN_IN[^\]]*\]/.test(ctx));
check('a signed-out browser with the owner device cookie goes to the owner sign-in', /router\.replace\(ownerDevice \? OWNER_SIGN_IN : LOGIN_SESSION_ENDED\)/.test(ctx));

const layout = read('src/app/admin/layout.tsx');
check('the layout reads only the owner device cookie and only when signed out', /const ownerDevice = !session && !!\(await cookies\(\)\)\.get\(DEVICE_COOKIE\)\?\.value;/.test(layout) && /ownerDevice=\{ownerDevice\}/.test(layout));
check('the layout hands PwaRegister the owner manifest', /ownerManifest=\{OWNER_MANIFEST\}/.test(layout) && /OWNER_MANIFEST = '\/admin-owner\.webmanifest'/.test(layout));

const reg = read('src/components/pwa/PwaRegister.tsx');
check('the owner manifest only on /admin/cam pages', /pathname === '\/admin\/cam' \|\| pathname\.startsWith\('\/admin\/cam\/'\)\) \? ownerManifest : manifest/.test(reg) && /<link rel="manifest" href=\{href\} \/>/.test(reg));

const om = JSON.parse(read('public/admin-owner.webmanifest'));
const am = JSON.parse(read('public/admin.webmanifest'));
check('owner manifest: opens at /admin/cam, admin scope, its own id', om.start_url === '/admin/cam' && om.scope === '/admin' && om.id === '/admin/cam' && am.id === '/admin' && am.start_url === '/admin');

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

console.log(failed ? `owner-door: ${failed} FAILED` : 'owner-door: all passed');
process.exit(failed ? 1 : 0);
