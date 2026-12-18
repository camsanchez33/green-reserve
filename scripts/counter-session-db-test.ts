// COUNTER-MODE part 3, against a database, through the real routes: Team → Counters (owner only, counters made from
// setup once), pairing a tablet (owner only; the owner is signed out of it), the PIN pad (one answer for every PIN that
// doesn't open), the counter session (re-checked on every request: device, live session, person, linked login), what a
// counter session may and may not reach (refunds, cancel, no-show, settings, team, revenue for a staff PIN), the idle
// limit and Lock, and isolation between courses. Email logins are checked to work exactly as before.
// Run: npx tsx scripts/counter-session-db-test.ts
import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { SignJWT } from 'jose';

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
import { resolveDashboardSession } from '../src/lib/session';
import { setDashboardLogin } from '../src/lib/paired-login';
import { counterStaffPermissions, PIN_WRONG } from '../src/lib/counter-pin';
import { COUNTER_DEVICE_COOKIE, COUNTER_SESSION_COOKIE, IDLE_MS, IDLE_GRACE_MS, MAX_SESSION_MS, readCounterSessionToken, signCounterSession } from '../src/lib/counter-session';
import { ALL_KEYS, PRESETS, type PermissionKey } from '../src/lib/staff-permissions';
import { recorderOf, senderTagOf } from '../src/lib/actor';
import { KIND } from '../src/app/admin/security/logic';
import { middleware } from '../src/middleware';
import { GET as countersGet, POST as countersPost } from '../src/app/api/operator/counters/route';
import { POST as pairPost } from '../src/app/api/counter/pair/route';
import { GET as padGet } from '../src/app/api/counter/pad/route';
import { POST as pinPost } from '../src/app/api/counter/pin/route';
import { POST as activityPost } from '../src/app/api/counter/activity/route';
import { POST as lockPost } from '../src/app/api/counter/lock/route';
import { GET as myCourses } from '../src/app/api/operator/my-courses/route';
import { PATCH as bookingsPatch } from '../src/app/api/operator/bookings/route';
import { PATCH as shopSalesPatch, GET as shopSalesGet } from '../src/app/api/operator/shop-sales/route';
import { GET as moneyOverview } from '../src/app/api/operator/money/overview/route';
import { PATCH as settingsPatch } from '../src/app/api/operator/settings/route';
import { GET as teamGet } from '../src/app/api/operator/team/route';
import { GET as devicesCurrentGet, POST as devicesCurrentPost } from '../src/app/api/operator/devices/current/route';
import { GET as membersGet, POST as membersPost, PATCH as membersPatch, DELETE as membersDelete } from '../src/app/api/operator/members/route';
import { GET as payGet, POST as payPost, PATCH as payPatch } from '../src/app/api/operator/members/pay/route';
import { POST as tiersPost, PATCH as tiersPatch } from '../src/app/api/operator/tiers/route';
import { POST as residentsPost, PATCH as residentsPatch } from '../src/app/api/operator/residents/route';
import { stripe } from '../src/lib/stripe';
import { todayIn } from '../src/lib/course-time';

// Stripe stubbed as scripts/dues-payment-db-test.ts does: a typed card and the card reader, on the course's account.
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || 'sk_test_fake';
type PI = { id: string; amount: number; status: string; account: string; payment_method_types: string[]; application_fee_amount?: number; key: string; metadata: Record<string, string> };
const intents = new Map<string, PI>();
const readers = new Map<string, { id: string; location: string; account: string; status: string; device_type: string; action: { type: string; status: string; process_payment_intent: { payment_intent: string } } | null }>();
const st = stripe as unknown as Record<string, Record<string, unknown>>;
st.paymentIntents.create = async (p: { amount: number; payment_method_types: string[]; application_fee_amount?: number; metadata: Record<string, string> }, o: { stripeAccount: string; idempotencyKey: string }) => {
  const found = [...intents.values()].find(x => x.key === o.idempotencyKey); if (found) return { ...found };
  const pi: PI = { id: `pi_ctr_${intents.size + 1}`, amount: p.amount, status: 'requires_payment_method', account: o.stripeAccount, payment_method_types: p.payment_method_types, application_fee_amount: p.application_fee_amount, key: o.idempotencyKey, metadata: p.metadata ?? {} };
  intents.set(pi.id, pi); return { ...pi };
};
st.paymentIntents.retrieve = async (id: string) => ({ ...intents.get(id)! });
st.paymentIntents.cancel = async (id: string) => { const pi = intents.get(id)!; pi.status = 'canceled'; return { ...pi }; };
st.paymentIntents.confirm = async (id: string) => { const pi = intents.get(id)!; pi.status = 'succeeded'; return { ...pi }; };
st.customers.create = async () => ({ id: `cus_${Math.random().toString(36).slice(2, 8)}` });
st.paymentMethods.attach = async () => ({});
st.paymentMethods.create = async () => ({ id: `pm_clone_${Math.random().toString(36).slice(2, 8)}` });
const terminalStub = stripe.terminal as unknown as Record<string, Record<string, unknown>>;
terminalStub.readers.retrieve = async (id: string, _p: unknown, o: { stripeAccount: string }) => {
  const r = readers.get(id); if (!r || r.account !== o.stripeAccount) throw new Stripe.errors.StripeInvalidRequestError({ message: 'No such reader', type: 'invalid_request_error' } as never);
  return { ...r };
};
terminalStub.readers.processPaymentIntent = async (id: string, p: { payment_intent: string }) => { const r = readers.get(id)!; r.action = { type: 'process_payment_intent', status: 'in_progress', process_payment_intent: { payment_intent: p.payment_intent } }; return { ...r }; };
terminalStub.readers.cancelAction = async (id: string) => { const r = readers.get(id)!; r.action = null; return { ...r }; };

const TAG = 'ctrsesstest';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const secrets: string[] = [];
const keysOf = (k: string) => PRESETS.find(p => p.key === k)!.keys as PermissionKey[];

let ipN = 0;
const RUN = Math.floor(Math.random() * 200) + 1;
/** A request carrying these cookies; the same cookies are what next/headers' cookies() reads (the jar). */
const as = (cookies: Record<string, string>, url: string, method = 'GET', body?: unknown) => {
  jar = Object.fromEntries(Object.entries(cookies).filter(([, v]) => v));
  const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  return new NextRequest(`http://localhost${url}`, {
    method, ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `198.18.${RUN}.${(ipN++ % 240) + 1}`, 'user-agent': 'test-browser', ...(cookie ? { cookie } : {}) },
  });
};
const setCookie = (res: Response, name: string): { value: string; raw: string } | null => {
  const raw = res.headers.getSetCookie().find(c => c.startsWith(`${name}=`));
  return raw ? { value: decodeURIComponent(raw.slice(name.length + 1).split(';')[0]), raw } : null;
};
const sessionFor = async (cookies: Record<string, string>) => { as(cookies, '/'); return resolveDashboardSession(); };
/** #794: `login` (a gr_operator cookie) as it is set when that person signs in on the tablet holding `device`. */
const onTablet = async (device: string, login: Record<string, string>): Promise<Record<string, string>> => {
  const res = NextResponse.json({});
  await setDashboardLogin(as({ [COUNTER_DEVICE_COOKIE]: device }, '/api/auth/login', 'POST'), res, login.gr_operator);
  return { gr_operator: setCookie(res, 'gr_operator')!.value };
};

async function cleanup() {
  const courses = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  const people = (await prisma.counterPerson.findMany({ where: { courseId: { in: courses } }, select: { id: true } })).map(p => p.id);
  const staff = (await prisma.courseStaff.findMany({ where: { courseId: { in: courses } }, select: { id: true } })).map(s => s.id);
  const ops = (await prisma.courseOperator.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } })).map(o => o.id);
  await prisma.securityEvent.deleteMany({ where: { OR: [{ ip: { startsWith: `198.18.${RUN}.` } }, { accountId: { in: [...people, ...staff, ...ops] } }] } });
  await prisma.rateLimit.deleteMany({ where: { key: { contains: `198.18.${RUN}.` } } });
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.courseMembership.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.membershipTier.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.courseResident.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.registerOpen.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.counterDevice.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.counterPerson.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.counter.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.courseSetup.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

async function seed(n: string) {
  const op = await prisma.courseOperator.create({ data: { name: `Owner ${n}`, email: `${TAG}-${n}@t.local`, password: 'x', emailVerified: true, onboardingStep: 3 } });
  const course = await prisma.course.create({ data: { name: `Counter GC ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '9', holes: 18, timezone: 'UTC' } });
  const mgr = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}-${n}-mgr@t.local`, password: 'x', name: `Manager ${n}`, permissions: keysOf('manager'), permissionsSetAt: new Date() } });
  const desk = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}-${n}-desk@t.local`, password: 'x', name: `Desk ${n}`, permissions: keysOf('front_desk'), permissionsSetAt: new Date() } });
  return {
    course, op, mgr, desk,
    ownerCookie: { gr_operator: await signToken({ operatorId: op.id, email: op.email, sv: 0 }) },
    mgrCookie: { gr_operator: await signStaffToken({ staffId: mgr.id, courseId: course.id, email: mgr.email, sv: 0 }) },
    deskCookie: { gr_operator: await signStaffToken({ staffId: desk.id, courseId: course.id, email: desk.email, sv: 0 }) },
  };
}

(async () => {
  setCounterModeForTests(true); // counter mode switched on for this run (lib/counter-mode; off in production until part 4c)
  await cleanup();
  const A = await seed('a');
  const B = await seed('b');
  const C = await seed('c');
  await prisma.courseSetup.create({ data: { courseId: C.course.id, hasMemberships: true, runsEvents: false, countersAnswers: { runs: 'both', proShopRegisters: 2, snackBarRegisters: 1, payments: 'cash_card', floatCents: 15000, closeOut: 'bank', closeOutOther: '' } } });

  // ── pure ──
  ok('the counter_locked event has words in Admin → Security', !!KIND.counter_locked?.[0]);
  const fakeCounter = { isStaff: true, staffId: null, operatorId: null, actorLabel: 'counter:p1', counter: {} };
  const fakeStaff = { isStaff: true, staffId: 's1', operatorId: null, actorLabel: 'a@b.c' };
  const fakeOwner = { isStaff: false, staffId: null, operatorId: 'o1', actorLabel: 'o@b.c' };
  ok('older "who" strings are unchanged for email logins', recorderOf(fakeStaff) === 's1' && recorderOf(fakeOwner) === 'operator:o1' && senderTagOf(fakeStaff) === 'staff:s1' && senderTagOf(fakeOwner) === 'op:o1');
  ok('…and a counter session is its counter:<id> label', recorderOf(fakeCounter) === 'counter:p1' && senderTagOf(fakeCounter) === 'counter:p1');

  // ── Team → Counters: owner only; made from setup once ──
  for (const [who, ck] of [['manager', C.mgrCookie], ['front desk', C.deskCookie]] as const) {
    const r = await countersGet(as(ck, '/api/operator/counters'));
    ok(`Counters: a ${who} login is refused (403)`, r.status === 403, r.status);
  }
  ok('Counters: no counters were made by a refused visit', (await prisma.counter.count({ where: { courseId: C.course.id } })) === 0);
  const [g1, g2] = await Promise.all([countersGet(as(C.ownerCookie, '/api/operator/counters')), countersGet(as(C.ownerCookie, '/api/operator/counters'))]);
  const made = await prisma.counter.findMany({ where: { courseId: C.course.id }, orderBy: { name: 'asc' } });
  const b1 = await g1.json(); const b2 = await g2.json();
  ok('Counters: the owner\'s first visit makes them from setup once, even two at once (Pro shop 1, Pro shop 2, Snack bar)', g1.status === 200 && g2.status === 200 && made.map(c => c.name).join('|') === 'Pro shop 1|Pro shop 2|Snack bar' && b1.madeFromSetup + b2.madeFromSetup === 3, { names: made.map(c => c.name), m: [b1.madeFromSetup, b2.madeFromSetup] });
  ok('…with the answers\' cash and tabs (pro shop: tee sheet, register, memberships; snack bar: register)', made[0].takesCash && made[0].overnightCashCents === 15000 && made[0].tabs.join() === 'teesheet,shop,members' && made[2].tabs.join() === 'shop');
  await prisma.counter.updateMany({ where: { courseId: C.course.id }, data: { archivedAt: new Date() } });
  const g3 = await (await countersGet(as(C.ownerCookie, '/api/operator/counters'))).json();
  ok('…and never again once the owner has archived them all', g3.madeFromSetup === 0 && g3.counters.length === 0 && (await prisma.counter.count({ where: { courseId: C.course.id } })) === 3);

  const add = async (ck: Record<string, string>, body: Record<string, unknown>) => { const r = await countersPost(as(ck, '/api/operator/counters', 'POST', body)); return { status: r.status, body: await r.json(), cache: r.headers.get('cache-control') }; };
  const mgrAdd = await add(A.mgrCookie, { action: 'add_counter', name: 'X', tabs: ['shop'] });
  ok('Counters: a manager cannot add a counter (403)', mgrAdd.status === 403);
  const pro = await add(A.ownerCookie, { action: 'add_counter', name: 'Pro shop', tabs: ['teesheet', 'shop'], takesCash: true, overnightCashCents: 20000 });
  const snack = await add(A.ownerCookie, { action: 'add_counter', name: 'Snack bar', tabs: ['shop'], takesCash: false });
  const bPro = await add(B.ownerCookie, { action: 'add_counter', name: 'Pro shop', tabs: ['teesheet', 'shop'] });
  ok('Counters: the owner adds counters', pro.status === 200 && snack.status === 200 && bPro.status === 200);
  const proId = pro.body.counterId as string, snackId = snack.body.counterId as string, bProId = bPro.body.counterId as string;

  const proShared = await add(A.ownerCookie, { action: 'add_pin', kind: 'shared', counterId: proId });
  const snackShared = await add(A.ownerCookie, { action: 'add_pin', kind: 'shared', counterId: snackId });
  const sam = await add(A.ownerCookie, { action: 'add_pin', kind: 'person', name: 'Sam' });
  const mgrPin = await add(A.ownerCookie, { action: 'add_pin', kind: 'person', staffId: A.mgr.id });
  const ownerPin = await add(A.ownerCookie, { action: 'add_pin', kind: 'person', operatorId: A.op.id });
  const bPin = await add(B.ownerCookie, { action: 'add_pin', kind: 'person', name: 'Bea' });
  const pins = [proShared, snackShared, sam, mgrPin, ownerPin, bPin];
  ok('Counters: PINs are given (6 digits) and the answer is no-store', pins.every(p => p.status === 200 && /^\d{6}$/.test(p.body.pin) && /no-store/.test(p.cache ?? '')), pins.map(p => p.status));
  for (const p of pins) secrets.push(p.body.pin);
  const mgrPinAdd = await add(A.mgrCookie, { action: 'add_pin', kind: 'person', name: 'Zed' });
  ok('Counters: a manager cannot give a PIN (403)', mgrPinAdd.status === 403);
  const crossPin = await add(A.ownerCookie, { action: 'add_pin', kind: 'shared', counterId: bProId });
  ok('Counters: another course\'s counter is not found (404)', crossPin.status === 404);
  const list = await (await countersGet(as(A.ownerCookie, '/api/operator/counters'))).json();
  ok('Counters: the list never carries a PIN or a hash', !secrets.some(s => JSON.stringify(list).includes(s)) && !JSON.stringify(list).includes('pinHash'));

  // ── pairing: the owner only, on the tablet itself ──
  const mgrPair = await pairPost(as(A.mgrCookie, '/api/counter/pair', 'POST', { counterId: proId }));
  const deskPair = await pairPost(as(A.deskCookie, '/api/counter/pair', 'POST', { counterId: proId }));
  ok('pairing: a manager and a front desk login are refused (403)', mgrPair.status === 403 && deskPair.status === 403);
  ok('…and no device was made', (await prisma.counterDevice.count({ where: { courseId: A.course.id } })) === 0);
  const crossPair = await pairPost(as(A.ownerCookie, '/api/counter/pair', 'POST', { counterId: bProId }));
  ok('pairing: another course\'s counter is not found (404)', crossPair.status === 404);
  const paired = await pairPost(as(A.ownerCookie, '/api/counter/pair', 'POST', { counterId: proId, name: 'Pro shop iPad' }));
  const dev = setCookie(paired, COUNTER_DEVICE_COOKIE);
  const opCleared = setCookie(paired, 'gr_operator');
  const pairedBody = await paired.text();
  ok('pairing: the owner pairs this browser (200) and gets an httpOnly device cookie', paired.status === 200 && !!dev?.value && /HttpOnly/i.test(dev.raw) && /SameSite=lax/i.test(dev.raw), paired.status);
  ok('…and is signed out of this browser (gr_operator cleared)', !!opCleared && opCleared.value === '' && /Max-Age=0/i.test(opCleared.raw));
  ok('…the token is in the cookie only, never the body', !pairedBody.includes(dev!.value));
  secrets.push(dev!.value);
  const devRow = await prisma.counterDevice.findFirstOrThrow({ where: { courseId: A.course.id } });
  ok('…a new_device security event, with no token', (await prisma.securityEvent.count({ where: { kind: 'new_device', detail: { contains: devRow.id } } })) === 1);
  const pairB = await pairPost(as(B.ownerCookie, '/api/counter/pair', 'POST', { counterId: bProId }));
  const devB = setCookie(pairB, COUNTER_DEVICE_COOKIE)!.value;
  secrets.push(devB);
  const pairSnack = await pairPost(as(A.ownerCookie, '/api/counter/pair', 'POST', { counterId: snackId }));
  const devSnack = setCookie(pairSnack, COUNTER_DEVICE_COOKIE)!.value;
  secrets.push(devSnack);

  // ── the PIN pad ──
  const T = { [COUNTER_DEVICE_COOKIE]: dev!.value };
  const padNone = await (await padGet(as({}, '/api/counter/pad'))).json();
  const padA = await (await padGet(as(T, '/api/counter/pad'))).json();
  ok('pad: no device cookie is not a counter tablet', padNone.paired === false && padNone.gone === false);
  ok('pad: a paired tablet shows its course and its name, locked', padA.paired === true && padA.course === 'Counter GC a' && padA.counter === 'Pro shop iPad' && padA.unlocked === false && padA.landing === '/dashboard', padA);
  // The pad locks at the 5th wrong PIN in 24 hours (lib/counter-pin, tested in counter-db-test): this test types
  // several wrong ones on purpose, so it clears the tablet's misses between its steps.
  const clearMisses = () => prisma.counterPinMiss.deleteMany({ where: { device: { courseId: { in: [A.course.id, B.course.id] } } } });
  const pin = async (cookies: Record<string, string>, p: string) => { const r = await pinPost(as(cookies, '/api/counter/pin', 'POST', { pin: p })); return { status: r.status, body: await r.json(), session: setCookie(r, COUNTER_SESSION_COOKIE)?.value ?? '' }; };
  const wrongs = [await pin(T, '000000'), await pin(T, bPin.body.pin), await pin(T, snackShared.body.pin), await pin(T, 'abc')];
  ok('pad: a wrong PIN, another course\'s PIN, another counter\'s shared PIN and junk all get the one answer (401)', wrongs.every(w => w.status === 401 && w.body.error === PIN_WRONG && !w.session && Object.keys(w.body).join() === 'error'), wrongs);
  const crossDev = await pin({ [COUNTER_DEVICE_COOKIE]: devB }, sam.body.pin);
  ok('pad: course A\'s PIN on course B\'s tablet does not open (401)', crossDev.status === 401 && crossDev.body.error === PIN_WRONG);
  await clearMisses();
  const noDev = await pin({}, sam.body.pin);
  ok('pad: a PIN with no paired device is refused (410)', noDev.status === 410 && !noDev.session);

  // ── a counter-staff PIN ──
  const samIn = await pin(T, sam.body.pin);
  ok('pad: a right PIN opens (200), lands on the counter\'s first tab and sets a session cookie', samIn.status === 200 && samIn.body.landing === '/dashboard' && !!samIn.session, samIn);
  secrets.push(samIn.session);
  const S = { ...T, [COUNTER_SESSION_COOKIE]: samIn.session };
  const s = await sessionFor(S);
  ok('session: a counter-staff PIN is a staff session with Front desk limited to the counter\'s tabs, no login of its own',
    !!s?.counter && s.isStaff && s.operatorId === null && s.staffId === null && s.email === '' && s.courseId === A.course.id
    && JSON.stringify([...s.permissions].sort()) === JSON.stringify([...counterStaffPermissions(['teesheet', 'shop'])].sort()) && s.counter.pin === 'staff', s);
  ok('session: its actor is the counter person (counter:<id>)', s?.actorId === sam.body.personId && s?.actorLabel === `counter:${sam.body.personId}` && s?.actorName === 'Sam');
  ok('session: no refund, cancel, no-show or Revenue key', !['money.refund', 'money.refund_rounds', 'shop.return', 'sheet.cancel', 'sheet.no_show', 'money.payments', 'settings.edit'].some(k => s?.permissions.includes(k as PermissionKey)));
  const mc = await (await myCourses()).json();
  ok('my-courses: the rail gets the counter, the PIN kind and its tabs (no ids, no token)', mc.isStaff === true && mc.counter?.name === 'Pro shop iPad' && mc.counter.pin === 'staff' && mc.counter.tabs.join() === 'teesheet,shop' && mc.counter.idleMs === IDLE_MS && !JSON.stringify(mc).includes(devRow.id), mc);
  const padUnlocked = await (await padGet(as(S, '/api/counter/pad'))).json();
  ok('pad: says unlocked while the session lives', padUnlocked.unlocked === true);
  const cur = await (await devicesCurrentGet(as(S, '/api/operator/devices/current'))).json();
  ok('ribbon: the counter tablet shows its counter device name (counterDeviceName wired)', cur.name === 'Pro shop iPad' && cur.counter === true, cur);
  ok('ribbon: a counter session cannot rename a device (403)', (await devicesCurrentPost(as(S, '/api/operator/devices/current', 'POST', { name: 'Hacked' }))).status === 403);

  const refused = async (label: string, res: Promise<Response | undefined>) => { const r = await res; ok(`staff PIN refused: ${label} (403)`, r?.status === 403, r?.status); };
  await refused('cancel a booking', bookingsPatch(as(S, '/api/operator/bookings', 'PATCH', { id: 'none', action: 'cancel' })));
  await refused('mark a no-show', bookingsPatch(as(S, '/api/operator/bookings', 'PATCH', { id: 'none', action: 'no_show' })));
  await refused('undo a no-show (still coming)', bookingsPatch(as(S, '/api/operator/bookings', 'PATCH', { id: 'none', action: 'still_coming' })));
  await refused('refund a round', bookingsPatch(as(S, '/api/operator/bookings', 'PATCH', { id: 'none', action: 'refund_round' })));
  await refused('refund a shop sale (typed amount)', shopSalesPatch(as(S, '/api/operator/shop-sales', 'PATCH', { id: 'none', action: 'refund', amountCents: 100 })));
  await refused('return shop items', shopSalesPatch(as(S, '/api/operator/shop-sales', 'PATCH', { id: 'none', action: 'refund', lines: [{ id: 'x', quantity: 1 }] })));
  await refused('Revenue', moneyOverview());
  await refused('Settings', settingsPatch(as(S, '/api/operator/settings', 'PATCH', { name: 'Hacked' })));
  await refused('Team', teamGet(as(S, '/api/operator/team')));
  await refused('Team → Counters', countersGet(as(S, '/api/operator/counters')));
  await refused('pairing a tablet', pairPost(as(S, '/api/counter/pair', 'POST', { counterId: proId })));
  const checkin = await bookingsPatch(as(S, '/api/operator/bookings', 'PATCH', { id: 'none', action: 'checkin' }));
  ok('staff PIN allowed: check-in passes its permission (not 401/403)', checkin.status !== 401 && checkin.status !== 403, checkin.status);
  const sales = await shopSalesGet(as(S, '/api/operator/shop-sales'));
  ok('staff PIN allowed: the register\'s sales (200)', sales?.status === 200, sales?.status);
  ok('Course name unchanged by the refused settings write', (await prisma.course.findUniqueOrThrow({ where: { id: A.course.id } })).name === 'Counter GC a');

  // Snack bar: Register only, so no tee sheet keys.
  const snackIn = await pin({ [COUNTER_DEVICE_COOKIE]: devSnack }, snackShared.body.pin);
  const sn = await sessionFor({ [COUNTER_DEVICE_COOKIE]: devSnack, [COUNTER_SESSION_COOKIE]: snackIn.session });
  ok('snack bar shared PIN: lands on the Register with shop keys only', snackIn.body.landing === '/dashboard/shop' && !!sn && sn.permissions.every(k => k.startsWith('shop.')) && sn.permissions.includes('shop.sell') && sn.counter?.pin === 'staff', sn?.permissions);
  ok('snack bar: the pro shop\'s shared PIN does not open it', (await pin({ [COUNTER_DEVICE_COOKIE]: devSnack }, proShared.body.pin)).status === 401);

  // ── manager and owner PINs ──
  const mgrIn = await pin(T, mgrPin.body.pin);
  const M = { ...T, [COUNTER_SESSION_COOKIE]: mgrIn.session };
  const m = await sessionFor(M);
  ok('manager PIN: that login\'s permissions, still a staff session, actor counter:<id>', !!m && m.counter?.pin === 'login' && m.isStaff && m.staffId === null && JSON.stringify([...m.permissions].sort()) === JSON.stringify([...keysOf('manager')].sort()) && m.actorLabel === `counter:${mgrPin.body.personId}` && m.actorName === 'Manager a', m?.permissions.length);
  ok('a new PIN on the tablet ends the session before it (one session per tablet)', (await sessionFor(S)) === null);
  await refused('manager PIN: Team', teamGet(as(M, '/api/operator/team')));
  await refused('manager PIN: pairing', pairPost(as(M, '/api/counter/pair', 'POST', { counterId: proId })));
  await refused('manager PIN: Team → Counters', countersGet(as(M, '/api/operator/counters')));
  const mgrMoney = await moneyOverview();
  ok('manager PIN allowed: Revenue (200)', mgrMoney.status === 200, mgrMoney.status);
  await prisma.courseStaff.update({ where: { id: A.mgr.id }, data: { active: false, disabledAt: new Date() } });
  ok('manager PIN: disabling the manager\'s login ends the session at once', (await sessionFor(M)) === null);
  ok('…and their PIN no longer opens', (await pin(T, mgrPin.body.pin)).status === 401);
  await clearMisses();
  await prisma.courseStaff.update({ where: { id: A.mgr.id }, data: { active: true, disabledAt: null } });

  const ownIn = await pin(T, ownerPin.body.pin);
  const O = { ...T, [COUNTER_SESSION_COOKIE]: ownIn.session };
  const o = await sessionFor(O);
  ok('owner PIN: every key, but still a staff session (no operatorId)', !!o && o.counter?.pin === 'owner' && o.isStaff && o.operatorId === null && o.permissions.length === ALL_KEYS.length);
  await refused('owner PIN: Team', teamGet(as(O, '/api/operator/team')));
  await refused('owner PIN: pairing', pairPost(as(O, '/api/counter/pair', 'POST', { counterId: proId })));
  await refused('owner PIN: Team → Counters', countersGet(as(O, '/api/operator/counters')));

  // ── idle, renewal, the 12-hour cap ──
  const samIn2 = await pin(T, sam.body.pin);
  const S2 = { ...T, [COUNTER_SESSION_COOKIE]: samIn2.session };
  const claims = (await readCounterSessionToken(samIn2.session))!;
  const now = Date.now();
  const stale = await signCounterSession(claims, new Date(now - IDLE_MS - IDLE_GRACE_MS - 1000));
  ok('idle: a session not renewed for 7 minutes (plus grace) no longer resolves', (await sessionFor({ ...T, [COUNTER_SESSION_COOKIE]: stale })) === null);
  const fresh = await signCounterSession(claims, new Date(now - IDLE_MS + 60_000));
  ok('idle: one renewed 6 minutes ago still does', !!(await sessionFor({ ...T, [COUNTER_SESSION_COOKIE]: fresh })));
  const act = await activityPost(as(S2, '/api/counter/activity', 'POST'));
  const renewed = setCookie(act, COUNTER_SESSION_COOKIE);
  ok('activity: renews the session cookie for another 7 minutes', act.status === 200 && !!renewed?.value && /HttpOnly/i.test(renewed.raw));
  const actStale = await activityPost(as({ ...T, [COUNTER_SESSION_COOKIE]: stale }, '/api/counter/activity', 'POST'));
  ok('activity: an idle-expired session cannot be renewed (401)', actStale.status === 401 && !setCookie(actStale, COUNTER_SESSION_COOKIE));
  const old = await signCounterSession({ ...claims, startedAt: now - MAX_SESSION_MS - 1000 }, new Date(now - 1000));
  ok('a session ends 12 hours after its PIN, however it is renewed', (await readCounterSessionToken(old)) === null && (await sessionFor({ ...T, [COUNTER_SESSION_COOKIE]: old })) === null);
  ok('a session cookie with another device\'s cookie does not resolve', (await sessionFor({ [COUNTER_DEVICE_COOKIE]: devB, [COUNTER_SESSION_COOKIE]: samIn2.session })) === null);
  const forged = await signCounterSession({ ...claims, personId: bPin.body.personId }, new Date());
  ok('a session naming another course\'s person on this tablet does not resolve', (await sessionFor({ ...T, [COUNTER_SESSION_COOKIE]: forged })) === null);

  // ── Lock (button and idle) ──
  const lockedRes = await lockPost(as(S2, '/api/counter/lock', 'POST', { reason: 'button' }));
  ok('Lock: clears the session cookie', lockedRes.status === 200 && setCookie(lockedRes, COUNTER_SESSION_COOKIE)?.value === '');
  ok('Lock: a kept copy of the cookie is dead on the server too', (await sessionFor(S2)) === null);
  ok('Lock: one counter_locked event', (await prisma.securityEvent.count({ where: { kind: 'counter_locked', accountId: sam.body.personId, detail: { contains: 'locked with Lock' } } })) === 1);
  await lockPost(as(S2, '/api/counter/lock', 'POST', { reason: 'button' }));
  ok('Lock: a second Lock of the same session writes nothing more', (await prisma.securityEvent.count({ where: { kind: 'counter_locked', accountId: sam.body.personId } })) === 1);
  const samIn3 = await pin(T, sam.body.pin);
  const c3 = (await readCounterSessionToken(samIn3.session))!;
  const idleTok = await signCounterSession(c3, new Date(Date.now() - IDLE_MS - IDLE_GRACE_MS - 5000));
  await lockPost(as({ ...T, [COUNTER_SESSION_COOKIE]: idleTok }, '/api/counter/lock', 'POST', { reason: 'idle' }));
  ok('idle lock: recorded even though the idle limit already passed, and the session is gone', (await prisma.securityEvent.count({ where: { kind: 'counter_locked', accountId: sam.body.personId, detail: { contains: '7 minutes idle' } } })) === 1
    && (await prisma.counterDevice.findUniqueOrThrow({ where: { id: devRow.id } })).sessionHash === null);

  // ── PIN reset and removal, device removal, archive: each ends a live session at once ──
  const samIn4 = await pin(T, sam.body.pin);
  const S4 = { ...T, [COUNTER_SESSION_COOKIE]: samIn4.session };
  ok('(a live session again)', !!(await sessionFor(S4)));
  const reset = await add(A.ownerCookie, { action: 'reset_pin', personId: sam.body.personId });
  secrets.push(reset.body.pin);
  ok('a PIN reset ends the person\'s live session', (await sessionFor(S4)) === null);
  ok('…the old PIN no longer opens, the new one does', (await pin(T, sam.body.pin)).status === 401 && (await pin(T, reset.body.pin)).status === 200);
  await clearMisses();
  const samIn5 = await pin(T, reset.body.pin);
  const S5 = { ...T, [COUNTER_SESSION_COOKIE]: samIn5.session };
  await add(A.ownerCookie, { action: 'remove_pin', personId: sam.body.personId });
  ok('removing a person\'s PIN ends their live session', (await sessionFor(S5)) === null);
  const proIn = await pin(T, proShared.body.pin);
  const P = { ...T, [COUNTER_SESSION_COOKIE]: proIn.session };
  ok('(the shared PIN opens)', !!(await sessionFor(P)));
  const bRemove = await add(B.ownerCookie, { action: 'remove_device', deviceId: devRow.id });
  ok('another course\'s owner cannot remove this tablet (404) and it keeps working', bRemove.status === 404 && !!(await sessionFor(P)));
  const rm = await add(A.ownerCookie, { action: 'remove_device', deviceId: devRow.id });
  ok('the owner removes the tablet (200): its session ends at once', rm.status === 200 && (await sessionFor(P)) === null);
  const padGone = await padGet(as(T, '/api/counter/pad'));
  ok('…its pad says removed and clears its cookie', (await padGone.json()).gone === true && setCookie(padGone, COUNTER_DEVICE_COOKIE)?.value === '');
  ok('…and no PIN opens on it (410)', (await pin(T, proShared.body.pin)).status === 410);
  const snackLive = { [COUNTER_DEVICE_COOKIE]: devSnack, [COUNTER_SESSION_COOKIE]: (await pin({ [COUNTER_DEVICE_COOKIE]: devSnack }, snackShared.body.pin)).session };
  ok('(the snack bar is open)', !!(await sessionFor(snackLive)));
  await add(A.ownerCookie, { action: 'archive_counter', counterId: snackId });
  ok('archiving a counter ends its tablet\'s session at once', (await sessionFor(snackLive)) === null);

  // ── re-pairing a browser that is already a tablet removes its old pairing ──
  const pro2 = await add(A.ownerCookie, { action: 'add_counter', name: 'Pro shop 2', tabs: ['teesheet', 'shop'] });
  const first = setCookie(await pairPost(as(A.ownerCookie, '/api/counter/pair', 'POST', { counterId: pro2.body.counterId })), COUNTER_DEVICE_COOKIE)!.value;
  // #794: the owner signs in on the tablet itself, which makes that sign-in the tablet's (lib/paired-login).
  const again = setCookie(await pairPost(as({ ...(await onTablet(first, A.ownerCookie)), [COUNTER_DEVICE_COOKIE]: first }, '/api/counter/pair', 'POST', { counterId: pro2.body.counterId })), COUNTER_DEVICE_COOKIE)!.value;
  secrets.push(first, again);
  const firstPad = await (await padGet(as({ [COUNTER_DEVICE_COOKIE]: first }, '/api/counter/pad'))).json();
  const againPad = await (await padGet(as({ [COUNTER_DEVICE_COOKIE]: again }, '/api/counter/pad'))).json();
  ok('pairing a browser again removes its earlier pairing', firstPad.paired === false && againPad.paired === true);

  // ── email logins: exactly as before, and they win over a counter session in the same browser ──
  // #794: an email login made on this tablet is the tablet's (ends after 7 idle minutes). Signing in on the tablet ends
  // its PIN session (one session at a time), so the PIN is typed after; the cookies are then both in this browser.
  const ownerOnB = await onTablet(devB, A.ownerCookie);
  const bLive = { [COUNTER_DEVICE_COOKIE]: devB, [COUNTER_SESSION_COOKIE]: (await pin({ [COUNTER_DEVICE_COOKIE]: devB }, bPin.body.pin)).session };
  ok('(course B\'s tablet is open)', (await sessionFor(bLive))?.courseId === B.course.id);
  // A standing email login still wins over a PIN session in the same browser.
  const ownerHere = await sessionFor({ ...bLive, ...ownerOnB });
  ok('an email login in the same browser is that login (owner), not the counter session', !!ownerHere && !ownerHere.counter && !ownerHere.isStaff && ownerHere.operatorId === A.op.id && ownerHere.courseId === A.course.id && ownerHere.actorLabel === A.op.email);
  const deskHere = await sessionFor(A.deskCookie);
  ok('a staff email login resolves as before (its email as actor, its own permissions)', !!deskHere && !deskHere.counter && deskHere.staffId === A.desk.id && deskHere.actorLabel === A.desk.email && deskHere.permissions.includes('sheet.cancel'));
  await prisma.courseOperator.update({ where: { id: A.op.id }, data: { sessionVersion: 1 } });
  ok('a validly signed but revoked email login is never passed over for a counter session', (await sessionFor({ ...bLive, ...ownerOnB })) === null);
  await prisma.courseOperator.update({ where: { id: A.op.id }, data: { sessionVersion: 0 } });
  const jwtKey = new TextEncoder().encode(process.env.JWT_SECRET || 'dev-secret-change-me');
  const expiredOp = await new SignJWT({ type: 'operator', operatorId: A.op.id, email: A.op.email, sv: 0 }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt(Math.floor(Date.now() / 1000) - 7200).setExpirationTime(Math.floor(Date.now() / 1000) - 60).sign(jwtKey);
  const badSigOp = await new SignJWT({ type: 'operator', operatorId: A.op.id, email: A.op.email, sv: 0 }).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('1h').sign(new TextEncoder().encode('not-our-secret'));
  ok('an expired gr_operator is ignored: the counter session is used', (await sessionFor({ ...bLive, gr_operator: expiredOp }))?.counter?.counterId === bProId);
  ok('a gr_operator with a bad signature (or junk) is ignored: the counter session is used', (await sessionFor({ ...bLive, gr_operator: badSigOp }))?.counter?.counterId === bProId && (await sessionFor({ ...bLive, gr_operator: 'junk' }))?.counter?.counterId === bProId);

  // ── middleware ──
  const mw = async (cookies: Record<string, string>) => { as(cookies, '/dashboard'); const r = await middleware(new NextRequest('http://localhost/dashboard', { headers: { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') } })); return r; };
  const mwCounter = await mw(bLive);
  ok('middleware: a counter session opens dashboard pages', mwCounter.status === 200 && mwCounter.headers.get('x-middleware-next') === '1');
  const mwPad = await mw({ [COUNTER_DEVICE_COOKIE]: devB });
  ok('middleware: a paired tablet with no session goes to its PIN pad', mwPad.status === 307 && (mwPad.headers.get('location') ?? '').endsWith('/dashboard/counter'));
  const mwNone = await mw({});
  ok('middleware: no session at all still goes to sign-in', mwNone.status === 307 && (mwNone.headers.get('location') ?? '').endsWith('/dashboard/login'));
  const mwPadPage = await middleware(new NextRequest('http://localhost/dashboard/counter'));
  ok('middleware: the PIN pad page itself is public', mwPadPage.status === 200);

  // ── Members at a counter (COUNTER-STAFF-PERMS, Cam 2026-12-08: "Add + take dues" at the listed price) ──
  await prisma.course.update({ where: { id: A.course.id }, data: { stripeAccountId: 'acct_ctr', stripeAccountActive: true, terminalLocationId: 'tml_ctr' } });
  readers.set('tmr_ctr', { id: 'tmr_ctr', location: 'tml_ctr', account: 'acct_ctr', status: 'online', device_type: 'simulated_wisepos_e', action: null });
  const full = await prisma.membershipTier.create({ data: { courseId: A.course.id, name: 'Full', annualFeeCents: 100_000, initiationFeeCents: 20_000, termMonths: 12 } });
  const resident = await prisma.membershipTier.create({ data: { courseId: A.course.id, name: 'Resident', annualFeeCents: 50_000, initiationFeeCents: 0, termMonths: 12 } });
  const memDesk = await add(A.ownerCookie, { action: 'add_counter', name: 'Members desk', tabs: ['shop', 'members'], takesCash: true });
  const memShared = await add(A.ownerCookie, { action: 'add_pin', kind: 'shared', counterId: memDesk.body.counterId });
  secrets.push(memShared.body.pin);
  const memDev = setCookie(await pairPost(as(A.ownerCookie, '/api/counter/pair', 'POST', { counterId: memDesk.body.counterId })), COUNTER_DEVICE_COOKIE)!.value;
  secrets.push(memDev);
  const memIn = await pin({ [COUNTER_DEVICE_COOKIE]: memDev }, memShared.body.pin);
  const MS = { [COUNTER_DEVICE_COOKIE]: memDev, [COUNTER_SESSION_COOKIE]: memIn.session };
  const msess = await sessionFor(MS);
  ok('Members counter: its shared PIN has See members and Add members and take dues, never Manage members', !!msess && msess.permissions.includes('members.view') && msess.permissions.includes('members.counter') && !msess.permissions.includes('members.edit'), msess?.permissions);
  const call = async (label: string, r: Promise<Response | undefined>, want: number) => { const res = await r; const body = res ? await res.json().catch(() => ({})) : {}; ok(`${label} (${want})`, res?.status === want, { status: res?.status, body }); return body as Record<string, unknown>; };
  const moneyOf = (id: string) => prisma.moneyMove.findMany({ where: { membershipId: id } });

  await call('Members counter: sees the member list', membersGet(as(MS, '/api/operator/members')), 200);
  const added = await call('Members counter: adds a member on a membership', membersPost(as(MS, '/api/operator/members', 'POST', { name: 'Pat Walker', email: `${TAG}-pat@t.local`, phone: '', tierId: full.id, notes: '' })), 201);
  const pat = await prisma.courseMembership.findUniqueOrThrow({ where: { id: String(added.id) } });
  ok('…it waits as awaiting_payment with no end date, added at the counter', pat.status === 'awaiting_payment' && pat.expiresAt === null && pat.addedBy === 'counter' && added.awaitingPayment === true, pat);
  await call('Members counter: an end date in the add is refused', membersPost(as(MS, '/api/operator/members', 'POST', { name: 'Lee', email: `${TAG}-lee@t.local`, tierId: full.id, expiresAt: '2030-01-01' })), 403);
  ok('…and nothing was added', (await prisma.courseMembership.count({ where: { courseId: A.course.id, inviteEmail: `${TAG}-lee@t.local` } })) === 0);
  const addedRes = await call('Members counter: adds a resident membership the same way ("residents is just a type of membership")', membersPost(as(MS, '/api/operator/members', 'POST', { name: 'Rae Hill', email: `${TAG}-rae@t.local`, tierId: resident.id })), 201);
  const addedRdr = await call('Members counter: adds a third member', membersPost(as(MS, '/api/operator/members', 'POST', { name: 'Kit Moss', email: `${TAG}-kit@t.local`, tierId: full.id })), 201);

  // Refused: everything that needs Manage members.
  await call('Members counter refused: a tier added', tiersPost(as(MS, '/api/operator/tiers', 'POST', { name: 'Cheap', annualFeeCents: 1 })), 403);
  await call('Members counter refused: a tier\'s price or discount changed', tiersPatch(as(MS, '/api/operator/tiers', 'PATCH', { id: full.id, annualFeeCents: 1, discountPct: 100 })), 403);
  ok('…the tier is unchanged', (await prisma.membershipTier.findUniqueOrThrow({ where: { id: full.id } })).annualFeeCents === 100_000);
  await call('Members counter refused: status set from the request', membersPatch(as(MS, '/api/operator/members', 'PATCH', { id: pat.id, status: 'active' })), 403);
  await call('Members counter refused: "Runs until" moved', membersPatch(as(MS, '/api/operator/members', 'PATCH', { id: pat.id, expiresAt: '2030-01-01', expiresAtWas: '' })), 403);
  await call('Members counter refused: membership changed', membersPatch(as(MS, '/api/operator/members', 'PATCH', { id: pat.id, tierId: resident.id })), 403);
  await call('Members counter refused: details edited', membersPatch(as(MS, '/api/operator/members', 'PATCH', { id: pat.id, name: 'Someone else' })), 403);
  await call('Members counter refused: mark_paid with a typed amount', membersPatch(as(MS, '/api/operator/members', 'PATCH', { id: pat.id, action: 'mark_paid', method: 'cash', amountCents: 100 })), 403);
  await call('Members counter refused: mark_paid by check (skips the register)', membersPatch(as(MS, '/api/operator/members', 'PATCH', { id: pat.id, action: 'mark_paid', method: 'check' })), 403);
  await call('Members counter refused: Remove (not paid yet)', membersPatch(as(MS, '/api/operator/members', 'PATCH', { id: pat.id, action: 'remove_unpaid' })), 403);
  await call('Members counter refused: email the dues link', membersPatch(as(MS, '/api/operator/members', 'PATCH', { id: pat.id, action: 'send_pay_link' })), 403);
  await call('Members counter refused: remove a member', membersDelete(as(MS, `/api/operator/members?id=${pat.id}`, 'DELETE')), 403);
  await call('Members counter refused: add a resident card', residentsPost(as(MS, '/api/operator/residents', 'POST', { name: 'Res', email: `${TAG}-res@t.local` })), 403);
  await call('Members counter refused: change a resident card', residentsPatch(as(MS, '/api/operator/residents', 'PATCH', { id: 'none', name: 'x' })), 403);
  await call('Members counter refused: a payment with a client-supplied amount', payPost(as(MS, '/api/operator/members/pay', 'POST', { id: pat.id, how: 'card', paymentMethodId: 'pm_x', expectedTotalCents: 100, amountCents: 100 })), 403);
  const patNow = await prisma.courseMembership.findUniqueOrThrow({ where: { id: pat.id } });
  ok('…after all of that the member is unchanged and no money moved', patNow.status === 'awaiting_payment' && patNow.expiresAt === null && patNow.tierId === full.id && patNow.inviteName === 'Pat Walker' && (await moneyOf(pat.id)).length === 0 && (await prisma.courseResident.count({ where: { courseId: A.course.id } })) === 0);

  // Cash at the listed price, through the register.
  const closedCash = await call('Members counter: cash with the register not open is refused', membersPatch(as(MS, '/api/operator/members', 'PATCH', { id: pat.id, action: 'mark_paid', method: 'cash' })), 409);
  ok('…as "register closed"', closedCash.registerClosed === true);
  // Part 4b ("One drawer per counter"): the Members desk's own drawer is the one that must be open.
  await prisma.registerOpen.create({ data: { courseId: A.course.id, drawer: memDesk.body.counterId, day: todayIn('UTC'), seq: 0, startingCashCents: 10_000, openedBy: 'test' } });
  await call('Members counter: cash at the listed price with the register open', membersPatch(as(MS, '/api/operator/members', 'PATCH', { id: pat.id, action: 'mark_paid', method: 'cash' })), 200);
  const patPaid = await prisma.courseMembership.findUniqueOrThrow({ where: { id: pat.id } });
  const patMoves = await moneyOf(pat.id);
  ok('…the member is active for one term and the ledger has the listed price (dues + initiation) in cash, once', patPaid.status === 'active' && !!patPaid.expiresAt && patPaid.expiresAt.getTime() > Date.now() + 300 * 86_400_000 && patMoves.length === 1 && patMoves[0].amountCents === 120_000 && patMoves[0].method === 'cash' && patMoves[0].what === 'dues', patMoves);
  await call('Members counter: the same dues again in cash are refused (already paid)', membersPatch(as(MS, '/api/operator/members', 'PATCH', { id: pat.id, action: 'mark_paid', method: 'cash' })), 409);
  ok('…still one ledger line', (await moneyOf(pat.id)).length === 1);
  await prisma.courseMembership.update({ where: { id: String(addedRdr.id) }, data: { status: 'inactive' } });
  await call('Members counter: cash on an ended membership is refused (would make it active)', membersPatch(as(MS, '/api/operator/members', 'PATCH', { id: String(addedRdr.id), action: 'mark_paid', method: 'cash' })), 409);
  await prisma.courseMembership.update({ where: { id: String(addedRdr.id) }, data: { status: 'awaiting_payment' } });

  // A typed card: the server's listed price + 1%; a total that doesn't match is refused, nothing charged.
  const rae = String(addedRes.id);
  const due = await call('Members counter: what is due', payGet(as(MS, `/api/operator/members/pay?id=${rae}`)), 200);
  ok('…is the resident membership\'s listed price plus 1% by card', due.duesCents === 50_000 && due.cardTotalCents === 50_500, due);
  await call('Members counter: a card total other than the listed price is refused', payPost(as(MS, '/api/operator/members/pay', 'POST', { id: rae, how: 'card', paymentMethodId: 'pm_x', expectedTotalCents: 100 })), 409);
  ok('…and nothing was charged', (await moneyOf(rae)).length === 0 && ![...intents.values()].some(pi => pi.metadata.membershipId === rae));
  const paidCard = await call('Members counter: dues by typed card at the listed price', payPost(as(MS, '/api/operator/members/pay', 'POST', { id: rae, how: 'card', paymentMethodId: 'pm_x', expectedTotalCents: 50_500 })), 200);
  const raeMoves = await moneyOf(rae);
  ok('…charged 50,500 on the course\'s account, on the ledger once, member active', paidCard.amountPaidCents === 50_500 && raeMoves.length === 1 && raeMoves[0].method === 'card' && raeMoves[0].amountCents === 50_500 && (await prisma.courseMembership.findUniqueOrThrow({ where: { id: rae } })).status === 'active', { paidCard, raeMoves });

  // The card reader.
  const kit = String(addedRdr.id);
  await call('Members counter: dues put on the card reader', payPost(as(MS, '/api/operator/members/pay', 'POST', { id: kit, how: 'reader', readerId: 'tmr_ctr' })), 200);
  const rdr = readers.get('tmr_ctr')!; const rpi = intents.get(rdr.action!.process_payment_intent.payment_intent)!;
  ok('…for the listed price plus 1%', rpi.amount === 121_200 && rpi.account === 'acct_ctr', rpi);
  rpi.status = 'succeeded'; rdr.action!.status = 'succeeded';
  await call('Members counter: the reader payment is looked up', payPatch(as(MS, '/api/operator/members/pay', 'PATCH', { id: kit, action: 'status' })), 200);
  const kitMoves = await moneyOf(kit);
  ok('…recorded once on the ledger as card present, member active', kitMoves.length === 1 && kitMoves[0].method === 'card_present' && kitMoves[0].amountCents === 121_200 && (await prisma.courseMembership.findUniqueOrThrow({ where: { id: kit } })).status === 'active', kitMoves);

  // A counter with no Members tab gets none of it.
  const noMem = await add(A.ownerCookie, { action: 'add_pin', kind: 'shared', counterId: pro2.body.counterId });
  secrets.push(noMem.body.pin);
  const NM = { [COUNTER_DEVICE_COOKIE]: again, [COUNTER_SESSION_COOKIE]: (await pin({ [COUNTER_DEVICE_COOKIE]: again }, noMem.body.pin)).session };
  const nms = await sessionFor(NM);
  ok('a counter with no Members tab: no members keys at all', !!nms && !nms.permissions.some(k => k.startsWith('members.')), nms?.permissions);
  await call('no Members tab refused: the member list', membersGet(as(NM, '/api/operator/members')), 403);
  await call('no Members tab refused: add a member', membersPost(as(NM, '/api/operator/members', 'POST', { name: 'X', email: `${TAG}-x@t.local`, tierId: full.id })), 403);
  await call('no Members tab refused: cash dues', membersPatch(as(NM, '/api/operator/members', 'PATCH', { id: kit, action: 'mark_paid', method: 'cash' })), 403);
  await call('no Members tab refused: what is due', payGet(as(NM, `/api/operator/members/pay?id=${kit}`)), 403);
  await call('no Members tab refused: a card payment', payPost(as(NM, '/api/operator/members/pay', 'POST', { id: kit, how: 'card', paymentMethodId: 'pm_x', expectedTotalCents: 121_200 })), 403);

  // A manager's PIN at the same counter carries that login's own Manage members.
  const mgrHere = { [COUNTER_DEVICE_COOKIE]: memDev, [COUNTER_SESSION_COOKIE]: (await pin({ [COUNTER_DEVICE_COOKIE]: memDev }, mgrPin.body.pin)).session };
  await call('Members counter: a manager\'s PIN edits a member\'s note', membersPatch(as(mgrHere, '/api/operator/members', 'PATCH', { id: pat.id, notes: 'Prefers mornings' })), 200);

  // ── no secret in any event ──
  const evs = await prisma.securityEvent.findMany({ where: { OR: [{ ip: { startsWith: `198.18.${RUN}.` } }, { detail: { contains: 'counter' } }], createdAt: { gte: new Date(now - 3600_000) } } });
  ok(`security events (${evs.length}) hold no PIN, device token or session cookie`, evs.length > 10 && !evs.some(e => secrets.some(sec => sec && (e.detail.includes(sec) || e.email.includes(sec)))));
  const kinds = new Set(evs.map(e => e.kind));
  ok('…and cover pairing, PIN right and wrong, removal and lock', ['new_device', 'signin_ok', 'signin_failed', 'access_changed', 'counter_locked'].every(k => kinds.has(k)), [...kinds]);

  await cleanup();
  await prisma.$disconnect();
  console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });
