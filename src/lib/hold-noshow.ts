// HOLD-AFTER-NOSHOW (Cam 2026-12-08, "Charge only the difference"). Under the Dec 1 terms a no-show is
// charged the course's no-show fee LESS a cutoff hold already kept (noShowCourseCents) — never the hold
// and the full fee. That subtraction is worked out once, when the no-show charge runs. A hold that lands
// AFTER it (a hold that failed until midnight and then went through, or the 09:00 daily cron's hold
// landing while the hourly run's no-show charge was at Stripe) would otherwise be charged in full on top.
// So a hold that lands after the course's no-show charge keeps only what is still missing:
// max(0, hold − that no-show charge). The golfer never pays more than the larger of the two fees, and
// the course never gets less.
//   - chargeCutoffHold (lib/cutoff-hold) charges only that difference when the no-show charge is already
//     live, and calls trimHoldAfterNoShow after recording the hold;
//   - chargeNoShow (lib/no-show-fee) calls trimHoldAfterNoShow after recording its charge.
// Each side writes first and then reads the other, so at least one of them sees both charges; the trim
// itself is claimed on the booking row, so only one of them gives the excess back.
// Older terms (hold plus the full no-show fee, as they said) are never touched.
import { prisma } from './prisma';
import { refundOnConnectedAccount } from './stripe';
import { recordMove } from './money-ledger';
import { recordPaymentEvent } from './refund-booking';
import { keptHoldCents } from './cancel-policy';
import { agreedToDayEndNoShow } from './terms';
import { liveNoShowCharge } from './no-show-fee';

/** The ledger note naming the no-show charge a hold was already netted against (the marker trimHoldAfterNoShow reads). */
export const holdNetNote = (noShowStripeId: string) => `net of no-show charge ${noShowStripeId}`;

/** The hold still owed once a no-show charge of `noShowCents` was taken without counting it. */
export const holdLeftAfterNoShow = (holdCents: number, noShowCents: number) => Math.max(0, Math.round(holdCents) - Math.max(0, Math.round(noShowCents)));

export type TrimResult = 'none' | 'trimmed' | 'refund_failed';

/**
 * A cutoff hold kept on a booking whose live no-show charge was taken WITHOUT counting it (the charge is the full
 * no-show fee) gives back the part the no-show charge already covered. Idempotent: a hold already netted against
 * that no-show charge (the ledger note) is left alone, the trim is claimed on the booking row (one winner), and the
 * refund carries a key per hold and no-show charge. Never throws.
 */
export async function trimHoldAfterNoShow(bookingId: string, actor: 'cron' | 'system' = 'cron'): Promise<TrimResult> {
  try {
    const b = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true, courseId: true, termsVersion: true, noShowFeeTotal: true,
        paymentStatus: true, cancellationFeeChargeId: true, cancellationFeeTotal: true,
        course: { select: { stripeAccountId: true } },
      },
    });
    if (!b || !agreedToDayEndNoShow(b.termsVersion)) return 'none';
    const held = keptHoldCents(b);
    if (held <= 0) return 'none';
    const live = await liveNoShowCharge(bookingId);
    if (!live || live.amountCents <= 0) return 'none';
    // A no-show charge that counted the hold is the no-show fee LESS it — only the full fee ignored it.
    if (live.amountCents !== Math.max(0, Math.round(b.noShowFeeTotal))) return 'none';
    // Already netted against this no-show charge: the hold was charged as the difference, or trimmed before.
    const netted = await prisma.moneyMove.findFirst({ where: { bookingId, what: 'hold', note: { contains: live.stripeId } }, select: { id: true } });
    if (netted) return 'none';
    const keep = holdLeftAfterNoShow(held, live.amountCents);
    const excess = held - keep;
    if (excess <= 0 || !b.course.stripeAccountId) return 'none';
    const holdId = b.cancellationFeeChargeId;
    // The claim: one caller trims, and only the hold this read saw.
    const claimed = await prisma.booking.updateMany({
      where: { id: bookingId, paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: holdId, cancellationFeeTotal: b.cancellationFeeTotal },
      // Nothing of the hold left: the booking is back to a card on file with no hold, as if it had never landed (its
      // cancellationFeeTotal stays, and chargeCutoffHold finds the no-show charge covers it). Otherwise it keeps the rest.
      data: keep > 0 ? { cancellationFeeTotal: keep } : { paymentStatus: 'card_on_file', cancellationFeeChargeId: '', cancellationFeeChargedAt: null },
    });
    if (!claimed.count) return 'none';
    try {
      const refund = await refundOnConnectedAccount({
        paymentIntentId: holdId, connectedAccountId: b.course.stripeAccountId, amountCents: excess,
        metadata: { bookingId, kind: 'hold_net_of_no_show' },
        idempotencyKey: `hold-net-${bookingId}-${holdId}-${live.stripeId}`,
      });
      await recordMove({ courseId: b.courseId, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: refund.amount, platformFeeCents: refund.platformFeeBackCents, stripeId: refund.id, bookingId, actor, note: holdNetNote(live.stripeId) });
      if (!(await prisma.paymentEvent.findFirst({ where: { stripeId: refund.id }, select: { id: true } }).catch(() => null))) {
        await recordPaymentEvent({ bookingId, kind: 'hold_refunded', amountCents: refund.amount, stripeId: refund.id, actor, detail: `Cutoff hold refunded in part — the no-show charge already covered ${money(excess)} of it` }).catch(() => {});
      }
      console.log(JSON.stringify({ ev: 'hold.net_of_no_show.trimmed', bookingId, holdId, noShowId: live.stripeId, excess, keep }));
      return 'trimmed';
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // The booking already says what the course should keep; the money is put right by hand. No stripeId on
      // the row: the hold-back retry (lib/hold-back) reads refund_failed rows by charge id and would give back all of it.
      await recordPaymentEvent({ bookingId, kind: 'refund_failed', amountCents: excess, actor, detail: `Cutoff hold landed after the no-show charge — refund ${money(excess)} of it in Stripe: ${msg}` }).catch(() => {});
      console.error(JSON.stringify({ ev: 'hold.net_of_no_show.refund_fail', bookingId, holdId, excess, error: msg }));
      return 'refund_failed';
    }
  } catch (err) {
    console.error(JSON.stringify({ ev: 'hold.net_of_no_show.fail', bookingId, error: err instanceof Error ? err.message : String(err) }));
    return 'none';
  }
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
