import { payLinkOpensOn } from '@/lib/course-time';
import { NextRequest, NextResponse } from 'next/server';
import { cronAuthFailure } from '@/lib/cron-auth';
import { cronRoute } from '@/lib/cron-log';
import { prisma } from '@/lib/prisma';
import { chargeCutoffHold } from '@/lib/cutoff-hold';
import { retryOwedHoldRefunds } from '@/lib/hold-back';
import { sendCheckInLinkOnce } from '@/lib/check-in-email';
import { teeToUtcMs } from '@/lib/tee-time-utils';
import { holdsAtCutoff, bookingWindowHours } from '@/lib/cancel-policy';
import { markNoShow, dueAutoNoShows, chargeNoShow, dueNoShowCharges, dueDayEndNoShows } from '@/lib/no-show-fee';
import { sendNoShowHeadsUps } from '@/lib/no-show-heads-up';
import { emailNoShowCharge } from '@/lib/no-show-charged-email';
import { settleStaleRoundReaders } from '@/lib/reader-rounds';
import { cutoffWarningDue, checkInEmailDue, teeDateWindow, FEE_DATES, CHECKIN_DATES } from '@/lib/cron-windows';
import { sendCancellationWarningEmail } from '@/lib/email';
import { retryMissingAgreementPdfs } from '@/lib/agreement-sign';
import { sendAgreementBumpNotices } from '@/lib/agreement-required';
import { sendCallReminders } from '@/lib/call-invite';
import { recordPendingShopTax } from '@/lib/sales-tax';
import { reversePendingShopRefundTax } from '@/lib/shop-sales';
import { recordPendingRoundShopTax } from '@/lib/round-shop-tax';
import { runAdminChecks } from '@/lib/admin-checks';
import { settleStaleDuesReaders } from '@/lib/dues-reader';
import { sweepTeeTimeAlerts } from '@/lib/tee-time-alerts';
import { caddieConfig, cleanupOldSessions } from '@/lib/caddie';
import { endTrials } from '@/lib/contract-plans';

/**
 * Runs every hour (Vercel Pro). Handles all time-sensitive booking actions:
 *
 * 1. WARNING EMAIL  — fee courses: fires ~1 hour before the cancellation cutoff
 *    so the golfer can still cancel for free. Window: cutoff is 15–75 min out
 *    (cutoffWarningDue — 60 wide so hourly runs never step over it).
 *
 * 2. CHARGE         — fee courses: charges the late-cancellation fee the moment
 *    the window closes. paymentStatus update acts as dedup so the daily
 *    cancellation-cutoff cron (safety net) won't double-charge.
 *
 * 3. CHECK-IN EMAIL — no-fee courses: fires once the tee time is within the
 *    course's checkInWindowHours, with the golfer's check-in link
 *    (checkInEmailDue). Sets paymentStatus = 'awaiting_checkin' as dedup.
 *
 * 3b/3b2/3c. NO-SHOWS — the optional mark N minutes after the tee time, the
 *    end-of-day mark at the course's midnight (NS-MIDNIGHT), then the charges.
 * 3d. NO-SHOW HEADS-UP — about 9pm course time, one email to the course listing
 *    the groups midnight will charge (NS-HEADSUP).
 *
 * 4. AGREEMENT PDFS — AG-2: signed agreements whose courtesy PDF failed to
 *    render or store get another go (the row is the record either way).
 *
 * 6b. HOLD REFUNDS — a cutoff hold owed back after the round was paid, whose
 *    refund failed, is tried again (lib/hold-back). Only rounds paid since
 *    HOLD_RETRY_FROM (HOLD-RETRY-CUTOFF, Cam 2026-12-07); ~60 s budget.
 *
 * 6. CALL REMINDERS — SC-3: "Talking tomorrow" to the course 24 h before each
 *    scheduled discovery call, once per call (RateLimit key as the belt).
 * 7. TEE TIME ALERTS — ALERTS-2: ends alerts past their last tee time and sends
 *    openings the generator or staff made (lib/tee-time-alerts.ts).
 * 8. ADMIN CHECKS   — AW-5: urgent problems emailed to the admin inbox once each
 *    (lib/admin-checks.ts). The morning digest is no longer sent from here (DIGEST-FOLD: api/cron/admin-digest).
 * 9. CADDIE CLEANUP — CADDIE (Cam 2026-12-07): deletes Caddie conversations older than a day at Anthropic (ours
 *    only: our agent, environment and tag; lib/caddie cleanupOldSessions). Last, ~60 s budget, each request 10 s
 *    with no retry, counts only. Off without CADDIE_AGENT_ID / CADDIE_ENVIRONMENT_ID.
 */
// AW-5: step 8 makes no model call and no Stripe read any more: the digest that did moved to api/cron/admin-digest
// (DIGEST-FOLD). It is database reads and, when a new problem appears, one email.
export const maxDuration = 300;

export const GET = cronRoute('hourly', async (req: NextRequest) => {
  // cronRoute authorises before logging; the check stays here too so every
  // cron route is visibly guarded on its own.
  const denied = cronAuthFailure(req);
  if (denied) return denied;

  const now = new Date();
  const results = { warnings: 0, charged: 0, checkIns: 0, autoNoShows: 0, dayEndNoShows: 0, noShowCharges: 0, noShowEmails: 0, failed: 0 };

  // ─── 1 & 2: Fee-policy bookings (card on file, fee > 0) ─────────────────────
  const feeBookings = await prisma.booking.findMany({
    // AUDIT-1: only tee dates whose warning or hold can still be due (not every booking ever made).
    where: { status: 'confirmed', paymentStatus: 'card_on_file', teeTime: { date: teeDateWindow(now, FEE_DATES) } },
    include: {
      teeTime: { select: { date: true, time: true } },
      course: {
        select: {
          name: true, slug: true, cancellationHours: true, timezone: true,
          stripeAccountId: true, stripeAccountActive: true,
        },
      },
    },
  });

  for (const booking of feeBookings) {
    if (booking.cancellationFeeTotal <= 0) continue;

    const teeMs = teeToUtcMs(booking.teeTime.date, booking.teeTime.time, booking.course.timezone);
    const windowHours = bookingWindowHours(booking, booking.course);
    const cutoffMs = teeMs - windowHours * 3600 * 1000;
    const minsToCutoff = (cutoffMs - now.getTime()) / 60000;

    if (cutoffWarningDue(minsToCutoff)) {
      // ── Warning email (~1 hour before cutoff) ──
      try {
        await sendCancellationWarningEmail({
          golferName: booking.golferName,
          golferEmail: booking.golferEmail,
          courseName: booking.course.name,
          courseSlug: booking.course.slug,
          date: booking.teeTime.date,
          time: booking.teeTime.time,
          feeAmount: booking.cancellationFeeTotal,
          bookingId: booking.id,
          cancellationHours: windowHours,
          checkInToken: booking.checkInToken,
          lateFeeTiming: booking.lateFeeTimingAtBooking,
        });
        results.warnings++;
      } catch (err) {
        console.error(`Warning email failed for booking ${booking.id}:`, err);
        results.failed++;
      }
    } else if (cutoffMs <= now.getTime()) {
      // ── Charge (cutoff passed) ──
      // SP-B: only "hold at the cutoff" bookings are charged here. Under "only if
      // they cancel late" the fee is charged by the cancellation itself.
      // lib/cutoff-hold re-reads the booking and records only a charge on a
      // booking that is still confirmed with a card on file.
      if (!holdsAtCutoff(booking)) continue;
      try {
        const r = await chargeCutoffHold(booking.id, now);
        if (r === 'charged') results.charged++;
        else if (r === 'refund_failed' || r === 'declined') results.failed++;
      } catch (err) {
        console.error(`Charge failed for booking ${booking.id}:`, err);
        results.failed++;
      }
    }
  }

  // ─── 3: No-fee check-in reminder (~3 hours before tee time) ─────────────────
  // FB-3: no-fee courses collect a card now too, so their bookings are
  // 'card_on_file' with a $0 hold fee — section 2 skips those, and they need
  // this reminder exactly as the old no-card bookings did.
  const noCardBookings = await prisma.booking.findMany({
    // SP-B: plus card-on-file bookings whose late fee is charged on a late cancel
    // (no hold at the cutoff) — they need the check-in link exactly like these.
    where: { status: 'confirmed', teeTime: { date: teeDateWindow(now, CHECKIN_DATES) }, OR: [{ paymentStatus: 'no_payment_method' }, { paymentStatus: 'card_on_file', cancellationFeeTotal: { lte: 0 } }, { paymentStatus: 'card_on_file', lateFeeTimingAtBooking: { in: ['late_cancel', 'late_cancel_or_no_show'] } }] },
    include: {
      teeTime: { select: { date: true, time: true } },
      course: { select: { name: true, timezone: true, checkInWindowHours: true } },
    },
  });

  for (const booking of noCardBookings) {
    const minsToTee = (teeToUtcMs(booking.teeTime.date, booking.teeTime.time, booking.course.timezone) - now.getTime()) / 60000;
    const windowMins = booking.course.checkInWindowHours * 60;
    if (!checkInEmailDue(minsToTee, windowMins)) continue;
    // Launch walk (Cam 2026-10-31): the link opens on the round's day, so it's sent that day.
    if (payLinkOpensOn(booking.course.timezone, booking.teeTime.date, now)) continue;

    // R-CRON-007: claimed, sent, and put back for the next run if the send fails.
    try {
      const r = await sendCheckInLinkOnce(booking);
      if (r === 'sent') results.checkIns++;
      else if (r === 'failed') results.failed++;
    } catch (err) {
      console.error(`Check-in email failed for booking ${booking.id}:`, err);
      results.failed++;
    }
  }

  // ─── 3b: Automatic no-show (SP-B) ────────────────────────────────────────────
  // Cam 2026-10-05: "if the player never checked in then it could be a no show".
  // A booking made under a policy with automatic no-show, still confirmed and
  // nobody checked in N minutes after its tee time, is marked a no-show through
  // the same helper the counter uses (lib/no-show-fee): flagged only, charged
  // at the course's midnight by 3c, same "still coming" undo. Runs hourly, so a mark can land up to an hour after N.
  // Which bookings are due: dueAutoNoShows() in lib/no-show-fee.
  for (const id of await dueAutoNoShows(now)) {
    try {
      await markNoShow(id, { type: 'cron' }, { auto: true });
      results.autoNoShows++;
    } catch (err) {
      console.error(`Automatic no-show failed for booking ${id}:`, err);
      results.failed++;
    }
  }

  // ─── 3a2: Round reader claims left 10 minutes are settled from Stripe first (re-review 2026-11-30) ──
  // A reader payment that went through is recorded (the round is paid, so never a no-show); an unpaid one is
  // cancelled and released. Any claim still left after this is treated as a payment in progress by 3b2 and 3c.
  const readerClaimsSettled = await settleStaleRoundReaders(now);

  // ─── 3b2: End-of-day no-show (NS-MIDNIGHT, Cam 2026-11-30) ────────────────────
  // "At midnight at the end of the day anyone who has not checked in or paid for
  // that day is marked a no show and is charged that fee." Once the course's
  // local date has passed the tee date, every booking still open from that day
  // and covered by the rule (the golfer agreed to /terms v2026-12-01, the Dec 1 version, or the
  // course entered it) is marked here, then charged by 3c in this same run.
  // Which bookings: dueDayEndNoShows() in lib/no-show-fee (its exclusions are there).
  for (const id of await dueDayEndNoShows(now)) {
    try {
      if (await markNoShow(id, { type: 'cron' }, { auto: true, endOfDay: true })) results.dayEndNoShows++;
    } catch (err) {
      console.error(`End-of-day no-show failed for booking ${id}:`, err);
      results.failed++;
    }
  }

  // ─── 3c: No-show charges at the course's midnight (NS-EOD, Cam 2026-10-06) ───
  // A mark only flags the booking. Once the course's local date has passed the
  // tee date, every booking still flagged and never checked in is charged —
  // so a late group checked in before midnight is never charged at all.
  // NS-CHARGED-EMAIL (Cam 2026-12-01): once the charge has gone through, the golfer gets one email with the total
  // (lib/no-show-charged-email: only when money was taken, once per Stripe charge, never throws, so it never touches the charge).
  for (const id of await dueNoShowCharges(now)) {
    try {
      const charged = await chargeNoShow(id);
      results.noShowCharges++;
      if ((await emailNoShowCharge(id, charged)) === 'sent') results.noShowEmails++;
    } catch (err) {
      console.error(`No-show charge failed for booking ${id}:`, err);
      results.failed++;
    }
  }

  // ─── 3d: NS-HEADSUP — about 9pm course time, tell the course which groups midnight will charge ──
  // Once per course per day, only when there is at least one (lib/no-show-heads-up). Never throws.
  const noShowHeadsUps = await sendNoShowHeadsUps(now);

  // ─── 4: Agreement PDFs that never made it to storage ─────────────────────────
  let agreementPdfs = { tried: 0, stored: 0, followups: 0 };
  try { agreementPdfs = await retryMissingAgreementPdfs(); } catch (err) { console.error('Agreement PDF retry failed:', err); }

  // ─── 5: Day-0 notice of an agreement bump (AG-3) — idempotent via noticeSentAt ───
  let agreementNotices = { versions: 0, notified: 0, failed: 0 };
  try { agreementNotices = await sendAgreementBumpNotices(now); } catch (err) { console.error('Agreement bump notices failed:', err); }

  // ─── 6: SC-3 §3 — call reminders, 24 h out, once per call ─────────────────────
  let callReminders = { due: 0, sent: 0, failed: 0, skipped: 0 };
  try { callReminders = await sendCallReminders(now); } catch (err) { console.error('Call reminders failed:', err); }

  // ─── 6b: holds owed back to golfers who have since paid, whose refund failed — the same refund, tried again ──
  // (lib/hold-back: on the course's account, same idempotency key; a hold already given back is never touched.)
  let holdRefundsRetried = { refunded: 0, failed: 0, deferred: 0 };
  try { holdRefundsRetried = await retryOwedHoldRefunds(now); } catch (err) { console.error('Hold refund retry failed:', err); }

  // ─── 7: W2-7 part B — record sales tax for paid pro-shop sales still missing it ──
  let shopTaxRecorded = 0;
  try { shopTaxRecorded = await recordPendingShopTax(); } catch (err) { console.error('Shop sales tax recording failed:', err); }
  // POS-3: and take refunded walk-up sales off it (after the recording above, which a reversal needs).
  let shopTaxReversed = 0;
  try { shopTaxReversed = await reversePendingShopRefundTax(); } catch (err) { console.error('Shop refund tax reversal failed:', err); }
  // W2-7 B2: and for paid rounds whose shop items carried sales tax.
  let roundShopTaxRecorded = 0;
  try { roundShopTaxRecorded = await recordPendingRoundShopTax(); } catch (err) { console.error('Round shop-item sales tax recording failed:', err); }
  // Memberships item 1: dues left on a card reader 10 minutes are settled from Stripe (a tap nobody watched is recorded).
  let duesReadersSettled = 0;
  try { duesReadersSettled = await settleStaleDuesReaders(); } catch (err) { console.error('Dues reader settle failed:', err); }
  // CONTRACT-PLANS (Cam 2026-12-17): a free trial whose month has ended moves to month-to-month (no bonus, cancel anytime).
  let trialsEnded = 0;
  try { trialsEnded = (await endTrials(now)).moved; } catch (err) { console.error('Ending trials failed:', err); }

  // ─── 8: AW-5 — the admin's urgent alerts (last: it only reads, and never blocks the steps above) ──
  const adminChecks = await runAdminChecks(now);

  // ALERTS-2: end expired tee time alerts and tell the rest about times opened since. Last, so
  // nothing above waits on it (never throws; sends capped per course).
  const teeTimeAlerts = await sweepTeeTimeAlerts(now);

  // ─── 9: CADDIE — delete our Caddie sessions older than a day (any course), ~60 s budget. LAST, after the admin
  // checks and tee time alerts, so even a slow Anthropic never holds those up. ──
  let caddieSessionsDeleted = 0;
  try {
    const config = caddieConfig();
    if (config.ok) {
      const { default: Anthropic } = await import('@anthropic-ai/sdk');
      // One try and 10 s per request (the SDK default is 10 minutes); the step also has its own ~60 s budget.
      const api = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0, timeout: 10_000 });
      caddieSessionsDeleted = (await cleanupOldSessions({ api, config, now: () => now })).deleted;
    }
  } catch (err) { console.error('Caddie cleanup failed:', err instanceof Error ? err.name : 'error'); }

  return NextResponse.json({ success: true, ...results, readerClaimsSettled, noShowHeadsUps, agreementPdfs, agreementNotices, callReminders, holdRefundsRetried, shopTaxRecorded, shopTaxReversed, roundShopTaxRecorded, duesReadersSettled, trialsEnded, teeTimeAlerts, caddieSessionsDeleted, adminChecks });
});
