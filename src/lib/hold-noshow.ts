// HOLD-AFTER-NOSHOW (Cam 2026-12-08, "Charge only the difference"). Under the Dec 1 terms a no-show is charged the
// course's no-show fee LESS a cutoff hold already kept — never the hold and the full fee. That subtraction is worked
// out once, when the no-show charge runs. A hold that lands AFTER it (a hold that failed until midnight and then went
// through, or the 09:00 daily cron's hold landing while the hourly run's no-show charge was at Stripe) keeps only what
// is still missing, so the course takes the larger of the no-show fee and the hold agreed, never both:
//   - chargeCutoffHold (lib/cutoff-hold) charges only the difference when the no-show charge is already live
//     (holdDueAfterNoShow), and calls trimHoldAfterNoShow after recording the hold;
//   - chargeNoShow (lib/no-show-fee) calls trimHoldAfterNoShow after recording its charge.
// Each side writes first and then reads the other, so at least one of them sees both charges.
// The excess is worked out from the fees agreed at booking (cancellationFeeTotal, noShowFeeTotal — never changed here)
// and what is kept (keptHoldCents), so a trim done once leaves nothing to trim; the refund itself is claimed once per
// hold and no-show charge (RateLimit `hold-net:<booking>:<hold>:<no-show>`, INSERT … ON CONFLICT DO NOTHING RETURNING)
// before Stripe is called. The booking keeps its hold charge id; holdKeptCents says what of it is kept.
// Older terms (hold plus the full no-show fee, as they said) are never touched.
import { prisma } from './prisma';
import { refundOnConnectedAccount } from './stripe';
import { recordMove } from './money-ledger';
import { recordPaymentEvent } from './refund-booking';
import { keptHoldCents, holdExcessCents, holdNetNote } from './cancel-policy';
import { agreedToDayEndNoShow } from './terms';
import { liveNoShowCharge } from './no-show-fee';
import { sendCancellationFeeChargedEmail, sendRefundEmail } from './email';

export const holdNetKey = (bookingId: string, holdId: string, noShowId: string) => `hold-net:${bookingId}:${holdId}:${noShowId}`;
const holdEmailKey = (bookingId: string, holdId: string) => `hold-email:${bookingId}:${holdId}`;
const holdFixKey = (bookingId: string, holdId: string) => `hold-email-fix:${bookingId}:${holdId}`;

/** One INSERT … ON CONFLICT DO NOTHING RETURNING: true only for the caller that inserted the key. */
async function claim(key: string, count = 1): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ key: string }[]>`
    INSERT INTO "RateLimit" ("key", "count", "windowStart") VALUES (${key}, ${count}, now())
    ON CONFLICT ("key") DO NOTHING
    RETURNING "key"
  `;
  return rows.length > 0;
}

const HOLD_SELECT = {
  id: true, courseId: true, termsVersion: true, noShowFeeTotal: true, golferName: true, golferEmail: true, checkInToken: true,
  paymentStatus: true, cancellationFeeChargeId: true, cancellationFeeTotal: true, holdKeptCents: true,
  teeTime: { select: { date: true, time: true } },
  course: { select: { name: true, stripeAccountId: true } },
} as const;

export type TrimResult = 'none' | 'trimmed' | 'refund_failed';

/**
 * A cutoff hold kept on a booking whose live no-show charge didn't count it gives back the part that takes the course
 * past the larger of the two fees agreed (holdExcessCents). Never throws.
 */
export async function trimHoldAfterNoShow(bookingId: string, actor: 'cron' | 'system' = 'cron'): Promise<TrimResult> {
  try {
    const b = await prisma.booking.findUnique({ where: { id: bookingId }, select: HOLD_SELECT });
    if (!b || !agreedToDayEndNoShow(b.termsVersion) || !b.course.stripeAccountId) return 'none';
    const kept = keptHoldCents(b);
    if (kept <= 0) return 'none';
    const live = await liveNoShowCharge(bookingId);
    if (!live || live.amountCents <= 0) return 'none';
    const excess = holdExcessCents(b, kept, live.amountCents);
    if (excess <= 0) return 'none';
    const holdId = b.cancellationFeeChargeId;
    const keep = kept - excess;
    // Exclusive, before Stripe: one refund per hold and no-show charge, whoever else reads the same figures.
    const key = holdNetKey(bookingId, holdId, live.stripeId);
    if (!(await claim(key))) return 'none';
    let refund: Awaited<ReturnType<typeof refundOnConnectedAccount>>;
    try {
      refund = await refundOnConnectedAccount({
        paymentIntentId: holdId, connectedAccountId: b.course.stripeAccountId, amountCents: excess,
        metadata: { bookingId, kind: 'hold_net_of_no_show' },
        idempotencyKey: `hold-net-${bookingId}-${holdId}-${live.stripeId}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Nothing moved: the booking keeps its hold as it was. No stripeId on the row: the hold-back retry (lib/hold-back)
      // reads refund_failed rows by charge id and would give back all of it.
      await recordPaymentEvent({ bookingId, kind: 'refund_failed', amountCents: excess, actor, detail: `Cutoff hold landed after the no-show charge — refund ${money(excess)} of it in Stripe: ${msg}` }).catch(() => {});
      console.error(JSON.stringify({ ev: 'hold.net_of_no_show.refund_fail', bookingId, holdId, excess, error: msg }));
      return 'refund_failed';
    }
    // The money moved: the ledger, then what the booking keeps (its charge id stays — money may remain on it).
    await recordMove({ courseId: b.courseId, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: refund.amount, platformFeeCents: refund.platformFeeBackCents, stripeId: refund.id, bookingId, actor, note: holdNetNote(live.stripeId, holdId) });
    await prisma.booking.updateMany({ where: { id: bookingId, cancellationFeeChargeId: holdId }, data: { holdKeptCents: keep } });
    if (!(await prisma.paymentEvent.findFirst({ where: { stripeId: refund.id }, select: { id: true } }).catch(() => null))) {
      await recordPaymentEvent({ bookingId, kind: 'hold_refunded', amountCents: refund.amount, stripeId: refund.id, actor, detail: `Cutoff hold refunded in part — the no-show charge already covered ${money(excess)} of it` }).catch(() => {});
    }
    console.log(JSON.stringify({ ev: 'hold.net_of_no_show.trimmed', bookingId, holdId, noShowId: live.stripeId, excess, keep }));
    return 'trimmed';
  } catch (err) {
    console.error(JSON.stringify({ ev: 'hold.net_of_no_show.fail', bookingId, error: err instanceof Error ? err.message : String(err) }));
    return 'none';
  }
}

/**
 * The golfer's "hold charged" email, once per hold charge, for what the booking keeps of it when sent (none at $0).
 * The amount stated is stored with the claim, so correctHoldEmail can tell the golfer what came back afterwards.
 */
export async function sendHoldEmail(bookingId: string): Promise<void> {
  const b = await prisma.booking.findUnique({ where: { id: bookingId }, select: HOLD_SELECT });
  if (!b) return;
  const kept = keptHoldCents(b);
  if (kept <= 0) return;
  const key = holdEmailKey(bookingId, b.cancellationFeeChargeId);
  if (!(await claim(key, kept))) return;
  try {
    await sendCancellationFeeChargedEmail({
      golferName: b.golferName, golferEmail: b.golferEmail, courseName: b.course.name,
      date: b.teeTime.date, time: b.teeTime.time, feeAmount: kept, bookingId, checkInToken: b.checkInToken,
    });
  } catch (err) {
    console.error(JSON.stringify({ ev: 'hold.email.fail', bookingId, error: err instanceof Error ? err.message : String(err) }));
    await prisma.rateLimit.deleteMany({ where: { key } }).catch(() => {}); // not sent: nothing to correct later
    return;
  }
  await correctHoldEmail(bookingId);
}

/**
 * HOLD-AFTER-NOSHOW: the hold email stated more than the booking now keeps (a trim landed after it was read) — one
 * refund email for the difference, claimed once per hold. Both the hold side (after sending) and the no-show side
 * (after trimming) call it, each after its own write, so the one that runs second sees both. Never throws.
 */
export async function correctHoldEmail(bookingId: string): Promise<void> {
  try {
    const b = await prisma.booking.findUnique({ where: { id: bookingId }, select: HOLD_SELECT });
    if (!b || !b.cancellationFeeChargeId) return;
    const stated = await prisma.rateLimit.findUnique({ where: { key: holdEmailKey(bookingId, b.cancellationFeeChargeId) }, select: { count: true } });
    if (!stated) return;
    const kept = keptHoldCents(b);
    const back = stated.count - kept;
    if (back <= 0) return;
    if (!(await claim(holdFixKey(bookingId, b.cancellationFeeChargeId), back))) return;
    await sendRefundEmail({
      golferName: b.golferName, golferEmail: b.golferEmail, courseName: b.course.name, date: b.teeTime.date, time: b.teeTime.time,
      amountCents: back, full: kept === 0,
      reason: kept > 0 ? `The hold on your card for this booking is now ${money(kept)}; the rest is refunded.` : 'The hold on your card for this booking is refunded in full.',
      bookingId,
    });
  } catch (err) {
    console.error(JSON.stringify({ ev: 'hold.email_fix.fail', bookingId, error: err instanceof Error ? err.message : String(err) }));
  }
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
