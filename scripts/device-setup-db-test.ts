// #802 (Beast 2026-12-18): pair and install a device in one flow on the device itself, against a database through the
// real routes:
//   - POST /api/counter/pair with pin 'shared' on a counter with no PIN: paired, the counter's shared PIN comes back
//     ONCE in the answer (no-store), never in a security event or the cookie; with installed:true the device reads
//     Installed; this browser's own dashboard device is released (it is a counter now); the owner is signed out here;
//   - the same counter again: "use its PIN" (pinKept, no PIN); pin 'new': a new PIN, the old one stops;
//   - without `pin` nothing about PINs changes (Team → Counters' old call); only the owner pairs (a manager and another
//     course's counter are refused);
//   - GET /api/operator/devices/setup: the owner's list from real rows (counter devices with Installed / In browser,
//     the owner's own devices), owner only, this course only; no Windows download while it is switched off;
//   - the device reports the app itself: the PIN pad's ?app=1, the ribbon's ?app=1 and POST { installed: true }.
// Run: npx tsx scripts/device-setup-db-test.ts   (needs DATABASE_URL — a local Postgres, never prod)
import { NextRequest, NextResponse } from 'next/server';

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
import { setCounterModeForTests } from '../src/lib/counter-mode';
import { signToken, signStaffToken } from '../src/lib/auth';
import { hashToken } from '../src/lib/token-hash';
import { pinMatches } from '../src/lib/counter-pin';
import { ALL_KEYS } from '../src/lib/staff-permissions';
import { COUNTER_DEVICE_COOKIE } from '../src/lib/counter-session';
import { DEVICE_COOKIE, noteSignInDevice } from '../src/lib/operator-device';
import { setupFacts } from '../src/lib/course-golive';
import { POST as countersPost } from '../src/app/api/operator/counters/route';
import { POST as pairPost } from '../src/app/api/counter/pair/route';
import { GET as setupDevicesGet } from '../src/app/api/operator/devices/setup/route';
import { GET as padGet } from '../src/app/api/counter/pad/route';
import { GET as currentGet, POST as currentPost } from '../src/app/api/operator/devices/current/route';

const TAG = 'devsetup802';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const RUN = Math.floor(Math.random() * 200) + 1;
let ipN = 0;
const as = (cookies: Record<string, string>, url: string, method = 'GET', body?: unknown) => {
  jar = Object.fromEntries(Object.entries(cookies).filter(([, v]) => v));
  const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  return new NextRequest(`http://localhost${url}`, {
    method, ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `198.18.${RUN}.${(ipN++ % 240) + 1}`, 'user-agent': 'test-browser', ...(cookie ? { cookie } : {}) },
  });
};
type Out = { status: number; body: Record<string, unknown>; res: Response };
const call = async (res: Promise<Response | undefined> | Response): Promise<Out> => { const r = (await res)!; const text = await r.text(); let body: Record<string, unknown> = {}; try { body = JSON.parse(text); } catch { /* none */ } return { status: r.status, body, res: r }; };
const setCookie = (r: Response, name: string) => (r.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]).find(c => c.startsWith(name + '='))?.slice(name.length + 1);

async function cleanup() {
  const courses = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.securityEvent.deleteMany({ where: { ip: { startsWith: `198.18.${RUN}.` } } });
  await prisma.rateLimit.deleteMany({ where: { key: { contains: `198.18.${RUN}.` } } });
  await prisma.counterDevice.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.counterPerson.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.counter.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.operatorDevice.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.courseSetup.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

(async () => {
  await cleanup();
  setCounterModeForTests(true);
  delete process.env.DESKTOP_DOWNLOAD_ON;
  const op = await prisma.courseOperator.create({ data: { name: 'Owner', email: `${TAG}@t.local`, password: 'x', emailVerified: true, onboardingStep: 3 } });
  const course = await prisma.course.create({ data: { name: 'Devices GC', slug: `${TAG}-a`, operatorId: op.id, timezone: 'UTC', setup: { create: {} } } });
  const opB = await prisma.courseOperator.create({ data: { name: 'Owner B', email: `${TAG}-b@t.local`, password: 'x', emailVerified: true, onboardingStep: 3 } });
  const courseB = await prisma.course.create({ data: { name: 'Other GC', slug: `${TAG}-b`, operatorId: opB.id, timezone: 'UTC' } });
  const mgr = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}-mgr@t.local`, password: 'x', name: 'Mo', preset: 'manager', permissions: ALL_KEYS, permissionsSetAt: new Date() } });
  const owner = { gr_operator: await signToken({ operatorId: op.id, email: op.email, sv: 0 }) };
  const ownerB = { gr_operator: await signToken({ operatorId: opB.id, email: opB.email, sv: 0 }) };
  const manager = { gr_operator: await signStaffToken({ staffId: mgr.id, courseId: course.id, email: mgr.email, sv: 0 }) };

  const add = async (ck: Record<string, string>, body: Record<string, unknown>) => (await call(countersPost(as(ck, '/api/operator/counters', 'POST', body)))).body;
  const snack = (await add(owner, { action: 'add_counter', name: 'Snack bar 1', tabs: ['shop'], takesCash: false })).counterId as string;
  const pro = (await add(owner, { action: 'add_counter', name: 'Pro shop 1', tabs: ['teesheet', 'shop'], takesCash: false })).counterId as string;
  const bCounter = (await add(ownerB, { action: 'add_counter', name: 'B bar', tabs: ['shop'], takesCash: false })).counterId as string;
  ok('counters made', !!snack && !!pro && !!bCounter);

  // The owner's own browser has a dashboard device (DEVICE-NAMES); pairing it makes it a counter, so it leaves "your own".
  const browserTok = 'a'.repeat(43);
  const browserDev = await prisma.operatorDevice.create({ data: { courseId: course.id, tokenHash: hashToken(browserTok), operatorId: op.id, browser: 'Chrome on Windows' } });

  // ── Refusals ──
  const mp = await call(pairPost(as(manager, '/api/counter/pair', 'POST', { counterId: snack, pin: 'shared' })));
  ok('a manager cannot pair (owner only), and no PIN is made', mp.status === 403 && !mp.body.pin && (await prisma.counterPerson.count({ where: { courseId: course.id } })) === 0, mp);
  const xp = await call(pairPost(as(owner, '/api/counter/pair', 'POST', { counterId: bCounter, pin: 'shared' })));
  ok('another course\'s counter → 404, no PIN made there', xp.status === 404 && (await prisma.counterPerson.count({ where: { courseId: courseB.id } })) === 0, xp);
  const md = await call(setupDevicesGet(as(manager, '/api/operator/devices/setup')));
  ok('the device list is the owner\'s alone: a manager gets 403', md.status === 403);

  // ── Pair + PIN, installed ──
  const t0 = new Date();
  const p1 = await call(pairPost(as({ ...owner, [DEVICE_COOKIE]: browserTok }, '/api/counter/pair', 'POST', { counterId: snack, name: 'Snack bar 1', installed: true, pin: 'shared' })));
  const pin1 = String(p1.body.pin ?? '');
  ok('paired: the counter\'s new shared PIN comes back once, 6 digits', p1.status === 200 && /^\d{6}$/.test(pin1) && p1.body.counter === 'Snack bar 1' && !p1.body.pinKept, p1.body);
  ok('…the answer is no-store', p1.res.headers.get('cache-control') === 'no-store');
  const devTok = setCookie(p1.res, COUNTER_DEVICE_COOKIE);
  ok('…the device cookie is set and the owner is signed out of this browser', !!devTok && setCookie(p1.res, 'gr_operator') === '');
  const shared1 = await prisma.counterPerson.findFirstOrThrow({ where: { courseId: course.id, counterId: snack, kind: 'shared', active: true } });
  ok('…the PIN is the counter\'s shared PIN (only its hash stored)', pinMatches(course.id, pin1, shared1.pinHash) && !JSON.stringify(shared1).includes(pin1));
  const dev1 = await prisma.counterDevice.findFirstOrThrow({ where: { courseId: course.id, counterId: snack, revokedAt: null } });
  ok('…installed: the device reads Installed', !!dev1.installedAt);
  const events = await prisma.securityEvent.findMany({ where: { createdAt: { gte: t0 }, ip: { startsWith: `198.18.${RUN}.` } } });
  ok('…the pairing still writes new_device; the PIN and the token are in no event', events.some(e => e.kind === 'new_device' && e.detail.includes(dev1.id)) && !events.some(e => JSON.stringify(e).includes(pin1) || JSON.stringify(e).includes(devTok!)), events.map(e => e.kind));
  ok('…the PIN\'s own event is written (access_changed)', events.some(e => e.kind === 'access_changed' && e.detail.includes('counter PIN added')));
  const releasedDev = await prisma.operatorDevice.findUniqueOrThrow({ where: { id: browserDev.id } });
  ok('…this browser left the owner\'s own devices (it is a counter now), with its event', !!releasedDev.revokedAt && events.some(e => e.kind === 'dashboard_device' && e.detail.includes(browserDev.id)));

  // ── The same counter again: use its PIN; then a new one ──
  const p2 = await call(pairPost(as(owner, '/api/counter/pair', 'POST', { counterId: snack, name: 'Snack bar 1b', pin: 'shared' })));
  ok('a counter that has its PIN: "use its PIN" (pinKept), no PIN in the answer, the PIN unchanged', p2.status === 200 && p2.body.pinKept === true && p2.body.pin === undefined && (await prisma.counterPerson.findUniqueOrThrow({ where: { id: shared1.id } })).pinHash === shared1.pinHash, p2.body);
  const p3 = await call(pairPost(as(owner, '/api/counter/pair', 'POST', { counterId: snack, name: 'Snack bar 1c', pin: 'new' })));
  const pin3 = String(p3.body.pin ?? '');
  const shared3 = await prisma.counterPerson.findUniqueOrThrow({ where: { id: shared1.id } });
  ok('"Show a new PIN": a new PIN comes back, the old one stops', p3.status === 200 && /^\d{6}$/.test(pin3) && pinMatches(course.id, pin3, shared3.pinHash) && !pinMatches(course.id, pin1, shared3.pinHash), p3.body);
  const pb = await call(pairPost(as(ownerB, '/api/counter/pair', 'POST', { counterId: bCounter, name: 'B tablet' })));
  const bTabletTok = setCookie(pb.res, COUNTER_DEVICE_COOKIE)!;
  const p4 = await call(pairPost(as(owner, '/api/counter/pair', 'POST', { counterId: pro, name: 'Pro tablet' })));
  ok('without `pin` nothing about PINs changes (Team → Counters\' old call): no PIN made for the Pro shop', p4.status === 200 && p4.body.pin === undefined && p4.body.pinKept === undefined && (await prisma.counterPerson.count({ where: { courseId: course.id, counterId: pro } })) === 0, p4.body);
  const proTok = setCookie(p4.res, COUNTER_DEVICE_COOKIE)!;

  // ── The owner's list, from real rows ──
  const ownApp = await prisma.operatorDevice.create({ data: { courseId: course.id, tokenHash: hashToken('b'.repeat(43)), operatorId: op.id, name: 'Jo phone', browser: 'Safari on iPhone' } });
  const ownLaptop = await prisma.operatorDevice.create({ data: { courseId: course.id, tokenHash: hashToken('e'.repeat(43)), operatorId: op.id, name: 'Office PC', browser: 'Chrome on Windows', lastSeenAt: new Date(Date.now() - 60_000) } });
  await prisma.operatorDevice.create({ data: { courseId: course.id, tokenHash: hashToken('c'.repeat(43)), staffId: mgr.id, name: 'Mo laptop', installedAt: new Date() } });
  const l1 = await call(setupDevicesGet(as(owner, '/api/operator/devices/setup')));
  type CD = { name: string; counter: string; installed: boolean };
  const cds = (l1.body.counterDevices ?? []) as CD[];
  const owns = (l1.body.ownDevices ?? []) as { label: string; installed: boolean }[];
  ok('the list: each working counter device with its counter and Installed / In browser', l1.status === 200 && cds.length === 4 && cds.filter(d => d.counter === 'Snack bar 1').length === 3 && cds.find(d => d.name === 'Pro tablet')?.installed === false && cds.some(d => d.counter === 'Snack bar 1' && d.installed), cds);
  ok('…plus the owner\'s own devices only (not a manager\'s, not the one paired as a counter)', owns.length === 2 && owns[0].label === 'Jo phone' && owns[1].label === 'Office PC' && owns.every(d => !d.installed), owns);
  ok('…the counters to pick from, with whether each has a PIN', JSON.stringify((l1.body.counters as { name: string; hasPin: boolean }[]).map(c => [c.name, c.hasPin])) === JSON.stringify([['Snack bar 1', true], ['Pro shop 1', false]]));
  ok('…no Windows download while it is switched off', l1.body.windowsDownload === null && l1.res.headers.get('cache-control') === 'no-store');
  const lb = await call(setupDevicesGet(as(ownerB, '/api/operator/devices/setup')));
  ok('another course\'s owner sees none of it (only its own tablet)', lb.status === 200 && JSON.stringify((lb.body.counterDevices as { name: string }[]).map(d => d.name)) === '["B tablet"]' && (lb.body.ownDevices as unknown[]).length === 0 && (lb.body.counters as { name: string }[]).every(c => c.name === 'B bar'));

  // ── The device reports the app itself ──
  await call(padGet(as({ [COUNTER_DEVICE_COOKIE]: proTok }, '/api/counter/pad')));
  ok('the PIN pad in the browser leaves it In browser', !(await prisma.counterDevice.findFirstOrThrow({ where: { tokenHash: hashToken(proTok) } })).installedAt);
  const pad = await call(padGet(as({ [COUNTER_DEVICE_COOKIE]: proTok }, '/api/counter/pad?app=1')));
  ok('the PIN pad running as the app (?app=1): the Pro tablet reads Installed', pad.body.paired === true && !!(await prisma.counterDevice.findFirstOrThrow({ where: { tokenHash: hashToken(proTok) } })).installedAt);
  await call(currentGet(as({ ...owner, [DEVICE_COOKIE]: 'e'.repeat(43) }, '/api/operator/devices/current?app=1')));
  ok('the owner\'s computer running as the app reads Installed…', !!(await prisma.operatorDevice.findUniqueOrThrow({ where: { id: ownLaptop.id } })).installedAt);
  const facts0 = (await setupFacts(course.id, { agreementsSigned: true, stripeActive: true }))!.progress!;
  ok('…but "Your own phone has the app" counts phones only: Can wait while the owner\'s phone runs in the browser', facts0.goLive.find(r => r.key === 'ownerApp')!.line === 'Can wait');
  await call(currentGet(as({ ...owner, [DEVICE_COOKIE]: 'b'.repeat(43) }, '/api/operator/devices/current?app=1')));
  ok('the dashboard\'s ribbon read running as the app (?app=1) records the owner\'s phone', !!(await prisma.operatorDevice.findUniqueOrThrow({ where: { id: ownApp.id } })).installedAt);
  const facts1 = (await setupFacts(course.id, { agreementsSigned: true, stripeActive: true }))!.progress!;
  ok('…and Go live\'s "Your own phone has the app" is Ready, from the device, no button', facts1.goLive.find(r => r.key === 'ownerApp')!.line === 'Ready');
  const other = await prisma.operatorDevice.create({ data: { courseId: course.id, tokenHash: hashToken('d'.repeat(43)), operatorId: op.id } });
  const cp = await call(currentPost(as({ ...owner, [DEVICE_COOKIE]: 'd'.repeat(43) }, '/api/operator/devices/current', 'POST', { installed: true })));
  ok('POST { installed: true } (the browser\'s own install accepted here) records this device only', cp.status === 200 && cp.body.success === true && !!(await prisma.operatorDevice.findUniqueOrThrow({ where: { id: other.id } })).installedAt);
  const cross = await call(currentPost(as({ ...ownerB, [DEVICE_COOKIE]: 'c'.repeat(43) }, '/api/operator/devices/current', 'POST', { installed: true })));
  ok('…another course\'s login can\'t mark this course\'s device', cross.body.success === false);

  // ── An email sign-in on a paired tablet (#794) starts no dashboard device: it never comes back as "your own" ──
  const signInRes = (cookies: Record<string, string>) => { const req = as(cookies, '/api/auth/login', 'POST', {}); const res = NextResponse.json({ ok: true }); return { req, res }; };
  const before = await prisma.operatorDevice.count({ where: { courseId: course.id } });
  const t1 = signInRes({ [COUNTER_DEVICE_COOKIE]: devTok! });
  await noteSignInDevice(t1.req, t1.res, { operatorId: op.id, courseId: course.id });
  const t2 = signInRes({ [COUNTER_DEVICE_COOKIE]: devTok!, [DEVICE_COOKIE]: browserTok });
  await noteSignInDevice(t2.req, t2.res, { staffId: mgr.id, courseId: course.id });
  ok('a sign-in (owner or staff) on a paired tablet starts and revives no dashboard device, and sets no device cookie', (await prisma.operatorDevice.count({ where: { courseId: course.id } })) === before && !setCookie(t1.res, DEVICE_COOKIE) && !setCookie(t2.res, DEVICE_COOKIE) && !!(await prisma.operatorDevice.findUniqueOrThrow({ where: { id: browserDev.id } })).revokedAt);
  const l2 = await call(setupDevicesGet(as(owner, '/api/operator/devices/setup')));
  ok('…so the tablet is still not one of the owner\'s own', l2.status === 200 && !(l2.body.ownDevices as { id: string }[]).some(d => d.id === browserDev.id) && (l2.body.ownDevices as unknown[]).length === 3);
  const t3 = signInRes({ [COUNTER_DEVICE_COOKIE]: bTabletTok });
  await noteSignInDevice(t3.req, t3.res, { operatorId: op.id, courseId: course.id });
  ok('another course\'s tablet cookie doesn\'t count: a normal browser gets its dashboard device', !!setCookie(t3.res, DEVICE_COOKIE) && (await prisma.operatorDevice.count({ where: { courseId: course.id } })) === before + 1);

  // ── Straight to Set up your devices: the first read makes the counters from setup's answers (as Team → Counters does) ──
  const opC = await prisma.courseOperator.create({ data: { name: 'Owner C', email: `${TAG}-c@t.local`, password: 'x', emailVerified: true, onboardingStep: 3 } });
  const courseC = await prisma.course.create({ data: { name: 'Answers GC', slug: `${TAG}-c`, operatorId: opC.id, timezone: 'UTC', setup: { create: { hasMemberships: false, runsEvents: false, countersAnswers: { runs: 'both', proShopRegisters: 2, snackBarRegisters: 1, payments: 'cash_card', floatCents: 15000, closeOut: 'bank', closeOutOther: '' } } } } });
  const mgrC = await prisma.courseStaff.create({ data: { courseId: courseC.id, email: `${TAG}-mgrc@t.local`, password: 'x', name: 'Cy', preset: 'manager', permissions: ALL_KEYS, permissionsSetAt: new Date() } });
  const ownerC = { gr_operator: await signToken({ operatorId: opC.id, email: opC.email, sv: 0 }) };
  const managerC = { gr_operator: await signStaffToken({ staffId: mgrC.id, courseId: courseC.id, email: mgrC.email, sv: 0 }) };
  const cCount = () => prisma.counter.count({ where: { courseId: courseC.id } });
  const mc = await call(setupDevicesGet(as(managerC, '/api/operator/devices/setup?first=1')));
  ok('a manager\'s first read is refused and makes no counters (owner only)', mc.status === 403 && (await cCount()) === 0, mc.body);
  const poll = await call(setupDevicesGet(as(ownerC, '/api/operator/devices/setup')));
  ok('a poll (not the first read) makes none', poll.status === 200 && (await cCount()) === 0 && poll.body.madeFromSetup === 0 && (poll.body.counters as unknown[]).length === 0, poll.body);
  const f1 = await call(setupDevicesGet(as(ownerC, '/api/operator/devices/setup?first=1')));
  ok('the owner\'s first read makes them from the answers, says how many, and lists them', f1.status === 200 && f1.body.madeFromSetup === 3 && (await cCount()) === 3 && (f1.body.counters as unknown[]).length === 3, f1.body);
  const f2 = await call(setupDevicesGet(as(ownerC, '/api/operator/devices/setup?first=1')));
  ok('…once: a second first read makes none', f2.status === 200 && f2.body.madeFromSetup === 0 && (await cCount()) === 3, f2.body);
  ok('…and only on that course', (await prisma.counter.count({ where: { courseId: course.id } })) === 2);

  await cleanup();
  setCounterModeForTests(null);
  console.log(failed ? `device-setup-db: ${failed} FAILED` : 'device-setup-db: all passed');
  await prisma.$disconnect();
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });
