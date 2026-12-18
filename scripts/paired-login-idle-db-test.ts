// #794 (Beast 2026-12-18): an email login (owner or staff) on a paired counter tablet ends after the same idle time as a
// PIN session, and only someone touching the screen (POST /api/counter/activity) renews it. Against a database,
// through the real sign-in routes (staff password, owner password + second factor) and the counter routes:
//   paired + idle past the limit = refused everywhere (routes, middleware); paired + recent activity = allowed;
//   unpaired = unchanged (7 days, sliding); background reads never renew; a removed tablet never locks out a normal
//   sign-in; a tablet login away from its tablet, or a 7-day login on a working tablet, is refused; the page's idle
//   lock ends the login with one counter_locked event; sign-in answers are the same as anywhere.
// Run: npx tsx scripts/paired-login-idle-db-test.ts
import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { decodeJwt } from 'jose';

let jar: Record<string, string> = {};
let sets: [string, string][] = [];
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers');
nextHeaders.headers = async () => new Headers({ 'user-agent': 'test-browser' });
nextHeaders.cookies = async () => ({
  get: (n: string) => (jar[n] ? { name: n, value: jar[n] } : undefined),
  getAll: () => Object.entries(jar).map(([name, value]) => ({ name, value })),
  has: (n: string) => n in jar,
  set: (n: string, v: string) => { sets.push([n, v]); },
});
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextServer = require('next/server');
nextServer.after = (task: unknown) => { void Promise.resolve(typeof task === 'function' ? (task as () => unknown)() : task).catch(() => {}); };

import { prisma } from '../src/lib/prisma';
import { setCounterModeForTests } from '../src/lib/counter-mode';
import { signToken, signStaffToken, signPendingTwoFactorToken, signPairedLoginToken, type DashboardSession } from '../src/lib/auth';
import { resolveDashboardSession, liveOperatorSession } from '../src/lib/session';
import { pairCounterDevice, revokeCounterDevice } from '../src/lib/counter-device';
import { COUNTER_DEVICE_COOKIE, COUNTER_SESSION_COOKIE, IDLE_MS, IDLE_GRACE_MS, MAX_SESSION_MS } from '../src/lib/counter-session';
import { PRESETS, type PermissionKey } from '../src/lib/staff-permissions';
import { middleware } from '../src/middleware';
import { POST as loginPost } from '../src/app/api/auth/login/route';
import { POST as verifyPost } from '../src/app/api/auth/2fa/verify/route';
import { POST as activityPost } from '../src/app/api/counter/activity/route';
import { POST as lockPost } from '../src/app/api/counter/lock/route';
import { GET as padGet } from '../src/app/api/counter/pad/route';
import { GET as myCourses } from '../src/app/api/operator/my-courses/route';
import { POST as pinPost } from '../src/app/api/counter/pin/route';
import { POST as countersPost } from '../src/app/api/operator/counters/route';
import { POST as changePasswordPost } from '../src/app/api/operator/change-password/route';

const TAG = 'pairedidletest';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const keysOf = (k: string) => PRESETS.find(p => p.key === k)!.keys as PermissionKey[];
const PW = 'Correct-horse-794';

let ipN = 0;
const RUN = Math.floor(Math.random() * 200) + 1;
const as = (cookies: Record<string, string>, url: string, method = 'GET', body?: unknown) => {
  jar = Object.fromEntries(Object.entries(cookies).filter(([, v]) => v));
  sets = [];
  const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  return new NextRequest(`http://localhost${url}`, {
    method, ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `198.19.${RUN}.${(ipN++ % 240) + 1}`, 'user-agent': 'test-browser', ...(cookie ? { cookie } : {}) },
  });
};
const setCookie = (res: Response, name: string): { value: string; raw: string } | null => {
  const raw = res.headers.getSetCookie().find(c => c.startsWith(`${name}=`));
  return raw ? { value: decodeURIComponent(raw.slice(name.length + 1).split(';')[0]), raw } : null;
};
const maxAge = (raw: string | undefined) => Number(/Max-Age=(\d+)/i.exec(raw ?? '')?.[1] ?? NaN);
const sessionFor = async (cookies: Record<string, string>) => { as(cookies, '/'); return resolveDashboardSession(); };
const cleared = (name: string) => sets.some(([n, v]) => n === name && v === '');
const mw = (cookies: Record<string, string>) => middleware(new NextRequest('http://localhost/dashboard', { headers: { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') } }));
const passes = (r: Response) => r.status === 200 && r.headers.get('x-middleware-next') === '1';
const redirectsTo = (r: Response, path: string) => r.status === 307 && (r.headers.get('location') ?? '').endsWith(path);

async function cleanup() {
  const courses = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  const staff = (await prisma.courseStaff.findMany({ where: { courseId: { in: courses } }, select: { id: true } })).map(s => s.id);
  const ops = (await prisma.courseOperator.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } })).map(o => o.id);
  await prisma.securityEvent.deleteMany({ where: { OR: [{ ip: { startsWith: `198.19.${RUN}.` } }, { accountId: { in: [...staff, ...ops] } }, { email: { startsWith: TAG } }] } });
  await prisma.rateLimit.deleteMany({ where: { key: { contains: `198.19.${RUN}.` } } });
  await prisma.operatorDevice.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.counterDevice.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.counterPerson.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.setupLink.deleteMany({ where: { courseId: { in: courses } } }).catch(() => {});
  await prisma.counter.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

(async () => {
  setCounterModeForTests(true);
  await cleanup();
  const hash = await bcrypt.hash(PW, 4);
  const op = await prisma.courseOperator.create({ data: { name: 'Owner', email: `${TAG}-owner@t.local`, password: hash, emailVerified: true, onboardingStep: 3 } });
  const course = await prisma.course.create({ data: { name: 'Paired GC', slug: `${TAG}-a`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '9', holes: 18, timezone: 'UTC' } });
  const mgr = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}-mgr@t.local`, password: hash, name: 'Manager', permissions: keysOf('manager'), permissionsSetAt: new Date() } });
  const counter = await prisma.counter.create({ data: { courseId: course.id, name: 'Pro shop', kind: 'pro_shop', tabs: ['teesheet', 'shop'] } });
  const counter2 = await prisma.counter.create({ data: { courseId: course.id, name: 'Snack bar', kind: 'snack_bar', tabs: ['shop'] } });
  const owner = { courseId: course.id, isStaff: false, operatorId: op.id, actorId: op.id, actorLabel: op.email };
  const p1 = await pairCounterDevice(null, owner, { counterId: counter.id });
  const p2 = await pairCounterDevice(null, owner, { counterId: counter2.id });
  if (!p1.ok || !p2.ok) throw new Error('pairing failed');
  const DEV = p1.token, DEV2 = p2.token;
  const T = { [COUNTER_DEVICE_COOKIE]: DEV };

  const staffSignIn = (cookies: Record<string, string>, password = PW, email = mgr.email) => loginPost(as(cookies, '/api/auth/login', 'POST', { email, password }));

  // ── unpaired: exactly as before ──
  const plain = await staffSignIn({});
  const plainCk = setCookie(plain, 'gr_operator');
  const plainClaims = plainCk ? decodeJwt(plainCk.value) : {};
  ok('unpaired: a staff sign-in sets the 7-day login (Max-Age 604800), no tablet claim', plain.status === 200 && maxAge(plainCk?.raw) === 604800 && plainClaims.cd === undefined && (plainClaims.exp! - plainClaims.iat!) === 7 * 86400, { status: plain.status, raw: plainCk?.raw });
  const plainSess = await sessionFor({ gr_operator: plainCk!.value });
  ok('unpaired: it resolves as before, with no cookie cleared', plainSess?.staffId === mgr.id && !plainSess.counter && sets.length === 0);
  ok('unpaired: middleware lets it open pages', passes(await mw({ gr_operator: plainCk!.value })));
  const oldPlain = await signStaffToken({ staffId: mgr.id, courseId: course.id, email: mgr.email, sv: 0 });
  // An old 7-day token (iat 4 days ago) still slides: the refresh is untouched for unpaired logins.
  const { SignJWT } = await import('jose');
  const key = new TextEncoder().encode(process.env.JWT_SECRET || 'dev-secret-change-me');
  const fourDays = Math.floor(Date.now() / 1000) - 4 * 86400;
  const agedPlain = await new SignJWT({ type: 'staff', staffId: mgr.id, courseId: course.id, email: mgr.email, sv: 0 }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt(fourDays).setExpirationTime(fourDays + 7 * 86400).sign(key);
  await sessionFor({ gr_operator: agedPlain });
  ok('unpaired: a 4-day-old login is still renewed by the sliding refresh', sets.some(([n, v]) => n === 'gr_operator' && !!v));
  const plainAct = await activityPost(as({ gr_operator: oldPlain }, '/api/counter/activity', 'POST'));
  ok('unpaired: the activity ping renews nothing for a normal login (401, no cookie)', plainAct.status === 401 && !setCookie(plainAct, 'gr_operator'));
  as({ gr_operator: plainCk!.value }, '/api/operator/my-courses');
  const plainMy = await (await myCourses()).json();
  ok('unpaired: my-courses gives no tablet idle limit', plainMy.tabletLogin === null && plainMy.isStaff === true);
  const plainLock = await lockPost(as({ gr_operator: plainCk!.value }, '/api/counter/lock', 'POST', { reason: 'idle' }));
  ok('unpaired: Lock leaves a normal email login alone', !setCookie(plainLock, 'gr_operator') && (await prisma.securityEvent.count({ where: { kind: 'counter_locked', accountId: mgr.id } })) === 0);

  // ── paired: the staff sign-in on the tablet is the tablet's ──
  const wrong = await staffSignIn(T, 'nope');
  const unknown = await staffSignIn(T, PW, `${TAG}-nobody@t.local`);
  const wrongBody = await wrong.json(); const unknownBody = await unknown.json();
  ok('paired: a wrong password and an unknown email answer the same as anywhere (401, no cookie)', wrong.status === 401 && unknown.status === 401 && wrongBody.error === unknownBody.error && !setCookie(wrong, 'gr_operator') && !setCookie(unknown, 'gr_operator'));
  await prisma.courseStaff.update({ where: { id: mgr.id }, data: { lockoutUntil: null, failedLoginAttempts: 0 } });
  const t0 = Date.now();
  const onTab = await staffSignIn(T);
  const tabCk = setCookie(onTab, 'gr_operator');
  const tabClaims = tabCk ? decodeJwt(tabCk.value) : {};
  ok('paired: the staff sign-in sets a login bound to this tablet (cd = the device), cookie Max-Age 450', onTab.status === 200 && tabClaims.cd === p1.deviceId && typeof tabClaims.st === 'number' && maxAge(tabCk?.raw) === (IDLE_MS + IDLE_GRACE_MS) / 1000, { raw: tabCk?.raw, tabClaims });
  ok('…expiring 7 minutes 30 seconds after sign-in', Math.abs(tabClaims.exp! * 1000 - (t0 + IDLE_MS + IDLE_GRACE_MS)) < 3000, tabClaims);
  ok('…and the sign-in is recorded (signin_ok)', (await prisma.securityEvent.count({ where: { kind: 'signin_ok', accountId: mgr.id } })) >= 2);
  const TL = { ...T, gr_operator: tabCk!.value };
  const tabSess = await sessionFor(TL);
  ok('paired + recent sign-in = allowed: it is that staff login', tabSess?.staffId === mgr.id && !tabSess.counter);
  ok('paired: middleware lets it open pages', passes(await mw(TL)));
  as(TL, '/api/operator/my-courses');
  const tabMy = await (await myCourses()).json();
  ok('paired: my-courses gives the rail the idle limit (7 minutes) and ping interval', tabMy.tabletLogin?.idleMs === IDLE_MS && tabMy.tabletLogin?.activityEveryMs > 0);
  const tabPad = await (await padGet(as(TL, '/api/counter/pad'))).json();
  ok('paired: the pad says this tablet has an email login (signedIn), not a PIN session', tabPad.paired === true && tabPad.signedIn === true && tabPad.unlocked === false);

  // ── recent activity keeps it; idle past the limit refuses it ──
  const mgrLogin: DashboardSession = { kind: 'staff', staffId: mgr.id, courseId: course.id, email: mgr.email, sv: 0 };
  const now = Date.now();
  const at = (msAgo: number) => new Date(now - msAgo);
  // Signed in 20 minutes ago, last renewed 6 minutes ago (expires 1.5 minutes from now): still allowed.
  const recent = await signPairedLoginToken({ ...mgrLogin, cd: p1.deviceId, st: now - 20 * 60_000 }, at(6 * 60_000), now - 6 * 60_000 + IDLE_MS + IDLE_GRACE_MS);
  ok('paired + activity 6 minutes ago = allowed', (await sessionFor({ ...T, gr_operator: recent }))?.staffId === mgr.id);
  // Renewed 8 minutes ago: past 7 minutes + 30 seconds.
  const idle = await signPairedLoginToken({ ...mgrLogin, cd: p1.deviceId, st: now - 20 * 60_000 }, at(8 * 60_000), now - 8 * 60_000 + IDLE_MS + IDLE_GRACE_MS);
  ok('paired + idle past the limit = refused (no session at all)', (await sessionFor({ ...T, gr_operator: idle })) === null);
  as({ ...T, gr_operator: idle }, '/');
  ok('…and liveOperatorSession refuses it too (the routes that need no course)', (await liveOperatorSession()) === null);
  as({ ...T, gr_operator: idle }, '/api/operator/my-courses');
  ok('…my-courses is 401', (await myCourses()).status === 401);
  ok('…middleware sends the tablet to its PIN pad', redirectsTo(await mw({ ...T, gr_operator: idle }), '/dashboard/counter'));
  const idleAct = await activityPost(as({ ...T, gr_operator: idle }, '/api/counter/activity', 'POST'));
  ok('…and a late activity ping cannot bring it back (401, no cookie)', idleAct.status === 401 && !setCookie(idleAct, 'gr_operator'));

  // The activity ping renews it from now.
  const act = await activityPost(as({ ...T, gr_operator: recent }, '/api/counter/activity', 'POST'));
  const renewed = setCookie(act, 'gr_operator');
  const renewedClaims = renewed ? decodeJwt(renewed.value) : {};
  ok('the activity ping renews it: 7.5 minutes from now, same login, same tablet, same sign-in time, cookie Max-Age 450', act.status === 200 && renewedClaims.staffId === mgr.id && renewedClaims.cd === p1.deviceId && renewedClaims.st === now - 20 * 60_000 && Math.abs(renewedClaims.exp! * 1000 - (Date.now() + IDLE_MS + IDLE_GRACE_MS)) < 3000 && maxAge(renewed?.raw) === 450, renewedClaims);

  // ── background reads never renew it ──
  // Renewed 6 minutes ago, so far past half its life (the sliding refresh's trigger for a normal login).
  for (const [label, run] of [
    ['a route resolving the session', async () => { await sessionFor({ ...T, gr_operator: recent }); return null; }],
    ['my-courses (the rail)', async () => { as({ ...T, gr_operator: recent }, '/api/operator/my-courses'); return myCourses(); }],
    ['the pad check every 30 seconds', async () => padGet(as({ ...T, gr_operator: recent }, '/api/counter/pad'))],
  ] as const) {
    const res = await run();
    ok(`background reads don't renew: ${label} sets no gr_operator`, !sets.some(([n]) => n === 'gr_operator') && !(res && setCookie(res, 'gr_operator')));
  }

  // ── the 12-hour cap, as a PIN session ──
  const old = await signPairedLoginToken({ ...mgrLogin, cd: p1.deviceId, st: now - MAX_SESSION_MS - 60_000 }, at(60_000), now + 6 * 60_000);
  ok('a tablet login 12 hours after sign-in is refused even with recent activity', (await sessionFor({ ...T, gr_operator: old })) === null && cleared('gr_operator'));

  // ── away from its tablet, or a 7-day login on a working tablet ──
  ok('a tablet login without the tablet\'s device cookie is refused and cleared', (await sessionFor({ gr_operator: recent })) === null && cleared('gr_operator'));
  ok('a tablet login with another tablet\'s device cookie is refused', (await sessionFor({ [COUNTER_DEVICE_COOKIE]: DEV2, gr_operator: recent })) === null);
  ok('a 7-day login in a browser with a working device cookie is refused and cleared', (await sessionFor({ ...T, gr_operator: oldPlain })) === null && cleared('gr_operator'));
  ok('…and middleware sends that browser to its PIN pad', redirectsTo(await mw({ ...T, gr_operator: oldPlain }), '/dashboard/counter'));
  const ownerPlain = await signToken({ operatorId: op.id, email: op.email, sv: 0 });
  ok('…the owner\'s 7-day login too', (await sessionFor({ ...T, gr_operator: ownerPlain })) === null);

  // ── the page's idle lock ──
  const justIdle = await signPairedLoginToken({ ...mgrLogin, cd: p1.deviceId, st: now - 10 * 60_000 }, at(IDLE_MS + 10_000), now - 10_000);
  const lock1 = await lockPost(as({ ...T, gr_operator: justIdle }, '/api/counter/lock', 'POST', { reason: 'idle' }));
  const lockCk = setCookie(lock1, 'gr_operator');
  const ev = await prisma.securityEvent.findMany({ where: { kind: 'counter_locked', accountId: mgr.id } });
  ok('the idle lock ends the tablet login (cookie cleared), even just past its expiry', lock1.status === 200 && lockCk?.value === '' && /Max-Age=0/i.test(lockCk.raw));
  ok('…and writes one counter_locked event naming the login, "after 7 minutes idle", no token in it', ev.length === 1 && ev[0].email === mgr.email && /email sign-in on a counter tablet signed out after 7 minutes idle/.test(ev[0].detail ?? '') && !(ev[0].detail ?? '').includes(DEV), ev);
  await lockPost(as(T, '/api/counter/lock', 'POST', { reason: 'idle' }));
  ok('…a repeat with the cookie gone writes nothing more', (await prisma.securityEvent.count({ where: { kind: 'counter_locked', accountId: mgr.id } })) === 1);
  ok('…and the tablet with no login goes to its PIN pad', redirectsTo(await mw(T), '/dashboard/counter'));

  // ── owner: password, then the second factor, on the tablet ──
  const code = '482913';
  await prisma.courseOperator.update({ where: { id: op.id }, data: { twoFactorCode: `email:${await bcrypt.hash(code, 4)}`, twoFactorCodeExpiry: new Date(Date.now() + 5 * 60_000), twoFactorAttempts: 0 } });
  const pending = await signPendingTwoFactorToken({ operatorId: op.id });
  const ownerIn = await verifyPost(as({ ...T, gr_2fa_pending: pending }, '/api/auth/2fa/verify', 'POST', { code }));
  const ownerCk = setCookie(ownerIn, 'gr_operator');
  const ownerClaims = ownerCk ? decodeJwt(ownerCk.value) : {};
  ok('owner on the tablet: the second factor still decides, then the login is the tablet\'s (cd, Max-Age 450)', ownerIn.status === 200 && ownerClaims.type === 'operator' && ownerClaims.operatorId === op.id && ownerClaims.cd === p1.deviceId && maxAge(ownerCk?.raw) === 450, { status: ownerIn.status, raw: ownerCk?.raw });
  const ownerSess = await sessionFor({ ...T, gr_operator: ownerCk!.value });
  ok('…and it is the owner (every key) while used', !!ownerSess && !ownerSess.isStaff && ownerSess.operatorId === op.id);
  const ownerLogin: DashboardSession = { kind: 'operator', operatorId: op.id, email: op.email, sv: 0 };
  const ownerIdle = await signPairedLoginToken({ ...ownerLogin, cd: p1.deviceId, st: now - 20 * 60_000 }, at(8 * 60_000), now - 30_000);
  ok('…and refused once idle past the limit', (await sessionFor({ ...T, gr_operator: ownerIdle })) === null);

  // ── one session on a tablet at a time (review of #798) ──
  const ownerPlainCk = { gr_operator: await signToken({ operatorId: op.id, email: op.email, sv: 0 }) };
  const addPin = await countersPost(as(ownerPlainCk, '/api/operator/counters', 'POST', { action: 'add_pin', kind: 'shared', counterId: counter.id }));
  const pinCode = (await addPin.json()).pin as string;
  ok('(a shared PIN for the pro shop)', addPin.status === 200 && /^\d{6}$/.test(pinCode ?? ''));
  const pinIn = async (cookies: Record<string, string>) => { const r = await pinPost(as(cookies, '/api/counter/pin', 'POST', { pin: pinCode })); return { r, session: setCookie(r, COUNTER_SESSION_COOKIE)?.value ?? '', op: setCookie(r, 'gr_operator') }; };
  // A tablet email login is live; someone types a right PIN on the pad.
  const liveTab = await signPairedLoginToken({ ...mgrLogin, cd: p1.deviceId, st: now - 60_000 }, new Date(), Date.now() + IDLE_MS);
  const beforePin = await prisma.securityEvent.count({ where: { kind: 'counter_locked', accountId: mgr.id } });
  const byPin = await pinIn({ ...T, gr_operator: liveTab });
  ok('a right PIN while a tablet email login is open clears gr_operator', byPin.r.status === 200 && !!byPin.session && byPin.op?.value === '' && /Max-Age=0/i.test(byPin.op.raw), { status: byPin.r.status, op: byPin.op?.raw });
  const afterPinSess = await sessionFor({ ...T, [COUNTER_SESSION_COOKIE]: byPin.session });
  ok('…so the browser resolves as the PIN\'s counter session, not the email login', !!afterPinSess?.counter && afterPinSess.staffId === null && afterPinSess.counter.deviceId === p1.deviceId);
  ok('…and the email login\'s end is recorded (counter_locked, "signed out by a PIN on the pad")', (await prisma.securityEvent.count({ where: { kind: 'counter_locked', accountId: mgr.id, detail: { contains: 'signed out by a PIN on the pad' } } })) === 1 && (await prisma.securityEvent.count({ where: { kind: 'counter_locked', accountId: mgr.id } })) === beforePin + 1);
  // A PIN session is open; someone signs in with email on the tablet.
  const openPin = await pinIn(T);
  ok('(a PIN session is open on the tablet)', !!(await sessionFor({ ...T, [COUNTER_SESSION_COOKIE]: openPin.session }))?.counter);
  const emailOver = await staffSignIn({ ...T, [COUNTER_SESSION_COOKIE]: openPin.session });
  const overCtr = setCookie(emailOver, COUNTER_SESSION_COOKIE);
  ok('an email sign-in on the tablet ends its PIN session on the server and clears gr_counter', emailOver.status === 200 && overCtr?.value === '' && (await prisma.counterDevice.findUniqueOrThrow({ where: { id: p1.deviceId } })).sessionHash === null);
  ok('…so the old PIN cookie no longer opens anything (Sign out can\'t fall back to it)', (await sessionFor({ ...T, [COUNTER_SESSION_COOKIE]: openPin.session })) === null);
  ok('…and that is recorded (counter_locked, by an email sign-in)', (await prisma.securityEvent.count({ where: { kind: 'counter_locked', detail: { contains: `counter locked by an email sign-in on this tablet, device ${p1.deviceId}` } } })) === 1);

  // ── Lock writes its event only for a login still live on its own tablet ──
  const lockedBefore = await prisma.securityEvent.count({ where: { kind: 'counter_locked', accountId: mgr.id } });
  const stale = await signPairedLoginToken({ ...mgrLogin, cd: p1.deviceId, st: now - 30 * 60_000 }, at(20 * 60_000), now - 5 * 60_000);
  const staleLock = await lockPost(as({ ...T, gr_operator: stale }, '/api/counter/lock', 'POST', { reason: 'idle' }));
  ok('Lock with a tablet login expired minutes ago clears it but writes no event', setCookie(staleLock, 'gr_operator')?.value === '' && (await prisma.securityEvent.count({ where: { kind: 'counter_locked', accountId: mgr.id } })) === lockedBefore);
  const otherLock = await lockPost(as({ [COUNTER_DEVICE_COOKIE]: DEV2, gr_operator: liveTab }, '/api/counter/lock', 'POST', { reason: 'button' }));
  ok('Lock with a live tablet login but another tablet\'s device cookie writes no event', setCookie(otherLock, 'gr_operator')?.value === '' && (await prisma.securityEvent.count({ where: { kind: 'counter_locked', accountId: mgr.id } })) === lockedBefore);

  // ── change-password on the tablet keeps the sign-in time (the 12-hour cap doesn't restart) ──
  const ownerSt = now - 3 * 60 * 60_000;
  const ownerTab = await signPairedLoginToken({ ...ownerLogin, cd: p1.deviceId, st: ownerSt }, new Date(), Date.now() + IDLE_MS);
  const cp = await changePasswordPost(as({ ...T, gr_operator: ownerTab }, '/api/operator/change-password', 'POST', { currentPassword: PW, newPassword: 'Another-strong-794!' }));
  const cpCk = setCookie(cp, 'gr_operator');
  const cpClaims = cpCk ? decodeJwt(cpCk.value) : {};
  ok('change-password on a tablet: still the tablet\'s login, with its first sign-in time kept', cp.status === 200 && cpClaims.cd === p1.deviceId && cpClaims.st === ownerSt && maxAge(cpCk?.raw) === 450, { status: cp.status, cpClaims });

  // ── a removed tablet never locks out a normal sign-in ──
  await revokeCounterDevice(null, owner, p1.deviceId);
  ok('a tablet login whose tablet was removed is refused, its dead device cookie cleared', (await sessionFor({ ...T, gr_operator: recent })) === null && cleared('gr_operator') && cleared(COUNTER_DEVICE_COOKIE));
  const afterRemoved = await staffSignIn(T);
  const arCk = setCookie(afterRemoved, 'gr_operator');
  const arDev = setCookie(afterRemoved, COUNTER_DEVICE_COOKIE);
  ok('signing in on a removed tablet is a normal 7-day login, and the dead device cookie is cleared', afterRemoved.status === 200 && maxAge(arCk?.raw) === 604800 && decodeJwt(arCk!.value).cd === undefined && arDev?.value === '', { raw: arCk?.raw, dev: arDev?.raw });
  const arSess = await sessionFor({ ...T, gr_operator: arCk!.value });
  ok('…and a normal login with a stale device cookie still works (the cookie is cleared, nothing refused)', arSess?.staffId === mgr.id && !cleared('gr_operator') && cleared(COUNTER_DEVICE_COOKIE));
  // Unused for 14 days (the device's own rule) counts as removed.
  await prisma.counterDevice.update({ where: { id: p2.deviceId }, data: { lastUsedAt: new Date(Date.now() - 15 * 86400_000) } });
  const unusedIn = await staffSignIn({ [COUNTER_DEVICE_COOKIE]: DEV2 });
  ok('signing in with a device cookie unused 14 days is a normal 7-day login', unusedIn.status === 200 && maxAge(setCookie(unusedIn, 'gr_operator')?.raw) === 604800);

  // ── tokens: a tablet claim can't be half-made ──
  const half = await new SignJWT({ type: 'staff', staffId: mgr.id, courseId: course.id, email: mgr.email, sv: 0, cd: 'x' }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('7d').sign(key);
  ok('a token with a tablet claim but no sign-in time is refused', (await sessionFor({ gr_operator: half })) === null);

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });
