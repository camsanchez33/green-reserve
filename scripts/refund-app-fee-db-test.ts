// 2026-12-07 (live): every refund of a charge with no application fee failed. lib/stripe sent
// `refund_application_fee: true` always, and Stripe REFUSES that on a charge that carries no fee
// ("The record ch_… has no application fee to refund. Remove refund_application_fee from the request.").
// A cutoff hold never carries one, so no hold was given back at check-in; nor a round on a no-fee course.
//
//  1. The flag is decided from the charge itself (read from Stripe on the course's account): sent only
//     when the charge's application_fee_amount is above 0. One helper; every refund on a course's account
//     goes through it.
//  2. The ledger records what Stripe did: GreenReserve's share pro rata on a charge with a fee, 0 on one without.
//  3. A hold refund that fails is recorded (refund_failed: admin Problems) and tried again by the hourly cron,
//     including one that failed before any of this existed (nothing but the booking says it is owed).
//  4. The golfer is sent to the course (its own number), not to a GreenReserve address.
//  5. HOLD-RETRY-CUTOFF (Cam 2026-12-07): only a hold charged at or after HOLD_RETRY_FROM is refunded
//     automatically (an older one a course may have settled by hand); the rest are on scripts/owed-holds-report.ts.
//     The cron step goes oldest first and stops starting bookings after its time budget.
// The Stripe fake below refuses the flag on a charge with no fee, as Stripe does. Real database.
// Run: npx tsx scripts/refund-app-fee-db-test.ts
import fs from 'fs';
import path from 'path';
import Stripe from 'stripe';
import { prisma } from '../src/lib/prisma';
import { stripe, refundOnConnectedAccount } from '../src/lib/stripe';
import { performCheckIn, collectPayment } from '../src/lib/checkin-booking';
import { performCancellation } from '../src/lib/cancel-booking';
import { settleAtCounter } from '../src/lib/counter-pay';
import { refundBooking } from '../src/lib/refund-booking';
import { refundRound } from '../src/lib/staff-refund';
import { owedHoldRefunds, retryHoldRefund, retryOwedHoldRefunds, noteHoldRefundFailed, HOLD_RETRY_FROM } from '../src/lib/hold-back';
import { owedHoldsBeforeCutoff, firstAndInitial } from './owed-holds-report';
import { openMoneyEventProblems } from '../src/lib/money-problems';
import { recordMove } from '../src/lib/money-ledger';
import { checkInReceiptEmail } from '../src/lib/email-golfer';
import { todayIn, addDaysStr } from '../src/lib/course-time';

const TAG = 'refundappfee';
let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };

// ── A Stripe that behaves like Stripe where it matters here ─────────────────────
type Charge = { amount: number; fee: number; refunded: number };
type RefundCall = { params: Record<string, unknown>; account?: string; key?: string };
const charges = new Map<string, Charge>();
const calls: RefundCall[] = [];
const reads: { id: string; expand: string[]; account?: string }[] = [];
const made: { id: string; pi: string; amount: number; status: string; metadata: Record<string, string> }[] = [];
const byKey = new Map<string, { id: string; amount: number; status: string; metadata: Record<string, string> }>();
let stripeDown = false;
let n = 0;
const NO_FEE = (pi: string) => `The record ch_${pi} has no application fee to refund. Remove refund_application_fee from the request.`;
const refuse = (message: string) => new Stripe.errors.StripeInvalidRequestError({ message, type: 'invalid_request_error' } as never);
const s = stripe as unknown as Record<string, Record<string, unknown>>;
s.paymentMethods.create = async () => ({ id: `pm_clone_${++n}` });
s.paymentIntents.search = async () => ({ data: [] });
s.paymentIntents.create = async (p: { amount: number; application_fee_amount?: number }) => {
  const id = `pi_${TAG}_${++n}`;
  charges.set(id, { amount: p.amount, fee: p.application_fee_amount ?? 0, refunded: 0 });
  return { id, amount: p.amount, status: 'succeeded', application_fee_amount: p.application_fee_amount ?? null, created: Math.floor(Date.now() / 1000) };
};
s.paymentIntents.retrieve = async (id: string, params?: { expand?: string[] }, o?: { stripeAccount?: string }) => {
  reads.push({ id, expand: params?.expand ?? [], account: o?.stripeAccount });
  if (stripeDown) throw new Error('Request timed out');
  const c = charges.get(id);
  if (!c) throw refuse(`No such payment_intent: '${id}'`);
  return { id, status: 'succeeded', amount: c.amount, application_fee_amount: c.fee || null, latest_charge: params?.expand?.includes('latest_charge') ? { id: `ch_${id}`, amount: c.amount, application_fee_amount: c.fee || null, amount_refunded: c.refunded } : `ch_${id}` };
};
s.refunds.list = async (p: { payment_intent: string }) => ({ data: made.filter(r => r.pi === p.payment_intent) });
s.refunds.create = async (p: { payment_intent: string; amount?: number; refund_application_fee?: boolean; metadata?: Record<string, string> }, o: { stripeAccount?: string; idempotencyKey?: string }) => {
  calls.push({ params: { ...p }, account: o?.stripeAccount, key: o?.idempotencyKey });
  if (stripeDown) throw new Error('Request timed out');
  const c = charges.get(p.payment_intent);
  if (!c) throw refuse(`No such payment_intent: '${p.payment_intent}'`);
  // What production answered on 2026-12-07.
  if (p.refund_application_fee && c.fee <= 0) throw refuse(NO_FEE(p.payment_intent));
  const prior = o?.idempotencyKey ? byKey.get(o.idempotencyKey) : undefined;
  if (prior) return prior;
  const amount = p.amount ?? c.amount - c.refunded;
  if (amount <= 0 || amount > c.amount - c.refunded) throw refuse('Refund amount is greater than the unrefunded amount on the charge.');
  c.refunded += amount;
  const r = { id: `re_${TAG}_${++n}`, pi: p.payment_intent, amount, status: 'succeeded', metadata: p.metadata ?? {} };
  made.push(r);
  if (o?.idempotencyKey) byKey.set(o.idempotencyKey, r);
  return r;
};
const charge = (id: string, amount: number, fee = 0) => { charges.set(id, { amount, fee, refunded: 0 }); return id; };
const sentFlag = (c: RefundCall | undefined) => !!c && 'refund_application_fee' in c.params;
// Holds in sections 2–3 are charged after the cutoff, whatever today's clock says.
const AFTER = Math.max(Date.now(), HOLD_RETRY_FROM.getTime() + 3 * 86_400_000);
const chargedAgo = (ms: number) => new Date(AFTER - ms);
// …and their rounds are paid after it too (the cutoff is on Booking.paidAt); NOW is the cron's clock.
const NOW = new Date(AFTER), LATER = new Date(AFTER + 11 * 60_000);
const paidAgo = (ms: number) => new Date(AFTER - ms);
/** Move a payment just made (paidAt, and its round payments on the ledger) onto the test's clock. */
const paidOnTestClock = async (bookingId: string, at: Date = NOW, onlyMoves?: (id: string) => boolean) => {
  await prisma.booking.update({ where: { id: bookingId }, data: { paidAt: at } });
  const moves = await prisma.moneyMove.findMany({ where: { bookingId, what: 'round', direction: 'in' }, select: { id: true } });
  const ids = moves.map(m => m.id).filter(id => !onlyMoves || onlyMoves(id));
  if (ids.length) await prisma.moneyMove.updateMany({ where: { id: { in: ids } }, data: { at } });
  // A failure noted during that payment happened then too (the real clock is before the cutoff today).
  await prisma.paymentEvent.updateMany({ where: { bookingId, kind: 'refund_failed' }, data: { createdAt: at } });
  return ids;
};

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.paymentEvent.deleteMany({ where: { booking: { courseId: { in: ids } } } });
  await prisma.bookingEvent.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

(async () => {
  await cleanup();

  // ── 1. The helper: the flag follows the charge ────────────────────────────────
  {
    charge('pi_h_nofee', 1000);
    const r = await refundOnConnectedAccount({ paymentIntentId: 'pi_h_nofee', connectedAccountId: 'acct_h', idempotencyKey: 'hold-back-b1-pi_h_nofee' });
    const c = calls.at(-1), read = reads.at(-1);
    ok('a charge with no application fee is refunded WITHOUT refund_application_fee (not even false)', r.amount === 1000 && !sentFlag(c), c);
    ok('…the charge was read first: the PaymentIntent with latest_charge expanded, on the course’s account', read?.id === 'pi_h_nofee' && read.expand.includes('latest_charge') && read.account === 'acct_h' && c?.account === 'acct_h', read);
    ok('…GreenReserve’s share of it is 0', r.platformFeeBackCents === 0, r.platformFeeBackCents);
    ok('…under `<key>-nofee`: Stripe refuses the caller’s old key with new params for 24 hours, and no request under it ever succeeded on such a charge', c?.key === 'hold-back-b1-pi_h_nofee-nofee', c?.key);

    charge('pi_h_fee', 10300, 300);
    const full = await refundOnConnectedAccount({ paymentIntentId: 'pi_h_fee', connectedAccountId: 'acct_h', idempotencyKey: 'round-cancel-b2-pi_h_fee' });
    ok('a charge WITH an application fee gets refund_application_fee: true, under the caller’s own key', calls.at(-1)?.params.refund_application_fee === true && calls.at(-1)?.key === 'round-cancel-b2-pi_h_fee', calls.at(-1));
    ok('…a full refund gives the whole fee back', full.amount === 10300 && full.platformFeeBackCents === 300, full.platformFeeBackCents);
    charge('pi_h_part', 10300, 300);
    const part = await refundOnConnectedAccount({ paymentIntentId: 'pi_h_part', connectedAccountId: 'acct_h', amountCents: 5150, idempotencyKey: 'k-part' });
    ok('…a part refund gives it back pro rata (half the charge, half the fee)', part.amount === 5150 && part.platformFeeBackCents === 150, part.platformFeeBackCents);

    charge('pi_h_keep', 10300, 300);
    const before = reads.length;
    const keep = await refundOnConnectedAccount({ paymentIntentId: 'pi_h_keep', connectedAccountId: 'acct_h', amountCents: 4000, platformFee: 'keep', idempotencyKey: 'staff-refund-b3-0' });
    ok('platformFee "keep" (a course’s own refund): no flag at all, nothing read, the caller’s key, share 0', !sentFlag(calls.at(-1)) && reads.length === before && calls.at(-1)?.key === 'staff-refund-b3-0' && keep.platformFeeBackCents === 0, calls.at(-1));

    charge('pi_h_same', 3300);
    await refundOnConnectedAccount({ paymentIntentId: 'pi_h_same', connectedAccountId: 'acct_h', amountCents: 1100, idempotencyKey: 'shop-refund-x', noFeeKey: 'same' });
    ok('a path that never sent the flag on a no-fee charge keeps its key (a refund made before the fix is not made again)', calls.at(-1)?.key === 'shop-refund-x' && !sentFlag(calls.at(-1)), calls.at(-1));

    let threw = '';
    await refundOnConnectedAccount({ paymentIntentId: 'pi_h_missing', connectedAccountId: 'acct_h' }).catch(e => { threw = e instanceof Stripe.errors.StripeInvalidRequestError ? 'refused' : 'other'; });
    const sentBefore = calls.length;
    stripeDown = true;
    let down = '';
    await refundOnConnectedAccount({ paymentIntentId: 'pi_h_fee', connectedAccountId: 'acct_h' }).catch(e => { down = e instanceof Error ? e.message : ''; });
    stripeDown = false;
    ok('the charge can’t be read (Stripe down): the refund fails and nothing is sent — never a guess at the flag', threw === 'refused' && down === 'Request timed out' && calls.length === sentBefore, { threw, down });
  }

  // ── 1b. One helper: nothing else in src refunds on a course's account ─────────
  {
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []);
    const code = (f: string) => fs.readFileSync(f, 'utf8').split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    // GreenReserve's own account (no connected account, so no application fee exists to give back).
    const PLATFORM = ['src/lib/access-fee.ts', 'src/lib/booking-fee.ts'];
    const files = walk('src').map(f => f.split(path.sep).join('/'));
    const direct = files.filter(f => f !== 'src/lib/stripe.ts' && !PLATFORM.includes(f) && /refunds\s*\.\s*create/.test(code(f)));
    ok('refunds.create is called only by lib/stripe (and GreenReserve’s own-account fee refunds)', direct.length === 0, direct);
    const flagged = files.filter(f => f !== 'src/lib/stripe.ts' && /refund_application_fee\s*:/.test(code(f)));
    ok('refund_application_fee is written in one place', flagged.length === 0, flagged);
    ok('…and the platform-account refunds never send it or a connected account', PLATFORM.every(f => { const m = code(f).match(/refunds\.create\([\s\S]*?\);/g) ?? []; return m.length === 1 && !/stripeAccount|refund_application_fee/.test(m[0]); }));
    ok('lib/stripe sends the flag only behind the charge’s own fee', /const feeBack = !!facts && facts\.appFeeCents > 0;/.test(code('src/lib/stripe.ts')) && /\.\.\.\(feeBack \? \{ refund_application_fee: true \} : \{\}\)/.test(code('src/lib/stripe.ts')));
  }

  // ── Courses and bookings ──────────────────────────────────────────────────────
  const op = await prisma.courseOperator.create({ data: { name: 'x', email: `${TAG}@t.local`, password: 'x' } });
  const c = await prisma.course.create({ data: { name: 'App Fee GC', slug: `${TAG}-a`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '0', holes: 18, timezone: 'UTC', phone: '(555) 010-2030', stripeAccountId: 'acct_fee', stripeAccountActive: true } });
  const today = todayIn('UTC');
  // Tee times that must still be in the future use tomorrow, so a run after 23:50 UTC (CI near midnight) is not "already gone off".
  const tomorrow = addDaysStr(today, 1);
  const tt = await prisma.teeTime.create({ data: { courseId: c.id, date: tomorrow, time: '23:50', holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 40, playersBooked: 20, status: 'available' } });
  let seq = 0;
  const STAFF = { type: 'staff' as const, id: null };
  /** A booking whose cutoff hold ($10, no application fee) was taken; the round is still to pay. */
  const held = async (over: Record<string, unknown> = {}) => {
    const i = ++seq, hold = charge(`pi_${TAG}_hold_${i}`, 1000);
    await recordMove({ courseId: c.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1000, stripeId: hold, actor: 'cron' });
    return prisma.booking.create({ data: { teeTimeId: tt.id, courseId: c.id, golferName: `Holly ${i}`, golferEmail: `${TAG}+${i}@t.local`, players: 2,
      greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 300, totalAmount: 10300, status: 'confirmed', paymentStatus: 'cancellation_fee_charged',
      stripeCustomerId: 'cus_x', stripePaymentMethodId: 'pm_x', cancellationFeeTotal: 1000, cancellationFeeApplies: true, cancellationHoursAtBooking: 24, lateFeeTimingAtBooking: 'hold_at_cutoff',
      cancellationFeeChargeId: hold, cancellationFeeChargedAt: chargedAgo(3600_000), ...over } });
  };
  const ledgerOut = (bookingId: string, what: string) => prisma.moneyMove.findMany({ where: { bookingId, what, direction: 'out' } });
  const events = (bookingId: string, kind: string) => prisma.paymentEvent.findMany({ where: { bookingId, kind } });

  // ── 2. The check-in that failed in production ─────────────────────────────────
  {
    const b = await held();
    const from = calls.length;
    const r = await performCheckIn(b.id, STAFF);
    const refundCall = calls.slice(from).find(x => x.params.payment_intent === b.cancellationFeeChargeId);
    ok('check-in gives the hold back: the refund goes to Stripe without the flag, and goes through', 'success' in r && r.feeRefunded === true && r.feeRefundFailed === false && !!refundCall && !sentFlag(refundCall) && refundCall.params.amount === undefined, { r, refundCall });
    ok('…keyed hold-back-<booking>-<charge> (-nofee), carrying whose hold it is', refundCall?.key === `hold-back-${b.id}-${b.cancellationFeeChargeId}-nofee` && (refundCall.params.metadata as Record<string, string>)?.bookingId === b.id && (refundCall.params.metadata as Record<string, string>)?.kind === 'hold_back', refundCall);
    const out = await ledgerOut(b.id, 'hold');
    ok('…the ledger: $10 out on the course’s account, GreenReserve’s share 0', out.length === 1 && out[0].amountCents === 1000 && out[0].platformFeeCents === 0 && out[0].account === 'course', out);
    const round = await prisma.moneyMove.findFirst({ where: { bookingId: b.id, what: 'round', direction: 'in' } });
    ok('…and the round itself was charged with GreenReserve’s $3 on it', round?.amountCents === 10300 && round.platformFeeCents === 300, round);
    ok('…nothing is owed afterwards', !(await owedHoldRefunds(NOW)).includes(b.id) && (await events(b.id, 'refund_failed')).length === 0);

    // ── 2b. The round's own refunds: with a fee, and without one ─────────────────
    const half = await refundBooking(b.id, { amountCents: 5150, reason: 'Rain after nine', actor: 'operator', actorName: 'Pro' });
    const halfCall = calls.at(-1);
    const roundOut = await ledgerOut(b.id, 'round');
    ok('a refund of a round charged with GreenReserve’s fee sends the flag, and the ledger gives the fee back pro rata ($1.50 of $3)', half.ok && halfCall?.params.refund_application_fee === true && halfCall.key === `refund-${b.id}-5150-0` && roundOut.length === 1 && roundOut[0].amountCents === 5150 && roundOut[0].platformFeeCents === 150, { half, halfCall, roundOut });
    const staff = await refundRound(c.id, b.id, { amountCents: 1000, reason: 'Cart broke down', actorName: 'Pro', actor: STAFF });
    const staffRow = (await ledgerOut(b.id, 'round')).find(m => m.amountCents === 1000);
    ok('the course’s own refund keeps GreenReserve’s fee: no flag sent, share 0 on the ledger', staff.ok && !sentFlag(calls.at(-1)) && staffRow?.platformFeeCents === 0, { staff, call: calls.at(-1), staffRow });
  }
  {
    // A round whose charge carries NO application fee (a no-fee course): the booking still says $3.
    const pi = charge(`pi_${TAG}_round_nofee`, 10300, 0);
    const b = await prisma.booking.create({ data: { teeTimeId: tt.id, courseId: c.id, golferName: 'Nora Nofee', golferEmail: `${TAG}+nofee@t.local`, players: 2, greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 300, totalAmount: 10300, roundChargedCents: 10300,
      status: 'completed', paymentStatus: 'paid', paidAt: new Date(), checkedInAt: new Date(), roundPaymentIntentId: pi } });
    const r = await refundBooking(b.id, { amountCents: 5150, reason: 'Course closed early', actor: 'operator', actorName: 'Pro' });
    const out = await ledgerOut(b.id, 'round');
    ok('a refund of a round whose charge has no fee goes through without the flag (it used to be refused)', r.ok && !sentFlag(calls.at(-1)) && calls.at(-1)?.key === `refund-${b.id}-5150-0-nofee`, { r, call: calls.at(-1) });
    ok('…and the ledger records what Stripe did: platformFeeCents 0, whatever the booking’s fee line says', out.length === 1 && out[0].amountCents === 5150 && out[0].platformFeeCents === 0, out);

    const pi2 = charge(`pi_${TAG}_round_nofee2`, 10000, 0);
    const paid = await prisma.booking.create({ data: { teeTimeId: tt.id, courseId: c.id, golferName: 'Cal Cancel', golferEmail: `${TAG}+cancel@t.local`, players: 2, greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 0, totalAmount: 10000, roundChargedCents: 10000,
      status: 'confirmed', paymentStatus: 'paid', paidAt: new Date(), roundPaymentIntentId: pi2 } });
    const cx = await performCancellation(paid.id, STAFF, { notifySlotAlerts: false });
    const cxOut = await ledgerOut(paid.id, 'round');
    ok('cancelling a paid round with no fee on its charge refunds it (it used to refuse to cancel)', 'success' in cx && cx.roundRefunded === true && !sentFlag(calls.at(-1)) && cxOut.length === 1 && cxOut[0].amountCents === 10000 && cxOut[0].platformFeeCents === 0, { cx, cxOut });
  }

  // ── 3. A hold refund that fails is recorded, shown, and tried again ───────────
  {
    // The refund alone fails (the round's charge goes through).
    const b = await held();
    const realCreate = s.refunds.create as (...a: unknown[]) => Promise<unknown>;
    s.refunds.create = async (p: { payment_intent: string }, o: unknown) => { if (p.payment_intent === b.cancellationFeeChargeId) { calls.push({ params: { ...p } }); throw refuse(NO_FEE(p.payment_intent)); } return realCreate(p, o); };
    const r = await performCheckIn(b.id, STAFF);
    s.refunds.create = realCreate;
    await paidOnTestClock(b.id); // paid after the cutoff, on the test's clock
    const after = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    const failedRows = await events(b.id, 'refund_failed');
    ok('a hold refund that fails at check-in: the round stands (paid, checked in) and the golfer is told it is owed', 'success' in r && r.feeRefundFailed === true && r.feeRefunded === false && after.status === 'completed' && after.paymentStatus === 'paid', r);
    ok('…it is recorded: one refund_failed row naming the hold’s charge and Stripe’s reason', failedRows.length === 1 && failedRows[0].stripeId === b.cancellationFeeChargeId && failedRows[0].amountCents === 1000 && failedRows[0].detail.includes('has no application fee to refund'), failedRows);
    const problems = await openMoneyEventProblems(new Date(), today);
    ok('…a failed refund is a Problem (admin sees it; admin does not refund it)', problems.refundsOwed.some(p => p.bookingId === b.id), problems.refundsOwed.map(p => p.bookingId));
    ok('…and it is owed — once the payment has settled (a payment in the last 10 minutes may still be refunding it itself)', !(await owedHoldRefunds(NOW)).includes(b.id) && (await owedHoldRefunds(LATER)).includes(b.id));

    // The retry fails too (Stripe down): still one row.
    stripeDown = true;
    const again = await retryHoldRefund(b.id);
    stripeDown = false;
    ok('a retry that fails again adds no second row', again === 'failed' && (await events(b.id, 'refund_failed')).length === 1);

    const from = calls.length;
    const run = await retryOwedHoldRefunds(LATER);
    const call = calls.slice(from).find(x => x.params.payment_intent === b.cancellationFeeChargeId);
    const out = await ledgerOut(b.id, 'hold');
    ok('the hourly retry refunds it: the same refund the check-in asked for (key, whole hold, metadata), no flag', run.refunded === 1 && !!call && !sentFlag(call) && call.key === `hold-back-${b.id}-${b.cancellationFeeChargeId}-nofee` && call.params.amount === undefined && (call.params.metadata as Record<string, string>)?.kind === 'hold_back', { run, call });
    ok('…on the ledger once: $10 out, GreenReserve’s share 0, by the cron', out.length === 1 && out[0].amountCents === 1000 && out[0].platformFeeCents === 0 && out[0].actor === 'cron', out);
    const be = await prisma.bookingEvent.findMany({ where: { bookingId: b.id, type: 'fee_refunded' } });
    ok('…the booking’s record says the hold went back (the receipt reads it as refunded)', be.length === 1 && (be[0].metadata as { reason?: string })?.reason === 'hold_refunded_at_checkin' && be[0].amountCents === 1000, be);
    await prisma.paymentEvent.updateMany({ where: { bookingId: b.id, kind: 'hold_refunded' }, data: { createdAt: LATER } }); // the cron ran at LATER on the test's clock
    const closed = await openMoneyEventProblems(new Date(), today);
    ok('…a hold_refunded row closes the Problem', (await events(b.id, 'hold_refunded')).length === 1 && !closed.refundsOwed.some(p => p.bookingId === b.id));
    const sent = calls.length;
    const rerun = await retryOwedHoldRefunds(LATER);
    ok('…and the next hour does nothing: not owed, nothing sent, Stripe holds $0 of the hold', !(await owedHoldRefunds(LATER)).includes(b.id) && calls.slice(sent).every(x => x.params.payment_intent !== b.cancellationFeeChargeId) && (await retryHoldRefund(b.id)) === 'not_owed' && charges.get(b.cancellationFeeChargeId)!.refunded === 1000, rerun);
  }

  // ── 3b. The bookings already out there: paid on 2026-12-07, hold never returned, nothing recorded ──
  {
    const hold = charge(`pi_${TAG}_hold_live`, 1000), round = charge(`pi_${TAG}_round_live`, 10300, 300);
    const paidAt = paidAgo(2 * 3600_000);
    const b = await prisma.booking.create({ data: { teeTimeId: tt.id, courseId: c.id, golferName: 'Liv Live', golferEmail: `${TAG}+live@t.local`, players: 2, greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 300, totalAmount: 10300, roundChargedCents: 10300,
      status: 'completed', paymentStatus: 'paid', paidAt, checkedInAt: paidAt, roundPaymentIntentId: round,
      cancellationFeeTotal: 1000, cancellationFeeApplies: true, lateFeeTimingAtBooking: 'hold_at_cutoff', cancellationFeeChargeId: hold, cancellationFeeChargedAt: chargedAgo(20 * 3600_000) } });
    await recordMove({ courseId: c.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1000, stripeId: hold, bookingId: b.id, actor: 'cron' });
    ok('a hold whose failure left no refund_failed row (only a log line) is found as owed from the booking itself', (await owedHoldRefunds(NOW)).includes(b.id) && (await events(b.id, 'refund_failed')).length === 0);
    const run = await retryOwedHoldRefunds(NOW);
    const out = await ledgerOut(b.id, 'hold');
    ok('…the hourly cron gives it back, with nobody doing anything: $10 to the golfer, ledger share 0', run.refunded === 1 && run.failed === 0 && charges.get(hold)!.refunded === 1000 && out.length === 1 && out[0].platformFeeCents === 0 && charges.get(round)!.refunded === 0, { run, out });
    ok('…once', (await retryOwedHoldRefunds(NOW)).refunded === 0 && made.filter(r => r.pi === hold).length === 1);
  }
  {
    // The refund reached Stripe but was never recorded here, and the key has long been forgotten.
    const hold = charge(`pi_${TAG}_hold_lost`, 1000);
    const paidAt = paidAgo(30 * 3600_000);
    const b = await prisma.booking.create({ data: { teeTimeId: tt.id, courseId: c.id, golferName: 'Lou Lost', golferEmail: `${TAG}+lost@t.local`, players: 2, greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 300, totalAmount: 10300,
      status: 'completed', paymentStatus: 'paid', paidAt, checkedInAt: paidAt, roundPaymentIntentId: charge(`pi_${TAG}_round_lost`, 10300, 300),
      cancellationFeeTotal: 1000, cancellationFeeChargeId: hold, cancellationFeeChargedAt: chargedAgo(40 * 3600_000) } });
    charges.get(hold)!.refunded = 1000;
    made.push({ id: `re_${TAG}_lost`, pi: hold, amount: 1000, status: 'succeeded', metadata: { bookingId: b.id, kind: 'hold_back' } });
    const sent = calls.length;
    const r = await retryHoldRefund(b.id);
    const out = await ledgerOut(b.id, 'hold');
    ok('a refund Stripe already holds for this booking is recorded, not made again', r === 'refunded' && calls.length === sent && out.length === 1 && out[0].stripeId === `re_${TAG}_lost`, { r, out });
  }
  {
    // Refunded by hand in the Stripe dashboard (the webhook mirrors it, actor 'stripe'), and one Stripe shows fully back with no record at all.
    const mk = async (i: string) => { const hold = charge(`pi_${TAG}_hold_${i}`, 1000); const paidAt = paidAgo(5 * 3600_000);
      return prisma.booking.create({ data: { teeTimeId: tt.id, courseId: c.id, golferName: `Dash ${i}`, golferEmail: `${TAG}+${i}@t.local`, players: 2, greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 300, totalAmount: 10300, status: 'completed', paymentStatus: 'paid', paidAt, checkedInAt: paidAt,
        roundPaymentIntentId: charge(`pi_${TAG}_round_${i}`, 10300, 300), cancellationFeeTotal: 1000, cancellationFeeChargeId: hold, cancellationFeeChargedAt: chargedAgo(20 * 3600_000) } }); };
    const byHand = await mk('hand'), gone = await mk('gone');
    await recordMove({ courseId: c.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 1000, stripeId: `re_${TAG}_dash`, bookingId: byHand.id, actor: 'stripe', note: 'Refund recorded from Stripe' });
    charges.get(gone.cancellationFeeChargeId)!.refunded = 1000;
    const sent = calls.length;
    const owed = await owedHoldRefunds(NOW);
    const r = await retryHoldRefund(gone.id), h = await retryHoldRefund(byHand.id);
    ok('a hold refunded by hand in Stripe is left alone; one Stripe shows fully back is never refunded twice', !owed.includes(byHand.id) && h === 'not_owed' && r === 'not_owed' && calls.length === sent && (await events(gone.id, 'refund_failed')).length === 0, { owed: owed.includes(byHand.id), r, h });

    // A kept fee is never touched: a no-show, a late cancel, an unpaid round.
    const noShow = await held({ noShowAt: new Date(), cancellationFeeChargedAt: chargedAgo(20 * 3600_000) });
    const cancelled = await held({ status: 'cancelled', cancellationFeeChargedAt: chargedAgo(20 * 3600_000) });
    const now = await owedHoldRefunds(NOW);
    ok('a hold on a round that was never paid (still held, a no-show, a late cancel) is not owed back', !now.includes(noShow.id) && !now.includes(cancelled.id) && (await retryHoldRefund(noShow.id)) === 'not_owed' && (await retryHoldRefund(cancelled.id)) === 'not_owed' && calls.length === sent);
  }
  {
    // Paid at the counter (cash): the same hold, the same failure, the same retry.
    const b = await held({ stripeCustomerId: '', stripePaymentMethodId: '' });
    const realCreate = s.refunds.create as (...a: unknown[]) => Promise<unknown>;
    s.refunds.create = async () => { throw new Error('Request timed out'); };
    const r = await settleAtCounter(c.id, b.id, { actor: STAFF, actorName: 'Front desk' });
    s.refunds.create = realCreate;
    await paidOnTestClock(b.id); // paid after the cutoff, on the test's clock
    const rows = await events(b.id, 'refund_failed');
    ok('paid at the counter with the hold refund failing: recorded, staff told it will be tried again (GreenReserve never refunds for a course)', r.ok && !!r.note && /tried again automatically/.test(r.note) && !/GreenReserve will follow up/.test(r.note) && rows.length === 1 && rows[0].stripeId === b.cancellationFeeChargeId, { r, rows });
    const run = await retryOwedHoldRefunds(LATER);
    const out = await ledgerOut(b.id, 'hold');
    ok('…and the hourly retry gives it back', run.refunded === 1 && out.length === 1 && out[0].amountCents === 1000 && out[0].platformFeeCents === 0, { run, out });
  }

  // ── 3d. HOLD-RETRY-CUTOFF: a hold on a round paid before the fix is never refunded automatically ──
  {
    const T = HOLD_RETRY_FROM.getTime(), H = 3600_000, D = 86_400_000;
    const mk = async (i: string, name: string, chargedAt: Date, paidAt: Date | null, paymentStatus = 'paid') => {
      const hold = charge(`pi_${TAG}_hold_${i}`, 1000);
      const b = await prisma.booking.create({ data: { teeTimeId: tt.id, courseId: c.id, golferName: name, golferEmail: `${TAG}+${i}@t.local`, players: 2, greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 300, totalAmount: 10300,
        status: 'completed', paymentStatus, paidAt, checkedInAt: paidAt ?? new Date(T - 3 * H), roundPaymentIntentId: charge(`pi_${TAG}_round_${i}`, 10300, 300),
        cancellationFeeTotal: 1000, cancellationFeeApplies: true, lateFeeTimingAtBooking: 'hold_at_cutoff', cancellationFeeChargeId: hold, cancellationFeeChargedAt: chargedAt } });
      await recordMove({ courseId: c.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1000, stripeId: hold, bookingId: b.id, actor: 'cron' });
      return b;
    };
    const old = await mk('old', 'Olga Anne Oldfield', new Date(T - 2 * H), new Date(T - 1));
    const older = await mk('older', 'Ozzie Older', new Date(T - 20 * D - H), new Date(T - 20 * D));
    const undated = await mk('undated', 'Una Dated', new Date(T - 5 * H), null, 'paid_offline');
    const atCut = await mk('atcut', 'Cora Cutoff', new Date(T), new Date(T));
    const across = await mk('across', 'Abe Across', new Date(T - 5 * H), paidAgo(5 * H));
    const fresh = await mk('fresh', 'Fay Fresh', new Date(T + H), paidAgo(5 * H));
    const flagged = await mk('flagged', 'Flo Flagged', new Date(T + H), paidAgo(5 * H));
    await prisma.paymentEvent.create({ data: { bookingId: flagged.id, kind: 'refund_failed', amountCents: 1000, stripeId: flagged.cancellationFeeChargeId, actor: 'operator', detail: 'old failure', createdAt: new Date(T - H) } });
    const sent = calls.length;
    const owed = await owedHoldRefunds(NOW);
    ok('a hold charged before HOLD_RETRY_FROM is not on the cron’s list (paid before it by 1 ms, long before, or undated); one charged at the cutoff is', !owed.includes(old.id) && !owed.includes(older.id) && !owed.includes(undated.id) && owed.includes(atCut.id) && owed.includes(fresh.id), { owed });
    ok('…nor one charged before the cutoff on a round paid after it (only holds charged since the fix are retried)', !owed.includes(across.id));
    ok('…nor one charged since the cutoff with a refund_failed row from before it (belt and braces)', !owed.includes(flagged.id));
    ok('…retryHoldRefund refuses them too (not_owed), and nothing goes to Stripe', (await Promise.all([old, older, undated, across, flagged].map(b => retryHoldRefund(b.id)))).every(r => r === 'not_owed') && calls.length === sent);
    await noteHoldRefundFailed(across.id, across.cancellationFeeChargeId, 1000, 'operator', 'Request timed out');
    const acrossNote = (await events(across.id, 'refund_failed'))[0];
    ok('…a failure on a hold charged before the cutoff says it is NOT tried again, even with the round paid after it', !!acrossNote && /NOT tried again automatically/.test(acrossNote.detail) && !/tried again each hour/.test(acrossNote.detail), acrossNote?.detail);
    await noteHoldRefundFailed(fresh.id, fresh.cancellationFeeChargeId, 1000, 'operator', 'Request timed out');
    const freshNote = (await events(fresh.id, 'refund_failed'))[0];
    ok('…a failure on a hold charged since the cutoff says it is tried again each hour (true: it is)', !!freshNote && /tried again each hour/.test(freshNote.detail), freshNote?.detail);
    await prisma.paymentEvent.updateMany({ where: { bookingId: fresh.id, kind: 'refund_failed' }, data: { createdAt: paidAgo(5 * H) } }); // written on the test's clock
    const run = await retryOwedHoldRefunds(NOW);
    ok('…the hourly run gives back the two charged since the cutoff and never touches the others', run.refunded === 2 && charges.get(atCut.cancellationFeeChargeId)!.refunded === 1000 && charges.get(fresh.cancellationFeeChargeId)!.refunded === 1000 && [old, older, undated, across, flagged].every(b => charges.get(b.cancellationFeeChargeId)!.refunded === 0) && (await ledgerOut(old.id, 'hold')).length === 0, run);
    const late = await mk('late', 'Lee Late', new Date(T + H), new Date(T + 2 * H));
    ok('…a hold charged more than 60 days ago is not looked at, whenever the round was paid', !(await owedHoldRefunds(new Date(T + H + 61 * D))).includes(late.id) && (await owedHoldRefunds(new Date(T + H + 59 * D))).includes(late.id));
    await prisma.booking.update({ where: { id: late.id }, data: { cancellationFeeTotal: 0 } });
    await noteHoldRefundFailed(old.id, old.cancellationFeeChargeId, 1000, 'operator', 'Request timed out');
    const note = (await events(old.id, 'refund_failed'))[0];
    ok('…a failure recorded on a round paid before the cutoff says it is NOT tried again (never promises a retry that won’t come)', !!note && /NOT tried again automatically/.test(note.detail) && !/tried again each hour/.test(note.detail), note?.detail);

    // The report: everything owed the retry leaves alone, oldest charge first, first name + last initial, read only.
    const report = await owedHoldsBeforeCutoff(NOW);
    const ids = report.map(r => r.bookingId);
    ok('owed-holds-report lists every owed hold the retry leaves alone (charged before the cutoff, undated, an old failure), oldest first', [old, older, undated, across, flagged].every(b => ids.includes(b.id)) && ids.indexOf(older.id) < ids.indexOf(old.id) && !ids.includes(atCut.id) && !ids.includes(fresh.id), report);
    const row = report.find(r => r.bookingId === old.id);
    ok('…with the course, the golfer as first name + last initial, the amount and the charge date', row?.course === 'App Fee GC' && row.golfer === 'Olga O.' && row.amount === '10.00' && row.chargedAt === new Date(T - 2 * H).toISOString() && firstAndInitial('Cher') === 'Cher' && firstAndInitial('  ') === '', row);
    // TEST-2 and the base filter both hold: a test course and a course with no Stripe account are left out.
    const other = async (slug: string, extra: Record<string, unknown>) => {
      const oc = await prisma.course.create({ data: { name: `Other ${slug}`, slug: `${TAG}-${slug}`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '0', holes: 18, timezone: 'UTC', phone: '', stripeAccountActive: true, ...extra } });
      const ot = await prisma.teeTime.create({ data: { courseId: oc.id, date: tomorrow, time: '23:50', holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 40, playersBooked: 2, status: 'available' } });
      return prisma.booking.create({ data: { teeTimeId: ot.id, courseId: oc.id, golferName: 'Tess Test', golferEmail: `${TAG}+${slug}@t.local`, players: 2, greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 300, totalAmount: 10300,
        status: 'completed', paymentStatus: 'paid', paidAt: new Date(T - 1), checkedInAt: new Date(T - 1), cancellationFeeTotal: 1000, cancellationFeeChargeId: charge(`pi_${TAG}_hold_${slug}`, 1000), cancellationFeeChargedAt: new Date(T - 2 * H) } });
    };
    const onTest = await other('testc', { isTest: true, stripeAccountId: 'acct_t' }), noStripe = await other('nostripe', { stripeAccountId: '' });
    const listed = (await owedHoldsBeforeCutoff(NOW)).map(r => r.bookingId);
    ok('…a test course and a course with no Stripe account are left out of the report', !listed.includes(onTest.id) && !listed.includes(noStripe.id) && listed.includes(old.id), listed);
    // A hold given back by hand in Stripe is not listed.
    await recordMove({ courseId: c.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 1000, stripeId: `re_${TAG}_olddash`, bookingId: older.id, actor: 'stripe', note: 'Refund recorded from Stripe' });
    ok('…a hold the webhook shows as refunded by hand is not listed', !(await owedHoldsBeforeCutoff(NOW)).some(r => r.bookingId === older.id));
    const src = fs.readFileSync('scripts/owed-holds-report.ts', 'utf8').split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
    ok('…and the report only reads: no create/update/delete/upsert/raw SQL, no Stripe', !/\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(|\$execute|\$queryRaw|stripe|recordMove|recordPaymentEvent|retryHoldRefund/.test(src) && /findMany/.test(src));
  }

  // ── 3e. The cron step: oldest first, and a time budget ────────────────────────
  {
    // Start from an empty list (earlier sections leave one Stripe shows fully back, which stays "owed" here but is never refunded).
    for (const id of await owedHoldRefunds(NOW)) await prisma.booking.update({ where: { id }, data: { cancellationFeeTotal: 0 } });
    const paidAt = paidAgo(5 * 3600_000);
    const mk = async (i: number, hoursAgo: number) => prisma.booking.create({ data: { teeTimeId: tt.id, courseId: c.id, golferName: `Bud ${i}`, golferEmail: `${TAG}+bud${i}@t.local`, players: 2, greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 300, totalAmount: 10300,
      status: 'completed', paymentStatus: 'paid', paidAt, checkedInAt: paidAt, cancellationFeeTotal: 1000, cancellationFeeChargeId: charge(`pi_${TAG}_hold_bud${i}`, 1000), cancellationFeeChargedAt: chargedAgo(hoursAgo * 3600_000) } });
    const newest = await mk(1, 1), oldest = await mk(2, 30), middle = await mk(3, 10);
    const owed = await owedHoldRefunds(NOW);
    ok('the cron’s list is oldest first', JSON.stringify(owed) === JSON.stringify([oldest.id, middle.id, newest.id]), { owed, want: [oldest.id, middle.id, newest.id] });
    // A clock that has used up the budget after the first booking.
    const ticks = [0, 0, 61_000, 61_000, 61_000];
    let t = 0;
    const run = await retryOwedHoldRefunds(NOW, { clock: () => ticks[Math.min(t++, ticks.length - 1)] });
    ok('past ~60 s it starts no new booking: one refunded (the oldest), the other two deferred to the next hour', run.refunded === 1 && run.failed === 0 && run.deferred === 2 && charges.get(oldest.cancellationFeeChargeId)!.refunded === 1000 && charges.get(middle.cancellationFeeChargeId)!.refunded === 0 && charges.get(newest.cancellationFeeChargeId)!.refunded === 0, run);
    const next = await retryOwedHoldRefunds(NOW);
    ok('…the next hour gives back the rest', next.refunded === 2 && next.deferred === 0 && charges.get(newest.cancellationFeeChargeId)!.refunded === 1000, next);
    // A hold that keeps failing does not keep an older one waiting.
    const stuck = await mk(4, 2), waiting = await mk(5, 40);
    stripeDown = true;
    let u = 0;
    const ticks2 = [0, 0, 61_000];
    const down = await retryOwedHoldRefunds(NOW, { clock: () => ticks2[Math.min(u++, ticks2.length - 1)] });
    stripeDown = false;
    const order = await owedHoldRefunds(NOW);
    ok('…and a newer hold that keeps failing never goes ahead of an older owed one', order.indexOf(waiting.id) < order.indexOf(stuck.id) && down.failed === 1 && down.deferred === 1, { order, down });
    await retryOwedHoldRefunds(NOW);
  }

  // ── 3f. Paid before the cutoff, refunded in full, paid again after it: still a pre-cutoff hold ──
  {
    const T = HOLD_RETRY_FROM.getTime(), H = 3600_000;
    const realCreate = s.refunds.create as (...a: unknown[]) => Promise<unknown>;
    const failHoldOf = (hold: string) => { s.refunds.create = async (p: { payment_intent: string }, o: unknown) => { if (p.payment_intent === hold) { calls.push({ params: { ...p } }); throw refuse(NO_FEE(hold)); } return realCreate(p, o); }; };
    /** A held booking whose round was paid by the pay link before the cutoff (hold give-back failed), then refunded in full. */
    const paidThenRefunded = async () => {
      const b = await held({ cancellationFeeChargedAt: new Date(T - 5 * H) });
      failHoldOf(b.cancellationFeeChargeId);
      const r1 = await collectPayment(b.id, STAFF);
      s.refunds.create = realCreate;
      const first = await paidOnTestClock(b.id, new Date(T - H));
      const r2 = await refundBooking(b.id, { reason: 'Course closed', actor: 'operator', actorName: 'Pro' });
      const after = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
      ok('(setup) paid by the pay link before the cutoff with the hold give-back failing, then refunded in full: open again', 'success' in r1 && r1.feeRefundFailed === true && first.length === 1 && r2.ok && after.status === 'confirmed' && after.paymentStatus === 'refunded', { r1, r2, after: [after.status, after.paymentStatus] });
      return { b, first };
    };

    // Paid again by card at check-in, after the cutoff: paidAt is rewritten, the first payment is not.
    const { b, first } = await paidThenRefunded();
    const r3 = await performCheckIn(b.id, STAFF);
    await paidOnTestClock(b.id, NOW, id => !first.includes(id));
    const sent = calls.length;
    const owed = await owedHoldRefunds(LATER);
    const retry = await retryHoldRefund(b.id);
    const run = await retryOwedHoldRefunds(LATER);
    ok('a round first paid before the cutoff, refunded, then paid again after it: the cron never gives its hold back (the course may have settled it)', 'success' in r3 && !owed.includes(b.id) && retry === 'not_owed' && calls.slice(sent).every(x => x.params.payment_intent !== b.cancellationFeeChargeId) && charges.get(b.cancellationFeeChargeId)!.refunded === 0 && (await ledgerOut(b.id, 'hold')).length === 0, { r3, owed: owed.includes(b.id), retry, run });
    ok('…and owed-holds-report lists it for Cam instead', (await owedHoldsBeforeCutoff(LATER)).some(r => r.bookingId === b.id));

    // Before the ledger (it began ~2026-10-30, no backfill) or with its round row lost: nothing but the hold's
    // charge date says it is old. Paid, give-back failed (no note then), refunded, paid again after the cutoff.
    {
      const pre = await held({ cancellationFeeChargedAt: new Date(T - 40 * 86_400_000) });
      failHoldOf(pre.cancellationFeeChargeId);
      await collectPayment(pre.id, STAFF);
      s.refunds.create = realCreate;
      await prisma.moneyMove.deleteMany({ where: { bookingId: pre.id, what: 'round', direction: 'in' } });
      await prisma.paymentEvent.deleteMany({ where: { bookingId: pre.id, kind: 'refund_failed' } });
      await prisma.booking.update({ where: { id: pre.id }, data: { paidAt: new Date(T - 40 * 86_400_000 + H) } });
      const rr = await refundBooking(pre.id, { reason: 'Course closed', actor: 'operator', actorName: 'Pro' });
      const rc = await performCheckIn(pre.id, STAFF);
      await paidOnTestClock(pre.id);
      const sentPre = calls.length;
      const owedPre = await owedHoldRefunds(LATER);
      const retryPre = await retryHoldRefund(pre.id);
      await retryOwedHoldRefunds(LATER);
      ok('a pre-ledger round (no round row, no failure row), refunded and paid again after the cutoff: never auto-refunded — its hold was charged before the cutoff', rr.ok && 'success' in rc && !owedPre.includes(pre.id) && retryPre === 'not_owed' && calls.slice(sentPre).every(x => x.params.payment_intent !== pre.cancellationFeeChargeId) && charges.get(pre.cancellationFeeChargeId)!.refunded === 0, { rr: rr.ok, rc, owed: owedPre.includes(pre.id), retryPre });
      ok('…and it is on the report', (await owedHoldsBeforeCutoff(LATER)).some(r => r.bookingId === pre.id));
    }

    // Paid again at the counter: the counter does not give it back either.
    const again = await paidThenRefunded();
    const sent2 = calls.length;
    const cash = await settleAtCounter(c.id, again.b.id, { actor: STAFF, actorName: 'Front desk' });
    ok('a refunded round paid again at the counter gives no hold back (only a pending hold, or one taken during the settle, comes back there)', cash.ok && calls.slice(sent2).every(x => x.params.payment_intent !== again.b.cancellationFeeChargeId) && charges.get(again.b.cancellationFeeChargeId)!.refunded === 0 && (await ledgerOut(again.b.id, 'hold')).length === 0, { cash, calls: calls.slice(sent2) });

    // AUDIT-1: the cron takes the hold between the counter's read and its settle — that one still comes back, once.
    const race = await prisma.booking.create({ data: { teeTimeId: tt.id, courseId: c.id, golferName: 'Rae Race', golferEmail: `${TAG}+race@t.local`, players: 2, greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 300, totalAmount: 10300,
      status: 'confirmed', paymentStatus: 'card_on_file', stripeCustomerId: 'cus_x', stripePaymentMethodId: 'pm_x', cancellationFeeTotal: 1000, cancellationFeeApplies: true, cancellationHoursAtBooking: 24, lateFeeTimingAtBooking: 'hold_at_cutoff' } });
    const raceHold = charge(`pi_${TAG}_hold_race`, 1000);
    const delegate = prisma.booking as unknown as { findUnique: (...a: unknown[]) => Promise<unknown> };
    const realFind = delegate.findUnique;
    let armed = true, fired = false;
    delegate.findUnique = async (...a: unknown[]) => {
      if (armed) { armed = false; fired = true; await prisma.booking.update({ where: { id: race.id }, data: { paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: raceHold, cancellationFeeChargedAt: new Date() } }); }
      return realFind.apply(prisma.booking, a);
    };
    const settled = await settleAtCounter(c.id, race.id, { actor: STAFF, actorName: 'Front desk' });
    delegate.findUnique = realFind;
    const raceOut = await ledgerOut(race.id, 'hold');
    ok('AUDIT-1: a hold the cron took during the counter’s settle is still given back, once', fired && settled.ok && charges.get(raceHold)!.refunded === 1000 && made.filter(r => r.pi === raceHold).length === 1 && raceOut.length === 1, { fired, settled, raceOut });
  }

  // ── 3c. The cron runs it ──────────────────────────────────────────────────────
  {
    const route = fs.readFileSync('src/app/api/cron/hourly/route.ts', 'utf8');
    ok('the hourly cron retries owed hold refunds, and one failing never stops the run', /try \{ holdRefundsRetried = await retryOwedHoldRefunds\(now\); \} catch/.test(route) && /holdRefundsRetried,/.test(route));
    const lib = fs.readFileSync('src/lib/hold-back.ts', 'utf8');
    ok('no admin route refunds: the retry lives in lib/hold-back, called only by the cron', !fs.readdirSync('src/app/api/admin', { recursive: true }).some(f => String(f).endsWith('.ts') && /hold-back|retryHoldRefund|retryOwedHoldRefunds/.test(fs.readFileSync(path.join('src/app/api/admin', String(f)), 'utf8'))) && /idempotencyKey: holdBackKey\(b\.id, chargeId\)/.test(lib));
  }

  // ── 4. What the golfer reads ──────────────────────────────────────────────────
  {
    const page = fs.readFileSync('src/app/checkin/[bookingId]/page.tsx', 'utf8');
    const api = fs.readFileSync('src/app/api/checkin/[bookingId]/route.ts', 'utf8');
    const line = page.split('\n').find(l => l.includes('late-cancellation fee is owed back to you')) ?? '';
    ok('the check-in page sends the golfer to the course, by its own number — no GreenReserve address', /call \{info\.courseName\} at/.test(line) && /contact \{info\.courseName\}/.test(line) && /tried again automatically/.test(line) && !/BILLING_EMAIL|SUPPORT_EMAIL|greenreserve\.app/.test(page) && /coursePhone: booking\.course\.phone\.trim\(\)/.test(api), line);
    const base = { courseName: 'App Fee GC', date: today, time: '09:00', players: 2, greenFeeTotal: 10000, cartFeeTotal: 0, rangeBallsTotal: 0, accessFeeTotal: 300, totalAmount: 10300, feeRefunded: false, feeRefundAmount: 1000, feeRefundFailed: true, bookingId: 'b1', checkInToken: 'tok' };
    const withPhone = JSON.stringify(checkInReceiptEmail(base, { name: 'App Fee GC', phone: '(555) 010-2030' } as never));
    const noPhone = JSON.stringify(checkInReceiptEmail(base, { name: 'App Fee GC', phone: '' } as never));
    ok('the receipt email says the same: owed, tried again automatically, call the course at its number', /\$10\.00 late-cancellation fee is owed back to you/.test(withPhone) && /tried again automatically/.test(withPhone) && /call App Fee GC at \(555\) 010-2030\./.test(withPhone) && /contact App Fee GC\./.test(noPhone), withPhone.slice(0, 400));
  }

  await cleanup();
  await prisma.$disconnect();
  if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
  console.log('\nAll passed');
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
