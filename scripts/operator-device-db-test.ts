// DEVICE-NAMES (Cam 2026-12-07): each dashboard computer or tablet is named once, the first time it signs in; the
// ribbon shows the name; the owner lists, renames and removes the course's devices. Real database, real routes.
// Pins: only the cookie's hash is stored; another course's device is never shown or editable; staff rename only the
// device they are on; remove works (next sign-in asks again); security events are written without secrets; sign-in
// works exactly as before with no device cookie, a junk one, a removed one, and when the device write fails.
// Run: npx tsx scripts/operator-device-db-test.ts
import { readFileSync } from 'fs';
import bcrypt from 'bcryptjs';
import { NextRequest } from 'next/server';

let jar: Record<string, string> = {};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers');
nextHeaders.headers = async () => new Headers({ 'user-agent': 'test-browser' });
nextHeaders.cookies = async () => ({
  get: (n: string) => (jar[n] ? { name: n, value: jar[n] } : undefined),
  getAll: () => Object.entries(jar).map(([name, value]) => ({ name, value })),
  has: (n: string) => n in jar,
  set: () => {},
});
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextServer = require('next/server');
nextServer.after = (task: unknown) => { void Promise.resolve(typeof task === 'function' ? (task as () => unknown)() : task).catch(() => {}); };

import { prisma } from '../src/lib/prisma';
import { hashToken } from '../src/lib/token-hash';
import { signToken, signStaffToken, signPendingTwoFactorToken } from '../src/lib/auth';
import { DEVICE_COOKIE, cleanDeviceName, browserLabel, wellFormedToken, newDeviceToken, noteSignInDevice, nameCurrentDevice } from '../src/lib/operator-device';
import { WIPED_TABLES, KEPT_TABLES } from '../src/lib/data-reset';
import { securityEvent, securityOverview } from '../src/lib/security-events';
import { rateLimit } from '../src/lib/rate-limit';
import { KIND } from '../src/app/admin/security/logic';
import { POST as login } from '../src/app/api/auth/login/route';
import { POST as verify2fa } from '../src/app/api/auth/2fa/verify/route';
import { GET as currentGet, POST as currentPost } from '../src/app/api/operator/devices/current/route';
import { GET as listGet } from '../src/app/api/operator/devices/route';
import { PATCH as devPatch, DELETE as devDelete } from '../src/app/api/operator/devices/[id]/route';

const TAG = 'devnametest';
const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');

let ipN = 0;
const mkReq = (url: string, method: string, body: unknown, cookies: Record<string, string>, ua = MAC_CHROME, fixedIp?: string) => {
  const ip = fixedIp ?? `198.51.100.${(ipN++ % 240) + 1}`;
  const cookie = Object.entries(cookies).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
  return new NextRequest(`http://localhost${url}`, {
    method, ...(method === 'GET' || method === 'DELETE' ? {} : { body: JSON.stringify(body ?? {}) }),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, 'user-agent': ua, ...(cookie ? { cookie } : {}) },
  });
};
const cookieOut = (res: Response, name: string) => {
  const m = (res.headers.get('set-cookie') ?? '').match(new RegExp(`(?:^|[ ,])${name}=([^;]*)`));
  return m ? m[1] : null;
};
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function cleanup() {
  const courses = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  const staff = (await prisma.courseStaff.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } })).map(s => s.id);
  const ops = (await prisma.courseOperator.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } })).map(o => o.id);
  await prisma.securityEvent.deleteMany({ where: { OR: [{ email: { startsWith: TAG } }, { accountId: { in: [...staff, ...ops] } }] } });
  await prisma.rateLimit.deleteMany({ where: { OR: [{ key: { contains: '198.51.100.' } }, { key: { in: [...staff, ...ops].map(id => `device:name:${id}`) } }, { key: { in: [...staff, ...ops].flatMap(id => [`device:adopt:${id}`, `device:adopt:day:${id}`]) } }] } });
  await prisma.operatorDevice.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.courseStaff.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.course.deleteMany({ where: { slug: { startsWith: TAG } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

(async () => {
  await cleanup();
  const hash = await bcrypt.hash('right-password-1', 4);

  // ── pure rules ──
  ok('names: trimmed and spaces collapsed', JSON.stringify(cleanDeviceName('  Snack   bar 1 ')) === JSON.stringify({ ok: true, name: 'Snack bar 1' }));
  ok('names: empty refused', !cleanDeviceName('   ').ok && !cleanDeviceName(undefined).ok && !cleanDeviceName(42).ok);
  ok('names: 40 characters fit, 41 do not', cleanDeviceName('x'.repeat(40)).ok && !cleanDeviceName('x'.repeat(41)).ok);
  ok('names: control and invisible characters refused', !cleanDeviceName('Front\u0000desk').ok && !cleanDeviceName('Desk‮evil').ok && !cleanDeviceName('a​b').ok);
  ok('browser label: Chrome on Mac', browserLabel(MAC_CHROME) === 'Chrome on Mac');
  ok('browser label: Safari on iPad', browserLabel('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1') === 'Safari on iPad');
  ok('browser label: Edge on Windows', browserLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0') === 'Edge on Windows');
  ok('browser label: unknown is empty', browserLabel('') === '' && browserLabel('curl/8') === '');
  ok('tokens: 43 base64url characters, anything else is no device', wellFormedToken(newDeviceToken()) && !wellFormedToken('x') && !wellFormedToken('a'.repeat(44)) && !wellFormedToken(undefined));
  ok('the new table is wiped with the courses (WIPED_TABLES), not kept', (WIPED_TABLES as readonly string[]).includes('OperatorDevice') && !(KEPT_TABLES as readonly string[]).includes('OperatorDevice'));

  // ── setup: two courses, an owner each, a staff login on course A ──
  const opA = await prisma.courseOperator.create({ data: { name: 'Dev Owner A', email: `${TAG}+opa@t.local`, password: hash, emailVerified: true, onboardingStep: 3 } });
  const opB = await prisma.courseOperator.create({ data: { name: 'Dev Owner B', email: `${TAG}+opb@t.local`, password: hash, emailVerified: true, onboardingStep: 3 } });
  const base = { address: '1', city: 'X', state: 'NJ', zipCode: '9', holes: 18, timezone: 'UTC' };
  const courseA = await prisma.course.create({ data: { name: 'Dev GC A', slug: `${TAG}-a`, operatorId: opA.id, ...base } });
  const courseB = await prisma.course.create({ data: { name: 'Dev GC B', slug: `${TAG}-b`, operatorId: opB.id, ...base } });
  const staffA = await prisma.courseStaff.create({ data: { courseId: courseA.id, name: 'Dev Staff', email: `${TAG}+staff@t.local`, password: hash, active: true } });
  const staffA2 = await prisma.courseStaff.create({ data: { courseId: courseA.id, name: 'Dev Staff Two', email: `${TAG}+staff2@t.local`, password: hash, active: true } });

  // ── staff sign-in with no device cookie: works as before, and starts an unnamed device ──
  const s1 = await login(mkReq('/api/auth/login', 'POST', { email: staffA.email, password: 'right-password-1' }, {}));
  const s1Body = await s1.json();
  const s1Session = cookieOut(s1, 'gr_operator');
  const devTok = cookieOut(s1, DEVICE_COOKIE);
  ok('sign-in with no device cookie still works (200, session cookie, same redirect)', s1.status === 200 && !!s1Session && s1Body.success === true && typeof s1Body.redirect === 'string', { status: s1.status, s1Body });
  ok('…and it sets a device cookie', !!devTok && wellFormedToken(devTok));
  const devSetCookie = s1.headers.getSetCookie().find(c => c.startsWith(`${DEVICE_COOKIE}=`)) ?? '';
  ok('…httpOnly, SameSite=Lax, path /, long-lived', /;\s*HttpOnly/i.test(devSetCookie) && /SameSite=lax/i.test(devSetCookie) && /Path=\//.test(devSetCookie) && /Max-Age=34560000/.test(devSetCookie), devSetCookie.replace(devTok ?? '', '<token>'));
  const rowsA = await prisma.operatorDevice.findMany({ where: { courseId: courseA.id } });
  ok('one device row for the course, unnamed, with the browser worked out', rowsA.length === 1 && rowsA[0].name === '' && rowsA[0].browser === 'Chrome on Mac' && rowsA[0].staffId === staffA.id);
  ok('only the cookie\'s hash is stored, never the token', rowsA[0].tokenHash === hashToken(devTok!) && rowsA[0].tokenHash !== devTok && !JSON.stringify(rowsA[0]).includes(devTok!));
  const newDevEv = await prisma.securityEvent.findMany({ where: { accountId: staffA.id, kind: 'dashboard_device' } });
  ok('a new device at sign-in is never logged as an owner device (new_device)', (await prisma.securityEvent.count({ where: { accountId: staffA.id, kind: 'new_device' } })) === 0);
  ok('a new device at sign-in is a dashboard_device security event, with no token in it', newDevEv.length === 1 && !JSON.stringify(newDevEv).includes(devTok!) && !JSON.stringify(newDevEv).includes(rowsA[0].tokenHash));
  const signinOk = await prisma.securityEvent.count({ where: { accountId: staffA.id, kind: 'signin_ok' } });
  ok('the sign-in itself is still recorded once', signinOk === 1);

  // ── the ribbon read and the one-time step ──
  jar = { gr_operator: s1Session!, [DEVICE_COOKIE]: devTok! };
  let cur = await (await currentGet(mkReq('/api/operator/devices/current', 'GET', null, jar))).json();
  ok('an unnamed device asks for a name, suggesting the browser', cur.needsName === true && cur.name === '' && cur.suggestion === 'Chrome on Mac', cur);
  const tooLong = await currentPost(mkReq('/api/operator/devices/current', 'POST', { name: 'x'.repeat(41) }, jar));
  ok('a 41-character name is refused (400) and nothing is stored', tooLong.status === 400 && (await prisma.operatorDevice.findUniqueOrThrow({ where: { id: rowsA[0].id } })).name === '');
  const named = await currentPost(mkReq('/api/operator/devices/current', 'POST', { name: '  Snack bar 1 ' }, jar));
  ok('naming the device works for a staff login', named.status === 200 && (await named.json()).name === 'Snack bar 1');
  cur = await (await currentGet(mkReq('/api/operator/devices/current', 'GET', null, jar))).json();
  ok('…the ribbon now shows it and asks nothing', cur.name === 'Snack bar 1' && cur.needsName === false, cur);
  ok('…naming writes no security event (only start and removal are logged)', (await prisma.securityEvent.count({ where: { accountId: staffA.id, kind: 'dashboard_device' } })) === 1
    && (await prisma.securityEvent.count({ where: { accountId: staffA.id, detail: { contains: 'Snack bar 1' } } })) === 0);
  const skipAfter = await currentPost(mkReq('/api/operator/devices/current', 'POST', { skip: true }, jar));
  ok('skip on a named device changes nothing', skipAfter.status === 200 && (await prisma.operatorDevice.findUniqueOrThrow({ where: { id: rowsA[0].id } })).name === 'Snack bar 1');

  // ── the same browser signs in again: same device, no new row ──
  const s2 = await login(mkReq('/api/auth/login', 'POST', { email: staffA.email, password: 'right-password-1' }, { [DEVICE_COOKIE]: devTok! }));
  ok('signing in again on a named device keeps it (same cookie, no new row)', s2.status === 200 && cookieOut(s2, DEVICE_COOKIE) === devTok && (await prisma.operatorDevice.count({ where: { courseId: courseA.id } })) === 1);

  // ── junk cookie: sign-in works, a fresh device ──
  const s3 = await login(mkReq('/api/auth/login', 'POST', { email: staffA2.email, password: 'right-password-1' }, { [DEVICE_COOKIE]: 'not-a-real-token' }));
  const dev2 = cookieOut(s3, DEVICE_COOKIE);
  ok('a junk device cookie: sign-in still works and a new device starts', s3.status === 200 && !!cookieOut(s3, 'gr_operator') && !!dev2 && dev2 !== 'not-a-real-token');
  const s3Session = cookieOut(s3, 'gr_operator')!;

  // ── staff can rename only their own current device ──
  jar = { gr_operator: s3Session, [DEVICE_COOKIE]: dev2! };
  const staffRenameOther = await devPatch(mkReq(`/api/operator/devices/${rowsA[0].id}`, 'PATCH', { name: 'Hacked' }, jar), params(rowsA[0].id));
  ok('staff cannot rename another device of their own course (403)', staffRenameOther.status === 403 && (await prisma.operatorDevice.findUniqueOrThrow({ where: { id: rowsA[0].id } })).name === 'Snack bar 1');
  const dev2Row = await prisma.operatorDevice.findUniqueOrThrow({ where: { tokenHash: hashToken(dev2!) } });
  const staffRenameOwn = await devPatch(mkReq(`/api/operator/devices/${dev2Row.id}`, 'PATCH', { name: 'Pro shop' }, jar), params(dev2Row.id));
  ok('staff can rename the device they are on', staffRenameOwn.status === 200 && (await prisma.operatorDevice.findUniqueOrThrow({ where: { id: dev2Row.id } })).name === 'Pro shop');
  ok('staff cannot list the course\'s devices (403)', (await listGet(mkReq('/api/operator/devices', 'GET', null, jar))).status === 403);
  ok('staff cannot remove a device, not even their own (403)', (await devDelete(mkReq(`/api/operator/devices/${dev2Row.id}`, 'DELETE', null, jar), params(dev2Row.id))).status === 403
    && !(await prisma.operatorDevice.findUniqueOrThrow({ where: { id: dev2Row.id } })).revokedAt);

  // ── owner sign-in through the second factor on a fresh browser: works, starts a device under their course ──
  const code = '123456';
  await prisma.courseOperator.update({ where: { id: opA.id }, data: { twoFactorCode: `email:${await bcrypt.hash(code, 4)}`, twoFactorCodeExpiry: new Date(Date.now() + 600_000) } });
  const pend = await signPendingTwoFactorToken({ operatorId: opA.id });
  const o1 = await verify2fa(mkReq('/api/auth/2fa/verify', 'POST', { code }, { gr_2fa_pending: pend }));
  const ownerDev = cookieOut(o1, DEVICE_COOKIE);
  ok('owner sign-in (code step) with no device cookie still works', o1.status === 200 && !!cookieOut(o1, 'gr_operator'), o1.status);
  ok('…and starts a device under the owner\'s course', !!ownerDev && (await prisma.operatorDevice.findUnique({ where: { tokenHash: hashToken(ownerDev!) } }))?.courseId === courseA.id);
  const ownerSession = await signToken({ operatorId: opA.id, email: opA.email, sv: 0 });
  jar = { gr_operator: ownerSession, [DEVICE_COOKIE]: ownerDev! };
  const skip = await currentPost(mkReq('/api/operator/devices/current', 'POST', { skip: true }, jar));
  ok('skipping the step stores the browser as the name', skip.status === 200 && (await skip.json()).name === 'Chrome on Mac');

  // ── owner list: this course only, with who and when ──
  const listRes = await listGet(mkReq('/api/operator/devices', 'GET', null, jar));
  const list = (await listRes.json()).devices as { id: string; name: string; label: string; who: string; lastSeenAt: string; current: boolean }[];
  ok('owner lists the course\'s three devices', listRes.status === 200 && list.length === 3, list);
  ok('…with who used each and their own marked as this one', list.find(d => d.id === rowsA[0].id)?.who === 'Dev Staff' && list.find(d => d.current)?.who === 'Dev Owner A');
  ok('…and no token or hash in the answer', !JSON.stringify(list).includes(devTok!) && !JSON.stringify(list).includes(rowsA[0].tokenHash));

  // ── another course's devices: never shown, renamed or removed ──
  const otherTok = newDeviceToken();
  const otherDev = await prisma.operatorDevice.create({ data: { courseId: courseB.id, tokenHash: hashToken(otherTok), name: 'B front desk', operatorId: opB.id } });
  const list2 = (await (await listGet(mkReq('/api/operator/devices', 'GET', null, jar))).json()).devices as { id: string }[];
  ok('another course\'s device is never in the list', !list2.some(d => d.id === otherDev.id) && list2.length === 3);
  ok('the owner cannot rename another course\'s device (404)', (await devPatch(mkReq(`/api/operator/devices/${otherDev.id}`, 'PATCH', { name: 'Mine now' }, jar), params(otherDev.id))).status === 404
    && (await prisma.operatorDevice.findUniqueOrThrow({ where: { id: otherDev.id } })).name === 'B front desk');
  ok('the owner cannot remove another course\'s device (404)', (await devDelete(mkReq(`/api/operator/devices/${otherDev.id}`, 'DELETE', null, jar), params(otherDev.id))).status === 404
    && !(await prisma.operatorDevice.findUniqueOrThrow({ where: { id: otherDev.id } })).revokedAt);
  // A course-B browser cookie held by course A's owner: not their device, so nothing shows and nothing can be named.
  jar = { gr_operator: ownerSession, [DEVICE_COOKIE]: otherTok };
  const crossCur = await (await currentGet(mkReq('/api/operator/devices/current', 'GET', null, jar))).json();
  ok('another course\'s device cookie shows no name here', crossCur.name === '' && crossCur.needsName === false, crossCur);
  ok('…and cannot be named from here (404)', (await currentPost(mkReq('/api/operator/devices/current', 'POST', { name: 'Stolen' }, jar))).status === 404
    && (await prisma.operatorDevice.findUniqueOrThrow({ where: { id: otherDev.id } })).name === 'B front desk');
  // Signing in to course A on a browser that is course B's device: a new course-A device, B's row untouched.
  const s4 = await login(mkReq('/api/auth/login', 'POST', { email: staffA.email, password: 'right-password-1' }, { [DEVICE_COOKIE]: otherTok }));
  const s4Dev = cookieOut(s4, DEVICE_COOKIE);
  ok('signing in to course A on course B\'s device starts a new course-A device; B\'s row is untouched', s4.status === 200 && !!s4Dev && s4Dev !== otherTok
    && (await prisma.operatorDevice.findUnique({ where: { tokenHash: hashToken(s4Dev!) } }))?.courseId === courseA.id
    && (await prisma.operatorDevice.findUniqueOrThrow({ where: { id: otherDev.id } })).staffId === null);

  // ── owner rename and remove ──
  jar = { gr_operator: ownerSession, [DEVICE_COOKIE]: ownerDev! };
  const ownerRename = await devPatch(mkReq(`/api/operator/devices/${rowsA[0].id}`, 'PATCH', { name: 'Snack bar 2' }, jar), params(rowsA[0].id));
  ok('the owner renames any of the course\'s devices', ownerRename.status === 200 && (await prisma.operatorDevice.findUniqueOrThrow({ where: { id: rowsA[0].id } })).name === 'Snack bar 2');
  ok('a bad name is refused on rename too (400)', (await devPatch(mkReq(`/api/operator/devices/${rowsA[0].id}`, 'PATCH', { name: '' }, jar), params(rowsA[0].id))).status === 400);
  const removed = await devDelete(mkReq(`/api/operator/devices/${rowsA[0].id}`, 'DELETE', null, jar), params(rowsA[0].id));
  const removedRow = await prisma.operatorDevice.findUniqueOrThrow({ where: { id: rowsA[0].id } });
  ok('the owner removes a device', removed.status === 200 && !!removedRow.revokedAt && removedRow.revokedBy === opA.email);
  ok('…as a security event (dashboard_device)', (await prisma.securityEvent.count({ where: { accountId: opA.id, kind: 'dashboard_device', detail: { contains: `removed: ${rowsA[0].id}` } } })) === 1);
  ok('…and renames by the owner wrote none', (await prisma.securityEvent.count({ where: { accountId: opA.id, detail: { contains: 'renamed' } } })) === 0);
  ok('…and it leaves the list', !((await (await listGet(mkReq('/api/operator/devices', 'GET', null, jar))).json()).devices as { id: string }[]).some(d => d.id === rowsA[0].id));
  ok('removing it twice is 404', (await devDelete(mkReq(`/api/operator/devices/${rowsA[0].id}`, 'DELETE', null, jar), params(rowsA[0].id))).status === 404);
  // The removed device's browser: still signed in (nobody is signed out), but its cookie is no longer recognised.
  jar = { gr_operator: s1Session!, [DEVICE_COOKIE]: devTok! };
  const afterRm = await currentGet(mkReq('/api/operator/devices/current', 'GET', null, jar));
  const afterRmBody = await afterRm.json();
  ok('a removed device: its session still works, the name is gone', afterRm.status === 200 && afterRmBody.name === '' && afterRmBody.needsName === false, afterRmBody);
  ok('…and it cannot be named or renamed any more', (await currentPost(mkReq('/api/operator/devices/current', 'POST', { name: 'Back again' }, jar))).status === 404);
  // Next sign-in on it: works, and asks again (a new unnamed device).
  const s5 = await login(mkReq('/api/auth/login', 'POST', { email: staffA.email, password: 'right-password-1' }, { [DEVICE_COOKIE]: devTok! }));
  const s5Dev = cookieOut(s5, DEVICE_COOKIE);
  ok('sign-in with a removed device cookie still works', s5.status === 200 && !!cookieOut(s5, 'gr_operator'));
  ok('…and the next sign-in asks for a name again (new cookie, unnamed)', !!s5Dev && s5Dev !== devTok && (await prisma.operatorDevice.findUnique({ where: { tokenHash: hashToken(s5Dev!) } }))?.name === '');
  ok('…and the removed row stays removed', !!(await prisma.operatorDevice.findUniqueOrThrow({ where: { id: rowsA[0].id } })).revokedAt);

  // ── a browser already signed in before this shipped (no device cookie at all): the ribbon's read starts its device once ──
  const staffA3 = await prisma.courseStaff.create({ data: { courseId: courseA.id, name: 'Dev Staff Three', email: `${TAG}+staff3@t.local`, password: hash, active: true } });
  jar = { gr_operator: await signStaffToken({ staffId: staffA3.id, courseId: courseA.id, email: staffA3.email, sv: 0 }) };
  const adoptRes = await currentGet(mkReq('/api/operator/devices/current', 'GET', null, jar, MAC_CHROME, '198.51.100.250'));
  const adoptBody = await adoptRes.json();
  const adoptTok = cookieOut(adoptRes, DEVICE_COOKIE);
  const adoptRow = adoptTok ? await prisma.operatorDevice.findUnique({ where: { tokenHash: hashToken(adoptTok) } }) : null;
  ok('an already-signed-in browser with no device cookie gets an unnamed device on its first page load', adoptRes.status === 200 && adoptBody.needsName === true && !!adoptRow && adoptRow.courseId === courseA.id && adoptRow.staffId === staffA3.id && adoptRow.name === '', adoptBody);
  jar = { ...jar, [DEVICE_COOKIE]: adoptTok! };
  const again = await currentGet(mkReq('/api/operator/devices/current', 'GET', null, jar));
  jar = { gr_operator: jar.gr_operator };
  // The same login, cookie-less, from ANOTHER address within the minute: the cap is per person, so still one row.
  const dropped = await currentGet(mkReq('/api/operator/devices/current', 'GET', null, jar, MAC_CHROME, '198.51.100.249'));
  ok('two cookie-less loads by one login from two addresses within the minute make exactly one device (per person, not per address)', !cookieOut(dropped, DEVICE_COOKIE) && (await prisma.operatorDevice.count({ where: { staffId: staffA3.id } })) === 1);
  jar = { ...jar, [DEVICE_COOKIE]: adoptTok! };
  ok('…and the next load is the same device (no second row, no new cookie)', (await again.json()).needsName === true && !cookieOut(again, DEVICE_COOKIE) && (await prisma.operatorDevice.count({ where: { staffId: staffA3.id } })) === 1);

  // ── the ribbon's first-device write: at most 5 a day per person, even a minute apart ──
  const dayCodes: boolean[] = [];
  for (let i = 0; i < 6; i++) {
    await prisma.rateLimit.deleteMany({ where: { key: `device:adopt:${staffA3.id}` } }); // as if a minute had passed
    const r = await currentGet(mkReq('/api/operator/devices/current', 'GET', null, { gr_operator: jar.gr_operator }, MAC_CHROME, `198.51.100.${230 + i}`));
    dayCodes.push(!!cookieOut(r, DEVICE_COOKIE));
  }
  ok('…and at most 5 a day per person (the first adoption plus 4 more, then none)', JSON.stringify(dayCodes) === JSON.stringify([true, true, true, true, false, false])
    && (await prisma.operatorDevice.count({ where: { staffId: staffA3.id } })) === 5, dayCodes);

  // ── 'device:' caps fail CLOSED: a broken counter refuses, it never uncaps ──
  const realRaw = prisma.$queryRaw;
  (prisma as unknown as { $queryRaw: unknown }).$queryRaw = async () => { throw new Error('rate limit table down'); };
  const quietErr = console.error; console.error = () => {};
  const closedName = await rateLimit('device:name:probe', 1000, 3600);
  const closedAdopt = await rateLimit('device:adopt:probe', 1000, 60);
  const openLogin = await rateLimit('login:op:probe', 1000, 600);
  // The lib directly: the route's session read also uses $queryRaw, so it could not get this far with it broken.
  const closedRoute = await nameCurrentDevice(mkReq('/api/operator/devices/current', 'POST', {}, {}),
    { courseId: courseA.id, isStaff: true, operatorId: null, staffId: staffA3.id, actorId: staffA3.id, email: staffA3.email }, adoptTok, { name: 'While broken' });
  console.error = quietErr;
  (prisma as unknown as { $queryRaw: unknown }).$queryRaw = realRaw;
  ok('a device: key with a throwing counter is refused (fails closed); a login: key still fails open', !closedName && !closedAdopt && openLogin, { closedName, closedAdopt, openLogin });
  ok('…so naming while the counter is broken is refused (429) and stores nothing', !closedRoute.ok && closedRoute.status === 429 && (await prisma.operatorDevice.count({ where: { name: 'While broken' } })) === 0, closedRoute);

  // ── caps: 10 names or renames an hour per person, shared across the doors, then 429 ──
  await prisma.rateLimit.deleteMany({ where: { key: `device:name:${staffA3.id}` } });
  const capCodes: number[] = [];
  for (let i = 0; i < 12; i++) {
    const r = i % 2 ? await currentPost(mkReq('/api/operator/devices/current', 'POST', { name: `Desk ${i}` }, jar))
      : await devPatch(mkReq(`/api/operator/devices/${adoptRow!.id}`, 'PATCH', { name: `Desk ${i}` }, jar), params(adoptRow!.id));
    capCodes.push(r.status);
  }
  ok('the 11th name change in an hour is refused (429) across the step and rename', capCodes.slice(0, 10).every(c => c === 200) && capCodes.slice(10).every(c => c === 429), capCodes);
  ok('…and the refused one changed nothing', (await prisma.operatorDevice.findUniqueOrThrow({ where: { id: adoptRow!.id } })).name === 'Desk 9');

  // ── Admin → Security: dashboard devices have their own label and never push a failure off the recent list ──
  ok('Admin → Security labels the kind "Dashboard device"', KIND.dashboard_device?.[0] === 'Dashboard device');
  await securityEvent(mkReq('/api/auth/login', 'POST', {}, {}), { kind: 'signin_failed', surface: 'course', email: `${TAG}+marker@t.local`, detail: 'device-names marker failure' });
  const marker = await prisma.securityEvent.findFirstOrThrow({ where: { email: `${TAG}+marker@t.local` } });
  await prisma.rateLimit.deleteMany({ where: { key: `device:name:${opA.id}` } });
  jar = { gr_operator: ownerSession, [DEVICE_COOKIE]: ownerDev! };
  for (let i = 0; i < 150; i++) await devPatch(mkReq(`/api/operator/devices/${adoptRow!.id}`, 'PATCH', { name: `Burst ${i}` }, jar), params(adoptRow!.id));
  const sameIp = new NextRequest('http://localhost/x', { headers: { 'x-forwarded-for': '198.51.100.251' } });
  for (let i = 0; i < 150; i++) await securityEvent(sameIp, { kind: 'dashboard_device', surface: 'course', accountId: opA.id, detail: `burst ${i}` });
  const overview = await securityOverview();
  ok('150 renames and 150 dashboard_device events never push a signin_failed off Admin → Security\'s recent list',
    overview.recent.some(r => r.kind === 'signin_failed' && r.detail === marker.detail), overview.recent.filter(r => r.kind === 'dashboard_device').length);
  ok('…dashboard devices show at most 20 there', overview.recent.filter(r => r.kind === 'dashboard_device').length <= 20);
  ok('…and they do not spend the address\'s event cap (all 150 recorded)', (await prisma.securityEvent.count({ where: { accountId: opA.id, kind: 'dashboard_device', detail: { startsWith: 'burst ' } } })) === 150);
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'secev:' }, AND: { key: { contains: '198.51.100.' } } } });

  // ── a failed sign-in never touches devices ──
  const before = await prisma.operatorDevice.count();
  const bad = await login(mkReq('/api/auth/login', 'POST', { email: staffA.email, password: 'wrong' }, {}));
  ok('a wrong password: 401, no device cookie, no row', bad.status === 401 && !cookieOut(bad, DEVICE_COOKIE) && (await prisma.operatorDevice.count()) === before);
  const unknown = await login(mkReq('/api/auth/login', 'POST', { email: `${TAG}+nobody@t.local`, password: 'whatever' }, {}));
  ok('an unknown email answers exactly as a wrong password (no device cookie either way)', unknown.status === 401 && !cookieOut(unknown, DEVICE_COOKIE) && JSON.stringify(await unknown.json()) === JSON.stringify({ error: 'Invalid credentials' }));

  // ── naming must never block access: a device write that throws leaves the response as it was ──
  const origCreate = prisma.operatorDevice.create;
  (prisma.operatorDevice as unknown as { create: unknown }).create = async () => { throw new Error('db down'); };
  const quiet = console.error; console.error = () => {};
  const res = nextServer.NextResponse.json({ success: true });
  await noteSignInDevice(mkReq('/api/auth/login', 'POST', {}, {}), res, { staffId: staffA.id, courseId: courseA.id });
  console.error = quiet;
  (prisma.operatorDevice as unknown as { create: unknown }).create = origCreate;
  ok('a failing device write never throws and sets no cookie', res.status === 200 && !cookieOut(res, DEVICE_COOKIE));

  // ── unauthenticated ──
  jar = {};
  ok('every device route refuses no session (401)', (await currentGet(mkReq('/api/operator/devices/current', 'GET', null, {}))).status === 401
    && (await currentPost(mkReq('/api/operator/devices/current', 'POST', { name: 'x' }, {}))).status === 401
    && (await listGet(mkReq('/api/operator/devices', 'GET', null, {}))).status === 401
    && (await devPatch(mkReq('/api/operator/devices/x', 'PATCH', { name: 'x' }, {}), params('x'))).status === 401
    && (await devDelete(mkReq('/api/operator/devices/x', 'DELETE', null, {}), params('x'))).status === 401);

  // ── source guards ──
  for (const f of ['src/app/api/operator/devices/route.ts', 'src/app/api/operator/devices/current/route.ts', 'src/app/api/operator/devices/[id]/route.ts']) {
    const s = read(f);
    const handlers = (s.match(/export async function (GET|POST|PATCH|DELETE)/g) ?? []).length;
    ok(`${f.replace('src/app/api/operator/', '')}: every handler resolves the session and gates with requirePermission`, handlers > 0
      && (s.match(/resolveDashboardSession\(\)/g) ?? []).length === handlers && (s.match(/requirePermission\(session, /g) ?? []).length === handlers);
  }
  for (const f of ['src/app/api/auth/login/route.ts', 'src/app/api/auth/2fa/verify/route.ts', 'src/app/api/auth/reset-password/route.ts', 'src/app/api/setup/use/route.ts']) {
    ok(`${f.split('/').slice(-3, -1).join('/')}: a sign-in notes its device`, read(f).includes('await noteSignInDevice(req, res, '));
  }
  const lib = read('src/lib/operator-device.ts');
  ok('the device cookie is httpOnly', /httpOnly: true/.test(lib));
  ok('noteSignInDevice swallows every error (naming never blocks a sign-in)', /export async function noteSignInDevice[\s\S]*?\{\s*try \{[\s\S]*?\} catch \(e\) \{/.test(lib));
  const side = read('src/components/OperatorSidebar.tsx');
  ok('the ribbon puts the name in #677\'s one .op-band-device slot, right after .op-band-id, with no colour of its own',
    side.includes('<span className="op-band-device">{deviceLabel}</span>') && (side.match(/className="op-band-device/g) ?? []).length === 1
    && /<\/div>\s*<span className="op-band-device">\{deviceLabel\}<\/span>/.test(side) && !/text-white\/\d+/.test(side.slice(side.indexOf('const deviceLabel'), side.indexOf('async function switchCourse'))));

  await cleanup();
  await prisma.$disconnect();
  console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });
