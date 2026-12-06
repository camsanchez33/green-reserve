// OWNER-DEVICE-REDIRECT (Cam 2026-12-06: the admin app "always locks out my owner account"). The admin layout sends a
// signed-out request for the employee sign-in to the owner's door only when isApprovedOwnerDevice() finds this
// browser's gr_owner_device in the database: approved, not revoked, its owner still an active owner. Every other
// cookie (none, forged, pending, revoked, demoted, deactivated) leaves the employee sign-in exactly as it was.
// Real database. Run: npx tsx scripts/owner-door-redirect-db-test.ts   (needs DATABASE_URL)
// The real HTTP 307 against a running build is checked in isolation-test.ts.

// next/headers only works inside a real request: the device lookup reads this jar instead.
let jar: Record<string, string> = {};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers');
nextHeaders.cookies = async () => ({
  get: (n: string) => (jar[n] ? { name: n, value: jar[n] } : undefined),
  getAll: () => Object.entries(jar).map(([name, value]) => ({ name, value })),
  has: (n: string) => n in jar,
  set: () => {},
});

import { prisma } from '../src/lib/prisma';
import { isApprovedOwnerDevice, sha256, DEVICE_COOKIE } from '../src/lib/owner-session';
import { ownerDoorRedirect } from '../src/lib/owner-door';

let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const TAG = 'ownerdoorredirect';
const EMAILS = [`${TAG}-owner@t.local`, `${TAG}-demoted@t.local`, `${TAG}-gone@t.local`, `${TAG}-other@t.local`];
async function cleanup() { await prisma.adminUser.deleteMany({ where: { email: { in: EMAILS } } }); }

// What the layout does for a signed-out request (it never looks the device up when there is a session).
async function door(cookie: string | null, path: string, sourceApp = false) {
  jar = cookie ? { [DEVICE_COOKIE]: cookie } : {};
  return ownerDoorRedirect({ path, sourceApp, approvedOwnerDevice: await isApprovedOwnerDevice() });
}

(async () => {
  await cleanup();
  const owner = await prisma.adminUser.create({ data: { email: EMAILS[0], name: 'Owner', role: 'owner', passwordHash: 'x' } });
  const demoted = await prisma.adminUser.create({ data: { email: EMAILS[1], name: 'Was owner', role: 'manager', passwordHash: 'x' } });
  const gone = await prisma.adminUser.create({ data: { email: EMAILS[2], name: 'Gone', role: 'owner', passwordHash: 'x', active: false } });
  const other = await prisma.adminUser.create({ data: { email: EMAILS[3], name: 'Other owner', role: 'owner', passwordHash: 'x' } });
  const device = async (adminId: string, token: string, extra: { approvedAt?: Date | null; revokedAt?: Date | null } = {}) =>
    prisma.ownerDevice.create({ data: { adminId, tokenHash: sha256(token), approvedAt: 'approvedAt' in extra ? extra.approvedAt : new Date(), revokedAt: extra.revokedAt ?? null } });
  await device(owner.id, `${TAG}-approved`);
  await device(owner.id, `${TAG}-pending`, { approvedAt: null });
  await device(owner.id, `${TAG}-revoked`, { revokedAt: new Date() });
  await device(demoted.id, `${TAG}-demoted`);
  await device(gone.id, `${TAG}-gone`);
  await device(other.id, `${TAG}-other`);

  ok('approved device at /admin/login → /admin/cam', (await door(`${TAG}-approved`, '/admin/login')) === '/admin/cam');
  ok('approved device at /admin (signed out) → /admin/cam', (await door(`${TAG}-approved`, '/admin')) === '/admin/cam');
  ok('approved device, ?source=app preserved', (await door(`${TAG}-approved`, '/admin', true)) === '/admin/cam?source=app' && (await door(`${TAG}-approved`, '/admin/login', true)) === '/admin/cam?source=app');
  ok('approved device at the owner door itself → no redirect (no loop)', (await door(`${TAG}-approved`, '/admin/cam', true)) === null);
  ok('another active owner’s approved device → /admin/cam too (it is an owner’s browser)', (await door(`${TAG}-other`, '/admin/login')) === '/admin/cam');
  ok('no cookie → employee form', (await door(null, '/admin/login')) === null && (await door(null, '/admin', true)) === null);
  ok('forged cookie → employee form', (await door('not-a-real-device-token', '/admin/login')) === null);
  ok('a cookie holding a stored HASH (not the token) → employee form', (await door(sha256(`${TAG}-approved`), '/admin/login')) === null);
  ok('pending (never approved) device → employee form', (await door(`${TAG}-pending`, '/admin/login')) === null);
  ok('revoked device → employee form', (await door(`${TAG}-revoked`, '/admin/login')) === null);
  ok('demoted owner’s device → employee form', (await door(`${TAG}-demoted`, '/admin/login')) === null);
  ok('deactivated owner’s device → employee form', (await door(`${TAG}-gone`, '/admin/login')) === null);
  await prisma.ownerDevice.update({ where: { tokenHash: sha256(`${TAG}-approved`) }, data: { revokedAt: new Date() } });
  ok('the same device once removed ("Remove this device") → employee form', (await door(`${TAG}-approved`, '/admin/login')) === null);

  await cleanup(); await prisma.$disconnect();
  if (failed) { console.error(`owner-door-redirect-db: ${failed} failed`); process.exit(1); }
  console.log('owner-door-redirect-db: all passed');
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
