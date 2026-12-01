// NS-CHARGED-EMAIL (Cam 2026-12-01: "make it simple and direct and make it so they can see the cancellation policy
// and just have it show the total amount that was charged unless legally you have to break it down"): after the
// midnight no-show charge (NS-MIDNIGHT, hourly cron step 3c) the golfer gets one short email from the course —
// which course and tee time, that it was marked a no-show, the total the card was charged in that run as ONE
// figure (no parts named), the course's cancellation policy in describePolicy()'s words, and who to contact.
//
// When: only when chargeNoShow() actually took money in that run and the booking is still a no-show afterwards
// (a check-in or payment that raced the charge makes chargeNoShow refund it, and then nothing is sent). A run that
// charged nothing (failed, skipped, nothing due) sends nothing. If one part failed and the other went through, the
// total is what went through: the email only ever states what the card was charged.
// Once: claimed per booking per mark (RateLimit key `noshow-charged:<booking>:<noShowAt>`, inserted with
// skipDuplicates, never upserted, so a second claim inserts nothing and sends nothing). A mark is charged once
// (dueNoShowCharges), so this is once per charge; a re-mark after "Undo no-show" is a new mark, a new charge and a
// new email.
// Never throws: a failed email never undoes or blocks the charge; it is logged (SentMessage, by getResend) and
// its claim given back.
// Test courses: sent like every other golfer email (none of them skip test courses; placeholder addresses are
// skipped by getResend).
import { prisma } from './prisma';
import { describePolicy, policyFrom } from './cancel-policy';
import { isPlaceholderEmail, sendNoShowChargedEmail } from './email';
import type { NoShowResult } from './no-show-fee';

/** What chargeNoShow() took from the card in this run, in cents: the course's charge and GreenReserve's, as one figure. */
export function noShowChargedCents(r: NoShowResult): number {
  const course = r.courseFee.charged ? r.courseFee.amountCents : 0;
  const ours = r.fee.ok && r.fee.charged ? r.fee.amountCents : 0;
  return Math.max(0, Math.round(course + ours));
}

export const noShowChargedClaimKey = (bookingId: string, noShowAt: Date) => `noshow-charged:${bookingId}:${noShowAt.toISOString()}`;

export type NoShowEmailOutcome = 'sent' | 'nothing_charged' | 'not_a_no_show' | 'no_address' | 'already_sent' | 'failed';

/** Email the golfer the no-show charge chargeNoShow() just made. Call it right after chargeNoShow(), awaited. Never throws. */
export async function emailNoShowCharge(bookingId: string, result: NoShowResult): Promise<NoShowEmailOutcome> {
  const totalCents = noShowChargedCents(result);
  if (totalCents <= 0) return 'nothing_charged';
  let key: string | null = null;
  try {
    const b = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        golferEmail: true, status: true, noShowAt: true, checkedInAt: true,
        teeTime: { select: { date: true, time: true } },
        course: { select: { name: true, cancellationHours: true, lateCancellationFeeCents: true, lateFeeBasis: true, lateFeeTiming: true, noShowFeeCents: true, noShowFeeBasis: true, autoNoShowMinutes: true, checkInWindowHours: true } },
      },
    });
    if (!b || b.status !== 'confirmed' || !b.noShowAt || b.checkedInAt) return 'not_a_no_show';
    const to = (b.golferEmail ?? '').trim();
    if (!to || isPlaceholderEmail(to)) return 'no_address';
    const claim = noShowChargedClaimKey(bookingId, b.noShowAt);
    // Insert-or-nothing: a key that already exists inserts 0 rows, so only one caller ever gets the claim.
    if ((await prisma.rateLimit.createMany({ data: [{ key: claim }], skipDuplicates: true })).count !== 1) return 'already_sent';
    key = claim;
    await sendNoShowChargedEmail({
      golferEmail: to, courseName: b.course.name, date: b.teeTime.date, time: b.teeTime.time, totalCents,
      policyLines: describePolicy(policyFrom(b.course)).lines, bookingId,
    });
    console.log(JSON.stringify({ ev: 'noshow.charged_email.sent', bookingId, totalCents }));
    return 'sent';
  } catch (err) {
    console.error(JSON.stringify({ ev: 'noshow.charged_email.fail', bookingId, error: err instanceof Error ? err.message : String(err) }));
    if (key) await prisma.rateLimit.deleteMany({ where: { key } }).catch(() => {});
    return 'failed';
  }
}
