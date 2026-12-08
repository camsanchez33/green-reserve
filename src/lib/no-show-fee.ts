// SP-B (STAFF_POLICY_SPEC Part B4). One way to mark a no-show, used by the
// counter ("Mark no-show") and by the hourly cron's automatic no-show.
//
// NS-EOD (Cam 2026-10-06: "if the course charges no shows they all get charged
// at 12 midnight eod"): marking only FLAGS the booking (noShowAt + a
// no_show_marked event). The charges wait until the course's local midnight:
// the hourly cron runs chargeNoShow() for every booking dueNoShowCharges()
// returns — still flagged, still confirmed, never checked in, its tee date now
// past on the course's clock. A late group checked in before then (or cleared
// with "still coming") is never charged, so there is nothing to refund.
//
// At midnight chargeNoShow() takes, on the course's connected account:
//   - GreenReserve's booking fee, charged on its own (FB-3);
//   - the COURSE's no-show charge — Booking.noShowFeeTotal, copied from the
//     policy at booking (a separate no-show fee, or the late fee under "cancel
//     late or don't show").
// Charges are best effort and never undo the mark; failures are recorded on
// the PaymentEvent ledger. refundNoShowFee() still returns a charge taken in
// error after midnight.
//
// NS-MIDNIGHT (Cam 2026-11-30: "at midnight at the end of the day anyone who has
// not checked in or paid for that day is marked a no show and is charged that
// fee"): at the course's midnight the hourly cron also MARKS every booking still
// open from that day (dueDayEndNoShows) — then the same run charges it through
// dueNoShowCharges/chargeNoShow above, so a booking is charged once, by one path.
// Only bookings whose golfer agreed to /terms v2026-12-01 (the Dec 1 version) or later
// (agreedToDayEndNoShow) are charged under it; counter bookings (no golfer terms,
// no card, no fee) are marked only. A booking with no no-show fee is marked and
// never charged — not even GreenReserve's booking fee (dayEndMarks + dayEndRefusal).
// Never marked: event times, a day the course closed (Blackout), rounds on a
// member account, cancelled (incl. called off for weather or a closure), paid or
// checked-in bookings, and any booking staff cleared with "Undo no-show".
//
// NS-HEADSUP (Build 2026-11-30, for Cam's approval): lib/no-show-heads-up emails
// the course at about 9pm with the groups dayEndChargeList() says midnight will charge.
import Stripe from 'stripe';
import { prisma } from './prisma';
import { chargeOnConnectedAccount, refundOnConnectedAccount } from './stripe';
import { recordPaymentEvent } from './refund-booking';
import { recordBookingEvent, recordBookingEventSafe, teeTimeInstant, type EventActor } from './booking-events';
import { chargeAccessFeeSeparately, type FeeChargeResult } from './access-fee';
import { teeToUtcMs } from './tee-time-utils';
import { todayIn } from './course-time';
import { recordMove } from './money-ledger';
import { NO_SHOW_DAY_END_TERMS_VERSION, agreedToDayEndNoShow } from './terms';
import { noShowPlan } from './no-show-plan';

export type NoShowResult = {
  /** GreenReserve's booking fee. */
  fee: FeeChargeResult;
  /** The course's no-show charge: charged, nothing to charge, or why it failed. */
  courseFee: { charged: true; amountCents: number; /** The PaymentIntent this run took (NS-CHARGED-EMAIL keys its email on it). */ stripeId: string } | { charged: false; reason: string };
};

/** The live (charged, not refunded) course no-show charge, from the ledger. */
export async function liveNoShowCharge(bookingId: string): Promise<{ stripeId: string; amountCents: number } | null> {
  const events = await prisma.paymentEvent.findMany({ where: { bookingId, kind: { in: ['no_show_fee', 'no_show_fee_refunded'] } }, orderBy: { createdAt: 'desc' } });
  const last = events[0];
  return last && last.kind === 'no_show_fee' ? { stripeId: last.stripeId, amountCents: last.amountCents } : null;
}

/**
 * Review follow-up (2026-10-26): a round already paid (admin "Collect payment" leaves it
 * confirmed and paid, not checked in) is never a no-show — the course has its money.
 */
export const roundPaid = (b: { paymentStatus: string }) => b.paymentStatus === 'paid';

/**
 * Late arrival (Cam 2026-10-26: "if it hits midnight and is marked no show by a
 * course then the fee is charged and that is that"): once the course's midnight
 * has passed on a group still flagged a no-show, the round is closed — no
 * check-in, no paying it. Staff who flagged it in error clear it with "Still
 * coming" (which refunds the no-show charges) and then check the group in.
 */
export const noShowClosed = (b: { noShowAt: Date | null; noShowFeeTotal: number; stripePaymentMethodId: string; teeTime: { date: string }; course: { timezone: string | null } }, now: Date = new Date()) =>
  !!b.noShowAt && todayIn(b.course.timezone, now) > b.teeTime.date
  // Final review (5b): a no-show with no fee and no card has nothing to protect — paying or checking in clears it.
  && !markOnlyBooking(b);
export const NO_SHOW_CLOSED_ERROR = 'This group was marked a no-show and its day has ended, so the round can’t be checked in or paid. If they did play, the course can clear the no-show with “Undo no-show” first.';

/**
 * NS-MIDNIGHT: still open — not cancelled, not checked in, not paid in any way (card, cash, a
 * member's account, a refund that settled it), not being paid on the card reader right now, and
 * not already flagged. The end-of-day mark is written only while this still holds, so a check-in
 * or payment that lands after the list was built always wins.
 */
export const SETTLED_PAYMENT_STATUSES = ['paid', 'paid_offline', 'on_account'];
/**
 * 'refunded' is settled only when it is the ROUND that was refunded (it has a round charge). A refunded HOLD (staff
 * waived the late fee on a booking still confirmed) leaves the round unpaid, so it is still open (final re-review 2).
 */
export const OPEN_ROUND = {
  status: 'confirmed', checkedInAt: null, paidAt: null, paidOffline: false,
  paymentStatus: { notIn: SETTLED_PAYMENT_STATUSES },
  NOT: { paymentStatus: 'refunded', roundPaymentIntentId: { not: '' } },
} as const;
const roundSettled = (b: { paymentStatus: string; roundPaymentIntentId: string }) =>
  SETTLED_PAYMENT_STATUSES.includes(b.paymentStatus) || (b.paymentStatus === 'refunded' && !!b.roundPaymentIntentId);
export const STILL_OPEN = { ...OPEN_ROUND, noShowAt: null } as const;

/**
 * Final review 2026-11-30 (race): a card charge for the round claims it (Booking.shopLockedAt, lib/checkin-booking
 * CHARGE_STALE_MS). While that claim is live, nothing here marks or charges the round — the round's own payment
 * wins. Kept equal to CHARGE_STALE_MS (pinned by scripts/noshow-midnight-db-test.ts; importing it would be a cycle).
 */
export const NO_SHOW_CLAIM_STALE_MS = 5 * 60 * 1000;
/**
 * Prisma where-clause: no live card-charge claim and no reader claim on the round. A reader claim is live until it is
 * settled from Stripe (lib/reader-rounds settleStaleRoundReaders runs first in the hourly cron): a reader payment
 * may have gone through without being recorded, so the cron never guesses from the clock (re-review 2026-11-30).
 */
export const noLiveRoundCharge = (now = Date.now()) => ({
  readerStartedAt: null,
  OR: [{ shopLockedAt: null }, { shopLockedAt: { lt: new Date(now - NO_SHOW_CLAIM_STALE_MS) } }],
});
const roundBeingPaid = (b: { readerStartedAt: Date | null; shopLockedAt: Date | null }, now = Date.now()) =>
  !!b.readerStartedAt || (!!b.shopLockedAt && now - b.shopLockedAt.getTime() < NO_SHOW_CLAIM_STALE_MS);

/** The booking columns stillNoShow() reads. */
export const NO_SHOW_LIVE_SELECT = { status: true, noShowAt: true, checkedInAt: true, paidAt: true, paidOffline: true, paymentStatus: true, roundPaymentIntentId: true, readerStartedAt: true, shopLockedAt: true } as const;
type NoShowLive = { status: string; noShowAt: Date | null; checkedInAt: Date | null; paidAt: Date | null; paidOffline: boolean; paymentStatus: string; roundPaymentIntentId: string } | null;
/** chargeNoShow's own test: still flagged, confirmed, not checked in and not paid in any way. */
export const stillNoShow = (b: NoShowLive) => !!b && b.status === 'confirmed' && !!b.noShowAt && !b.checkedInAt && !b.paidAt && !b.paidOffline && !roundSettled(b);
/** stillNoShow, and no payment for the round in flight (card claim or reader) — what chargeNoShow checks after charging. */
export const stillNoShowNow = (b: (NonNullable<NoShowLive> & { readerStartedAt: Date | null; shopLockedAt: Date | null }) | null, now = Date.now()) =>
  !!b && stillNoShow(b) && !roundBeingPaid(b, now);

/**
 * NS-MIDNIGHT: the first tee date the end-of-day mark ever applies to (final review 2026-11-30: never
 * retroactive). Nothing is live before December 1 2026, and the published legal versions start that day.
 */
export const NO_SHOW_DAY_END_FROM = '2026-12-01';

/**
 * Flag a booking as a no-show. Charges nothing — see chargeNoShow(), run at the course's midnight.
 * `endOfDay` (NS-MIDNIGHT, the cron only): flag it only if it is still open (STILL_OPEN); returns
 * whether it was flagged. Every other caller always flags (true).
 */
export async function markNoShow(bookingId: string, actor: EventActor, opts: { actorName?: string; auto?: boolean; endOfDay?: boolean } = {}): Promise<boolean> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: { id: true, courseId: true, players: true, teeTime: { select: { date: true, time: true } }, course: { select: { timezone: true } } },
  });
  if (!booking) throw new Error('Booking not found');
  const teeTimeAt = teeTimeInstant(booking.course.timezone, booking.teeTime.date, booking.teeTime.time);
  const metadata = opts.endOfDay ? { auto: true, endOfDay: true } : opts.auto ? { auto: true } : null;
  return prisma.$transaction(async (tx) => {
    if (opts.endOfDay) {
      const r = await tx.booking.updateMany({ where: { id: bookingId, ...STILL_OPEN, ...noLiveRoundCharge() }, data: { noShowAt: new Date() } });
      if (r.count === 0) return false;
    } else {
      await tx.booking.update({ where: { id: bookingId }, data: { noShowAt: new Date() } });
    }
    await recordBookingEvent(tx, { bookingId, courseId: booking.courseId, actor, teeTimeAt, type: 'no_show_marked', playerCount: booking.players, ...(metadata ? { metadata } : {}) });
    return true;
  });
}

/**
 * NS-MIDNIGHT: of these bookings, the ones whose current no-show flag is the end-of-day mark (the
 * latest no_show_marked event says endOfDay). With no no-show fee on the booking such a mark is
 * a record only: nothing is charged for it, GreenReserve's booking fee included.
 */
export async function dayEndMarks(bookingIds: string[]): Promise<Set<string>> {
  if (!bookingIds.length) return new Set();
  const marks = await prisma.bookingEvent.findMany({
    where: { bookingId: { in: bookingIds }, type: 'no_show_marked' },
    orderBy: { occurredAt: 'desc' },
    select: { bookingId: true, metadata: true },
  });
  const latest = new Map<string, unknown>();
  for (const m of marks) if (!latest.has(m.bookingId)) latest.set(m.bookingId, m.metadata);
  return new Set([...latest].filter(([, meta]) => !!meta && typeof meta === 'object' && (meta as { endOfDay?: unknown }).endOfDay === true).map(([id]) => id));
}

// NS-MIDNIGHT: noShowPlan (the course's part of a no-show charge) lives in lib/no-show-plan — pure, so Analytics
// reads it without the payment code — and is re-exported here for everything that charges by it.
export { noShowPlan };

/** Why chargeNoShow takes nothing for an end-of-day mark, or null when it charges (noShowPlan). */
function dayEndRefusal(b: { noShowFeeTotal: number; termsVersion: string | null; paymentStatus: string; cancellationFeeChargeId: string; cancellationFeeTotal: number; holdKeptCents: number | null }): string | null {
  if (Math.round(b.noShowFeeTotal) <= 0) return 'no no-show fee on this booking';
  // Final review (4): a fee is only ever charged under the terms the golfer agreed to.
  if (!agreedToDayEndNoShow(b.termsVersion)) return 'booked before the end-of-day rule — not charged for it';
  return null;
}

/** The end-of-day charges for a booking still flagged a no-show (hourly cron, after the course's midnight). */
export async function chargeNoShow(bookingId: string): Promise<NoShowResult> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true, courseId: true, players: true, noShowFeeTotal: true, stripeCustomerId: true, stripePaymentMethodId: true,
      status: true, noShowAt: true, checkedInAt: true, paidAt: true, paidOffline: true, paymentStatus: true, roundPaymentIntentId: true, readerStartedAt: true, shopLockedAt: true,
      cancellationFeeChargeId: true, cancellationFeeTotal: true, holdKeptCents: true, termsVersion: true,
      teeTime: { select: { date: true, time: true } },
      course: { select: { name: true, timezone: true, stripeAccountId: true, stripeAccountActive: true } },
    },
  });
  if (!booking) throw new Error('Booking not found');
  // AUDIT-1: the list was built at the start of the run — staff may have pressed "Still coming"
  // (or checked them in, or taken their payment) since. Only a booking still flagged and unpaid is charged.
  const liveSelect = NO_SHOW_LIVE_SELECT;
  const nothing = (reason: string): NoShowResult => ({ fee: { ok: true, charged: false, reason }, courseFee: { charged: false, reason } });
  if (!stillNoShow(booking)) return nothing('no longer a no-show');
  // Final review (1): the round is being paid right now (a card charge or the reader) — its payment wins; the next run looks again.
  if (roundBeingPaid(booking)) return nothing('the round is being paid right now');
  const dayEnd = (await dayEndMarks([bookingId])).has(bookingId);
  if (dayEnd) { const why = dayEndRefusal(booking); if (why) return nothing(why); }
  const plan = noShowPlan(booking);
  const teeTimeAt = teeTimeInstant(booking.course.timezone, booking.teeTime.date, booking.teeTime.time);
  const actor: EventActor = { type: 'cron' };

  let courseFee: NoShowResult['courseFee'] = { charged: false, reason: 'no no-show fee on this booking' };
  const amountCents = plan.courseCents;
  if (amountCents > 0 && !(await liveNoShowCharge(bookingId))) {
    if (!booking.stripeCustomerId || !booking.stripePaymentMethodId) courseFee = { charged: false, reason: 'no card on file' };
    else if (!booking.course.stripeAccountId || !booking.course.stripeAccountActive) courseFee = { charged: false, reason: 'the course’s Stripe account is not connected' };
    else {
      // A new charge is only possible after a refund, so refunds number the
      // attempts and Stripe can't replay the refunded PaymentIntent.
      const attempt = await prisma.paymentEvent.count({ where: { bookingId, kind: 'no_show_fee_refunded' } });
      try {
        const pi = await chargeOnConnectedAccount({
          customerId: booking.stripeCustomerId,
          paymentMethodId: booking.stripePaymentMethodId,
          connectedAccountId: booking.course.stripeAccountId,
          amountCents,
          applicationFeeCents: 0,
          description: `No-show fee - ${booking.course.name} - booking ${booking.id}`,
          idempotencyKey: `noshowfee-${booking.id}-${attempt}-${booking.stripePaymentMethodId}`,
        });
        await recordMove({ courseId: booking.courseId, what: 'no_show_fee', direction: 'in', method: 'card', account: 'course', amountCents: pi.amount, stripeId: pi.id, bookingId, actor: 'cron' });
        await recordPaymentEvent({ bookingId, kind: 'no_show_fee', amountCents, stripeId: pi.id, actor: 'cron', detail: 'No-show fee (end of day — not checked in)' });
        await recordBookingEventSafe({ bookingId, courseId: booking.courseId, type: 'fee_charged', actor, amountCents, playerCount: booking.players, teeTimeAt, stripeId: pi.id, metadata: { reason: 'no_show_fee', ...(dayEnd ? { endOfDay: true } : {}) } });
        courseFee = { charged: true, amountCents, stripeId: pi.id };
        // AUDIT-1: "Still coming", a check-in or a payment while this charge was in flight found nothing to refund — give it back now.
        const after = await prisma.booking.findUnique({ where: { id: bookingId }, select: liveSelect });
        if (!stillNoShow(after) || (after && roundBeingPaid(after))) {
          const back = await refundNoShowFee(bookingId, 'system');
          return { fee: { ok: true, charged: false, reason: 'no longer a no-show' }, courseFee: back.refunded ? { charged: false, reason: 'no longer a no-show — refunded' } : courseFee };
        }
        // HOLD-AFTER-NOSHOW (Cam 2026-12-08): a cutoff hold that landed while this charge was at Stripe was not
        // counted in it (the 09:00 daily cron racing this run). Recorded first, read second (lib/cutoff-hold does the
        // same the other way): the hold keeps only what this charge doesn't cover, so the golfer never pays the hold
        // on top of the full no-show fee. Older terms (hold plus the full fee) are left alone inside.
        if (agreedToDayEndNoShow(booking.termsVersion)) {
          const { trimHoldAfterNoShow, correctHoldEmail } = await import('./hold-noshow');
          if ((await trimHoldAfterNoShow(bookingId, 'cron')) === 'trimmed') await correctHoldEmail(bookingId);
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        await recordPaymentEvent({ bookingId, kind: 'charge_failed', amountCents, actor: 'cron', detail: `No-show fee: ${reason}` }).catch(() => {});
        courseFee = { charged: false, reason };
      }
    }
  }
  // GreenReserve's fee after the course's, so the course's charge is never the
  // one a failure here leaves untried (dueNoShowCharges). Cam 2026-11-30: kept on every no-show.
  const fee: FeeChargeResult = await chargeAccessFeeSeparately(bookingId, { why: 'no_show', actor: 'system' });
  // Final re-review (1): a check-in or payment that completed while the booking fee was at Stripe found nothing to
  // refund — give back what this run took (the booking fee and the no-show fee), so the golfer pays the round only.
  if (fee.ok && fee.charged) {
    const after = await prisma.booking.findUnique({ where: { id: bookingId }, select: liveSelect });
    if (!stillNoShow(after) || (after && roundBeingPaid(after))) {
      const notes = await refundNoShowAfterPayment(bookingId);
      if (notes.length) console.error(JSON.stringify({ ev: 'noshow.fee_after_payment.refund_fail', bookingId, notes }));
      return { fee: { ok: true, charged: false, reason: 'no longer a no-show — refunded' }, courseFee: courseFee.charged ? { charged: false, reason: 'no longer a no-show — refunded' } : courseFee };
    }
  }
  return { fee, courseFee };
}

/**
 * Final review (1): a round just checked in or paid (card, pay link, reader, cash, a member's account) that the
 * midnight run flagged and charged while the payment was under way. The golfer pays the round only: the no-show
 * fee and a booking fee taken on its own for the no-show go back. Called on every successful check-in and counter
 * settle, after the round's payment is recorded. Never throws; returns notes for staff when a refund failed.
 */
export async function refundNoShowAfterPayment(bookingId: string, actorName = 'system'): Promise<string[]> {
  const notes: string[] = [];
  try {
    if (await liveNoShowCharge(bookingId)) {
      const c = await refundNoShowFee(bookingId, actorName);
      if (!c.ok) notes.push(`The no-show fee could not be refunded (${c.error}) — refund it from Stripe.`);
    }
    const { liveSeparateFee, refundSeparateAccessFee } = await import('./access-fee');
    if (await liveSeparateFee(bookingId)) {
      const r = await refundSeparateAccessFee(bookingId, 'round paid after a no-show charge', 'system', actorName);
      if (!r.ok) notes.push(`The booking fee could not be refunded (${r.error}) — GreenReserve will follow up.`);
    }
  } catch (err) {
    console.error(JSON.stringify({ ev: 'noshow.refund_after_payment.fail', bookingId, error: err instanceof Error ? err.message : String(err) }));
    notes.push('A no-show charge on this round could not be checked for a refund — check Payments.');
  }
  return notes;
}

/**
 * Final review (5b): an end-of-day mark on a booking with no fee and no card protects nothing — no charge was or
 * can be taken — so checking the group in or taking its payment clears it instead of being refused.
 */
export const markOnlyBooking = (b: { noShowFeeTotal: number; stripePaymentMethodId: string }) => b.noShowFeeTotal <= 0 && !b.stripePaymentMethodId;

/**
 * Bookings whose no-show charges are due now: flagged a no-show, still
 * confirmed, never checked in, and the course's local date is past the tee
 * date (its midnight has gone by). Each charge is tried once per flag — a
 * booking whose charges were all taken or failed since it was flagged is not
 * tried again. Bookings with nothing to charge are skipped. Scans the last
 * three days.
 */
export const NO_SHOW_SCAN_DAYS = 3;
/** The oldest tee date the hourly charge still looks at — older no-shows are never charged. */
export const noShowScanFrom = (now: Date) => new Date(now.getTime() - NO_SHOW_SCAN_DAYS * 86_400_000).toISOString().slice(0, 10);

/**
 * What a no-show marked now means for its charge: 'midnight' (today's tee time — taken at the
 * course's midnight), 'next_hour' (a past day the next hourly run still scans) or 'never' (the
 * next run's scan no longer reaches that tee date). Judged against the NEXT hourly run, since
 * the scan's UTC date can roll over between the mark and that run.
 */
export function noShowMarkOutcome(teeDate: string, tz: string | null | undefined, now: Date): 'midnight' | 'next_hour' | 'never' {
  if (teeDate >= todayIn(tz, now)) return 'midnight';
  const nextRun = new Date(Math.ceil(now.getTime() / 3_600_000) * 3_600_000);
  return teeDate < noShowScanFrom(nextRun) ? 'never' : 'next_hour';
}

export async function dueNoShowCharges(now: Date): Promise<string[]> {
  const scanFrom = noShowScanFrom(now);
  const candidates = await prisma.booking.findMany({
    where: { ...OPEN_ROUND, noShowAt: { not: null }, teeTime: { date: { gte: scanFrom } } },
    select: { id: true, noShowAt: true, noShowFeeTotal: true, accessFeeTotal: true, feePaidCents: true, termsVersion: true, paymentStatus: true, cancellationFeeChargeId: true, cancellationFeeTotal: true, holdKeptCents: true, teeTime: { select: { date: true } }, course: { select: { timezone: true } } },
  });
  // FEE-AT-BOOKING: a fee paid when they booked leaves nothing of GreenReserve's to charge.
  const overnight = candidates.filter(b => todayIn(b.course.timezone, now) > b.teeTime.date && (noShowPlan(b).courseCents > 0 || b.accessFeeTotal - b.feePaidCents > 0));
  // NS-MIDNIGHT: an end-of-day mark charges only what dayEndRefusal allows (chargeNoShow refuses the rest too).
  const dayEnd = await dayEndMarks(overnight.map(b => b.id));
  const pastMidnight = overnight.filter(b => !dayEnd.has(b.id) || !dayEndRefusal(b));
  if (!pastMidnight.length) return [];
  const attempted = await prisma.paymentEvent.findMany({
    where: {
      bookingId: { in: pastMidnight.map(b => b.id) },
      OR: [
        { kind: 'no_show_fee' },
        { kind: 'fee_charged' },
        { kind: 'charge_failed', detail: { startsWith: 'No-show fee' } },
        { kind: 'charge_failed', detail: { startsWith: 'GreenReserve fee' } },
      ],
    },
    select: { bookingId: true, createdAt: true, kind: true, detail: true },
  });
  // chargeNoShow takes the course's fee first, so "tried" means the course's
  // fee was charged or failed since the flag; a booking with no course fee
  // goes by GreenReserve's fee instead. A crash after the course's charge can
  // then only cost GreenReserve's own fee, never the course's money.
  return pastMidnight.filter(b => {
    const since = attempted.filter(e => e.bookingId === b.id && b.noShowAt && e.createdAt >= b.noShowAt);
    const tried = noShowPlan(b).courseCents > 0
      ? since.some(e => e.kind === 'no_show_fee' || (e.kind === 'charge_failed' && e.detail?.startsWith('No-show fee')))
      : since.some(e => e.kind === 'fee_charged' || (e.kind === 'charge_failed' && e.detail?.startsWith('GreenReserve fee')));
    return !tried;
  }).map(b => b.id);
}

/**
 * Bookings the hourly cron should mark a no-show now: made under a policy with
 * automatic no-show, still confirmed, nobody checked in, N minutes past the
 * tee time. Only the last two days are scanned; anything older was handled.
 *
 * R-CRON-001: "still coming" clears noShowAt (and refunds any charge taken), which
 * used to put the booking straight back in this list with its due time still
 * past — the next run re-marked it and charged again. Staff have spoken for
 * that round: a booking with a no_show_cleared event is never auto-marked
 * again (staff can still mark it by hand).
 */
export async function dueAutoNoShows(now: Date): Promise<string[]> {
  const scanFrom = new Date(now.getTime() - 2 * 86_400_000).toISOString().slice(0, 10);
  const scanTo = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);
  const candidates = await prisma.booking.findMany({
    where: { status: 'confirmed', noShowAt: null, checkedInAt: null, paymentStatus: { not: 'paid' }, autoNoShowMinutesAtBooking: { not: null }, teeTime: { date: { gte: scanFrom, lte: scanTo } } },
    select: { id: true, autoNoShowMinutesAtBooking: true, teeTime: { select: { date: true, time: true } }, course: { select: { timezone: true } } },
  });
  if (!candidates.length) return [];
  const cleared = new Set((await prisma.bookingEvent.findMany({
    where: { bookingId: { in: candidates.map(b => b.id) }, type: 'no_show_cleared' },
    select: { bookingId: true },
  })).map(e => e.bookingId));
  return candidates.filter(b => {
    if (cleared.has(b.id)) return false;
    const dueMs = teeToUtcMs(b.teeTime.date, b.teeTime.time, b.course.timezone) + (b.autoNoShowMinutesAtBooking ?? 0) * 60_000;
    return Number.isFinite(dueMs) && dueMs <= now.getTime();
  }).map(b => b.id);
}

/** The tee dates the end-of-day mark looks at: the no-show charge's own scan (never before `from`), up to tomorrow in UTC. */
const dayEndDates = (now: Date, from: string) => {
  const scan = noShowScanFrom(now);
  return { gte: scan > from ? scan : from, lte: new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10) };
};

/**
 * NS-MIDNIGHT: who the end-of-day rule covers. A golfer who agreed to /terms v2026-12-01 (the Dec 1 version) or later
 * (Booking.termsVersion, stamped at booking — the snapshot of the terms they agreed to, re-stamped
 * only when the golfer agrees again to change it); or a booking the course entered itself
 * (walk-in, phone: no golfer terms, no card, no fee), which is only ever marked. A late-arrival
 * split part keeps its group's termsVersion (lib/split-booking-db); a pay-separately part is a
 * counter booking.
 */
const DAY_END_COVERED = [
  { termsVersion: { gte: NO_SHOW_DAY_END_TERMS_VERSION } },
  { termsVersion: null, source: { in: ['walk_in', 'phone'] } },
];

/**
 * NS-MIDNIGHT: drop what the rule never marks — a booking staff cleared with "Undo no-show"
 * (they said the group came), a round on a member account (MemberCharge line), and any booking on
 * a day the course closed (Blackout keeps bookings in place until Weather cancels them).
 */
async function dayEndExclusions<T extends { id: string; courseId: string; date: string }>(rows: T[]): Promise<T[]> {
  if (!rows.length) return [];
  const ids = rows.map(r => r.id);
  const [cleared, onAccount, closed] = await Promise.all([
    prisma.bookingEvent.findMany({ where: { bookingId: { in: ids }, type: 'no_show_cleared' }, select: { bookingId: true } }),
    prisma.memberCharge.findMany({ where: { bookingId: { in: ids } }, select: { bookingId: true } }),
    prisma.blackout.findMany({ where: { OR: rows.map(r => ({ courseId: r.courseId, date: r.date })) }, select: { courseId: true, date: true } }),
  ]);
  const skip = new Set([...cleared.map(e => e.bookingId), ...onAccount.map(m => m.bookingId ?? '')]);
  const closedDays = new Set(closed.map(c => `${c.courseId}|${c.date}`));
  return rows.filter(r => !skip.has(r.id) && !closedDays.has(`${r.courseId}|${r.date}`));
}

/**
 * NS-MIDNIGHT: bookings the hourly cron marks a no-show now — covered by the rule (DAY_END_COVERED),
 * still open (STILL_OPEN), not on an event's time, not excluded (dayEndExclusions), and the
 * course's local date is past the tee date (its midnight has gone by). The same run then charges
 * them through dueNoShowCharges(), which scans the same tee dates. Never a tee date before
 * NO_SHOW_DAY_END_FROM (`from` is for tests), and never a round with a live card charge.
 */
export async function dueDayEndNoShows(now: Date, opts: { from?: string } = {}): Promise<string[]> {
  const candidates = await prisma.booking.findMany({
    where: { ...STILL_OPEN, AND: [{ OR: DAY_END_COVERED }, noLiveRoundCharge(now.getTime())], teeTime: { date: dayEndDates(now, opts.from ?? NO_SHOW_DAY_END_FROM), eventId: null } },
    select: { id: true, courseId: true, teeTime: { select: { date: true } }, course: { select: { timezone: true } } },
  });
  const overnight = candidates.filter(b => todayIn(b.course.timezone, now) > b.teeTime.date).map(b => ({ id: b.id, courseId: b.courseId, date: b.teeTime.date }));
  return (await dayEndExclusions(overnight)).map(b => b.id);
}

/** feeCents: the course's part (no-show fee less a hold kept); bookingFeeCents: GreenReserve's booking fee charged with it. */
export type DayEndCharge = { bookingId: string; golferName: string; players: number; time: string; feeCents: number; bookingFeeCents: number; marked: boolean };

/**
 * NS-HEADSUP: the groups on one course's tee date that its coming midnight will charge a no-show
 * fee — still open, with a no-show fee and a card, on a connected Stripe account, and either
 * already flagged (staff, or N minutes after the tee time) with no charge tried since, or covered
 * by the end-of-day rule and not excluded. What dueDayEndNoShows + dueNoShowCharges + chargeNoShow
 * would charge if nothing changed before midnight.
 */
export async function dayEndChargeList(courseId: string, date: string, opts: { from?: string } = {}): Promise<DayEndCharge[]> {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { stripeAccountId: true, stripeAccountActive: true } });
  if (!course?.stripeAccountId || !course.stripeAccountActive) return [];
  const rows = await prisma.booking.findMany({
    where: {
      ...OPEN_ROUND, courseId, noShowFeeTotal: { gt: 0 }, stripeCustomerId: { not: '' }, stripePaymentMethodId: { not: '' },
      teeTime: { date, eventId: null },
      AND: [{ OR: [{ noShowAt: { not: null } }, { noShowAt: null, OR: DAY_END_COVERED }] }, noLiveRoundCharge()],
    },
    select: { id: true, golferName: true, players: true, noShowAt: true, noShowFeeTotal: true, accessFeeTotal: true, feePaidCents: true, createdAt: true, termsVersion: true, paymentStatus: true, cancellationFeeChargeId: true, cancellationFeeTotal: true, holdKeptCents: true, teeTime: { select: { time: true } } },
  });
  const dayEndOn = date >= (opts.from ?? NO_SHOW_DAY_END_FROM);
  const flagged = rows.filter(r => r.noShowAt);
  const tried = flagged.length ? await prisma.paymentEvent.findMany({
    where: { bookingId: { in: flagged.map(r => r.id) }, OR: [{ kind: 'no_show_fee' }, { kind: 'charge_failed', detail: { startsWith: 'No-show fee' } }] },
    select: { bookingId: true, createdAt: true },
  }) : [];
  const flaggedDue = flagged.filter(r => !tried.some(t => t.bookingId === r.id && r.noShowAt && t.createdAt >= r.noShowAt));
  // Open groups midnight will mark: covered by the rule, with a no-show fee, and not excluded.
  const unflagged = dayEndOn ? await dayEndExclusions(rows.filter(r => !r.noShowAt && !dayEndRefusal(r)).map(r => ({ id: r.id, courseId, date }))) : [];
  const due = new Set([...flaggedDue.map(r => r.id), ...unflagged.map(r => r.id)]);
  return rows.filter(r => due.has(r.id))
    .sort((a, b) => a.teeTime.time.localeCompare(b.teeTime.time) || a.createdAt.getTime() - b.createdAt.getTime())
    .map(r => ({ bookingId: r.id, golferName: r.golferName, players: r.players, time: r.teeTime.time, feeCents: noShowPlan(r).courseCents, bookingFeeCents: Math.max(0, r.accessFeeTotal - r.feePaidCents), marked: !!r.noShowAt }));
}

/** "Still coming": refund the course's no-show charge, if one is live. Never throws. */
export async function refundNoShowFee(bookingId: string, actorName?: string): Promise<{ ok: boolean; refunded: boolean; error?: string }> {
  const live = await liveNoShowCharge(bookingId);
  if (!live) return { ok: true, refunded: false };
  const b = await prisma.booking.findUnique({ where: { id: bookingId }, select: { courseId: true, players: true, course: { select: { stripeAccountId: true } } } });
  if (!b?.course.stripeAccountId) return { ok: false, refunded: false, error: 'the course’s Stripe account is not connected' };
  try {
    const r = await refundOnConnectedAccount({ paymentIntentId: live.stripeId, connectedAccountId: b.course.stripeAccountId, platformFee: 'keep', metadata: { bookingId, kind: 'no_show_fee' }, idempotencyKey: `noshowfee-refund-${bookingId}-${live.stripeId}` });
    await recordMove({ courseId: b.courseId, what: 'no_show_fee', direction: 'out', method: 'card', account: 'course', amountCents: r.amount, stripeId: r.id, bookingId, actor: 'staff', note: actorName ?? '' });
    // After a failed refund the webhook also records this refund (by its id) — once is enough.
    if (!(await prisma.paymentEvent.findFirst({ where: { stripeId: r.id }, select: { id: true } }))) {
      await recordPaymentEvent({ bookingId, kind: 'no_show_fee_refunded', amountCents: live.amountCents, stripeId: r.id, actor: 'operator', actorName, detail: 'No-show fee refunded (no-show undone)' });
    }
    await recordBookingEventSafe({ bookingId, courseId: b.courseId, type: 'fee_refunded', actor: { type: 'staff', id: actorName ?? null }, amountCents: live.amountCents, playerCount: b.players, teeTimeAt: null, stripeId: r.id, metadata: { reason: 'no_show_fee_refunded' } });
    return { ok: true, refunded: true };
  } catch (err) {
    const msg = err instanceof Stripe.errors.StripeError ? err.message : 'Stripe unavailable';
    await recordPaymentEvent({ bookingId, kind: 'refund_failed', amountCents: live.amountCents, stripeId: live.stripeId, actor: 'operator', actorName, detail: `No-show fee refund failed: ${msg}` }).catch(() => {});
    return { ok: false, refunded: false, error: msg };
  }
}
