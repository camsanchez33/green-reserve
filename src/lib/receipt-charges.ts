// R-GOLF-010 — what was actually charged to (and refunded from) the golfer's
// card, for the receipt. The receipt used to show only the booking's prices
// and say "Nothing has been charged yet" whatever had happened: after a hold, a
// no-show fee or a late cancel it contradicted the golfer's card statement.
// Read from the same records the money paths write — never recomputed.
import { prisma } from './prisma';
import { liveNoShowCharge } from './no-show-fee';
import { liveSeparateFee } from './access-fee';
import { holdsAtCutoff } from './cancel-policy';
import { roundChargedTotal } from './shop';

export type ReceiptCharge = { label: string; amountCents: number; refunded: boolean };

export async function receiptCharges(bookingId: string): Promise<ReceiptCharge[]> {
  const b = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      totalAmount: true, shopTotalCents: true, shopFeeCents: true, shopTaxCents: true, roundChargedCents: true, paymentStatus: true, roundPaymentIntentId: true, paidOffline: true,
      cancellationFeeTotal: true, cancellationFeeChargeId: true, holdKeptCents: true, lateFeeTimingAtBooking: true,
      status: true, noShowAt: true, accessFeeTotal: true, feePaidCents: true, feePaymentIntentId: true,
    },
  });
  if (!b) return [];
  const refundEvents = await prisma.bookingEvent.findMany({
    where: { bookingId, type: 'fee_refunded' },
    select: { amountCents: true, metadata: true, stripeId: true },
  });
  const refundedFor = (reasons: string[]) => refundEvents.find(e => reasons.includes(String((e.metadata as { reason?: string } | null)?.reason ?? '')));

  const out: ReceiptCharge[] = [];

  // FEE-AT-BOOKING: GreenReserve's fee taken when they booked, and any part given back.
  if (b.feePaymentIntentId) {
    const charged = await prisma.bookingEvent.findFirst({ where: { bookingId, type: 'fee_charged', stripeId: b.feePaymentIntentId }, select: { amountCents: true } });
    if (charged?.amountCents) out.push({ label: 'Booking fee, paid when you booked', amountCents: charged.amountCents, refunded: false });
    for (const e of refundEvents.filter(e => String((e.metadata as { reason?: string } | null)?.reason ?? '').startsWith('booking_fee_refunded:'))) {
      if (e.amountCents) out.push({ label: 'Booking fee', amountCents: e.amountCents, refunded: true });
    }
  }

  // The round itself (green fees, cart, range balls and the booking fee in one charge).
  // A round refunded by an admin or from the Stripe dashboard keeps its PI and
  // shows as charged here; the refund is its own row below.
  if ((b.paymentStatus === 'paid' || b.paymentStatus === 'refunded') && b.roundPaymentIntentId && !b.paidOffline) {
    out.push({ label: b.shopTotalCents > 0 ? 'Your round and shop items' : 'Your round', amountCents: roundChargedTotal(b), refunded: false });
  } else {
    const roundRefund = refundedFor(['round_refunded_on_cancel']);
    if (roundRefund) out.push({ label: b.shopTotalCents > 0 ? 'Your round and shop items' : 'Your round', amountCents: roundRefund.amountCents ?? roundChargedTotal(b), refunded: true });
  }

  // The late-cancellation hold or fee.
  // HOLD-AFTER-NOSHOW: a part of the hold given back because a no-show charge covered it (lib/hold-noshow).
  const trimRefunds = await prisma.paymentEvent.findMany({ where: { bookingId, kind: 'hold_refunded', detail: { startsWith: 'Cutoff hold refunded in part' } }, select: { stripeId: true, amountCents: true } });
  let holdRefunded = false;
  if (b.cancellationFeeChargeId && b.cancellationFeeTotal > 0) {
    // "Hold" only while it can still come back; once the booking is cancelled or
    // a no-show it is the fee kept.
    const hold = holdsAtCutoff(b) && b.status !== 'cancelled' && !b.noShowAt;
    // HOLD-AFTER-NOSHOW: what the hold charge really took (its ledger row) — a hold charged as the difference after a
    // no-show charge is less than the fee agreed. Without the row: what the booking keeps, else the fee agreed.
    // PARTIAL-1: a hold shared with a part split off the group is this booking's share, never the whole charge.
    const shared = await prisma.booking.count({ where: { cancellationFeeChargeId: b.cancellationFeeChargeId, id: { not: bookingId } } });
    const row = shared ? null : await prisma.moneyMove.findUnique({ where: { stripeId: b.cancellationFeeChargeId }, select: { amountCents: true, direction: true, what: true } });
    const charged = row && row.direction === 'in' && row.what === 'hold' ? row.amountCents : (b.holdKeptCents ?? b.cancellationFeeTotal);
    holdRefunded = !!refundedFor(['hold_refunded_at_checkin', 'late_fee_waived']);
    // A hold given back whole is shown at what came back (the charge less any part a no-show charge already returned).
    const trimmed = trimRefunds.reduce((t, r) => t + r.amountCents, 0);
    out.push({
      label: hold ? 'Late-cancellation hold' : 'Late-cancellation fee',
      amountCents: holdRefunded ? Math.max(0, charged - trimmed) : charged,
      refunded: holdRefunded,
    });
  }

  // The no-show fee: the last no-show charge, refunded if "still coming" or a waiver gave it back.
  const noShowEvents = await prisma.paymentEvent.findMany({
    where: { bookingId, kind: { in: ['no_show_fee', 'no_show_fee_refunded'] } },
    orderBy: { createdAt: 'desc' }, select: { kind: true, amountCents: true },
  });
  if (noShowEvents.length) {
    const live = await liveNoShowCharge(bookingId);
    const lastCharge = noShowEvents.find(e => e.kind === 'no_show_fee');
    if (lastCharge) out.push({ label: 'No-show fee', amountCents: live?.amountCents ?? lastCharge.amountCents, refunded: !live });
  }

  // GreenReserve's booking fee when it was charged on its own (with a kept late
  // fee or no-show, or a counter-paid round) rather than inside the round charge.
  // The fee taken at booking is its own row above (FEE-AT-BOOKING) — never counted here.
  const feeCharges = await prisma.paymentEvent.findMany({
    where: { bookingId, kind: 'fee_charged', ...(b.feePaymentIntentId ? { stripeId: { not: b.feePaymentIntentId } } : {}) }, orderBy: { createdAt: 'desc' }, select: { amountCents: true },
  });
  if (feeCharges.length) {
    const live = await liveSeparateFee(bookingId);
    // A refund from the Stripe dashboard writes fee_refunded without clearing the booking's PI.
    const feeRefunds = await prisma.paymentEvent.count({ where: { bookingId, kind: 'fee_refunded', NOT: { detail: { startsWith: 'GreenReserve booking fee refunded' } } } });
    out.push({ label: 'Booking fee', amountCents: live?.amountCents ?? feeCharges[0].amountCents, refunded: !live || feeRefunds >= feeCharges.length });
  }

  // Refunds recorded against the round or the hold (admin refunds, the Stripe
  // dashboard via the webhook). They don't say which charge they belong to, so
  // they are one row the card total nets out.
  // The webhook also ledgers refunds the product issued itself (hold at check-in,
  // waived fee, round refunded on cancel) — those are already shown as refunded
  // rows above, so a 'refund' / 'hold_refunded' with the same Stripe refund id is skipped.
  const shown = new Set(refundEvents.map(e => e.stripeId).filter(Boolean));
  // A hold shown as given back already nets its trimmed part out (above).
  if (holdRefunded) for (const r of trimRefunds) if (r.stripeId) shown.add(r.stripeId);
  const refunds = await prisma.paymentEvent.findMany({ where: { bookingId, kind: { in: ['refund', 'hold_refunded'] } }, select: { amountCents: true, stripeId: true } });
  const refundedCents = refunds.filter(r => !shown.has(r.stripeId)).reduce((t, r) => t + r.amountCents, 0);
  if (refundedCents > 0) out.push({ label: 'Refunded to your card', amountCents: -refundedCents, refunded: false });

  return out;
}

/** What is on the card now: every charge not refunded, less refunds (never below 0). */
export const chargedNowCents = (charges: ReceiptCharge[]) =>
  Math.max(0, charges.filter(c => !c.refunded).reduce((s, c) => s + c.amountCents, 0));
