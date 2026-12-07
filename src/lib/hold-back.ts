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
// Owed is read from the booking, not from the failure row, so a hold whose refund failed before any of
// this existed is found too.
import { prisma } from './prisma';
import { stripe, chargeFacts, refundOnConnectedAccount } from './stripe';
import { recordMove, chargeWhat } from './money-ledger';
import { recordPaymentEvent } from './refund-booking';
import { recordBookingEventSafe, teeTimeInstant } from './booking-events';
import { holdRefundCents, hasShareToRefund } from './split-booking-db';

/** How far back a paid booking's hold is looked at. */
export const HOLD_BACK_LOOKBACK_DAYS = 60;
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
    await recordPaymentEvent({ bookingId, kind: 'refund_failed', amountCents: Math.max(0, Math.round(amountCents)), stripeId: chargeId, actor, detail: `Late-cancellation hold owed back after the round was paid — it will be tried again each hour: ${message}`.slice(0, 500) });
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
      id: true, courseId: true, status: true, paymentStatus: true, players: true, cancellationFeeChargeId: true, cancellationFeeTotal: true,
      course: { select: { stripeAccountId: true, timezone: true } }, teeTime: { select: { date: true, time: true } },
    },
  });
  if (!b || !PAID.includes(b.paymentStatus) || b.status === 'cancelled' || !b.cancellationFeeChargeId || b.cancellationFeeTotal <= 0 || !b.course.stripeAccountId) return 'not_owed';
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

/** Of these bookings, the ones whose hold is on record as given back (by us, or by hand in the Stripe dashboard). */
async function alreadyBack(bookingIds: string[]): Promise<Set<string>> {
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

/** Paid bookings still carrying a hold that nothing shows as given back. */
export async function owedHoldRefunds(now: Date = new Date()): Promise<string[]> {
  const rows = await prisma.booking.findMany({
    where: {
      paymentStatus: { in: PAID }, status: { not: 'cancelled' }, cancellationFeeChargeId: { not: '' }, cancellationFeeTotal: { gt: 0 },
      cancellationFeeChargedAt: { gte: new Date(now.getTime() - HOLD_BACK_LOOKBACK_DAYS * 86_400_000) },
      OR: [{ paidAt: null }, { paidAt: { lt: new Date(now.getTime() - SETTLING_MS) } }],
      course: { stripeAccountId: { not: '' } },
    },
    select: { id: true }, orderBy: { cancellationFeeChargedAt: 'desc' }, take: 200,
  });
  const back = await alreadyBack(rows.map(r => r.id));
  return rows.map(r => r.id).filter(id => !back.has(id));
}

/** The hourly cron's step: every owed hold, tried once. */
export async function retryOwedHoldRefunds(now: Date = new Date()): Promise<{ refunded: number; failed: number }> {
  const out = { refunded: 0, failed: 0 };
  for (const id of await owedHoldRefunds(now)) {
    const r = await retryHoldRefund(id).catch(() => 'failed' as const);
    if (r === 'refunded') out.refunded++; else if (r === 'failed') out.failed++;
  }
  return out;
}
