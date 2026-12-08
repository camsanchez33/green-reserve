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
import { cashRefused, COUNTER_CARD_ONLY, DRAWER_NOT_PICKED } from '../src/lib/takes-cash';
import { todayIn, addDaysStr } from '../src/lib/course-time';
import { POST as countersPost } from '../src/app/api/operator/counters/route';
import { POST as pairPost } from '../src/app/api/counter/pair/route';
import { GET as padGet } from '../src/app/api/counter/pad/route';
import { POST as pinPost } from '../src/app/api/counter/pin/route';
import { POST as approvePost } from '../src/app/api/counter/approve/route';
import { POST as shopSalesPost, PATCH as shopSalesPatch } from '../src/app/api/operator/shop-sales/route';
import { PATCH as bookingsPatch } from '../src/app/api/operator/bookings/route';
import { POST as drawerPost } from '../src/app/api/operator/register-drawer/route';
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
