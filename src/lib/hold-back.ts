// @brain money-movement
// A cutoff hold owed back to a golfer who has since paid the round, whose refund did not go through.
//
// The hold is given back the moment the round is paid (check-in, the counter). When Stripe refuses or
// doesn't answer, the round still stands (the golfer is on the tee) and the hold is still on their card.
// Until 2026-12-07 that was only a log line: nothing recorded it and nothing tried again. Now:
//   • the failure is a 'refund_failed' PaymentEvent naming the hold's charge (the course's Timeline shows
//     it; admin Problems lists it until a refund of it is recorded) — noteHoldRefundFailed;
//   • the hourly cron tries every owed hold again — retryOwedHoldRefunds. It is the SAME refund the
//     check-in asked for (same idempotency key, same share, same metadata), on the course's account;
//     nobody decides anything new, and admin still never refunds.
// Owed is read from the booking, not from the failure row.
//
// HOLD-RETRY-CUTOFF (Cam 2026-12-07, "New holds only + list old"): the automatic retry only ever looks at
// holds whose ROUND WAS PAID at or after HOLD_RETRY_FROM, the deploy of this fix. Before it every hold
// give-back (made when the round is paid) failed and staff and golfers were told GreenReserve would follow
// up, so a course may already have settled such a hold by hand (e.g. took $10 less cash) — nothing here can
// see that, and refunding it would pay twice. A round paid since the fix was told "tried again
// automatically", so no course had a reason to settle it by hand. The old ones are listed for Cam by the
// read-only scripts/owed-holds-report.ts; never refunded here.
import { prisma } from './prisma';
import { stripe, chargeFacts, refundOnConnectedAccount } from './stripe';
import { recordMove, chargeWhat } from './money-ledger';
import { recordPaymentEvent } from './refund-booking';
import { recordBookingEventSafe, teeTimeInstant } from './booking-events';
import { holdRefundCents, hasShareToRefund } from './split-booking-db';

/** How far back a paid booking's hold is looked at. */
export const HOLD_BACK_LOOKBACK_DAYS = 60;
/**
 * HOLD-RETRY-CUTOFF (Cam 2026-12-07): the deploy of the refund_application_fee fix. A hold whose round was
 * paid before this (or with no paid date) is NEVER refunded automatically — its give-back failed while it
 * was broken and a course may have settled it by hand, which we can't see. Compared with Booking.paidAt.
 * Fixed, not relative to now: moving it earlier would be a backfill, which needs Cam.
 */
export const HOLD_RETRY_FROM = new Date('2026-12-07T20:00:00Z');
/** The cron step stops starting new bookings after this long (each one is a few Stripe calls). */
export const HOLD_RETRY_BUDGET_MS = 60_000;
/** A payment this fresh may still be giving its hold back itself (the counter settles first, then refunds). */
const SETTLING_MS = 10 * 60_000;
/** BookingEvent reasons that mean this booking's hold already went back. */
const GIVEN_BACK = ['hold_refunded_at_checkin', 'late_fee_waived', 'late_fee_waived_after'];

/** The round is paid: by card, at the counter, or on a member's account. */
const PAID = ['paid', 'paid_offline', 'on_account'];

/** What every refund of a booking's own hold carries, so a later look at Stripe can tell it is that refund. */
export const holdBackMetadata = (bookingId: string): Record<string, string> => ({ bookingId, kind: 'hold_back' });
export const holdBackKey = (bookingId: string, chargeId: string) => `hold-back-${bookingId}-${chargeId}`;

/** A hold refund that failed, recorded once per booking and charge (a retry that fails again adds nothing). Never throws. */
export async function noteHoldRefundFailed(bookingId: string, chargeId: string, amountCents: number, actor: 'cron' | 'admin' | 'operator' | 'golfer' | 'system', message: string): Promise<void> {
  try {
    if (await prisma.paymentEvent.findFirst({ where: { bookingId, kind: 'refund_failed', stripeId: chargeId }, select: { id: true } })) return;
    // HOLD-RETRY-CUTOFF: only a hold whose round was first paid since the fix is tried again; say so truthfully.
    // Called as the round is paid, often before paidAt is written: no paidAt yet means "paid now".
    const paidAt = (await prisma.booking.findUnique({ where: { id: bookingId }, select: { paidAt: true } }))?.paidAt ?? new Date();
    const retried = paidAt >= HOLD_RETRY_FROM && !(await firstPaidBeforeCutoff([bookingId])).has(bookingId);
    const next = retried ? 'it will be tried again each hour' : 'round first paid before 2026-12-07 20:00 UTC, so it is NOT tried again automatically';
    await recordPaymentEvent({ bookingId, kind: 'refund_failed', amountCents: Math.max(0, Math.round(amountCents)), stripeId: chargeId, actor, detail: `Late-cancellation hold owed back after the round was paid — ${next}: ${message}`.slice(0, 500) });
  } catch (err) {
    console.error(JSON.stringify({ ev: 'hold_back.note_fail', bookingId, error: err instanceof Error ? err.message : String(err) }));
  }
}

export type HoldBackResult = 'refunded' | 'not_owed' | 'failed';

/** Try one booking's owed hold again. Safe to call on any booking: it refunds only a hold that is still owed. */
export async function retryHoldRefund(bookingId: string): Promise<HoldBackResult> {
  const b = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true, courseId: true, status: true, paymentStatus: true, players: true, cancellationFeeChargeId: true, cancellationFeeTotal: true, paidAt: true,
      course: { select: { stripeAccountId: true, timezone: true } }, teeTime: { select: { date: true, time: true } },
    },
  });
  if (!b || !PAID.includes(b.paymentStatus) || b.status === 'cancelled' || !b.cancellationFeeChargeId || b.cancellationFeeTotal <= 0 || !b.course.stripeAccountId) return 'not_owed';
  // HOLD-RETRY-CUTOFF: a round first paid before the fix is Cam's to decide (owed-holds-report), never ours to refund.
  if (!b.paidAt || b.paidAt < HOLD_RETRY_FROM) return 'not_owed';
  if ((await firstPaidBeforeCutoff([b.id])).has(b.id)) return 'not_owed';
  const chargeId = b.cancellationFeeChargeId, account = b.course.stripeAccountId;
  if (await alreadyBack([b.id]).then(s => s.has(b.id))) return 'not_owed';
  // PARTIAL-1: a hold shared with a part split off this group gives back only this booking's share.
  const share = await holdRefundCents(b);
  if (!hasShareToRefund(share)) return 'not_owed';
  try {
    // Stripe forgets an idempotency key after 24 hours: ask it first whether this booking's refund exists
    // (a refund that went through but was never recorded here is recorded now, not made again).
    const earlier = await stripe.refunds.list({ payment_intent: chargeId, limit: 100 }, { stripeAccount: account });
    let refund: { id: string; amount: number; platformFeeBackCents?: number } | undefined = earlier.data.find(x => x.metadata?.bookingId === b.id && x.metadata?.kind === 'hold_back' && x.status !== 'failed' && x.status !== 'canceled');
    if (!refund) {
      const facts = await chargeFacts(chargeId, account);
      // Nothing of the charge is left on the card (refunded in the Stripe dashboard): nothing to give back.
      if (facts.refundedCents >= facts.chargedCents) { console.log(JSON.stringify({ ev: 'hold_back.already_back', bookingId })); return 'not_owed'; }
      refund = await refundOnConnectedAccount({ paymentIntentId: chargeId, connectedAccountId: account, amountCents: share, metadata: holdBackMetadata(b.id), idempotencyKey: holdBackKey(b.id, chargeId), facts });
    }
    await recordMove({ courseId: b.courseId, what: await chargeWhat(chargeId, 'hold'), direction: 'out', method: 'card', account: 'course', amountCents: refund.amount, platformFeeCents: refund.platformFeeBackCents ?? 0, stripeId: refund.id, bookingId, actor: 'cron', note: 'hold given back — tried again after the first refund failed' });
    await recordBookingEventSafe({
      bookingId, courseId: b.courseId, type: 'fee_refunded', actor: { type: 'cron' },
      amountCents: refund.amount, playerCount: b.players,
      teeTimeAt: teeTimeInstant(b.course.timezone, b.teeTime.date, b.teeTime.time),
      stripeId: refund.id, metadata: { reason: 'hold_refunded_at_checkin', retried: true },
    });
    // The webhook may have recorded this refund id first — one row per refund. This row closes the admin Problem.
    if (!(await prisma.paymentEvent.findFirst({ where: { stripeId: refund.id }, select: { id: true } }).catch(() => null))) {
      await recordPaymentEvent({ bookingId, kind: 'hold_refunded', amountCents: refund.amount, stripeId: refund.id, actor: 'cron', detail: 'Late-cancellation hold refunded — tried again after the first refund failed' }).catch(() => {});
    }
    console.log(JSON.stringify({ ev: 'hold_back.retry.ok', bookingId, refundId: refund.id, amountCents: refund.amount }));
    return 'refunded';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({ ev: 'hold_back.retry.fail', bookingId, error: message }));
    await noteHoldRefundFailed(bookingId, chargeId, share ?? b.cancellationFeeTotal, 'cron', message);
    return 'failed';
  }
}

/**
 * Of these bookings, the ones whose round was FIRST paid before HOLD_RETRY_FROM. paidAt is rewritten when a
 * round refunded in full is paid again, so the ledger's round payments (MoneyMove what 'round', direction
 * 'in', `at`) are what can't be rewritten: any one before the cutoff means the hold's give-back was due, and
 * failed, while it was broken.
 */
export async function firstPaidBeforeCutoff(bookingIds: string[]): Promise<Set<string>> {
  if (!bookingIds.length) return new Set();
  const rows = await prisma.moneyMove.findMany({ where: { bookingId: { in: bookingIds }, what: 'round', direction: 'in', at: { lt: HOLD_RETRY_FROM } }, select: { bookingId: true } });
  return new Set(rows.map(r => r.bookingId as string));
}

/** Of these bookings, the ones whose hold is on record as given back (by us, or by hand in the Stripe dashboard). */
export async function alreadyBack(bookingIds: string[]): Promise<Set<string>> {
  if (!bookingIds.length) return new Set();
  const [events, byHand] = await Promise.all([
    prisma.bookingEvent.findMany({ where: { bookingId: { in: bookingIds }, type: 'fee_refunded' }, select: { bookingId: true, metadata: true } }),
    // A refund made in the Stripe dashboard is mirrored by the webhook (actor 'stripe'): someone handled it by hand.
    prisma.moneyMove.findMany({ where: { bookingId: { in: bookingIds }, direction: 'out', what: { in: ['hold', 'late_fee'] }, actor: 'stripe' }, select: { bookingId: true } }),
  ]);
  const back = new Set<string>(byHand.map(m => m.bookingId as string));
  for (const e of events) if (GIVEN_BACK.includes(String((e.metadata as { reason?: string } | null)?.reason ?? ''))) back.add(e.bookingId);
  return back;
}

/**
 * The test for "this paid booking may still owe its hold back", from the booking alone.
 *  'retry' (the cron): round paid at or after HOLD_RETRY_FROM and settled (over 10 minutes ago), hold
 *    charged within the last 60 days. owedHoldRefunds then drops any whose round was first paid before the
 *    cutoff (firstPaidBeforeCutoff).
 *  'any' (the read-only report for Cam): any settled or undated payment, any charge date; the report keeps
 *    those NOT eligible for the retry.
 */
export function owedHoldWhere(now: Date, which: 'retry' | 'any') {
  const settled = new Date(now.getTime() - SETTLING_MS);
  const base = {
    paymentStatus: { in: PAID }, status: { not: 'cancelled' }, cancellationFeeChargeId: { not: '' }, cancellationFeeTotal: { gt: 0 },
    course: { stripeAccountId: { not: '' } },
  };
  if (which === 'retry') {
    return { ...base, cancellationFeeChargedAt: { gte: new Date(now.getTime() - HOLD_BACK_LOOKBACK_DAYS * 86_400_000) }, paidAt: { gte: HOLD_RETRY_FROM, lt: settled } };
  }
  return { ...base, cancellationFeeChargedAt: { not: null }, OR: [{ paidAt: null }, { paidAt: { lt: settled } }] };
}

/** Of these bookings, the ones still owed (nothing shows their hold as given back). */
export async function notYetBack(bookingIds: string[]): Promise<string[]> {
  const back = await alreadyBack(bookingIds);
  return bookingIds.filter(id => !back.has(id));
}

/**
 * Paid bookings still carrying a hold that nothing shows as given back, whose round was paid at or after
 * HOLD_RETRY_FROM and never paid before it (first payment), with the hold charged within the last 60 days. Oldest first: newer holds that keep failing can never push an older owed one
 * past the 200 cap or the time budget (with the cutoff, the list is small; the next hour picks up the rest).
 */
export async function owedHoldRefunds(now: Date = new Date()): Promise<string[]> {
  const rows = await prisma.booking.findMany({
    where: owedHoldWhere(now, 'retry'),
    select: { id: true }, orderBy: [{ cancellationFeeChargedAt: 'asc' }, { id: 'asc' }], take: 200,
  });
  const before = await firstPaidBeforeCutoff(rows.map(r => r.id));
  return notYetBack(rows.map(r => r.id).filter(id => !before.has(id)));
}

/**
 * The hourly cron's step: every owed hold, tried once, oldest first. It stops STARTING bookings once
 * `budgetMs` has passed (a booking already started finishes); the rest are `deferred` to the next hour.
 */
export async function retryOwedHoldRefunds(now: Date = new Date(), opts: { budgetMs?: number; clock?: () => number } = {}): Promise<{ refunded: number; failed: number; deferred: number }> {
  const clock = opts.clock ?? Date.now, budgetMs = opts.budgetMs ?? HOLD_RETRY_BUDGET_MS;
  const start = clock();
  const out = { refunded: 0, failed: 0, deferred: 0 };
  const ids = await owedHoldRefunds(now);
  for (let i = 0; i < ids.length; i++) {
    if (clock() - start >= budgetMs) { out.deferred = ids.length - i; console.log(JSON.stringify({ ev: 'hold_back.retry.budget', deferred: out.deferred })); break; }
    const r = await retryHoldRefund(ids[i]).catch(() => 'failed' as const);
    if (r === 'refunded') out.refunded++; else if (r === 'failed') out.failed++;
  }
  return out;
}
