// COUNTER-MODE part 4b, against a database, through the real routes (Cam 2026-12-08):
//   "One drawer per counter": two cash counters open with their own starting cash, sales, cash check-ins and cash
//   refunds land in the right drawer, close-outs and over/short are each drawer's own, the course's figures sum them,
//   a card-only counter never needs a drawer (and refuses cash), and nothing crosses to another course. Email logins
//   keep the course's own register.
//   "Count by bill and coin": the opening (and close-out) count is totalled on the server and kept with the row.
//   "Yes, manager PIN": cancel, mark no-show, undo no-show and a round refund from a counter-staff session are refused
//   without an approval, work once with a manager's PIN for exactly that booking and amount, and a replay, another
//   booking, another amount, a changed booking or an approver without the key are refused. Email logins unchanged.
// Run: npx tsx scripts/counter-drawers-db-test.ts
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
import { setCounterModeForTests } from '../src/lib/counter-mode';
import { signToken, signStaffToken } from '../src/lib/auth';
import { resolveDashboardSession } from '../src/lib/session';
import { PIN_WRONG } from '../src/lib/counter-pin';
import { bookingTerms, needsBookingApproval } from '../src/lib/counter-approval';
import { COUNTER_DEVICE_COOKIE, COUNTER_SESSION_COOKIE } from '../src/lib/counter-session';
import { PRESETS, type PermissionKey } from '../src/lib/staff-permissions';
import { parseCounts, countTotalCents } from '../src/lib/cash-count';
import { registerAt } from '../src/lib/register-drawer';
import { requireRegisterOpen } from '../src/lib/register-open';
import { daySummary, lastDayClose } from '../src/lib/register-close';
import { groupCloses } from '../src/lib/register-close-group';
import { cashRefused, COUNTER_CARD_ONLY, DRAWER_NOT_PICKED, PICK_DRAWER } from '../src/lib/takes-cash';
import { todayIn, addDaysStr } from '../src/lib/course-time';
import { POST as countersPost } from '../src/app/api/operator/counters/route';
import { POST as pairPost } from '../src/app/api/counter/pair/route';
import { GET as padGet } from '../src/app/api/counter/pad/route';
import { POST as pinPost } from '../src/app/api/counter/pin/route';
import { POST as approvePost } from '../src/app/api/counter/approve/route';
import { POST as shopSalesPost, PATCH as shopSalesPatch } from '../src/app/api/operator/shop-sales/route';
import { PATCH as bookingsPatch } from '../src/app/api/operator/bookings/route';
import { GET as drawerGet, POST as drawerPost } from '../src/app/api/operator/register-drawer/route';
import { POST as bookingsPost } from '../src/app/api/operator/bookings/route';
import { POST as membersPost, PATCH as membersPatch } from '../src/app/api/operator/members/route';
import { POST as memberAccountsPost } from '../src/app/api/operator/member-accounts/route';
import { POST as eventPaymentsPost } from '../src/app/api/operator/events/[id]/payments/route';
import { createSale } from '../src/lib/shop-sales';
import { GET as registerOpenGet, POST as registerOpenPost } from '../src/app/api/operator/register-open/route';
import { GET as registerCloseGet, POST as registerClosePost } from '../src/app/api/operator/register-close/route';

const TAG = 'ctrdrawertest';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const secrets: string[] = [];
const keysOf = (k: string) => PRESETS.find(p => p.key === k)!.keys as PermissionKey[];

let ipN = 0;
const RUN = Math.floor(Math.random() * 200) + 1;
const as = (cookies: Record<string, string>, url: string, method = 'GET', body?: unknown) => {
  jar = Object.fromEntries(Object.entries(cookies).filter(([, v]) => v));
  const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  return new NextRequest(`http://localhost${url}`, {
    method, ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `198.18.${RUN}.${(ipN++ % 240) + 1}`, 'user-agent': 'test-browser', ...(cookie ? { cookie } : {}) },
  });
};
const setCookie = (res: Response, name: string) => {
  const raw = res.headers.getSetCookie().find(c => c.startsWith(`${name}=`));
  return raw ? decodeURIComponent(raw.slice(name.length + 1).split(';')[0]) : null;
};
const sessionFor = async (cookies: Record<string, string>) => { as(cookies, '/'); return resolveDashboardSession(); };
const call = async (res: Promise<Response | undefined> | Response) => { const r = (await res)!; const text = await r.text(); let body: Record<string, unknown> = {}; try { body = JSON.parse(text); } catch { /* none */ } return { status: r.status, body, text, res: r }; };

async function cleanup() {
  const courses = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  const people = (await prisma.counterPerson.findMany({ where: { courseId: { in: courses } }, select: { id: true } })).map(p => p.id);
  const bookings = (await prisma.booking.findMany({ where: { courseId: { in: courses } }, select: { id: true } })).map(b => b.id);
  await prisma.securityEvent.deleteMany({ where: { OR: [{ ip: { startsWith: `198.18.${RUN}.` } }, { accountId: { in: people } }] } });
  await prisma.rateLimit.deleteMany({ where: { key: { contains: `198.18.${RUN}.` } } });
  await prisma.counterApproval.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.bookingEvent.deleteMany({ where: { bookingId: { in: bookings } } });
  await prisma.courseEventRefund.deleteMany({ where: { payment: { courseId: { in: courses } } } });
  await prisma.courseEventPayment.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.courseEvent.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.memberStatement.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.courseMembership.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.membershipTier.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.paymentEvent.deleteMany({ where: { bookingId: { in: bookings } } });
  await prisma.shopSale.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.shopItem.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.registerClose.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.registerOpen.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.counterDevice.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.counterPerson.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.counter.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

async function seed(n: string) {
  const op = await prisma.courseOperator.create({ data: { name: `Owner ${n}`, email: `${TAG}-${n}@t.local`, password: 'x', emailVerified: true, onboardingStep: 3 } });
  const course = await prisma.course.create({ data: { name: `Drawer GC ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '9', holes: 18, timezone: 'UTC', takesCash: true } });
  const mgr = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}-${n}-mgr@t.local`, password: 'x', name: `Manager ${n}`, permissions: [...keysOf('manager'), 'money.refund_rounds'], permissionsSetAt: new Date() } });
  // A manager-level login without the tee sheet's cancel, no-show and round-refund keys: it can't approve those.
  const nosheet = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}-${n}-nosheet@t.local`, password: 'x', name: `Nosheet ${n}`, permissions: keysOf('manager').filter(k => !['sheet.cancel', 'sheet.no_show', 'money.refund_rounds', 'sheet.waive_fee', 'sheet.weather_cancel'].includes(k)), permissionsSetAt: new Date() } });
  const desk = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}-${n}-desk@t.local`, password: 'x', name: `Desk ${n}`, permissions: keysOf('front_desk'), permissionsSetAt: new Date() } });
  const deskNoCancel = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}-${n}-desk2@t.local`, password: 'x', name: `Desk2 ${n}`, permissions: keysOf('front_desk').filter(k => k !== 'sheet.cancel'), permissionsSetAt: new Date() } });
  const hat = await prisma.shopItem.create({ data: { courseId: course.id, name: 'Logo hat', priceCents: 2500, stockCount: 50 } });
  return {
    course, op, mgr, nosheet, desk, hat,
    ownerCookie: { gr_operator: await signToken({ operatorId: op.id, email: op.email, sv: 0 }) },
    deskCookie: { gr_operator: await signStaffToken({ staffId: desk.id, courseId: course.id, email: desk.email, sv: 0 }) },
    desk2Cookie: { gr_operator: await signStaffToken({ staffId: deskNoCancel.id, courseId: course.id, email: deskNoCancel.email, sv: 0 }) },
  };
}

(async () => {
  setCounterModeForTests(true); // counter mode switched on for this run (lib/counter-mode; off in production until part 4c)
  await cleanup();
  const A = await seed('a');
  const B = await seed('b');
  const today = todayIn('UTC');

  // ── pure ──
  const pc = parseCounts({ d20: 5, c25: 4, d1: 3 });
  ok('count: $20×5 + 25¢×4 + $1×3 adds up to $104', pc.ok && pc.totalCents === 10400 && countTotalCents(pc.counts!) === 10400 && pc.counts!.d100 === 0);
  ok('count: an unknown bill, a fraction or a negative is refused', !parseCounts({ d3: 1 }).ok && !parseCounts({ d20: 1.5 }).ok && !parseCounts({ d20: -1 }).ok && !parseCounts([1]).ok);
  ok('count: none sent is no count', (() => { const r = parseCounts(undefined); return r.ok && r.counts === null && r.totalCents === null; })());
  const tA = bookingTerms('booking.cancel', { totalAmount: 5000, cancellationFeeTotal: 0 }, {});
  const tB = bookingTerms('booking.cancel', { totalAmount: 5000, cancellationFeeTotal: 0 }, { waiveFee: true });
  ok('terms: cancel with and without the late fee are other terms', tA.ok && tB.ok && tA.terms !== tB.terms);
  ok('terms: a round refund needs its amount (never "all of it")', !bookingTerms('booking.refund_round', { totalAmount: 5000, cancellationFeeTotal: 0 }, {}).ok);
  ok('an email login never needs a tee-sheet approval', !needsBookingApproval({ isStaff: true, permissions: [], counter: undefined }, 'booking.cancel', false));
  ok('groupCloses: two drawers\' first sessions are two sessions, summed', (() => {
    const d = groupCloses([{ day: today, session: 0, drawer: 'x', createdAt: '2', differenceCents: -100, depositCents: 1 }, { day: today, session: 0, drawer: 'y', createdAt: '1', differenceCents: 50, depositCents: 2 }]);
    return d.length === 1 && d[0].sessions.length === 2 && d[0].differenceCents === -50 && d[0].depositCents === 3;
  })());

  // ── counters, PINs, tablets ──
  const add = async (ck: Record<string, string>, body: Record<string, unknown>) => (await call(countersPost(as(ck, '/api/operator/counters', 'POST', body)))).body;
  const pro = (await add(A.ownerCookie, { action: 'add_counter', name: 'Pro shop', tabs: ['teesheet', 'shop'], takesCash: true })).counterId as string;
  // Cash at a counter is the counter-payment power, which a counter-staff PIN has where the counter shows the tee sheet.
  const snack = (await add(A.ownerCookie, { action: 'add_counter', name: 'Snack bar', tabs: ['teesheet', 'shop'], takesCash: true })).counterId as string;
  const cafe = (await add(A.ownerCookie, { action: 'add_counter', name: 'Cafe', tabs: ['teesheet', 'shop'], takesCash: false })).counterId as string;
  const bar = (await add(A.ownerCookie, { action: 'add_counter', name: 'Bar', tabs: ['shop'], takesCash: true })).counterId as string;
  const bPro = (await add(B.ownerCookie, { action: 'add_counter', name: 'Pro shop', tabs: ['teesheet', 'shop'], takesCash: true })).counterId as string;
  const proShared = await add(A.ownerCookie, { action: 'add_pin', kind: 'shared', counterId: pro });
  const snackShared = await add(A.ownerCookie, { action: 'add_pin', kind: 'shared', counterId: snack });
  const cafeShared = await add(A.ownerCookie, { action: 'add_pin', kind: 'shared', counterId: cafe });
  const barShared = await add(A.ownerCookie, { action: 'add_pin', kind: 'shared', counterId: bar });
  const mgrPin = await add(A.ownerCookie, { action: 'add_pin', kind: 'person', staffId: A.mgr.id });
  const nosheetPin = await add(A.ownerCookie, { action: 'add_pin', kind: 'person', staffId: A.nosheet.id });
  const bShared = await add(B.ownerCookie, { action: 'add_pin', kind: 'shared', counterId: bPro });
  const pins = [proShared, snackShared, cafeShared, barShared, mgrPin, nosheetPin, bShared];
  ok('setup: every counter and PIN made', !!pro && !!snack && !!cafe && !!bPro && pins.every(p => /^\d{6}$/.test(String(p.pin))), pins);
  for (const p of pins) secrets.push(String(p.pin));
  const pair = async (ck: Record<string, string>, counterId: string) => setCookie((await pairPost(as(ck, '/api/counter/pair', 'POST', { counterId })))!, COUNTER_DEVICE_COOKIE)!;
  const devPro = await pair(A.ownerCookie, pro);
  const devSnack = await pair(A.ownerCookie, snack);
  const devCafe = await pair(A.ownerCookie, cafe);
  const devBar = await pair(A.ownerCookie, bar);
  const devB = await pair(B.ownerCookie, bPro);
  secrets.push(devPro, devSnack, devCafe, devBar, devB);
  const pin = async (dev: string, p: unknown) => { const r = await call(pinPost(as({ [COUNTER_DEVICE_COOKIE]: dev }, '/api/counter/pin', 'POST', { pin: p }))); return { ...r, cookies: { [COUNTER_DEVICE_COOKIE]: dev, [COUNTER_SESSION_COOKIE]: setCookie(r.res, COUNTER_SESSION_COOKIE) ?? '' } }; };

  // ── each cash counter opens its own drawer, counted by bill and coin ──
  const p0 = await pin(devPro, proShared.pin);
  const s0 = await pin(devSnack, snackShared.pin);
  const c0 = await pin(devCafe, cafeShared.pin);
  ok('first PIN: both cash counters are asked to open their own register; the card-only one is not', p0.body.openRegister === true && s0.body.openRegister === true && c0.body.openRegister === false, [p0.body, s0.body, c0.body]);
  const PS = (await pin(devPro, proShared.pin)).cookies;
  const SS = (await pin(devSnack, snackShared.pin)).cookies;
  const CS = (await pin(devCafe, cafeShared.pin)).cookies;
  const bad = await call(registerOpenPost(as(PS, '/api/operator/register-open', 'POST', { counts: { d20: 5 }, startingCashCents: 9000 })));
  ok('open: a typed total that isn\'t what the count adds up to is refused (400)', bad.status === 400 && /add up to \$100\.00/.test(String(bad.body.error)), bad.body);
  const bad2 = await call(registerOpenPost(as(PS, '/api/operator/register-open', 'POST', { counts: { d3: 1 } })));
  ok('open: a bill that doesn\'t exist is refused (400)', bad2.status === 400);
  const proOpen = await call(registerOpenPost(as(PS, '/api/operator/register-open', 'POST', { counts: { d20: 5 } })));
  const snackOpen = await call(registerOpenPost(as(SS, '/api/operator/register-open', 'POST', { counts: { d10: 3, c25: 4 } })));
  const proRow = await prisma.registerOpen.findFirst({ where: { courseId: A.course.id, drawer: pro } });
  const snackRow = await prisma.registerOpen.findFirst({ where: { courseId: A.course.id, drawer: snack } });
  ok('Pro shop opens its drawer with $100 (5 × $20), the count kept with it', proOpen.status === 200 && proRow?.startingCashCents === 10000 && (proRow.counts as Record<string, number>)?.d20 === 5, proOpen.body);
  ok('Snack bar opens its own with $31 (3 × $10, 4 quarters), the count kept with it', snackOpen.status === 200 && snackRow?.startingCashCents === 3100 && (snackRow.counts as Record<string, number>)?.c25 === 4, snackOpen.body);
  ok('…the course\'s own register is still not open (email logins use it)', (await prisma.registerOpen.count({ where: { courseId: A.course.id, drawer: '' } })) === 0);
  const pNext = await pin(devPro, proShared.pin), sNext = await pin(devSnack, snackShared.pin);
  ok('the next PIN at either goes straight in', pNext.body.openRegister === false && sNext.body.openRegister === false);
  Object.assign(PS, pNext.cookies); Object.assign(SS, sNext.cookies);

  // ── the card-only counter ──
  const cafeSession = await sessionFor(CS);
  ok('card-only: never held up by a register for a card (reader, pay link)', cafeSession !== null && (await requireRegisterOpen(A.course.id, 'payments', registerAt(cafeSession))) === null);
  as(CS, '/api/operator/register-open');
  const cafeGet = (await call(registerOpenGet())).body;
  ok('card-only: the register card hides (takesCash false, not because the course is cash off)', cafeGet.takesCash === false && cafeGet.cashOff === false, cafeGet);
  const cafeCash = await call(shopSalesPost(as(CS, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [{ shopItemId: A.hat.id, quantity: 1 }] })));
  ok('card-only: a cash sale is refused with the card-only answer (409), nothing sold', cafeCash.status === 409 && cafeCash.body.error === COUNTER_CARD_ONLY && (await prisma.shopSale.count({ where: { courseId: A.course.id } })) === 0, cafeCash.body);
  const cafeOpen = await call(registerOpenPost(as(CS, '/api/operator/register-open', 'POST', { counts: { d1: 1 } })));
  const cafeClose = await call(registerClosePost(as(CS, '/api/operator/register-close', 'POST', { counts: { d1: 1 } })));
  ok('card-only: there is no drawer to open or close out (409 each)', cafeOpen.status === 409 && cafeClose.status === 409, [cafeOpen.body, cafeClose.body]);

  // ── sales land in their own drawer ──
  const proSale = await call(shopSalesPost(as(PS, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [{ shopItemId: A.hat.id, quantity: 2 }] })));
  const snackSale = await call(shopSalesPost(as(SS, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [{ shopItemId: A.hat.id, quantity: 1 }] })));
  const proSaleId = (proSale.body.sale as { id: string })?.id, snackSaleId = (snackSale.body.sale as { id: string })?.id;
  const proS = await prisma.shopSale.findUnique({ where: { id: proSaleId ?? '' } }), snackS = await prisma.shopSale.findUnique({ where: { id: snackSaleId ?? '' } });
  ok('a cash sale at the Pro shop is its drawer\'s ($50), at the Snack bar the Snack bar\'s ($25)', proSale.status === 200 && snackSale.status === 200 && proS?.drawer === pro && proS.totalCents === 5000 && snackS?.drawer === snack && snackS.totalCents === 2500, [proSale.body, snackSale.body]);
  const moves = await prisma.moneyMove.findMany({ where: { courseId: A.course.id, method: 'cash' } });
  ok('…and its ledger line names the same drawer (recordMove, once each)', moves.length === 2 && moves.find(m => m.saleId === proSaleId)?.drawer === pro && moves.find(m => m.saleId === snackSaleId)?.drawer === snack, moves.map(m => [m.saleId, m.drawer]));

  // A cash check-in on the tee sheet at the Pro shop: its round goes in the Pro shop drawer.
  const ttToday = await prisma.teeTime.create({ data: { courseId: A.course.id, date: today, time: '23:55', holes: 18, greenFeeCents: 4000, cartFeeCents: 0, playersAvailable: 8 } });
  const walk = await prisma.booking.create({ data: { teeTimeId: ttToday.id, courseId: A.course.id, golferName: 'Cash Two', golferEmail: `${TAG}+c@t.local`, players: 2, greenFeeTotal: 8000, cartFeeTotal: 0, accessFeeTotal: 0, totalAmount: 8000, status: 'confirmed', paymentStatus: 'manual' } });
  const takeCash = await call(bookingsPatch(as(PS, '/api/operator/bookings', 'PATCH', { id: walk.id, action: 'take_cash' })));
  const walkSale = await prisma.shopSale.findFirst({ where: { courseId: A.course.id, roundsCents: { gt: 0 } } });
  ok('Take cash on the tee sheet at the Pro shop: the round\'s sale is the Pro shop drawer\'s ($80)', takeCash.status === 200 && walkSale?.drawer === pro && walkSale.roundsCents === 8000, takeCash.body);

  // A cash refund at the Pro shop by a manager's PIN (the session holds Return items): out of the Pro shop drawer.
  const MS = (await pin(devPro, mgrPin.pin)).cookies;
  const proLine = (await prisma.shopSaleLine.findFirstOrThrow({ where: { saleId: proSaleId } })).id;
  const ret = await call(shopSalesPatch(as(MS, '/api/operator/shop-sales', 'PATCH', { action: 'refund', id: proSaleId, lines: [{ lineId: proLine, quantity: 1 }], reason: 'wrong size' })));
  const retRow = await prisma.shopSaleRefund.findFirst({ where: { saleId: proSaleId } });
  ok('a cash return at the Pro shop comes out of the Pro shop drawer ($25)', ret.status === 200 && retRow?.drawer === pro && retRow.amountCents === 2500 && retRow.method === 'cash', ret.body);
  const retMove = await prisma.moneyMove.findFirst({ where: { saleId: proSaleId, direction: 'out' } });
  ok('…its ledger line too', retMove?.drawer === pro && retMove.amountCents === 2500);
  Object.assign(PS, (await pin(devPro, proShared.pin)).cookies); // the staff PIN back on the tablet

  // Older "paid at the counter" rounds (no sale): in the drawer their cash move names; none named = the course's.
  const old1 = await prisma.booking.create({ data: { teeTimeId: ttToday.id, courseId: A.course.id, golferName: 'Old Snack', golferEmail: `${TAG}+o1@t.local`, players: 1, greenFeeTotal: 3000, cartFeeTotal: 0, accessFeeTotal: 0, totalAmount: 3000, status: 'completed', paymentStatus: 'paid_offline', paidAt: new Date() } });
  await prisma.moneyMove.create({ data: { courseId: A.course.id, what: 'round', direction: 'in', method: 'cash', account: 'course', amountCents: 3000, bookingId: old1.id, actor: 'staff', note: 'no sale recorded', drawer: snack } });
  const old2 = await prisma.booking.create({ data: { teeTimeId: ttToday.id, courseId: A.course.id, golferName: 'Old Course', golferEmail: `${TAG}+o2@t.local`, players: 1, greenFeeTotal: 2000, cartFeeTotal: 0, accessFeeTotal: 0, totalAmount: 2000, status: 'completed', paymentStatus: 'paid_offline', paidAt: new Date() } });

  const sumPro = await daySummary(A.course.id, today, pro), sumSnack = await daySummary(A.course.id, today, snack), sumCourse = await daySummary(A.course.id, today, '');
  ok('Pro shop\'s day: $50 + $80 cash sales, $25 back, no older rounds', sumPro.ok && sumPro.value.cashSales.cents === 13000 && sumPro.value.cashRefunds.cents === 2500 && sumPro.value.counterRounds.cents === 0 && sumPro.value.cashTakenCents === 10500, sumPro);
  ok('Snack bar\'s day: $25 sale and its $30 older round', sumSnack.ok && sumSnack.value.cashSales.cents === 2500 && sumSnack.value.counterRounds.cents === 3000 && sumSnack.value.cashTakenCents === 5500, sumSnack);
  ok('the course\'s own register: only the older round with no drawer ($20)', sumCourse.ok && sumCourse.value.cashSales.cents === 0 && sumCourse.value.counterRounds.cents === 2000 && sumCourse.value.cashTakenCents === 2000, sumCourse);
  void old2;
  const ledgerNet = (await prisma.moneyMove.findMany({ where: { courseId: A.course.id, method: 'cash' } })).reduce((n, m) => n + (m.direction === 'in' ? m.amountCents : -m.amountCents), 0);
  ok('the course\'s ledger (Revenue) holds every drawer\'s cash: $105 + $55 = $160 (the $20 older round predates the ledger)', ledgerNet === 16000, ledgerNet);

  // ── close-outs, each its own ──
  const proBlind = (await call(registerCloseGet(as(PS, '/api/operator/register-close')))).body;
  ok('the Pro shop\'s close-out reads its own drawer (blind, its own opening)', (proBlind.opened as { startingCashCents: number } | null)?.startingCashCents === 10000 && proBlind.revealed === false, proBlind);
  // Pro: $100 float + $105 taken = $205: counted exactly, by bill and coin.
  const proClose = await call(registerClosePost(as(PS, '/api/operator/register-close', 'POST', { counts: { d100: 1, d50: 1, d20: 2, d10: 1, d5: 1 }, leaveInCents: 10000, note: 'pro' })));
  // Snack: $31 float + $55 taken = $86: one dollar short.
  const snackClose = await call(registerClosePost(as(SS, '/api/operator/register-close', 'POST', { counts: { d50: 1, d20: 1, d10: 1, d1: 4, c25: 4 } })));
  const pc1 = proClose.body.close as Record<string, unknown>, sc1 = snackClose.body.close as Record<string, unknown>;
  ok('Pro shop closes out even: expected $205, counted $205', proClose.status === 200 && pc1.expectedCashCents === 20500 && pc1.countedCashCents === 20500 && pc1.differenceCents === 0 && pc1.drawer === pro, proClose.body);
  ok('Snack bar closes out $1 short on its own: expected $86, counted $85', snackClose.status === 200 && sc1.expectedCashCents === 8600 && sc1.countedCashCents === 8500 && sc1.differenceCents === -100 && sc1.drawer === snack, snackClose.body);
  ok('…each close-out keeps its count by bill and coin', ((pc1.counts as Record<string, number>)?.d100 === 1) && ((sc1.counts as Record<string, number>)?.c25 === 4));
  const badClose = await call(registerClosePost(as(PS, '/api/operator/register-close', 'POST', { counts: { d1: 1 }, countedCashCents: 500, closes: 1 })));
  ok('a close-out whose total isn\'t what its count adds up to is refused (400)', badClose.status === 400, badClose.body);
  const last = await lastDayClose(A.course.id);
  ok('Revenue\'s last close-out sums both drawers: $1 short over two sessions', !!last && last.day === today && last.sessions === 2 && last.differenceCents === -100, last);
  const padPro = (await call(padGet(as({ [COUNTER_DEVICE_COOKIE]: devPro }, '/api/counter/pad')))).body;
  const padSnack = (await call(padGet(as({ [COUNTER_DEVICE_COOKIE]: devSnack }, '/api/counter/pad')))).body;
  const padCafe = (await call(padGet(as({ [COUNTER_DEVICE_COOKIE]: devCafe }, '/api/counter/pad')))).body;
  ok('each cash counter\'s pad says Closed for today; the card-only one never does', padPro.closedToday === true && padSnack.closedToday === true && padCafe.closedToday === false, [padPro, padSnack, padCafe]);
  const proSales2 = await call(shopSalesPost(as((await pin(devPro, proShared.pin)).cookies, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [{ shopItemId: A.hat.id, quantity: 1 }] })));
  ok('…and a closed-out drawer takes no more cash until it is reopened (409 registerClosed)', proSales2.status === 409 && proSales2.body.registerClosed === true, proSales2.body);

  // ── email logins at a course with counters: pick a counter's drawer (Cam 2026-12-08, "Pick a counter's drawer") ──
  const deskCash = await call(shopSalesPost(as(A.deskCookie, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [{ shopItemId: A.hat.id, quantity: 1 }] })));
  ok('email login: no drawer picked, so its cash sale is refused (409), nothing sold', deskCash.status === 409 && deskCash.body.error === DRAWER_NOT_PICKED, deskCash.body);
  as(A.deskCookie, '/api/operator/register-open');
  const deskGet = (await call(registerOpenGet())).body;
  const pickList = deskGet.drawerPick as { counters: { id: string }[]; current: unknown } | null;
  ok('email login: the register card asks which counter (cash counters only, the card-only one left out)', deskGet.takesCash === false && !!pickList && pickList.current === null && pickList.counters.some(c => c.id === pro) && !pickList.counters.some(c => c.id === cafe), deskGet);
  const deskOpenNoPick = await call(registerOpenPost(as(A.deskCookie, '/api/operator/register-open', 'POST', { counts: { d20: 1 } })));
  ok('email login: no separate course register to open while counters exist (409)', deskOpenNoPick.status === 409 && (await prisma.registerOpen.count({ where: { courseId: A.course.id, drawer: '' } })) === 0, deskOpenNoPick.body);
  const pickB = await call(drawerPost(as(A.deskCookie, '/api/operator/register-drawer', 'POST', { counterId: bPro })));
  const pickCafe = await call(drawerPost(as(A.deskCookie, '/api/operator/register-drawer', 'POST', { counterId: cafe })));
  ok('email login: another course\'s counter or a card-only counter can\'t be picked (404)', pickB.status === 404 && pickCafe.status === 404 && !setCookie(pickB.res, 'gr_drawer'));
  const forged = { ...A.deskCookie, gr_drawer: `${today}.${bPro}` };
  const forgedCash = await call(shopSalesPost(as(forged, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [{ shopItemId: A.hat.id, quantity: 1 }] })));
  ok('…and a cookie naming another course\'s counter counts as no pick (409)', forgedCash.status === 409 && forgedCash.body.error === DRAWER_NOT_PICKED, forgedCash.body);
  const stale = { ...A.deskCookie, gr_drawer: `${addDaysStr(today, -1)}.${pro}` };
  const staleCash = await call(shopSalesPost(as(stale, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [{ shopItemId: A.hat.id, quantity: 1 }] })));
  ok('…nor does yesterday\'s pick (picked per day)', staleCash.status === 409 && staleCash.body.error === DRAWER_NOT_PICKED);
  const pickPro = await call(drawerPost(as(A.deskCookie, '/api/operator/register-drawer', 'POST', { counterId: pro })));
  const DK = { ...A.deskCookie, gr_drawer: setCookie(pickPro.res, 'gr_drawer') ?? '' };
  ok('email login: picks the Pro shop register (remembered in this browser)', pickPro.status === 200 && DK.gr_drawer.endsWith(`.${pro}`), pickPro.body);
  const deskClosed = await call(shopSalesPost(as(DK, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [{ shopItemId: A.hat.id, quantity: 1 }] })));
  ok('…the Pro shop drawer is closed out, so cash waits (409 registerClosed)', deskClosed.status === 409 && deskClosed.body.registerClosed === true, deskClosed.body);
  const deskReopen = await call(registerOpenPost(as(DK, '/api/operator/register-open', 'POST', { counts: { d100: 1 } })));
  ok('…it reopens the Pro shop drawer, counted by bill and coin', deskReopen.status === 200 && (await prisma.registerOpen.findFirst({ where: { courseId: A.course.id, drawer: pro, kind: 'reopen' } }))?.startingCashCents === 10000, deskReopen.body);
  const deskCash2 = await call(shopSalesPost(as(DK, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [{ shopItemId: A.hat.id, quantity: 1 }] })));
  ok('…and its cash sale lands in the Pro shop drawer', deskCash2.status === 200 && (await prisma.shopSale.findUnique({ where: { id: (deskCash2.body.sale as { id: string }).id } }))?.drawer === pro, deskCash2.body);

  // A course without counters keeps the course register, as before.
  const C = await seed('c');
  const cOpen = await call(registerOpenPost(as(C.deskCookie, '/api/operator/register-open', 'POST', { counts: { d10: 2 } })));
  const cSale = await call(shopSalesPost(as(C.deskCookie, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [{ shopItemId: C.hat.id, quantity: 1 }] })));
  ok('a course without counters: the email login opens the course register and sells into it (drawer \'\')', cOpen.status === 200 && cSale.status === 200
    && (await prisma.registerOpen.findFirst({ where: { courseId: C.course.id } }))?.drawer === '' && (await prisma.shopSale.findFirst({ where: { courseId: C.course.id } }))?.drawer === '', [cOpen.body, cSale.body]);
  as(C.deskCookie, '/api/operator/register-open');
  ok('…and is never asked to pick', ((await call(registerOpenGet())).body).drawerPick === null);

  // ── other courses ──
  const BS = (await pin(devB, bShared.pin)).cookies;
  ok('another course\'s counter is not this course\'s drawer (cash refused)', (await cashRefused(A.course.id, bPro)) !== null && (await cashRefused(B.course.id, bPro)) === null);
  const bOpen = await call(registerOpenPost(as(BS, '/api/operator/register-open', 'POST', { counts: { d5: 2 } })));
  const bSum = await daySummary(B.course.id, today, bPro);
  ok('the other course opens its own counter\'s drawer ($10) and sees none of this course\'s cash', bOpen.status === 200 && bSum.ok && bSum.value.cashTakenCents === 0 && bSum.value.cashMoves.length === 0, bSum);
  ok('…and this course\'s last close-out holds none of it', (await lastDayClose(B.course.id)) === null);

  // ── the tee sheet at a counter: a manager's PIN for exactly one booking ──
  const ttPast = await prisma.teeTime.create({ data: { courseId: A.course.id, date: addDaysStr(today, -1), time: '09:00', holes: 18, greenFeeCents: 4000, cartFeeCents: 0, playersAvailable: 8 } });
  const ttNext = await prisma.teeTime.create({ data: { courseId: A.course.id, date: addDaysStr(today, 3), time: '09:00', holes: 18, greenFeeCents: 4000, cartFeeCents: 0, playersAvailable: 8 } });
  const mk = (tt: string, name: string, paymentStatus = 'manual') => prisma.booking.create({ data: { teeTimeId: tt, courseId: A.course.id, golferName: name, golferEmail: `${TAG}+${name.replace(/\W/g, '')}@t.local`, players: 2, greenFeeTotal: 8000, cartFeeTotal: 0, accessFeeTotal: 0, totalAmount: 8000, status: 'confirmed', paymentStatus } });
  const X = await mk(ttNext.id, 'Cancel Me'), Y = await mk(ttNext.id, 'Keep Me'), N = await mk(ttPast.id, 'No Show'), R = await mk(ttNext.id, 'Refund Me');
  const ST = (await pin(devPro, proShared.pin)).cookies;
  const patch = (ck: Record<string, string>, body: Record<string, unknown>) => call(bookingsPatch(as(ck, '/api/operator/bookings', 'PATCH', body)));
  const approve = (ck: Record<string, string>, body: Record<string, unknown>) => call(approvePost(as(ck, '/api/counter/approve', 'POST', body)));
  const clearMisses = () => prisma.counterPinMiss.deleteMany({ where: { device: { courseId: A.course.id } } });

  // Cancel.
  const cNo = await patch(ST, { id: X.id, action: 'cancel' });
  ok('cancel at a counter without a manager\'s PIN: 403 approvalNeeded, still booked', cNo.status === 403 && cNo.body.approvalNeeded === true && (await prisma.booking.findUniqueOrThrow({ where: { id: X.id } })).status === 'confirmed', cNo.body);
  const cNoKey = await approve(ST, { action: 'booking.cancel', bookingId: X.id, pin: nosheetPin.pin });
  ok('a manager without Cancel bookings can\'t approve it: the pad\'s one answer (401)', cNoKey.status === 401 && cNoKey.body.error === PIN_WRONG && Object.keys(cNoKey.body).length === 1, cNoKey.body);
  await clearMisses();
  const cOk = await approve(ST, { action: 'booking.cancel', bookingId: X.id, pin: mgrPin.pin });
  ok('the manager\'s PIN approves cancelling that booking (200)', cOk.status === 200 && typeof cOk.body.approval === 'string', cOk.body);
  secrets.push(String(cOk.body.approval));
  const cOther = await patch(ST, { id: Y.id, action: 'cancel', approval: cOk.body.approval });
  ok('…not another booking (403), which stays booked', cOther.status === 403 && (await prisma.booking.findUniqueOrThrow({ where: { id: Y.id } })).status === 'confirmed', cOther.body);
  const cWaive = await patch(ST, { id: X.id, action: 'cancel', waiveFee: true, approval: cOk.body.approval });
  ok('…not a cancel without the late fee (other terms, 403)', cWaive.status === 403, cWaive.body);
  const cDone = await patch(ST, { id: X.id, action: 'cancel', approval: cOk.body.approval });
  const cRow = await prisma.counterApproval.findFirst({ where: { targetId: X.id, action: 'booking.cancel' } });
  ok('…and with it the booking is cancelled once (200), asker and approver on record', cDone.status === 200 && (await prisma.booking.findUniqueOrThrow({ where: { id: X.id } })).status === 'cancelled'
    && !!cRow?.usedAt && cRow.resultId === X.id && cRow.requestedBy === `counter:${proShared.personId}` && cRow.approvedBy === `counter:${mgrPin.personId}`, cDone.body);
  const cReplay = await patch(ST, { id: Y.id, action: 'cancel', approval: cOk.body.approval });
  ok('…a replay is refused (403)', cReplay.status === 403 && (await prisma.booking.findUniqueOrThrow({ where: { id: Y.id } })).status === 'confirmed');
  ok('…and the counter_approved event names the booking', (await prisma.securityEvent.count({ where: { kind: 'counter_approved', detail: { contains: `booking.cancel on booking ${X.id}` } } })) === 1);

  // Mark a no-show, then undo it.
  const nNo = await patch(ST, { id: N.id, action: 'no_show' });
  ok('mark no-show without a manager\'s PIN: 403 approvalNeeded', nNo.status === 403 && nNo.body.approvalNeeded === true && !(await prisma.booking.findUniqueOrThrow({ where: { id: N.id } })).noShowAt, nNo.body);
  const nOk = await approve(ST, { action: 'booking.no_show', bookingId: N.id, pin: mgrPin.pin });
  const nWrongAction = await patch(ST, { id: N.id, action: 'cancel', approval: nOk.body.approval });
  ok('…a no-show approval doesn\'t cancel (403)', nWrongAction.status === 403 && (await prisma.booking.findUniqueOrThrow({ where: { id: N.id } })).status === 'confirmed', nWrongAction.body);
  const nOk2 = await approve(ST, { action: 'booking.no_show', bookingId: N.id, pin: mgrPin.pin });
  const nDone = await patch(ST, { id: N.id, action: 'no_show', approval: nOk2.body.approval });
  ok('…with one it is marked a no-show (200)', nOk.status === 200 && nDone.status === 200 && !!(await prisma.booking.findUniqueOrThrow({ where: { id: N.id } })).noShowAt, nDone.body);
  const uNo = await patch(ST, { id: N.id, action: 'still_coming' });
  ok('undo no-show without a manager\'s PIN: 403 approvalNeeded', uNo.status === 403 && uNo.body.approvalNeeded === true, uNo.body);
  const uOk = await approve(ST, { action: 'booking.still_coming', bookingId: N.id, pin: mgrPin.pin });
  await prisma.booking.update({ where: { id: N.id }, data: { totalAmount: 7000 } });
  const uChanged = await patch(ST, { id: N.id, action: 'still_coming', approval: uOk.body.approval });
  ok('…an approval for the booking as it was is refused once its price changed (403)', uOk.status === 200 && uChanged.status === 403 && !!(await prisma.booking.findUniqueOrThrow({ where: { id: N.id } })).noShowAt, uChanged.body);
  const uOk2 = await approve(ST, { action: 'booking.still_coming', bookingId: N.id, pin: mgrPin.pin });
  const uDone = await patch(ST, { id: N.id, action: 'still_coming', approval: uOk2.body.approval });
  ok('…with a fresh one the no-show is undone (200)', uDone.status === 200 && !(await prisma.booking.findUniqueOrThrow({ where: { id: N.id } })).noShowAt, uDone.body);

  // Refund a round: exactly the amount approved; the refund itself is the existing code, unchanged.
  const rNo = await patch(ST, { id: R.id, action: 'refund_round', amountCents: 1000, reason: 'rain' });
  ok('refund a round without a manager\'s PIN: 403 approvalNeeded', rNo.status === 403 && rNo.body.approvalNeeded === true, rNo.body);
  const rAll = await approve(ST, { action: 'booking.refund_round', bookingId: R.id, pin: mgrPin.pin });
  ok('…an approval names its amount ("all of it" is refused, 400)', rAll.status === 400, rAll.body);
  await clearMisses();
  const rOk = await approve(ST, { action: 'booking.refund_round', bookingId: R.id, amountCents: 1000, pin: mgrPin.pin });
  const rMore = await patch(ST, { id: R.id, action: 'refund_round', amountCents: 1500, reason: 'rain', approval: rOk.body.approval });
  ok('…another amount is refused (403)', rOk.status === 200 && rMore.status === 403, [rOk.body, rMore.body]);
  const rOk2 = await approve(ST, { action: 'booking.refund_round', bookingId: R.id, amountCents: 1000, pin: mgrPin.pin });
  const rUse = await patch(ST, { id: R.id, action: 'refund_round', amountCents: 1000, reason: 'rain', approval: rOk2.body.approval });
  ok('…the approved amount reaches the existing round refund, which answers as for any login (a round not paid by card: 409, nothing moved)', rUse.status === 409 && /hasn.t been paid by card/.test(String(rUse.body.error)) && (await prisma.moneyMove.count({ where: { bookingId: R.id } })) === 0, rUse.body);
  const rReplay = await patch(ST, { id: R.id, action: 'refund_round', amountCents: 1000, reason: 'rain', approval: rOk2.body.approval });
  ok('…and the approval is spent (a replay is 403)', rReplay.status === 403);

  // Where approvals don't apply.
  const snackAsk = await approve((await pin(devBar, barShared.pin)).cookies, { action: 'booking.cancel', bookingId: Y.id, pin: mgrPin.pin });
  ok('a counter that doesn\'t show the tee sheet can\'t ask (403)', snackAsk.status === 403, snackAsk.body);
  const bAsk = await approve(BS, { action: 'booking.cancel', bookingId: Y.id, pin: mgrPin.pin });
  ok('another course\'s tablet can\'t ask about this course\'s booking (404)', bAsk.status === 404, bAsk.body);
  const mgrCancel = await patch((await pin(devPro, mgrPin.pin)).cookies, { id: Y.id, action: 'cancel' });
  ok('a manager\'s own PIN at the counter cancels without asking (it holds the key)', mgrCancel.status === 200, mgrCancel.body);

  // Email logins unchanged.
  const Z = await mk(ttNext.id, 'Desk Cancel');
  const deskNo = await patch(A.desk2Cookie, { id: Z.id, action: 'cancel' });
  ok('email login without Cancel bookings: refused as before (403, no approval offered)', deskNo.status === 403 && deskNo.body.approvalNeeded === undefined, deskNo.body);
  const deskApproval = await patch(A.desk2Cookie, { id: Z.id, action: 'cancel', approval: cOk.body.approval });
  ok('…and an approval token does nothing for it (403)', deskApproval.status === 403 && (await prisma.booking.findUniqueOrThrow({ where: { id: Z.id } })).status === 'confirmed');
  const deskYes = await patch(A.deskCookie, { id: Z.id, action: 'cancel' });
  ok('email login with Cancel bookings: cancels as before (200)', deskYes.status === 200, deskYes.body);

  // ── cash counters by their tabs (final review 2026-12-08) and every cash path naming its drawer ──
  const teeDesk = (await add(A.ownerCookie, { action: 'add_counter', name: 'Tee desk', tabs: ['teesheet'], takesCash: true })).counterId as string;
  const memDesk = (await add(A.ownerCookie, { action: 'add_counter', name: 'Members desk', tabs: ['members'], takesCash: true })).counterId as string;
  const teePin = await add(A.ownerCookie, { action: 'add_pin', kind: 'shared', counterId: teeDesk });
  const memPin = await add(A.ownerCookie, { action: 'add_pin', kind: 'shared', counterId: memDesk });
  secrets.push(String(teePin.pin), String(memPin.pin));
  const devTee = await pair(A.ownerCookie, teeDesk), devMem = await pair(A.ownerCookie, memDesk);
  secrets.push(devTee, devMem);
  const moveOf = (where: Record<string, unknown>) => prisma.moneyMove.findFirst({ where: { courseId: A.course.id, method: 'cash', ...where }, orderBy: { at: 'desc' } });
  const saleOf = async (body: Record<string, unknown>) => prisma.shopSale.findUnique({ where: { id: String((body.sale as { id?: string } | undefined)?.id ?? body.saleId ?? '') } });

  // A tee-sheet-only cash counter: opens, takes cash for rounds, closes out.
  const tee0 = await pin(devTee, teePin.pin);
  const TS = tee0.cookies;
  const teeSession = await sessionFor(TS);
  ok('tee-sheet-only cash counter: its PIN opens and closes out the drawer (no Register, no Sell)', !!teeSession && teeSession.permissions.includes('shop.open') && teeSession.permissions.includes('shop.close') && !teeSession.permissions.includes('shop.sell'), teeSession?.permissions);
  ok('…and the first PIN of the day is asked to open it', tee0.body.openRegister === true, tee0.body);
  const teeOpen = await call(registerOpenPost(as(TS, '/api/operator/register-open', 'POST', { counts: { d20: 2 } })));
  ok('…it opens its own drawer ($40)', teeOpen.status === 200 && (await prisma.registerOpen.findFirst({ where: { courseId: A.course.id, drawer: teeDesk } }))?.startingCashCents === 4000, teeOpen.body);
  const tb1 = await mk(ttToday.id, 'Tee Cash');
  const tc = await patch(TS, { id: tb1.id, action: 'take_cash' });
  ok('…Take cash: the round\'s sale and its ledger line are the tee desk\'s', tc.status === 200 && (await saleOf(tc.body))?.drawer === teeDesk && (await moveOf({ bookingId: tb1.id }))?.drawer === teeDesk, tc.body);
  const tb2 = await mk(ttToday.id, 'Split Pair');
  const sp = await patch(TS, { id: tb2.id, action: 'split', splitPlayers: 1, splitName: 'Other Half', thenCash: true });
  ok('…Pay separately + cash: the split-off player\'s sale is the tee desk\'s', sp.status === 200 && !!sp.body.saleId && (await saleOf(sp.body))?.drawer === teeDesk, sp.body);
  const wk = await call(bookingsPost(as(TS, '/api/operator/bookings', 'POST', { teeTimeId: ttToday.id, golferName: 'Walk Now', players: 1, checkInNow: true })));
  ok('…a walk-in paying cash now: its sale is the tee desk\'s', wk.status === 200 && (await saleOf(wk.body))?.drawer === teeDesk, wk.body);
  const teeSum = await daySummary(A.course.id, today, teeDesk);
  const teeClose = await call(registerClosePost(as(TS, '/api/operator/register-close', 'POST', { countedCashCents: 4000 + (teeSum.ok ? teeSum.value.cashTakenCents : 0), leaveInCents: 4000 })));
  ok('…and closes out even on its own', teeClose.status === 200 && (teeClose.body.close as Record<string, unknown>).differenceCents === 0 && (teeClose.body.close as Record<string, unknown>).drawer === teeDesk, teeClose.body);

  // A members-only cash counter: takes dues cash into its own drawer.
  const MD = (await pin(devMem, memPin.pin)).cookies;
  const memOpen = await call(registerOpenPost(as(MD, '/api/operator/register-open', 'POST', { counts: { d50: 1 } })));
  const tier = await prisma.membershipTier.create({ data: { courseId: A.course.id, name: 'Full', annualFeeCents: 30_000, initiationFeeCents: 0, termMonths: 12 } });
  const addedM = await call(membersPost(as(MD, '/api/operator/members', 'POST', { name: 'Dee Dues', email: `${TAG}-dee@t.local`, phone: '', tierId: tier.id, notes: '' })));
  const dues = await call(membersPatch(as(MD, '/api/operator/members', 'PATCH', { id: String(addedM.body.id), action: 'mark_paid', method: 'cash' })));
  ok('members-only cash counter: opens its drawer and takes dues cash into it', memOpen.status === 200 && addedM.status === 201 && dues.status === 200 && (await moveOf({ what: 'dues', membershipId: String(addedM.body.id) }))?.drawer === memDesk, [memOpen.body, addedM.body, dues.body]);
  // Statement cash: a manager's PIN at the members desk (Manage members), into that drawer.
  const MM = (await pin(devMem, mgrPin.pin)).cookies;
  const stmt = await prisma.memberStatement.create({ data: { courseId: A.course.id, membershipId: String(addedM.body.id), period: '2026-11', closedAt: new Date(), dueAt: new Date(Date.now() + 86_400_000), totalCents: 1800, payToken: `${TAG}-st` } });
  const stPaid = await call(memberAccountsPost(as(MM, '/api/operator/member-accounts', 'POST', { action: 'mark_paid', statementId: stmt.id, method: 'cash' })));
  ok('statement paid in cash at the members desk: the ledger line is that drawer\'s', stPaid.status === 200 && (await moveOf({ what: 'account', membershipId: String(addedM.body.id) }))?.drawer === memDesk, stPaid.body);

  // Event cash at the Pro shop (a manager's PIN: counter payments, events, refunds), into the Pro shop drawer.
  const ev = await prisma.courseEvent.create({ data: { courseId: A.course.id, name: 'Club night', date: '2031-05-14', startTime: '08:00', holdFrom: '07:00', holdTo: '12:30' } });
  const PM = (await pin(devPro, mgrPin.pin)).cookies;
  const evCall = (body: Record<string, unknown>) => call(eventPaymentsPost(as(PM, `/api/operator/events/${ev.id}/payments`, 'POST', body), { params: Promise.resolve({ id: ev.id }) }));
  const evRec = await evCall({ action: 'record', amount: '40', method: 'cash', kind: 'deposit' });
  const evPay = await prisma.courseEventPayment.findFirst({ where: { eventId: ev.id, method: 'cash' } });
  ok('event cash recorded at the Pro shop: its ledger line is the Pro shop drawer\'s', evRec.status === 200 && (await moveOf({ what: 'event', eventPaymentId: evPay?.id, direction: 'in' }))?.drawer === pro, evRec.body);
  const openPay = await prisma.courseEventPayment.create({ data: { eventId: ev.id, courseId: A.course.id, kind: 'balance', label: 'Balance', amountCents: 2000, method: 'link', status: 'open', payToken: `${TAG}-ev` } });
  const evOther = await evCall({ action: 'paid_other', paymentId: openPay.id, method: 'cash' });
  ok('an open event link taken in cash at the Pro shop: the Pro shop drawer\'s', evOther.status === 200 && (await moveOf({ what: 'event', eventPaymentId: openPay.id }))?.drawer === pro, evOther.body);
  const evRef = await evCall({ action: 'refund', paymentId: evPay?.id, amount: '10', reason: 'one dropped out' });
  ok('an event cash refund at the Pro shop comes out of the Pro shop drawer', evRef.status === 200 && (await moveOf({ what: 'event', eventPaymentId: evPay?.id, direction: 'out' }))?.drawer === pro, evRef.body);
  const evClosed = await call(eventPaymentsPost(as((await pin(devTee, mgrPin.pin)).cookies, `/api/operator/events/${ev.id}/payments`, 'POST', { action: 'record', amount: '5', method: 'cash', kind: 'other' }), { params: Promise.resolve({ id: ev.id }) }));
  ok('event cash at a counter whose drawer is closed out is refused (409 registerClosed)', evClosed.status === 409 && evClosed.body.registerClosed === true, evClosed.body);

  // A Register-only cash counter (the Bar): cash for its own items, never for a round.
  const BR = (await pin(devBar, barShared.pin)).cookies;
  const barOpen = await call(registerOpenPost(as(BR, '/api/operator/register-open', 'POST', { counts: { d20: 1 } })));
  const barSale = await call(shopSalesPost(as(BR, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [{ shopItemId: A.hat.id, quantity: 1 }] })));
  ok('Register-only cash counter: opens its drawer and rings up a cash sale into it (Cam: "Yes, cash for its own sales")', barOpen.status === 200 && barSale.status === 200 && (await saleOf(barSale.body))?.drawer === bar, [barOpen.body, barSale.body]);
  const tb3 = await mk(ttToday.id, 'Bar Round');
  const barRound = await call(shopSalesPost(as(BR, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [], bookingIds: [tb3.id] })));
  const barTake = await patch(BR, { id: tb3.id, action: 'take_cash' });
  ok('…but it can\'t take payment for a round (403 at the register and on the tee sheet), the round still owes', barRound.status === 403 && barTake.status === 403 && (await prisma.booking.findUniqueOrThrow({ where: { id: tb3.id } })).paymentStatus === 'manual', [barRound.body, barTake.body]);
  // "Took cash instead" on an open link sale, at the Bar: the Bar drawer's.
  const link = await createSale({ courseId: A.course.id, lines: [{ shopItemId: A.hat.id, quantity: 1 }], pay: 'link', soldBy: 'test', customerPhone: '5555550100' });
  const took = link.ok ? await call(shopSalesPatch(as(BR, '/api/operator/shop-sales', 'PATCH', { action: 'paid_cash', id: link.value.id }))) : null;
  ok('"Took cash instead" at the Bar: the sale and its ledger line are the Bar drawer\'s', !!took && took.status === 200 && (await prisma.shopSale.findUnique({ where: { id: link.ok ? link.value.id : '' } }))?.drawer === bar && (await moveOf({ saleId: link.ok ? link.value.id : '' }))?.drawer === bar, took?.body);

  // A Bar sale returned at the Pro shop: the cash comes out of the Pro shop drawer, the Bar's stays whole.
  const barSaleId = String((barSale.body.sale as { id: string }).id);
  const barLine = (await prisma.shopSaleLine.findFirstOrThrow({ where: { saleId: barSaleId } })).id;
  const proBefore = await daySummary(A.course.id, today, pro);
  const back = await call(shopSalesPatch(as((await pin(devPro, mgrPin.pin)).cookies, '/api/operator/shop-sales', 'PATCH', { action: 'refund', id: barSaleId, lines: [{ lineId: barLine, quantity: 1 }], reason: 'wrong size' })));
  const proAfter = await daySummary(A.course.id, today, pro), barNow = await daySummary(A.course.id, today, bar);
  ok('a Bar sale returned at the Pro shop: the refund is the Pro shop drawer\'s', back.status === 200 && (await prisma.shopSaleRefund.findFirst({ where: { saleId: barSaleId } }))?.drawer === pro
    && proBefore.ok && proAfter.ok && proAfter.value.cashRefunds.cents === proBefore.value.cashRefunds.cents + 2500, back.body);
  const BR2 = (await pin(devBar, barShared.pin)).cookies;
  const barExpected = 2000 + (barNow.ok ? barNow.value.cashTakenCents : 0);
  const barClose = await call(registerClosePost(as(BR2, '/api/operator/register-close', 'POST', { countedCashCents: barExpected, leaveInCents: 2000 })));
  ok('…the Bar closes out even with its sales in full (the refund isn\'t its), the Pro shop counts one hat less', barNow.ok && barNow.value.cashRefunds.cents === 0 && barClose.status === 200 && (barClose.body.close as Record<string, unknown>).differenceCents === 0, barClose.body);

  // The card-only counter refuses cash on every path.
  const CS2 = (await pin(devCafe, cafeShared.pin)).cookies;
  const tb4 = await mk(ttToday.id, 'Cafe Round');
  const cafeTake = await patch(CS2, { id: tb4.id, action: 'take_cash' });
  const cafeWalk = await call(bookingsPost(as(CS2, '/api/operator/bookings', 'POST', { teeTimeId: ttToday.id, golferName: 'Cafe Walk', players: 1, checkInNow: true })));
  const link2 = await createSale({ courseId: A.course.id, lines: [{ shopItemId: A.hat.id, quantity: 1 }], pay: 'link', soldBy: 'test', customerPhone: '5555550100' });
  const cafeTook = link2.ok ? await call(shopSalesPatch(as(CS2, '/api/operator/shop-sales', 'PATCH', { action: 'paid_cash', id: link2.value.id }))) : null;
  ok('card-only: Take cash, a walk-in paying cash and "Took cash instead" are all refused with the card-only answer', cafeTake.status === 409 && cafeTake.body.error === COUNTER_CARD_ONLY
    && cafeWalk.status === 409 && cafeWalk.body.error === COUNTER_CARD_ONLY && cafeTook?.status === 409 && cafeTook.body.error === COUNTER_CARD_ONLY && (await prisma.booking.findUniqueOrThrow({ where: { id: tb4.id } })).paymentStatus === 'manual', [cafeTake.body, cafeWalk.body, cafeTook?.body]);

  // ── second review (2026-12-08): the course register is never stranded, and any login that takes cash picks ──
  const D = await seed('d');
  const dOpen = await call(registerOpenPost(as(D.deskCookie, '/api/operator/register-open', 'POST', { counts: { d20: 5 } })));
  const dSale = await call(shopSalesPost(as(D.deskCookie, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [{ shopItemId: D.hat.id, quantity: 2 }] })));
  ok('no counters yet: the course register opens with $100 and takes a $50 cash sale', dOpen.status === 200 && dSale.status === 200, [dOpen.body, dSale.body]);
  const dCounter = (await add(D.ownerCookie, { action: 'add_counter', name: 'Pro shop', tabs: ['teesheet', 'shop'], takesCash: true })).counterId as string;
  as(D.deskCookie, '/api/operator/register-open');
  const dPick = ((await call(registerOpenGet())).body.drawerPick) as { counters: { id: string; name: string }[]; current: unknown } | null;
  ok('a counter is added mid-day: the still-open course register is offered first, beside the counter', !!dPick && dPick.current === null && dPick.counters[0]?.id === '' && dPick.counters[0]?.name === 'Course register' && dPick.counters.some(c => c.id === dCounter), dPick);
  const dPickRes = await call(drawerPost(as(D.deskCookie, '/api/operator/register-drawer', 'POST', { counterId: '' })));
  const DD = { ...D.deskCookie, gr_drawer: setCookie(dPickRes.res, 'gr_drawer') ?? '' };
  ok('…the email login picks the course register', dPickRes.status === 200 && (dPickRes.body.current as { id: string } | null)?.id === '', dPickRes.body);
  const dReopen = await call(registerOpenPost(as(DD, '/api/operator/register-open', 'POST', { counts: { d1: 1 } })));
  ok('…it can\'t open the course register again (only finish it)', dReopen.status === 409, dReopen.body);
  const dClose = await call(registerClosePost(as(DD, '/api/operator/register-close', 'POST', { counts: { d100: 1, d50: 1 }, leaveInCents: 0 })));
  const dc = dClose.body.close as Record<string, unknown>;
  ok('…and closes it out: expected $150, counted $150, even, the course register\'s', dClose.status === 200 && dc.expectedCashCents === 15000 && dc.differenceCents === 0 && dc.drawer === '', dClose.body);
  const dLast = await lastDayClose(D.course.id);
  ok('…Revenue\'s last close-out has it', !!dLast && dLast.differenceCents === 0 && dLast.sessions === 1, dLast);
  as(DD, '/api/operator/register-open');
  const dAfter = ((await call(registerOpenGet())).body.drawerPick) as { counters: { id: string }[]; current: unknown } | null;
  const dAgain = await call(drawerPost(as(D.deskCookie, '/api/operator/register-drawer', 'POST', { counterId: '' })));
  ok('once closed out the course register is no longer offered (and can\'t be picked, 404)', !!dAfter && !dAfter.counters.some(c => c.id === '') && dAfter.current === null && dAgain.status === 404, [dAfter, dAgain.body]);

  // Logins that take cash without Sell: Mark paid at the counter only, or Add members and take dues only.
  const payOnly = await prisma.courseStaff.create({ data: { courseId: A.course.id, email: `${TAG}-a-payonly@t.local`, password: 'x', name: 'Pay only', permissions: ['sheet.view', 'sheet.checkin', 'sheet.counter_payment'], permissionsSetAt: new Date() } });
  const memOnly = await prisma.courseStaff.create({ data: { courseId: A.course.id, email: `${TAG}-a-memonly@t.local`, password: 'x', name: 'Members only', permissions: ['sheet.view', 'members.view', 'members.counter'], permissionsSetAt: new Date() } });
  const PO = { gr_operator: await signStaffToken({ staffId: payOnly.id, courseId: A.course.id, email: payOnly.email, sv: 0 }) };
  const MO = { gr_operator: await signStaffToken({ staffId: memOnly.id, courseId: A.course.id, email: memOnly.email, sv: 0 }) };
  const poB = await mk(ttToday.id, 'Pay Only');
  const poNo = await patch(PO, { id: poB.id, action: 'take_cash' });
  ok('a Mark-paid-only login: Take cash before picking says to pick (409)', poNo.status === 409 && poNo.body.error === DRAWER_NOT_PICKED, poNo.body);
  as(PO, '/api/operator/register-drawer');
  const poList = await call(drawerGet());
  const poPick = await call(drawerPost(as(PO, '/api/operator/register-drawer', 'POST', { counterId: teeDesk })));
  ok('…it can read the choice and pick (no Sell needed)', poList.status === 200 && poPick.status === 200, [poList.body, poPick.body]);
  const POK = { ...PO, gr_drawer: setCookie(poPick.res, 'gr_drawer') ?? '' };
  // The tee desk was closed out earlier; the Members desk is still open, so pick it for the cash.
  const poPick2 = await call(drawerPost(as(PO, '/api/operator/register-drawer', 'POST', { counterId: memDesk })));
  const POK2 = { ...PO, gr_drawer: setCookie(poPick2.res, 'gr_drawer') ?? POK.gr_drawer };
  const poYes = await patch(POK2, { id: poB.id, action: 'take_cash' });
  ok('…then Take cash lands in the drawer it picked', poYes.status === 200 && (await saleOf(poYes.body))?.drawer === memDesk, poYes.body);
  as(MO, '/api/operator/register-open');
  ok('a dues-only login reads the register card (it shows the pick)', (await call(registerOpenGet())).status === 200);
  const moPick = await call(drawerPost(as(MO, '/api/operator/register-drawer', 'POST', { counterId: memDesk })));
  const MOK = { ...MO, gr_drawer: setCookie(moPick.res, 'gr_drawer') ?? '' };
  const moAdd = await call(membersPost(as(MOK, '/api/operator/members', 'POST', { name: 'Mo Dues', email: `${TAG}-mo@t.local`, phone: '', tierId: tier.id, notes: '' })));
  const moPaid = await call(membersPatch(as(MOK, '/api/operator/members', 'PATCH', { id: String(moAdd.body.id), action: 'mark_paid', method: 'cash' })));
  ok('…picks the Members desk and its dues cash lands there', moPick.status === 200 && moPaid.status === 200 && (await moveOf({ what: 'dues', membershipId: String(moAdd.body.id) }))?.drawer === memDesk, [moPick.body, moPaid.body]);

  // A card or account sale made before a pick belongs to no drawer ('' never '?pick').
  const preLink = await createSale({ courseId: A.course.id, lines: [{ shopItemId: A.hat.id, quantity: 1 }], pay: 'link', soldBy: 'test', customerPhone: '5555550100', drawer: PICK_DRAWER });
  ok('a pay-link sale rung up before a pick is stored with no drawer', preLink.ok && (await prisma.shopSale.findUniqueOrThrow({ where: { id: preLink.value.id } })).drawer === '');
  ok('no row anywhere is left in the "?pick" marker', (await prisma.shopSale.count({ where: { drawer: PICK_DRAWER } })) === 0 && (await prisma.moneyMove.count({ where: { drawer: PICK_DRAWER } })) === 0 && (await prisma.shopSaleRefund.count({ where: { drawer: PICK_DRAWER } })) === 0);

  // ── no secret anywhere ──
  const evs = await prisma.securityEvent.findMany({ where: { OR: [{ ip: { startsWith: `198.18.${RUN}.` } }, { detail: { contains: 'counter approval' } }] } });
  ok(`security events (${evs.length}) hold no PIN, device token or approval token`, evs.length > 5 && !evs.some(e => secrets.some(sec => sec && (e.detail.includes(sec) || e.email.includes(sec)))));
  const rows = await prisma.counterApproval.findMany({ where: { courseId: A.course.id } });
  const leaks = rows.flatMap(r => secrets.filter(sec => sec && JSON.stringify(r).includes(sec)).map(sec => `${r.action}:${sec.length}`));
  ok('approval rows hold no PIN or token', rows.length >= 6 && leaks.length === 0, leaks);

  await cleanup();
  await prisma.$disconnect();
  console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); await prisma.$disconnect(); process.exit(1); });
