// NS-MIDNIGHT (Cam 2026-11-30: "at midnight at the end of the day anyone who has not checked in or paid for that
// day is marked a no show and is charged that fee at midnight, and the course can mark someone as a no show and
// they will get charged that night as well, and they can only mark someone as a no show after their tee time, and
// it can only be charged the no show fee to match the terms the golfer agreed to"), Cam's fee ruling (2026-11-30: the
// no-show fee less a cutoff hold already kept, plus GreenReserve's booking fee), the final-review fixes (the race with
// a payment in flight, the Dec 1 floor, the charge-path gate, counter bookings, per-recipient heads-up), and NS-HEADSUP
// (Build, for Cam's approval): the 9pm email to the course. Real database, Stripe and Resend stubbed; the staff
// actions go through the real PATCH /api/operator/bookings handler.
// Run: npx tsx scripts/noshow-midnight-db-test.ts   (needs DATABASE_URL — a local Postgres, never prod)
import { readFileSync } from 'fs';
import { NextRequest } from 'next/server';

let jar: Record<string, string> = {};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers');
nextHeaders.cookies = async () => ({ get: (n: string) => (jar[n] ? { name: n, value: jar[n] } : undefined), getAll: () => [], has: (n: string) => n in jar, set: () => {} });
nextHeaders.headers = async () => new Headers({ 'user-agent': 'test-browser' });
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextServer = require('next/server');
nextServer.after = (task: unknown) => { void Promise.resolve(typeof task === 'function' ? (task as () => unknown)() : task).catch(() => {}); };

process.env.RESEND_API_KEY = 're_test_fake';
process.env.NEXT_PUBLIC_URL = 'https://greenreserve.test';
// Email stub: everything sent to Resend; an address in failFor is refused.
const mails: { to: string[]; subject: string; text: string; html: string }[] = [];
const failFor = new Set<string>();
globalThis.fetch = (async (_u: unknown, init?: { body?: unknown }) => {
  const b = JSON.parse(String(init?.body ?? '{}'));
  const to: string[] = Array.isArray(b.to) ? b.to : [b.to];
  if (to.some(a => failFor.has(a))) return new Response(JSON.stringify({ name: 'validation_error', message: 'refused' }), { status: 422, headers: { 'content-type': 'application/json' } });
  mails.push({ to, subject: b.subject, text: b.text, html: b.html });
  return new Response(JSON.stringify({ id: `em_${mails.length}` }), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

import { prisma } from '../src/lib/prisma';
import { stripe } from '../src/lib/stripe';
import { signToken } from '../src/lib/auth';
import { todayIn, addDaysStr } from '../src/lib/course-time';
import {
  markNoShow, dueDayEndNoShows, dueNoShowCharges, chargeNoShow, dayEndChargeList, liveNoShowCharge, refundNoShowAfterPayment,
  noShowPlan, noShowClosed, NO_SHOW_DAY_END_FROM, NO_SHOW_CLAIM_STALE_MS,
} from '../src/lib/no-show-fee';
import { CHARGE_STALE_MS, READER_STALE_MS, performCheckIn } from '../src/lib/checkin-booking';
import { liveSeparateFee } from '../src/lib/access-fee';
import { settleStaleRoundReaders, settleRoundReader } from '../src/lib/reader-rounds';
import { settleAtCounter } from '../src/lib/counter-pay';
import { onlineBookingBlock } from '../src/lib/golfer-record';
import { sendNoShowHeadsUps, headsUpRecipients } from '../src/lib/no-show-heads-up';
import { describePolicy, policyFrom } from '../src/lib/cancel-policy';
import { CURRENT_TERMS_VERSION, NO_SHOW_DAY_END_TERMS_VERSION, SHOP_FEE_TERMS_VERSION, agreedToDayEndNoShow } from '../src/lib/terms';
import { PATCH } from '../src/app/api/operator/bookings/route';

// Wall-clock guard: this test needs "today" to already have tee times that have gone off (00:00-00:04) and ones still to come
// (15:00+), and a day that does not roll over mid-run. Within 30 minutes of UTC midnight that fails (seen 2026-12-07 at
// 23:58 and 00:00 UTC), so near midnight the whole process runs on a clock moved 12 hours (set once, ticking normally).
// TEST_FAKE_NOW (an ISO time) forces the starting clock, to prove the guard.
{
  const RealDate = Date;
  const start = process.env.TEST_FAKE_NOW ? new RealDate(process.env.TEST_FAKE_NOW).getTime() : RealDate.now();
  const real0 = RealDate.now();
  const minuteOfDay = Math.floor((start % 86_400_000) / 60_000);
  const nearMidnight = minuteOfDay >= 23 * 60 + 30 || minuteOfDay < 30;
  const offset = process.env.TEST_FAKE_NOW ? start - real0 + (nearMidnight ? 12 * 3600_000 : 0) : (nearMidnight ? 12 * 3600_000 : 0);
  if (offset !== 0) {
    class ShiftedDate extends RealDate {
      constructor(...a: unknown[]) { if (a.length === 0) super(RealDate.now() + offset); else super(...(a as [number])); }
      static now() { return RealDate.now() + offset; }
    }
    globalThis.Date = ShiftedDate as unknown as DateConstructor;
  }
}

// Stripe stub: every charge succeeds; each is recorded per booking as 'course' (no-show fee), 'gr' (booking fee) or 'round'.
let n = 0;
let duringRoundCharge: (() => Promise<void>) | null = null;
/** One-shot hooks while a charge of that kind is at Stripe (final re-review: the booking fee held open). */
const onPi: Partial<Record<'course' | 'gr' | 'round', () => Promise<void>>> = {};
const charges: { bookingId: string; amount: number; kind: 'course' | 'gr' | 'round' }[] = [];
const refunds: string[] = [];
const piAmount = new Map<string, number>();
const st = stripe as unknown as Record<string, Record<string, unknown>>;
st.paymentMethods.create = async () => ({ id: `pm_clone_${++n}` });
st.paymentIntents.search = async () => ({ data: [] });
st.paymentIntents.create = async (p: { amount: number; description?: string; metadata?: { bookingId?: string } }) => {
  const d = p.description ?? '';
  const bookingId = p.metadata?.bookingId ?? /booking (\S+)/.exec(d)?.[1] ?? '?';
  const kind = /^No-show fee/.test(d) ? 'course' : /GreenReserve booking fee/.test(d) ? 'gr' : 'round';
  if (kind === 'round' && duringRoundCharge) { const f = duringRoundCharge; duringRoundCharge = null; await f(); }
  { const f = onPi[kind]; if (f) { delete onPi[kind]; await f(); } }
  charges.push({ bookingId, amount: p.amount, kind });
  const id = `pi_nsm_${++n}`;
  piAmount.set(id, p.amount);
  return { id, amount: p.amount, status: 'succeeded', created: Math.floor(Date.now() / 1000), latest_charge: `ch_${n}` };
};
// Reader intents: the tests set what Stripe says each one is.
const readerIntents = new Map<string, { status: string; amount: number }>();
const readerCancels: string[] = [];
st.paymentIntents.retrieve = async (id: string) => { const r = readerIntents.get(id); return { id, status: r?.status ?? 'canceled', amount: r?.amount ?? 0, application_fee_amount: 300, created: Math.floor(Date.now() / 1000) - 3600 }; };
st.paymentIntents.capture = async (id: string) => { const r = readerIntents.get(id); if (r) r.status = 'succeeded'; return { id, status: 'succeeded', amount: r?.amount ?? 0, application_fee_amount: 300 }; };
st.paymentIntents.cancel = async (id: string) => { readerCancels.push(id); const r = readerIntents.get(id); if (r) r.status = 'canceled'; return { id, status: 'canceled' }; };
{ const term = (stripe as unknown as { terminal: { readers: Record<string, unknown> } }).terminal;
  term.readers.retrieve = async () => ({ id: 'tmr_x', action: null });
  term.readers.cancelAction = async () => ({}); }
st.refunds.create = async (p: { payment_intent: string; amount?: number }) => { refunds.push(p.payment_intent); return { id: `re_nsm_${++n}`, amount: p.amount ?? piAmount.get(p.payment_intent) ?? 0, status: 'succeeded' }; };

const TAG = 'nsmidnight';
let failed = 0;
// One-shot hooks on the two conditional writes: check-in's card claim and the counter settle (re-review harness).
let onClaim: (() => Promise<void>) | null = null;
let onSettle: (() => Promise<void>) | null = null;
(prisma as unknown as { $use: (f: (p: { model?: string; action: string; args: { data?: Record<string, unknown> } }, next: (p: unknown) => Promise<unknown>) => Promise<unknown>) => void }).$use(async (params, next) => {
  if (params.model === 'Booking' && params.action === 'updateMany') {
    const data = params.args?.data ?? {};
    if (onClaim && data.shopLockedAt instanceof Date && Object.keys(data).length === 1) { const f = onClaim; onClaim = null; await f(); }
    if (onSettle && data.status === 'completed' && 'paidOffline' in data) { const f = onSettle; onSettle = null; await f(); }
  }
  return next(params);
});
const deferred = () => { let res!: () => void; const p = new Promise<void>(r => { res = r; }); return { p, res }; };
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)?.slice(0, 600)}`); if (!c) failed++; };

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.memberCharge.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseMembership.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.paymentEvent.deleteMany({ where: { booking: { courseId: { in: ids } } } });
  await prisma.bookingEvent.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseEvent.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.blackout.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseStaff.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'noshow-headsup:' } } });
}

// Today is before the rule's first day (NO_SHOW_DAY_END_FROM), so these runs move the floor back with `from`;
// section 3 checks the real floor.
const FROM = '2026-01-01';
/** The cron's no-show steps, in its order (3a2 reader claims, 3b2 then 3c), at `now`. */
async function midnightRun(now: Date, from: string = FROM) {
  await settleStaleRoundReaders(now);
  for (const id of await dueDayEndNoShows(now, { from })) await markNoShow(id, { type: 'cron' }, { auto: true, endOfDay: true });
  for (const id of await dueNoShowCharges(now)) await chargeNoShow(id);
}
const chargedFor = (id: string, kind?: 'course' | 'gr' | 'round') => charges.filter(c => c.bookingId === id && (!kind || c.kind === kind));
const totals = (id: string) => ({ course: chargedFor(id, 'course').reduce((s, c) => s + c.amount, 0), gr: chargedFor(id, 'gr').reduce((s, c) => s + c.amount, 0), round: chargedFor(id, 'round').reduce((s, c) => s + c.amount, 0) });
const ledgerFor = (id: string) => prisma.moneyMove.findMany({ where: { bookingId: id }, select: { what: true, direction: true, amountCents: true, account: true } });
const fresh = (id: string) => prisma.booking.findUniqueOrThrow({ where: { id }, include: { teeTime: true, course: true } });

(async () => {
  if (/neon\.tech|greenreserve\.app/.test(process.env.DATABASE_URL ?? '')) { console.error('Refusing: DATABASE_URL looks like prod.'); process.exit(1); }
  await cleanup();
  const tz = 'UTC';
  const today = todayIn(tz);
  const yesterday = addDaysStr(today, -1);
  const tomorrow = addDaysStr(today, 1);
  const afterTonight = new Date(`${tomorrow}T00:30:00Z`); // the first run after tonight's midnight
  const ninePm = new Date(`${today}T21:30:00Z`);

  const op = await prisma.courseOperator.create({ data: { name: 'Owner', email: `${TAG}+owner@t.local`, password: 'x', emailVerified: true } });
  const mkCourse = (slug: string, o: Record<string, unknown> = {}) => prisma.course.create({ data: {
    name: `Midnight GC ${slug}`, slug: `${TAG}-${slug}`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '0', holes: 18, timezone: tz,
    noShowFeeCents: 2000, stripeAccountId: 'acct_test_nsm', stripeAccountActive: true, takesCash: true, ...o } });
  const course = await mkCourse('a', { onlineBlockNoShows: 1, onlineBlockMonths: 12 });
  const noFee = await mkCourse('nofee', { noShowFeeCents: 0 });

  let t = 0;
  const slot = async (courseId: string, date: string, time?: string, eventId: string | null = null) => prisma.teeTime.create({ data: {
    courseId, date, time: time ?? `${String(6 + Math.floor(t / 60)).padStart(2, '0')}:${String(t++ % 60).padStart(2, '0')}`,
    holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 4, playersBooked: 2, ...(eventId ? { eventId, status: 'blocked' } : {}) } });
  /** An online booking for 2 under the current terms: a $25 no-show fee agreed at booking, $3 of GreenReserve fee, a card. */
  const book = async (date: string, o: Record<string, unknown> = {}, opts: { courseId?: string; time?: string; eventId?: string } = {}) => {
    const courseId = opts.courseId ?? course.id;
    const tt = await slot(courseId, date, opts.time, opts.eventId ?? null);
    return prisma.booking.create({ data: {
      teeTimeId: tt.id, courseId, golferName: `Golfer ${++n} Q`, golferEmail: `${TAG}+g${n}@t.local`, players: 2,
      greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 300, totalAmount: 10300, status: 'confirmed', paymentStatus: 'card_on_file', source: 'online',
      stripeCustomerId: 'cus_nsm', stripePaymentMethodId: 'pm_nsm', noShowFeeTotal: 2500, lateFeeTimingAtBooking: 'late_cancel',
      termsAcceptedAt: new Date(), termsVersion: CURRENT_TERMS_VERSION, ...o } });
  };

  // ── The terms snapshot and the constants ──
  ok('the current terms carry the end-of-day rule; v2026-11-29 and older do not; the Dec 1 versions do',
    CURRENT_TERMS_VERSION >= NO_SHOW_DAY_END_TERMS_VERSION && agreedToDayEndNoShow(CURRENT_TERMS_VERSION) && agreedToDayEndNoShow(SHOP_FEE_TERMS_VERSION)
    && agreedToDayEndNoShow('2026-12-01') && agreedToDayEndNoShow('2026-12') && !agreedToDayEndNoShow('2026-11-29') && !agreedToDayEndNoShow('2026-08') && !agreedToDayEndNoShow(null) && !agreedToDayEndNoShow(''));
  ok('the end-of-day rule starts with tee dates on Dec 1 2026', NO_SHOW_DAY_END_FROM === '2026-12-01');
  ok('the no-show code’s card-charge claim window equals check-in’s (CHARGE_STALE_MS)', NO_SHOW_CLAIM_STALE_MS === CHARGE_STALE_MS);

  // ── 1. Exact totals (Cam 2026-11-30): the agreed no-show fee less a hold kept, plus GreenReserve's booking fee ──
  const plain = await book(yesterday); // $25 agreed at booking; the course charges $20 today
  const held = await book(yesterday, { lateFeeTimingAtBooking: 'hold_at_cutoff', paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: 'pi_hold_nsm', cancellationFeeTotal: 2000, cancellationFeeChargedAt: new Date(), cancellationFeeApplies: true });
  const covered = await book(yesterday, { lateFeeTimingAtBooking: 'hold_at_cutoff', paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: 'pi_hold_nsm2', cancellationFeeTotal: 3000, cancellationFeeChargedAt: new Date(), cancellationFeeApplies: true });
  ok('…not marked before its midnight', !(await dueDayEndNoShows(new Date(`${yesterday}T23:30:00Z`), { from: FROM })).includes(plain.id));
  await midnightRun(new Date());
  const plainMark = await prisma.bookingEvent.findFirst({ where: { bookingId: plain.id, type: 'no_show_marked' } });
  ok('a booking not checked in or paid: marked a no-show by the cron at midnight', !!(await fresh(plain.id)).noShowAt && plainMark?.actorType === 'cron' && (plainMark?.metadata as { endOfDay?: boolean })?.endOfDay === true, plainMark);
  ok('$25 fee, 2 players → exactly 2500 to the course + 300 GreenReserve booking fee, in the same run', JSON.stringify(totals(plain.id)) === JSON.stringify({ course: 2500, gr: 300, round: 0 }) && chargedFor(plain.id).length === 2, totals(plain.id));
  ok('$25 fee with a $20 hold already kept → exactly 500 to the course + 300 GreenReserve (never hold + full fee)', JSON.stringify(totals(held.id)) === JSON.stringify({ course: 500, gr: 300, round: 0 }), totals(held.id));
  ok('a hold that covers the whole fee → nothing more to the course, the 300 booking fee only', JSON.stringify(totals(covered.id)) === JSON.stringify({ course: 0, gr: 300, round: 0 }), totals(covered.id));
  const pl = await ledgerFor(plain.id);
  ok('…every dollar through recordMove: the no-show fee on the course’s account, the booking fee on GreenReserve’s', pl.length === 2 && pl.some(m => m.what === 'no_show_fee' && m.account === 'course' && m.amountCents === 2500) && pl.some(m => m.what === 'booking_fee' && m.account === 'platform' && m.amountCents === 300), pl);
  await midnightRun(new Date());
  await midnightRun(new Date(Date.now() + 3600_000));
  ok('…and never again: later runs charge nothing more', chargedFor(plain.id).length === 2 && chargedFor(held.id).length === 2 && chargedFor(covered.id).length === 1 && (await ledgerFor(plain.id)).length === 2 && (await prisma.bookingEvent.count({ where: { bookingId: plain.id, type: 'no_show_marked' } })) === 1);
  ok('older terms keep their own charge (the full fee; no hold credit they never agreed to)', noShowPlan({ noShowFeeTotal: 2500, termsVersion: '2026-11-29', paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: 'pi_x', cancellationFeeTotal: 2000, holdKeptCents: null }).courseCents === 2500
    && noShowPlan({ noShowFeeTotal: 2500, termsVersion: CURRENT_TERMS_VERSION, paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: 'pi_x', cancellationFeeTotal: 2000, holdKeptCents: null }).courseCents === 500);

  // ── 2. Bookings made before the rule shipped keep their old terms ──
  const old = await book(yesterday, { termsVersion: '2026-11-29' });
  const noTerms = await book(yesterday, { termsVersion: null, termsAcceptedAt: null });
  await midnightRun(new Date());
  ok('pre-ship booking (terms v2026-11-29): untouched — not marked, not charged', !(await fresh(old.id)).noShowAt && chargedFor(old.id).length === 0);
  ok('an online booking with no recorded terms: untouched', !(await fresh(noTerms.id)).noShowAt && chargedFor(noTerms.id).length === 0);
  // Final review (4): the charge path refuses an end-of-day mark the golfer never agreed to, however it got there.
  await markNoShow(old.id, { type: 'cron' }, { auto: true, endOfDay: true });
  await midnightRun(new Date());
  ok('an end-of-day mark on a pre-ship booking is never charged (chargeNoShow and the due list both refuse it)', chargedFor(old.id).length === 0 && !(await dueNoShowCharges(new Date())).includes(old.id) && (await chargeNoShow(old.id)).courseFee.charged === false && chargedFor(old.id).length === 0);

  // ── 3. Never retroactive: the real floor ──
  const beforeFloor = await book(yesterday);
  // The floor is checked with a floor of today (so yesterday is before it): the real floor (Dec 1 2026) is now in the
  // past, so a recent tee date can no longer sit before it. The default floor is pinned to NO_SHOW_DAY_END_FROM below.
  ok('a tee date before the floor is never marked', !(await dueDayEndNoShows(new Date(), { from: today })).includes(beforeFloor.id) && (await dueDayEndNoShows(new Date(), { from: FROM })).includes(beforeFloor.id));
  ok('…nor listed in the heads-up', !(await dayEndChargeList(course.id, yesterday, { from: today })).some(g => g.bookingId === beforeFloor.id) && (await dayEndChargeList(course.id, yesterday, { from: FROM })).some(g => g.bookingId === beforeFloor.id));
  if (yesterday < NO_SHOW_DAY_END_FROM) ok('with the real floor a tee date before it is never marked', !(await dueDayEndNoShows(new Date())).includes(beforeFloor.id));
  {
    const src = readFileSync('src/lib/no-show-fee.ts', 'utf8');
    ok('both day-end lists default to the real floor (NO_SHOW_DAY_END_FROM)', src.includes('dayEndDates(now, opts.from ?? NO_SHOW_DAY_END_FROM)') && src.includes('date >= (opts.from ?? NO_SHOW_DAY_END_FROM)'));
  }
  await prisma.booking.update({ where: { id: beforeFloor.id }, data: { status: 'cancelled', cancelledAt: new Date() } });

  // ── 4. Never marked ──
  const membership = await prisma.courseMembership.create({ data: { courseId: course.id } });
  const onAccountLine = await book(yesterday);
  await prisma.memberCharge.create({ data: { courseId: course.id, membershipId: membership.id, kind: 'round', amountCents: 10000, bookingId: onAccountLine.id } });
  const onAccount = await book(yesterday, { paymentStatus: 'on_account' });
  const ev = await prisma.courseEvent.create({ data: { courseId: course.id, name: 'Club Champ', date: yesterday, startTime: '08:00', holdFrom: '08:00', holdTo: '10:00' } });
  const eventEntry = await book(yesterday, {}, { eventId: ev.id });
  const calledOff = await book(yesterday, { status: 'cancelled', cancelledAt: new Date() });
  const closedDay = await book(addDaysStr(today, -2));
  await prisma.blackout.create({ data: { courseId: course.id, date: addDaysStr(today, -2), reason: 'Flooded' } });
  const checkedIn = await book(yesterday, { status: 'completed', checkedInAt: new Date(), paymentStatus: 'paid', paidAt: new Date() });
  const paid = await book(yesterday, { paymentStatus: 'paid', paidAt: new Date() }); // admin "Collect payment": paid, still confirmed
  const paidOffline = await book(yesterday, { paymentStatus: 'paid_offline', paidOffline: true, paidAt: new Date() });
  const cleared = await book(yesterday);
  await prisma.bookingEvent.create({ data: { bookingId: cleared.id, courseId: course.id, type: 'no_show_cleared', actorType: 'staff' } });
  const splitPaid = await book(yesterday, { splitFromId: plain.id, paymentStatus: 'paid', paidAt: new Date() });
  const onReader = await book(yesterday, { readerStartedAt: new Date(), readerId: 'tmr_x' });
  const roundRefunded = await book(yesterday, { paymentStatus: 'refunded', roundPaymentIntentId: 'pi_round_nsm', roundChargedCents: 10300 });
  const beingCharged = await book(yesterday, { shopLockedAt: new Date() });
  await midnightRun(new Date());
  for (const [label, b] of [['a round put on a member account (its MemberCharge line)', onAccountLine], ['a round on a member account (on_account)', onAccount], ['an event entry', eventEntry],
    ['a round the course called off (cancelled)', calledOff], ['a booking on a day the course closed', closedDay], ['a checked-in group', checkedIn], ['a paid round', paid],
    ['a round paid at the counter', paidOffline], ['a booking staff cleared ("Undo no-show")', cleared], ['a split part whose own payment is settled', splitPaid],
    ['a round on the card reader right now', onReader], ['a round whose card charge is in flight', beingCharged], ['a round that was paid and then refunded', roundRefunded]] as const) {
    const after = await fresh(b.id);
    ok(`never marked: ${label}`, !after.noShowAt && chargedFor(b.id).length === 0, { noShowAt: after.noShowAt, charges: chargedFor(b.id) });
  }

  // ── 5. No no-show fee: marked, never charged — not even GreenReserve's booking fee ──
  const free = await book(yesterday, { noShowFeeTotal: 0, paymentStatus: 'no_payment_method', stripeCustomerId: '', stripePaymentMethodId: '', golferEmail: `${TAG}+nofee@t.local` });
  const freeCard = await book(yesterday, { noShowFeeTotal: 0, cancellationFeeTotal: 2000 }, { courseId: noFee.id }); // a late-cancel-only policy: a card, no no-show fee
  const walkIn = await book(yesterday, { source: 'walk_in', paymentStatus: 'manual', termsVersion: null, termsAcceptedAt: null, noShowFeeTotal: 0, accessFeeTotal: 0, stripeCustomerId: '', stripePaymentMethodId: '', golferEmail: `${TAG}+walkin@t.local` });
  await midnightRun(new Date());
  await midnightRun(new Date(Date.now() + 3600_000));
  for (const [label, b] of [['a no-fee booking, no card', free], ['a policy with no no-show fee, card on file', freeCard], ['a walk-in the course entered', walkIn]] as const) {
    const after = await fresh(b.id);
    const tried = await prisma.paymentEvent.count({ where: { bookingId: b.id } });
    ok(`no no-show fee — marked, never charged: ${label}`, !!after.noShowAt && chargedFor(b.id).length === 0 && tried === 0, { noShowAt: after.noShowAt, charges: chargedFor(b.id), tried });
  }
  ok('…and chargeNoShow itself refuses such a mark (a cancel reaching it charges nothing either)', (await chargeNoShow(freeCard.id)).courseFee.charged === false && chargedFor(freeCard.id).length === 0);
  // Final review (5a): such a mark never counts toward the repeat-no-show online block; a fee-bearing one does.
  ok('a mark with no fee and no card does not block the golfer online (course blocks after 1 no-show)', (await onlineBookingBlock(course.id, { golferEmail: free.golferEmail })) === null);
  ok('…a walk-in’s mark doesn’t either', (await onlineBookingBlock(course.id, { golferEmail: walkIn.golferEmail })) === null);
  ok('…but a fee-bearing midnight no-show does', /missed rounds/.test(String(await onlineBookingBlock(course.id, { golferEmail: plain.golferEmail }))));
  // Final review (5b): checking in or paying such a booking clears the mark instead of being refused.
  ok('a mark-only booking is not closed after midnight; a fee-bearing one is', !noShowClosed(await fresh(walkIn.id)) && noShowClosed(await fresh(plain.id)));
  const cashWalkIn = await settleAtCounter(course.id, walkIn.id, { actor: { type: 'staff', id: null }, actorName: 'desk' });
  const walkAfter = await fresh(walkIn.id);
  ok('…cash for the walk-in after midnight is taken and the mark cleared', cashWalkIn.ok && walkAfter.status === 'completed' && !walkAfter.noShowAt, cashWalkIn);
  const cashFee = await settleAtCounter(course.id, plain.id, { actor: { type: 'staff', id: null }, actorName: 'desk' });
  ok('…a fee-bearing no-show after midnight still needs “Undo no-show” first (today’s flow)', !cashFee.ok && cashFee.status === 409, cashFee);

  // ── 6. The race (final review 1): a payment straddling the midnight run ──
  const late = await book(yesterday, { golferName: 'Late Payer' }, { time: '23:50' });
  duringRoundCharge = async () => { await midnightRun(new Date()); };
  const ci = await performCheckIn(late.id, { type: 'golfer', id: null });
  const lateAfter = await fresh(late.id);
  ok('the midnight run while the round charge is at Stripe: the golfer pays only the round', 'success' in ci && lateAfter.status === 'completed' && totals(late.id).course === 0 && totals(late.id).gr === 0 && totals(late.id).round > 0 && !(await liveNoShowCharge(late.id)), { ci, t: totals(late.id) });
  // The other order: the run flagged and charged it first, then the payment lands (it read the booking before the mark).
  const straddle = await book(yesterday, { golferName: 'Straddle' });
  await midnightRun(new Date());
  ok('…(setup: flagged and charged 2500 + 300)', JSON.stringify(totals(straddle.id)) === JSON.stringify({ course: 2500, gr: 300, round: 0 }));
  await prisma.booking.update({ where: { id: straddle.id }, data: { status: 'completed', checkedInAt: new Date(), paymentStatus: 'paid', paidAt: new Date(), noShowAt: null } });
  const before = refunds.length;
  const notes = await refundNoShowAfterPayment(straddle.id);
  const sl = await ledgerFor(straddle.id);
  ok('…the payment path gives back the no-show fee and the separate booking fee (recordMove out for both)', notes.length === 0 && refunds.length === before + 2 && !(await liveNoShowCharge(straddle.id))
    && sl.some(m => m.what === 'no_show_fee' && m.direction === 'out') && sl.some(m => m.what === 'booking_fee' && m.direction === 'out'), { notes, sl });
  const ck = readFileSync('src/lib/checkin-booking.ts', 'utf8'), cp = readFileSync('src/lib/counter-pay.ts', 'utf8');
  ok('…and every check-in and counter settle runs it after the payment is recorded', ck.includes('await refundNoShowAfterPayment(bookingId)') && ck.indexOf('await refundNoShowAfterPayment(bookingId)') > ck.indexOf("paymentStatus: 'paid',")
    && cp.includes('await refundNoShowAfterPayment(bookingId, opts.actorName)') && cp.indexOf('await refundNoShowAfterPayment(bookingId, opts.actorName)') > cp.indexOf("type: 'checked_in'"));

  // ── 6b. Final re-review: the booking fee held at Stripe across a payment, and the cron between read and claim ──
  const allBack = async (id: string) => !(await liveNoShowCharge(id)) && !(await liveSeparateFee(id));
  {
    const b = await book(yesterday, { golferName: 'R7 Card' });
    const entered = deferred(); const release = deferred(); let cp: Promise<unknown> = Promise.resolve();
    onClaim = async () => { await markNoShow(b.id, { type: 'cron' }, { auto: true, endOfDay: true }); onPi.gr = async () => { entered.res(); await release.p; }; cp = chargeNoShow(b.id); await entered.p; };
    const r = await performCheckIn(b.id, { type: 'golfer', id: null }); release.res(); await cp;
    ok('booking-fee charge in flight across a whole card check-in: no live no-show fee or separate booking fee after', 'success' in r && (await fresh(b.id)).status === 'completed' && await allBack(b.id), { r, live: await liveSeparateFee(b.id), ns: await liveNoShowCharge(b.id) });
  }
  {
    const b = await book(yesterday, { golferName: 'R9 Cash' });
    const entered = deferred(); const release = deferred(); let cp: Promise<unknown> = Promise.resolve();
    onSettle = async () => { await markNoShow(b.id, { type: 'cron' }, { auto: true, endOfDay: true }); onPi.gr = async () => { entered.res(); await release.p; }; cp = chargeNoShow(b.id); await entered.p; };
    const r = await settleAtCounter(course.id, b.id, { actor: { type: 'staff', id: null }, actorName: 'desk' }); release.res(); await cp;
    ok('booking-fee charge in flight across a cash settle: no live no-show fee or separate booking fee after', r.ok && (await fresh(b.id)).status === 'completed' && await allBack(b.id), { r, live: await liveSeparateFee(b.id), ns: await liveNoShowCharge(b.id) });
  }
  {
    const b = await book(yesterday, { golferName: 'R2 Order B' });
    onClaim = async () => { await midnightRun(new Date()); };
    const r = await performCheckIn(b.id, { type: 'golfer', id: null });
    ok('the whole midnight run between check-in’s read and its claim (real path): checked in, both no-show charges given back', 'success' in r && (await fresh(b.id)).status === 'completed' && totals(b.id).round > 0 && await allBack(b.id)
      && (await prisma.moneyMove.count({ where: { bookingId: b.id, what: { in: ['no_show_fee', 'booking_fee'] }, direction: 'out' } })) === 2, { r, t: totals(b.id) });
  }
  onClaim = null; onSettle = null;
  // Final re-review (2): a refunded hold with no round charge is still an open round (no writer makes this on a
  // confirmed booking today — waiveLateFee only acts on cancelled ones — the rule just guards it).
  {
    const b = await book(yesterday, { golferName: 'Waived Hold', lateFeeTimingAtBooking: 'hold_at_cutoff', paymentStatus: 'refunded', cancellationFeeChargeId: 'pi_hold_waived', cancellationFeeTotal: 2000 });
    await markNoShow(b.id, { type: 'staff', id: null });
    await midnightRun(new Date());
    ok('a staff no-show after a waived hold is charged at midnight: 2500 + 300 (the hold was given back, so no credit)', JSON.stringify(totals(b.id)) === JSON.stringify({ course: 2500, gr: 300, round: 0 }), totals(b.id));
  }
  // Re-review: round reader claims left 10 minutes are settled from Stripe before the no-show run.
  const staleAt = () => new Date(Date.now() - READER_STALE_MS - 60_000);
  {
    readerIntents.set('pi_reader_paid', { status: 'succeeded', amount: 10300 });
    const b = await book(yesterday, { golferName: 'Reader Paid', readerStartedAt: staleAt(), readerId: 'tmr_x', readerIntentId: 'pi_reader_paid' });
    const before = refunds.length;
    await midnightRun(new Date());
    const a = await fresh(b.id);
    ok('a stale reader claim whose payment went through at Stripe: recorded paid, never marked, no no-show charges, nothing refunded',
      a.paymentStatus === 'paid' && a.status === 'completed' && a.roundPaymentIntentId === 'pi_reader_paid' && !a.noShowAt && !a.readerStartedAt && chargedFor(b.id).length === 0 && refunds.length === before && !(await liveNoShowCharge(b.id)),
      { ps: a.paymentStatus, st: a.status, ns: a.noShowAt, r: a.readerStartedAt, c: chargedFor(b.id) });
  }
  {
    readerIntents.set('pi_reader_abandoned', { status: 'requires_payment_method', amount: 10300 });
    const b = await book(yesterday, { golferName: 'Reader Abandoned', readerStartedAt: staleAt(), readerId: 'tmr_x', readerIntentId: 'pi_reader_abandoned' });
    await midnightRun(new Date());
    const a = await fresh(b.id);
    ok('a stale reader claim with an unpaid intent: cancelled at Stripe and released, then marked and charged 2500 + 300',
      readerCancels.includes('pi_reader_abandoned') && !a.readerStartedAt && !!a.noShowAt && JSON.stringify(totals(b.id)) === JSON.stringify({ course: 2500, gr: 300, round: 0 }), { r: a.readerStartedAt, ns: a.noShowAt, t: totals(b.id) });
  }
  {
    // Follow-up (1): today's claim at a counter, 15 minutes old, is left alone — its day hasn't ended.
    readerIntents.set('pi_reader_today', { status: 'requires_payment_method', amount: 10300 });
    const b = await book(today, { golferName: 'Reader Today', readerStartedAt: new Date(Date.now() - 15 * 60_000), readerId: 'tmr_x', readerIntentId: 'pi_reader_today' }, { time: '00:04' });
    await settleStaleRoundReaders(new Date());
    const a = await fresh(b.id);
    ok('a today-tee-date reader claim 15 minutes old is untouched (not cancelled, still claimed)', !readerCancels.includes('pi_reader_today') && !!a.readerStartedAt, { r: a.readerStartedAt });
    await prisma.booking.update({ where: { id: b.id }, data: { readerStartedAt: null, readerIntentId: '', status: 'cancelled', cancelledAt: new Date() } });
  }
  {
    // Follow-up (2): one claim failing never stops the rest.
    const x = await book(yesterday, { golferName: 'Reader Err A', readerStartedAt: staleAt(), readerId: 'tmr_x', readerIntentId: 'pi_err_a' });
    const y = await book(yesterday, { golferName: 'Reader Err B', readerStartedAt: staleAt(), readerId: 'tmr_x', readerIntentId: 'pi_err_b' });
    const seen: string[] = [];
    const settled = await settleStaleRoundReaders(new Date(), async (_c, id) => { seen.push(id); if (seen.length === 1) throw new Error('database went away'); });
    ok('one claim’s error doesn’t stop the others: both tried, the rest settled', seen.includes(x.id) && seen.includes(y.id) && settled === seen.length - 1, { seen, settled });
    await prisma.booking.updateMany({ where: { id: { in: [x.id, y.id] } }, data: { readerStartedAt: null, readerIntentId: '', status: 'cancelled', cancelledAt: new Date() } });
  }
  {
    // Re-review (a): staff flagged it and its day ended, but the group did pay on the reader.
    readerIntents.set('pi_reader_flagged', { status: 'succeeded', amount: 10300 });
    const b = await book(yesterday, { golferName: 'Reader Flagged', readerStartedAt: new Date(), readerId: 'tmr_x', readerIntentId: 'pi_reader_flagged', noShowAt: new Date(Date.now() - 3600_000) });
    const before = refunds.length;
    await settleRoundReader(course.id, b.id, { type: 'staff', id: null });
    const a = await fresh(b.id);
    ok('a staff-flagged, day-ended group that paid on the reader: the payment is recorded (paid, checked in, flag cleared), not refused and refunded',
      a.paymentStatus === 'paid' && a.status === 'completed' && a.roundPaymentIntentId === 'pi_reader_flagged' && !a.noShowAt && refunds.length === before, { ps: a.paymentStatus, st: a.status, ns: a.noShowAt, refunds: refunds.slice(before) });
  }

  // ── 7. Staff marking through the real route ──
  const ownerToken = await signToken({ operatorId: op.id, email: op.email, sv: 0 });
  const patch = async (body: Record<string, unknown>) => {
    jar = { gr_operator: ownerToken };
    const r = await PATCH(new NextRequest('http://localhost/api/operator/bookings', { method: 'PATCH', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
    return { status: r.status, body: await r.json() as Record<string, unknown> };
  };
  const later = await book(tomorrow, {}, { time: '10:00' });
  const early = await patch({ id: later.id, action: 'no_show' });
  ok('staff mark before the tee time → 409, nothing flagged', early.status === 409 && !(await fresh(later.id)).noShowAt, early);
  const teedOff = await book(today, {}, { time: '00:00' });
  const marked = await patch({ id: teedOff.id, action: 'no_show' });
  ok('staff mark after the tee time → flagged, nothing charged yet', marked.status === 200 && chargedFor(teedOff.id).length === 0 && !!(await fresh(teedOff.id)).noShowAt, marked);
  ok('…the toast says when: at midnight, and that Undo or a check-in before then cancels it', /taken at midnight if they still haven’t checked in — “Undo no-show” or checking them in before then cancels it/.test(String(marked.body.fee)), marked.body);
  const undone = await book(today, {}, { time: '00:01' });
  await patch({ id: undone.id, action: 'no_show' });
  const undo = await patch({ id: undone.id, action: 'still_coming' });
  const lateArrival = await book(today, {}, { time: '00:02' });
  await patch({ id: lateArrival.id, action: 'no_show' });
  await prisma.booking.update({ where: { id: lateArrival.id }, data: { noShowAt: null, checkedInAt: new Date(), status: 'completed', paymentStatus: 'paid', paidAt: new Date() } }); // what a late check-in leaves
  const unmarkedLate = await book(today, {}, { time: '00:03' });
  await prisma.booking.update({ where: { id: unmarkedLate.id }, data: { checkedInAt: new Date(), status: 'completed', paymentStatus: 'paid', paidAt: new Date() } });

  // ── 8. NS-HEADSUP at 9pm: exactly the groups midnight will charge, once per recipient ──
  const staffOk = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}+desk@t.local`, password: 'x', name: 'Desk', permissions: ['sheet.view', 'sheet.no_show'], permissionsSetAt: new Date() } });
  await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}+starter@t.local`, password: 'x', name: 'Starter', permissions: ['sheet.view'], permissionsSetAt: new Date() } });
  await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}+gone@t.local`, password: 'x', name: 'Gone', permissions: ['sheet.view', 'sheet.no_show'], permissionsSetAt: new Date(), active: false } });
  const todayOpen = await book(today, { golferName: 'Open Tonight' }, { time: '15:00' });
  const todayFree = await book(today, { noShowFeeTotal: 0 }, { time: '15:10' });
  const todayOld = await book(today, { termsVersion: '2026-11-29' }, { time: '15:20' });
  const recipients = await headsUpRecipients(course.id);
  ok('heads-up goes to the owner and active staff who mark no-shows — not a starter without it, not a disabled login', recipients.length === 2 && recipients[0] === op.email && recipients[1] === staffOk.email, recipients);
  const listed = await dayEndChargeList(course.id, today, { from: FROM });
  const list = listed.map(g => g.bookingId).sort();
  const expect = [todayOpen.id, teedOff.id].sort();
  ok('the list is exactly the groups midnight will charge (open under the new terms + staff-marked; not undone, checked in, no-fee or pre-ship)', JSON.stringify(list) === JSON.stringify(expect), { list, expect });
  ok('…with what each card is charged: 2500 + 300', listed.every(g => g.feeCents === 2500 && g.bookingFeeCents === 300), listed);
  mails.length = 0;
  ok('…nothing before 9pm course time', (await sendNoShowHeadsUps(new Date(`${today}T20:30:00Z`), { from: FROM })).sent === 0 && mails.length === 0);
  failFor.add(staffOk.email);
  const r1 = await sendNoShowHeadsUps(ninePm, { from: FROM });
  const toOwner = () => mails.filter(m => m.to.length === 1 && m.to[0] === op.email);
  const toDesk = () => mails.filter(m => m.to.length === 1 && m.to[0] === staffOk.email);
  ok('one recipient refused: the owner still gets it, each email to one address', toOwner().length === 1 && toDesk().length === 0 && r1.failed >= 1, { r1, n: mails.length });
  failFor.clear();
  await sendNoShowHeadsUps(new Date(ninePm.getTime() + 3600_000), { from: FROM });
  await sendNoShowHeadsUps(new Date(ninePm.getTime() + 2 * 3600_000), { from: FROM });
  ok('…the refused one is retried on the next run; then each has exactly one for the day', toOwner().length === 1 && toDesk().length === 1, { owner: toOwner().length, desk: toDesk().length });
  const m = toOwner()[0];
  ok('…it names those groups (and no others), the amount charged, and links the tee sheet for that date', !!m && m.text.includes('Open Tonight') && m.text.includes(teedOff.golferName) && m.text.includes('$28.00') && !m.text.includes(todayFree.golferName) && !m.text.includes(todayOld.golferName)
    && !m.text.includes(undone.golferName) && !m.text.includes(lateArrival.golferName) && m.text.includes(`/dashboard?date=${today}`) && /2 groups will be charged a no-show fee at midnight/.test(m.subject), m && { s: m.subject, t: m.text.slice(0, 900) });
  ok('no email for a course with nothing to charge tonight', !mails.some(x => x.text.includes(noFee.name)));

  // ── 9. Midnight: staff mark charged; undo and late check-in charge nothing ──
  await midnightRun(afterTonight);
  ok('staff mark after the tee time → charged at midnight, once: 2500 + 300', JSON.stringify(totals(teedOff.id)) === JSON.stringify({ course: 2500, gr: 300, round: 0 }), totals(teedOff.id));
  ok('undo before midnight → no charge, and the end-of-day run does not re-mark it', undo.status === 200 && chargedFor(undone.id).length === 0 && !(await fresh(undone.id)).noShowAt);
  ok('late check-in before midnight → no charge', chargedFor(lateArrival.id).length === 0 && chargedFor(unmarkedLate.id).length === 0);
  ok('the open group from the heads-up is charged at midnight: 2500 + 300', JSON.stringify(totals(todayOpen.id)) === JSON.stringify({ course: 2500, gr: 300, round: 0 }) && !!(await fresh(todayOpen.id)).noShowAt);
  ok('…the no-fee one is marked only; the pre-ship one is untouched', chargedFor(todayFree.id).length === 0 && !!(await fresh(todayFree.id)).noShowAt && !(await fresh(todayOld.id)).noShowAt);
  // Undo after midnight refunds both charges, and the rule never marks it again.
  const back = refunds.length;
  const undoAfter = await patch({ id: teedOff.id, action: 'still_coming' });
  await midnightRun(new Date(afterTonight.getTime() + 3600_000));
  const tl = await ledgerFor(teedOff.id);
  ok('undo after midnight → both refunded (recordMove out), never re-marked or charged again', undoAfter.status === 200 && refunds.length === back + 2
    && tl.filter(x => x.direction === 'out').length === 2 && chargedFor(teedOff.id).length === 2 && !(await fresh(teedOff.id)).noShowAt, tl);

  // ── 10. describePolicy wording (the only golfer-facing source) ──
  const withFee = describePolicy(policyFrom({ noShowFeeCents: 2500 })).lines;
  const eodLine = 'A group that hasn’t checked in or paid by the end of its day counts as a no-show. At midnight (course time) a no-show is charged the course’s no-show fee plus GreenReserve’s booking fee of $1.50 per player. A late group checked in before then isn’t charged.';
  ok('describePolicy states plainly what a no-show is charged, and when', withFee.includes(eodLine), withFee);
  const hold = describePolicy(policyFrom({ noShowFeeCents: 2500, lateCancellationFeeCents: 2000, lateFeeTiming: 'hold_at_cutoff' })).lines;
  ok('…with a cutoff hold it says the hold counts toward the fee', hold.some(l => l.includes('the course’s no-show fee, less any hold already charged, plus GreenReserve’s booking fee of $1.50 per player')), hold);
  const lateOrNoShow = describePolicy(policyFrom({ lateCancellationFeeCents: 2000, lateFeeTiming: 'late_cancel_or_no_show' })).lines;
  ok('…under "cancel late or don’t show" it names "the course’s fee" (the late fee is the no-show charge)', lateOrNoShow.some(l => l.includes('a no-show is charged the course’s fee plus GreenReserve’s booking fee')), lateOrNoShow);
  const auto = describePolicy(policyFrom({ noShowFeeCents: 2500, autoNoShowMinutes: 30 })).lines;
  ok('…the per-course "N minutes after tee time" option still reads, beside it', auto.includes('A group not checked in 30 minutes after its tee time counts as a no-show.') && auto.includes(eodLine));
  const paidAtBooking = describePolicy(policyFrom({ noShowFeeCents: 2500, lateCancellationFeeCents: 2000, lateFeeTiming: 'hold_at_cutoff' }), true).lines;
  ok('…with GreenReserve’s fee taken at booking (FEE-AT-BOOKING), it never promises to charge it again', paidAtBooking.includes('A group that hasn’t checked in or paid by the end of its day counts as a no-show. At midnight (course time) a no-show is charged the course’s no-show fee, less any hold already charged. A late group checked in before then isn’t charged.'), paidAtBooking);
  const none = describePolicy(policyFrom({})).lines.join(' ');
  ok('…and says nothing of it when nothing is charged for a no-show', !/end of its day/.test(none), none);
  const words = [...withFee, ...hold].join(' ');
  ok('our part is named "GreenReserve’s booking fee" — never a processing, card or convenience fee or a surcharge (LQ-19)', !/processing fee|card fee|convenience fee|surcharge/i.test(words));

  // ── 11. Source pins ──
  const cron = readFileSync('src/app/api/cron/hourly/route.ts', 'utf8');
  ok('the hourly cron marks (3b2) before it charges (3c), and sends the heads-up', cron.indexOf('dueDayEndNoShows(now)') > cron.indexOf('dueAutoNoShows(now)') && cron.indexOf('dueDayEndNoShows(now)') < cron.indexOf('dueNoShowCharges(now)')
    && cron.includes("{ auto: true, endOfDay: true }") && cron.includes('await sendNoShowHeadsUps(now)'));
  const terms = readFileSync('src/app/terms/page.tsx', 'utf8');
  ok('/terms section 4 states the rule and exactly what is charged', terms.includes('not checked in and not paid by the end of its day (midnight at the course) counts as a no-show')
    && terms.includes('a no-show is charged the course&apos;s no-show fee shown when you booked, plus GreenReserve&apos;s booking fee of $1.50 per player, at midnight (course time)')
    && terms.includes('never marked a no-show at the end of the day') && !terms.includes('is never a no-show'));

  await cleanup();
  console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
  await prisma.$disconnect();
  process.exit(failed === 0 ? 0 : 1);
})().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });
