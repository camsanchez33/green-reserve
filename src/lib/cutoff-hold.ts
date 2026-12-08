// The cancellation-window hold (SP-B timing "hold_at_cutoff"): charged to the
// saved card the moment a booking's cutoff passes — by the hourly cron, with
// the daily cancellation-cutoff cron as the safety net. ONE function for both.
//
// Review follow-up (2026-10-26): the crons used to charge from the list they read at the
// start of the run, so a booking cancelled (free, waived, or called off by the
// course) while the run was going could still be charged. Now:
//   1. the booking is read again right before the charge, and must still be
//      confirmed with a card on file;
//   2. the charge is recorded only by a conditional update — still confirmed,
//      still card_on_file;
//   3. if that update finds the booking changed and nobody else recorded this
//      same PaymentIntent (a late cancel and both crons share its idempotency
//      key), the charge is refunded in full.
import { prisma } from './prisma';
import { chargeOnConnectedAccount, refundOnConnectedAccount } from './stripe';
import { CHARGE_STALE_MS, notBeingCharged } from './checkin-booking';
import { holdChargeKey } from './hold-key';
import { recordBookingEventSafe } from './booking-events';
import { recordPaymentEvent } from './refund-booking';
import { recordMove } from './money-ledger';
import { sendCancellationFeeChargedEmail } from './email';
import { teeToUtcMs } from './tee-time-utils';
import { holdsAtCutoff, bookingWindowHours, keptHoldCents } from './cancel-policy';
import { agreedToDayEndNoShow } from './terms';
import { liveNoShowCharge } from './no-show-fee';
import { holdLeftAfterNoShow, holdNetNote, trimHoldAfterNoShow } from './hold-noshow';

/** A cutoff missed by more than this after the tee time (a cron outage, a course connecting Stripe late) is not charged as a hold. */
export const HOLD_STALE_MS = 24 * 3600_000;

export type HoldResult =
  | 'charged'          // charged and recorded here
  | 'not_due'          // not a hold booking, nothing to hold, or cutoff not passed yet
  | 'changed'          // no longer confirmed with a card on file — nothing charged
  | 'no_card'
  | 'no_stripe'
  | 'recorded_elsewhere' // the same PaymentIntent was recorded by a cancel or the other cron
  | 'refunded'         // the booking changed during the charge — the charge was given back
  | 'refund_failed'
  | 'declined';        // R-PAY-010: the charge failed — ledgered once (charge_failed)

export async function chargeCutoffHold(bookingId: string, now: Date = new Date()): Promise<HoldResult> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      teeTime: { select: { date: true, time: true } },
      course: { select: { name: true, cancellationHours: true, timezone: true, stripeAccountId: true, stripeAccountActive: true } },
    },
  });
  if (!booking || booking.status !== 'confirmed' || booking.paymentStatus !== 'card_on_file') return 'changed';
  if (booking.cancellationFeeTotal <= 0 || !holdsAtCutoff(booking)) return 'not_due';
  // AUDIT-1: the round is being charged right now (pay link, check-in by card) — that charge settles
  // it; a hold now would be charged and never given back. The next hourly run looks again.
  if (booking.shopLockedAt && now.getTime() - booking.shopLockedAt.getTime() < CHARGE_STALE_MS) return 'not_due';
  const teeMs = teeToUtcMs(booking.teeTime.date, booking.teeTime.time, booking.course.timezone || 'America/New_York');
  const cutoffMs = teeMs - bookingWindowHours(booking, booking.course) * 3600_000;
  if (!Number.isFinite(teeMs) || cutoffMs > now.getTime() || now.getTime() - teeMs > HOLD_STALE_MS) return 'not_due';
  if (!booking.stripeCustomerId || !booking.stripePaymentMethodId) return 'no_card';
  if (!booking.course.stripeAccountActive || !booking.course.stripeAccountId) return 'no_stripe';

  // HOLD-AFTER-NOSHOW (Cam 2026-12-08, "Charge only the difference"): under the terms where a no-show is charged the
  // no-show fee less a hold already kept, a no-show charge already taken (the hold failed until midnight) counted no
  // hold. The hold then takes only what is still missing, never the hold on top of the full no-show fee. Older terms
  // keep the hold plus the full fee, as they said.
  const net = agreedToDayEndNoShow(booking.termsVersion) ? await liveNoShowCharge(bookingId) : null;
  const amountCents = net ? holdLeftAfterNoShow(booking.cancellationFeeTotal, net.amountCents) : Math.round(booking.cancellationFeeTotal);
  if (amountCents <= 0) return 'not_due'; // the no-show charge already covers the hold (no longer due once HOLD_STALE_MS passes)
  const account = booking.course.stripeAccountId;
  console.log(JSON.stringify({ ev: 'cron.cancelfee.attempt', bookingId, amountCents }));
  let pi: Awaited<ReturnType<typeof chargeOnConnectedAccount>>;
  try {
    pi = await chargeOnConnectedAccount({
      customerId: booking.stripeCustomerId,
      paymentMethodId: booking.stripePaymentMethodId,
      connectedAccountId: account,
      amountCents,
      applicationFeeCents: 0,
      description: `Late-cancellation fee - ${booking.course.name} - booking ${booking.id}`,
      // AUDIT-1: changes after a hold was handed back, so a refunded hold is never replayed (lib/hold-key).
      // HOLD-AFTER-NOSHOW: the difference is its own request, so a saved full-amount request is never replayed.
      idempotencyKey: `${await holdChargeKey(booking.id, booking.stripePaymentMethodId)}${net ? `-net-${net.stripeId}` : ''}`,
    });
  } catch (err) {
    // R-PAY-010: a declined hold used to leave nothing behind. It is ledgered once
    // (Stripe replays the same error for this key on every later run), so it shows
    // on the golfer's payment timeline. Not written to checkInFailReason: on the
    // tee sheet that offers "Retry with new card", which checks the group in and
    // charges the whole round — a day early. Surfacing it in admin Problems is
    // the admin side's (money-problems.ts).
    const message = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({ ev: 'cron.cancelfee.fail', bookingId, error: message }));
    // Both crons run at 09:00: the other one charging this same key right now is
    // not a decline — it records the hold itself.
    if (/in[- ]progress/i.test(message)) return 'not_due';
    const seen = await prisma.paymentEvent.count({ where: { bookingId, kind: 'charge_failed', detail: { startsWith: 'Cancellation hold' } } });
    if (!seen) await recordPaymentEvent({ bookingId, kind: 'charge_failed', amountCents, actor: 'cron', detail: `Cancellation hold: ${message}` }).catch(() => {});
    return 'declined';
  }

  // LEDGER-1: the hold moved money the moment Stripe took it, whatever the booking did meanwhile.
  await recordMove({ courseId: booking.courseId, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: pi.amount, stripeId: pi.id, bookingId, actor: 'cron', ...(net ? { note: holdNetNote(net.stripeId) } : {}) });

  // EV-1: the money has moved, so this is ONE plain conditional update (no
  // transaction that could time out after the charge); the event is best-effort.
  const recorded = await prisma.booking.updateMany({
    // AUDIT-1: …and no round charge claimed the booking while the hold was charged (it's refunded below).
    where: { id: bookingId, status: 'confirmed', paymentStatus: 'card_on_file', ...notBeingCharged(now.getTime()) },
    // HOLD-AFTER-NOSHOW: a hold charged as the difference keeps that amount as this booking's hold (keptHoldCents).
    data: { paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: pi.id, cancellationFeeChargedAt: new Date(), ...(net ? { cancellationFeeTotal: amountCents } : {}) },
  });
  if (!recorded.count) {
    const after = await prisma.booking.findUnique({ where: { id: bookingId }, select: { cancellationFeeChargeId: true, status: true, paymentStatus: true } });
    if (after?.cancellationFeeChargeId === pi.id) return 'recorded_elsewhere';
    try {
      const refund = await refundOnConnectedAccount({ paymentIntentId: pi.id, connectedAccountId: account, idempotencyKey: `hold-race-${bookingId}-${pi.id}` });
      await recordMove({ courseId: booking.courseId, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: refund.amount, platformFeeCents: refund.platformFeeBackCents, stripeId: refund.id, bookingId, actor: 'cron', note: 'the booking changed while the hold was charged' });
      // The webhook may have recorded this refund id first — one row per refund. A failed lookup is not a failed refund.
      if (!(await prisma.paymentEvent.findFirst({ where: { stripeId: refund.id }, select: { id: true } }).catch(() => null))) await recordPaymentEvent({ bookingId, kind: 'hold_refunded', amountCents: refund.amount, stripeId: refund.id, actor: 'cron', detail: `Cutoff hold refunded — the booking changed while it was being charged (now ${after?.status ?? 'missing'} / ${after?.paymentStatus ?? '-'})` }).catch(() => {});
      console.log(JSON.stringify({ ev: 'cron.cancelfee.refunded_race', bookingId, paymentIntentId: pi.id }));
      return 'refunded';
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await recordPaymentEvent({ bookingId, kind: 'refund_failed', amountCents, stripeId: pi.id, actor: 'cron', detail: `Cutoff hold charged on a booking that changed meanwhile — refund it in Stripe: ${msg}` }).catch(() => {});
      console.error(JSON.stringify({ ev: 'cron.cancelfee.refund_race_fail', bookingId, paymentIntentId: pi.id, error: msg }));
      return 'refund_failed';
    }
  }
  console.log(JSON.stringify({ ev: 'cron.cancelfee.ok', bookingId, paymentIntentId: pi.id, amountCents }));
  // HOLD-AFTER-NOSHOW: the no-show charge may have been taken while this hold was at Stripe, without counting it.
  // Recorded first, read second (chargeNoShow does the same the other way), so one of the two always sees both.
  let keptCents = amountCents;
  if (agreedToDayEndNoShow(booking.termsVersion) && (await trimHoldAfterNoShow(bookingId, 'cron')) !== 'none') {
    const now2 = await prisma.booking.findUnique({ where: { id: bookingId }, select: { paymentStatus: true, cancellationFeeChargeId: true, cancellationFeeTotal: true } });
    keptCents = now2 ? keptHoldCents(now2) : 0;
  }
  await recordBookingEventSafe({
    bookingId, courseId: booking.courseId, type: 'fee_charged', actor: { type: 'cron' },
    amountCents, playerCount: booking.players, teeTimeAt: new Date(teeMs), stripeId: pi.id, metadata: { reason: 'cutoff_hold', ...(net ? { netOfNoShow: net.stripeId } : {}) },
  });
  if (keptCents > 0) await sendCancellationFeeChargedEmail({
    golferName: booking.golferName,
    golferEmail: booking.golferEmail,
    courseName: booking.course.name,
    date: booking.teeTime.date,
    time: booking.teeTime.time,
    feeAmount: keptCents,
    bookingId: booking.id,
    checkInToken: booking.checkInToken,
  }).catch(console.error);
  return 'charged';
}
