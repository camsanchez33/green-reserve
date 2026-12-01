// NS-CHARGED-EMAIL (Cam 2026-12-01: "make it simple and direct and make it so they can see the cancellation policy
// and just have it show the total amount that was charged unless legally you have to break it down"): after the
// midnight no-show charge (NS-MIDNIGHT, hourly cron step 3c) the golfer gets one short email from the course —
// which course and tee time, that it was marked a no-show, the total the card was charged in that run as ONE
// figure (no parts named), the cancellation policy THE BOOKING WAS MADE UNDER in describePolicy()'s words, and who
// to contact.
//
// When: only when chargeNoShow() actually took money in that run, and right before sending: the booking still
// passes chargeNoShow's own test (stillNoShowNow: confirmed, flagged, not checked in, not paid in any way, no
// payment in flight) and every charge from the run is still live on the ledger (not refunded). A run that charged
// nothing (declined, skipped, nothing due) sends nothing. If one part was declined and the other went through, the
// total is what went through: the email only ever states what the card was charged.
// Once per charge: claimed under the Stripe ids this run took (RateLimit key `noshow-charged:<booking>:<ids>`,
// inserted with skipDuplicates, never upserted), so a retry of the same charge sends nothing, and a later run that
// takes a new charge (e.g. the course part, once the course's Stripe account is back) gets its own email for its
// own amount.
// Policy: rebuilt from the booking's snapshot (bookingPolicySnapshot), never the course's current settings. When
// the snapshot can't say it faithfully, the policy section is left out. termsOnly drops the closing card line.
// Never throws: a failed email never undoes or blocks the charge; it is logged (SentMessage, by getResend) and its
// claim given back.
// Test courses: sent like every other golfer email (none of them skip test courses; placeholder addresses are
// skipped by getResend).
import { prisma } from './prisma';
import { describePolicy, isLateFeeTiming, type CancelPolicy } from './cancel-policy';
import { isPlaceholderEmail, sendNoShowChargedEmail } from './email';
import { liveNoShowCharge, stillNoShowNow, NO_SHOW_LIVE_SELECT, type NoShowResult } from './no-show-fee';
import { liveSeparateFee } from './access-fee';
import { agreedToDayEndNoShow } from './terms';

/** What chargeNoShow() took from the card in this run, in cents: the course's charge and GreenReserve's, as one figure. */
export function noShowChargedCents(r: NoShowResult): number {
  const course = r.courseFee.charged ? r.courseFee.amountCents : 0;
  const ours = r.fee.ok && r.fee.charged ? r.fee.amountCents : 0;
  return Math.max(0, Math.round(course + ours));
}

/** The Stripe ids of the charges this run took, sorted. */
export function noShowChargeIds(r: NoShowResult): string[] {
  const ids: string[] = [];
  if (r.courseFee.charged) ids.push(r.courseFee.stripeId);
  if (r.fee.ok && r.fee.charged) ids.push(r.fee.paymentIntentId);
  return ids.sort();
}

export const noShowChargedClaimKey = (bookingId: string, ids: string[]) => `noshow-charged:${bookingId}:${ids.join('+')}`;

type Snapshot = {
  noShowFeeTotal: number; cancellationFeeTotal: number; cancellationHoursAtBooking: number | null;
  lateFeeTimingAtBooking: string | null; autoNoShowMinutesAtBooking: number | null; termsVersion: string | null;
};
/**
 * The policy this booking was made under, from what the booking stored at booking (group totals, so every fee reads
 * as the group's amount), or null when the snapshot can't express it faithfully: no window or timing stored (older
 * rows), or terms before the end-of-day rule (their policy said something else). Under "cancel late or don't show" a
 * no-show total equal to the late fee is that fee (noShowTotalCents' fallback), not a second one.
 */
export function bookingPolicySnapshot(b: Snapshot): CancelPolicy | null {
  if (b.cancellationHoursAtBooking == null || !isLateFeeTiming(b.lateFeeTimingAtBooking) || !agreedToDayEndNoShow(b.termsVersion)) return null;
  const late = Math.max(0, Math.round(b.cancellationFeeTotal));
  const noShow = Math.max(0, Math.round(b.noShowFeeTotal));
  const timing = b.lateFeeTimingAtBooking;
  return {
    cancellationHours: b.cancellationHoursAtBooking,
    lateCancellationFeeCents: late,
    lateFeeBasis: 'booking',
    lateFeeTiming: timing,
    noShowFeeCents: timing === 'late_cancel_or_no_show' && noShow === late ? 0 : noShow,
    noShowFeeBasis: 'booking',
    autoNoShowMinutes: b.autoNoShowMinutesAtBooking && b.autoNoShowMinutesAtBooking > 0 ? b.autoNoShowMinutesAtBooking : null,
    checkInWindowHours: 0, // not shown: termsOnly leaves out the line that uses it
  };
}

/** The policy lines for the email: describePolicy() of the booking's snapshot, terms only; [] when there is none. */
export function bookingPolicyLines(b: Snapshot & { feePaidCents: number }): string[] {
  const p = bookingPolicySnapshot(b);
  return p ? describePolicy(p, b.feePaidCents > 0, { termsOnly: true }).lines : [];
}

export type NoShowEmailOutcome = 'sent' | 'nothing_charged' | 'not_a_no_show' | 'charge_not_live' | 'no_address' | 'already_sent' | 'failed';

/** Email the golfer the no-show charge chargeNoShow() just made. Call it right after chargeNoShow(), awaited. Never throws. */
export async function emailNoShowCharge(bookingId: string, result: NoShowResult): Promise<NoShowEmailOutcome> {
  const totalCents = noShowChargedCents(result);
  const ids = noShowChargeIds(result);
  if (totalCents <= 0 || !ids.length) return 'nothing_charged';
  let key: string | null = null;
  try {
    const b = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        ...NO_SHOW_LIVE_SELECT, golferEmail: true, feePaidCents: true,
        noShowFeeTotal: true, cancellationFeeTotal: true, cancellationHoursAtBooking: true, lateFeeTimingAtBooking: true, autoNoShowMinutesAtBooking: true, termsVersion: true,
        teeTime: { select: { date: true, time: true } },
        course: { select: { name: true } },
      },
    });
    // The same test chargeNoShow applies after charging: a check-in or payment since means this is no longer a no-show.
    if (!b || !stillNoShowNow(b)) return 'not_a_no_show';
    // Every charge this run took is still live on the ledger (none refunded since).
    if (result.courseFee.charged && (await liveNoShowCharge(bookingId))?.stripeId !== result.courseFee.stripeId) return 'charge_not_live';
    if (result.fee.ok && result.fee.charged && (await liveSeparateFee(bookingId))?.paymentIntentId !== result.fee.paymentIntentId) return 'charge_not_live';
    const to = (b.golferEmail ?? '').trim();
    if (!to || isPlaceholderEmail(to)) return 'no_address';
    const claim = noShowChargedClaimKey(bookingId, ids);
    // Insert-or-nothing: a key that already exists inserts 0 rows, so only one caller ever gets the claim.
    if ((await prisma.rateLimit.createMany({ data: [{ key: claim }], skipDuplicates: true })).count !== 1) return 'already_sent';
    key = claim;
    await sendNoShowChargedEmail({
      golferEmail: to, courseName: b.course.name, date: b.teeTime.date, time: b.teeTime.time, totalCents,
      policyLines: bookingPolicyLines(b), bookingId,
    });
    console.log(JSON.stringify({ ev: 'noshow.charged_email.sent', bookingId, totalCents }));
    return 'sent';
  } catch (err) {
    console.error(JSON.stringify({ ev: 'noshow.charged_email.fail', bookingId, error: err instanceof Error ? err.message : String(err) }));
    if (key) await prisma.rateLimit.deleteMany({ where: { key } }).catch(() => {});
    return 'failed';
  }
}
