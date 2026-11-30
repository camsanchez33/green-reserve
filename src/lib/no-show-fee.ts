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
// Only bookings whose golfer agreed to /terms v2026-11-30 or later
// (agreedToDayEndNoShow) are charged under it; counter bookings (no golfer terms,
// no card, no fee) are marked only. A booking with no no-show fee is marked and
// never charged — not even GreenReserve's booking fee (dayEndMarkOnly).
// Never marked: event times, a day the course closed (Blackout), rounds on a
// member account, cancelled (incl. called off for weather or a closure), paid or
// checked-in bookings, and any booking staff cleared with "Undo no-show".
//
// NS-HEADSUP (Build 2026-11-30, for Cam's approval): lib/no-show-heads-up emails
// the course at about 9pm with the groups dayEndChargeList() says midnight will charge.
import Stripe from 'stripe';
import { prisma } from './prisma';
import { stripe, chargeOnConnectedAccount } from './stripe';
import { recordPaymentEvent } from './refund-booking';
import { recordBookingEvent, recordBookingEventSafe, teeTimeInstant, type EventActor } from './booking-events';
import { chargeAccessFeeSeparately, type FeeChargeResult } from './access-fee';
import { teeToUtcMs } from './tee-time-utils';
import { todayIn } from './course-time';
import { recordMove } from './money-ledger';
import { NO_SHOW_DAY_END_TERMS_VERSION } from './terms';

export type NoShowResult = {
  /** GreenReserve's booking fee. */
  fee: FeeChargeResult;
  /** The course's no-show charge: charged, nothing to charge, or why it failed. */
  courseFee: { charged: true; amountCents: number } | { charged: false; reason: string };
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
export const noShowClosed = (b: { noShowAt: Date | null; teeTime: { date: string }; course: { timezone: string | null } }, now: Date = new Date()) =>
  !!b.noShowAt && todayIn(b.course.timezone, now) > b.teeTime.date;
export const NO_SHOW_CLOSED_ERROR = 'This group was marked a no-show and its day has ended, so the round can’t be checked in or paid. If they did play, the course can clear the no-show with “Undo no-show” first.';

/**
 * NS-MIDNIGHT: still open — not cancelled, not checked in, not paid in any way (card, cash, a
 * member's account, a refund that settled it), not being paid on the card reader right now, and
 * not already flagged. The end-of-day mark is written only while this still holds, so a check-in
 * or payment that lands after the list was built always wins.
 */
export const SETTLED_PAYMENT_STATUSES = ['paid', 'paid_offline', 'on_account', 'refunded'];
export const OPEN_ROUND = {
  status: 'confirmed', checkedInAt: null, paidAt: null, paidOffline: false, readerStartedAt: null,
  paymentStatus: { notIn: SETTLED_PAYMENT_STATUSES },
} as const;
export const STILL_OPEN = { ...OPEN_ROUND, noShowAt: null } as const;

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
      const r = await tx.booking.updateMany({ where: { id: bookingId, ...STILL_OPEN }, data: { noShowAt: new Date() } });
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
export async function dayEndMarkOnly(bookingIds: string[]): Promise<Set<string>> {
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

/** The end-of-day charges for a booking still flagged a no-show (hourly cron, after the course's midnight). */
export async function chargeNoShow(bookingId: string): Promise<NoShowResult> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true, courseId: true, players: true, noShowFeeTotal: true, stripeCustomerId: true, stripePaymentMethodId: true,
      status: true, noShowAt: true, checkedInAt: true,
      teeTime: { select: { date: true, time: true } },
      course: { select: { name: true, timezone: true, stripeAccountId: true, stripeAccountActive: true } },
    },
  });
  if (!booking) throw new Error('Booking not found');
  // AUDIT-1: the list was built at the start of the run — staff may have pressed "Still coming"
  // (or checked them in) since. Only a booking still flagged is charged.
  const stillNoShow = (b: { status: string; noShowAt: Date | null; checkedInAt: Date | null } | null) => !!b && b.status === 'confirmed' && !!b.noShowAt && !b.checkedInAt;
  if (!stillNoShow(booking)) return { fee: { ok: true, charged: false, reason: 'no longer a no-show' }, courseFee: { charged: false, reason: 'no longer a no-show' } };
  // NS-MIDNIGHT: an end-of-day mark on a booking with no no-show fee is marked only, never charged.
  if (Math.round(booking.noShowFeeTotal) <= 0 && (await dayEndMarkOnly([bookingId])).has(bookingId)) {
    return { fee: { ok: true, charged: false, reason: 'no no-show fee on this booking' }, courseFee: { charged: false, reason: 'no no-show fee on this booking' } };
  }
  const teeTimeAt = teeTimeInstant(booking.course.timezone, booking.teeTime.date, booking.teeTime.time);
  const actor: EventActor = { type: 'cron' };

  let courseFee: NoShowResult['courseFee'] = { charged: false, reason: 'no no-show fee on this booking' };
  const amountCents = Math.round(booking.noShowFeeTotal);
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
        await recordBookingEventSafe({ bookingId, courseId: booking.courseId, type: 'fee_charged', actor, amountCents, playerCount: booking.players, teeTimeAt, stripeId: pi.id, metadata: { reason: 'no_show_fee' } });
        courseFee = { charged: true, amountCents };
        // AUDIT-1: "Still coming" pressed while this charge was in flight found nothing to refund — give it back now.
        const after = await prisma.booking.findUnique({ where: { id: bookingId }, select: { status: true, noShowAt: true, checkedInAt: true } });
        if (!stillNoShow(after)) {
          const back = await refundNoShowFee(bookingId, 'system');
          return { fee: { ok: true, charged: false, reason: 'no longer a no-show' }, courseFee: back.refunded ? { charged: false, reason: 'no longer a no-show — refunded' } : courseFee };
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        await recordPaymentEvent({ bookingId, kind: 'charge_failed', amountCents, actor: 'cron', detail: `No-show fee: ${reason}` }).catch(() => {});
        courseFee = { charged: false, reason };
      }
    }
  }
  // GreenReserve's fee after the course's, so the course's charge is never the
  // one a failure here leaves untried (dueNoShowCharges).
  const fee = await chargeAccessFeeSeparately(bookingId, { why: 'no_show', actor: 'system' });
  return { fee, courseFee };
}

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
    where: { status: 'confirmed', noShowAt: { not: null }, checkedInAt: null, paymentStatus: { not: 'paid' }, teeTime: { date: { gte: scanFrom } } },
    select: { id: true, noShowAt: true, noShowFeeTotal: true, accessFeeTotal: true, feePaidCents: true, teeTime: { select: { date: true } }, course: { select: { timezone: true } } },
  });
  // FEE-AT-BOOKING: a fee paid when they booked leaves nothing of GreenReserve's to charge.
  const overnight = candidates.filter(b => todayIn(b.course.timezone, now) > b.teeTime.date && (b.noShowFeeTotal > 0 || b.accessFeeTotal - b.feePaidCents > 0));
  // NS-MIDNIGHT: an end-of-day mark with no no-show fee charges nothing (chargeNoShow refuses it too).
  const markOnly = await dayEndMarkOnly(overnight.filter(b => b.noShowFeeTotal <= 0).map(b => b.id));
  const pastMidnight = overnight.filter(b => !markOnly.has(b.id));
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
    const tried = b.noShowFeeTotal > 0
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

/** The tee dates the end-of-day mark looks at: the no-show charge's own scan, up to tomorrow in UTC. */
const dayEndDates = (now: Date) => ({ gte: noShowScanFrom(now), lte: new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10) });

/**
 * NS-MIDNIGHT: who the end-of-day rule covers. A golfer who agreed to /terms v2026-11-30 or later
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
 * them through dueNoShowCharges(), which scans the same tee dates.
 */
export async function dueDayEndNoShows(now: Date): Promise<string[]> {
  const candidates = await prisma.booking.findMany({
    where: { ...STILL_OPEN, OR: DAY_END_COVERED, teeTime: { date: dayEndDates(now), eventId: null } },
    select: { id: true, courseId: true, teeTime: { select: { date: true } }, course: { select: { timezone: true } } },
  });
  const overnight = candidates.filter(b => todayIn(b.course.timezone, now) > b.teeTime.date).map(b => ({ id: b.id, courseId: b.courseId, date: b.teeTime.date }));
  return (await dayEndExclusions(overnight)).map(b => b.id);
}

export type DayEndCharge = { bookingId: string; golferName: string; players: number; time: string; feeCents: number; marked: boolean };

/**
 * NS-HEADSUP: the groups on one course's tee date that its coming midnight will charge a no-show
 * fee — still open, with a no-show fee and a card, on a connected Stripe account, and either
 * already flagged (staff, or N minutes after the tee time) with no charge tried since, or covered
 * by the end-of-day rule and not excluded. What dueDayEndNoShows + dueNoShowCharges + chargeNoShow
 * would charge if nothing changed before midnight.
 */
export async function dayEndChargeList(courseId: string, date: string): Promise<DayEndCharge[]> {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { stripeAccountId: true, stripeAccountActive: true } });
  if (!course?.stripeAccountId || !course.stripeAccountActive) return [];
  const rows = await prisma.booking.findMany({
    where: {
      ...OPEN_ROUND, courseId, noShowFeeTotal: { gt: 0 }, stripeCustomerId: { not: '' }, stripePaymentMethodId: { not: '' },
      teeTime: { date, eventId: null },
      OR: [{ noShowAt: { not: null } }, { noShowAt: null, OR: DAY_END_COVERED }],
    },
    select: { id: true, golferName: true, players: true, noShowAt: true, noShowFeeTotal: true, createdAt: true, teeTime: { select: { time: true } } },
  });
  const flagged = rows.filter(r => r.noShowAt);
  const tried = flagged.length ? await prisma.paymentEvent.findMany({
    where: { bookingId: { in: flagged.map(r => r.id) }, OR: [{ kind: 'no_show_fee' }, { kind: 'charge_failed', detail: { startsWith: 'No-show fee' } }] },
    select: { bookingId: true, createdAt: true },
  }) : [];
  const flaggedDue = flagged.filter(r => !tried.some(t => t.bookingId === r.id && r.noShowAt && t.createdAt >= r.noShowAt));
  const unflagged = await dayEndExclusions(rows.filter(r => !r.noShowAt).map(r => ({ id: r.id, courseId, date })));
  const due = new Set([...flaggedDue.map(r => r.id), ...unflagged.map(r => r.id)]);
  return rows.filter(r => due.has(r.id))
    .sort((a, b) => a.teeTime.time.localeCompare(b.teeTime.time) || a.createdAt.getTime() - b.createdAt.getTime())
    .map(r => ({ bookingId: r.id, golferName: r.golferName, players: r.players, time: r.teeTime.time, feeCents: r.noShowFeeTotal, marked: !!r.noShowAt }));
}

/** "Still coming": refund the course's no-show charge, if one is live. Never throws. */
export async function refundNoShowFee(bookingId: string, actorName?: string): Promise<{ ok: boolean; refunded: boolean; error?: string }> {
  const live = await liveNoShowCharge(bookingId);
  if (!live) return { ok: true, refunded: false };
  const b = await prisma.booking.findUnique({ where: { id: bookingId }, select: { courseId: true, players: true, course: { select: { stripeAccountId: true } } } });
  if (!b?.course.stripeAccountId) return { ok: false, refunded: false, error: 'the course’s Stripe account is not connected' };
  try {
    const r = await stripe.refunds.create({ payment_intent: live.stripeId, metadata: { bookingId, kind: 'no_show_fee' } }, { stripeAccount: b.course.stripeAccountId, idempotencyKey: `noshowfee-refund-${bookingId}-${live.stripeId}` });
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
