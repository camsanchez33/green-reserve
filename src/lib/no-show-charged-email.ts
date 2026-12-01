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
// Once per charge: each Stripe charge is claimed on its own (RateLimit key `noshow-charged:<booking>:<pi>`, all in
// one INSERT … ON CONFLICT DO NOTHING RETURNING, never upserted). The email covers only the charges THIS call
// claimed and states their sum, so a retry sends nothing, two overlapping runs that both report a charge (a
// replayed idempotency key) never state it twice, and a later run's new charge (e.g. the course part, once the
// course's Stripe account is back) gets its own email for its own amount. A failed send gives back only its claims.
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

/** Each charge the run's result reports: its Stripe id and amount. */
export function noShowCharges(r: NoShowResult): { id: string; cents: number }[] {
  const out: { id: string; cents: number }[] = [];
  if (r.courseFee.charged) out.push({ id: r.courseFee.stripeId, cents: Math.round(r.courseFee.amountCents) });
  if (r.fee.ok && r.fee.charged) out.push({ id: r.fee.paymentIntentId, cents: Math.round(r.fee.amountCents) });
  return out;
}
/** The Stripe ids of the charges this run took, sorted. */
export const noShowChargeIds = (r: NoShowResult): string[] => noShowCharges(r).map(c => c.id).sort();

/** One claim per charge (final re-review): a charge is emailed once, whichever run or instance reports it. */
export const noShowChargedClaimKey = (bookingId: string, stripeId: string) => `noshow-charged:${bookingId}:${stripeId}`;

/** Claims every key in one statement and returns the ones THIS call inserted (a key already there is not returned). */
async function claimCharges(keys: string[]): Promise<Set<string>> {
  const rows = await prisma.$queryRaw<{ key: string }[]>`
    INSERT INTO "RateLimit" ("key", "count", "windowStart")
    SELECT k, 1, now() FROM unnest(${keys}::text[]) AS k
    ON CONFLICT ("key") DO NOTHING
    RETURNING "key"
  `;
  return new Set(rows.map(r => r.key));
}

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
  const charged = noShowCharges(result).filter(c => c.cents > 0);
  if (!charged.length) return 'nothing_charged';
  let won: string[] = [];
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
    // Insert-or-nothing per charge: only the charges this call claims are emailed, and the figure is their sum, so two
    // overlapping runs that both report a charge (Stripe replays a finished idempotency key) never state it twice.
    const mine = await claimCharges(charged.map(c => noShowChargedClaimKey(bookingId, c.id)));
    const ours = charged.filter(c => mine.has(noShowChargedClaimKey(bookingId, c.id)));
    won = ours.map(c => noShowChargedClaimKey(bookingId, c.id));
    if (!ours.length) return 'already_sent';
    const totalCents = ours.reduce((s, c) => s + c.cents, 0);
    await sendNoShowChargedEmail({
      golferEmail: to, courseName: b.course.name, date: b.teeTime.date, time: b.teeTime.time, totalCents,
      policyLines: bookingPolicyLines(b), bookingId,
    });
    console.log(JSON.stringify({ ev: 'noshow.charged_email.sent', bookingId, totalCents }));
    return 'sent';
  } catch (err) {
    console.error(JSON.stringify({ ev: 'noshow.charged_email.fail', bookingId, error: err instanceof Error ? err.message : String(err) }));
    // Only this call's own claims go back; a claim another run holds is never touched.
    if (won.length) await prisma.rateLimit.deleteMany({ where: { key: { in: won } } }).catch(() => {});
    return 'failed';
  }
}
