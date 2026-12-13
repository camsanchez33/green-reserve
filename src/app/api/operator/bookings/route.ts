import { payLinkText, roundReceiptText } from '@/lib/sms-copy';
import { golferSendAllowed, SEND_CAP_MESSAGE, claimPayLinkSend, releasePayLinkSend, claimSendOnce, releaseSendOnce, JUST_SENT_RECEIPT_MESSAGE, sendDefinitelyRefused, JUST_SENT_MESSAGE } from '@/lib/send-caps';
import { hasSmsConsent } from '@/lib/sms-consent';
import { isNorthAmericanNumber, isFictionalNumber, smsConfigured } from '@/lib/twilio';
import { shortLink } from '@/lib/short-links';
import { SMS_NO_CONSENT_STAFF } from '@/lib/sms-consent-copy';
import { requireRegisterOpen } from '@/lib/register-open';
import { cashRefused } from '@/lib/takes-cash';
import { optInAndConfirm } from '@/lib/sms-consent';
import { setCheckoutExtras } from '@/lib/checkout-extras';
import { ensureShopTax } from '@/lib/round-shop-tax';
import { roundChargeCents } from '@/lib/shop';
import { splitBooking } from '@/lib/split-booking-db';
import { NextRequest, NextResponse } from 'next/server';
import { recordBookingEvent, teeTimeInstant, type EventActor } from '@/lib/booking-events';
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, can, requirePermission } from '@/lib/session';
import { eventActor, recorderOf } from '@/lib/actor';
import type { PermissionKey } from '@/lib/staff-permissions';
import { performCancellation } from '@/lib/cancel-booking';
import { performCheckIn } from '@/lib/checkin-booking';
import { sendBookingConfirmation, sendCheckInAvailableEmail, sendRoundReceiptLinkEmail, sendBookingModifiedEmail, isPlaceholderEmail } from '@/lib/email';
import { moveBooking } from '@/lib/move-booking';
import { setBookingResidents } from '@/lib/booking-residents';
import { refundRound, waiveLateFee } from '@/lib/staff-refund';
import { changePartySize } from '@/lib/change-party';
import { isPastIn, todayIn, payLinkOpensOn } from '@/lib/course-time';
import { randomUUID } from 'crypto';
import { refundSeparateAccessFee } from '@/lib/access-fee';
import { markNoShow, refundNoShowFee, roundPaid, noShowMarkOutcome } from '@/lib/no-show-fee';
import { sendSms, SmsNoConsentError } from '@/lib/twilio';
import { normalizePhone } from '@/lib/golfer-otp';
import { formatTeeTime } from '@/lib/format';
import { createCounterBooking, settleAtCounter } from '@/lib/counter-pay';
import { ringUpCash } from '@/lib/register';
import { noFeeReason, type CancelRecord } from '@/lib/cancel-fee-reason';
import { registerFor } from '@/lib/register-drawer';
import { BOOKING_ROUTE_ACTION, needsBookingApproval, useBookingApproval, recordApprovalResult, APPROVAL_NEEDED } from '@/lib/counter-approval';

/** Why sendSms() would refuse this number (AUDIT-1: US and Canada only; never the 555-01xx sample block), or null. */
function untextableNumber(to: string, what: string, instead: string): string | null {
  if (!isNorthAmericanNumber(to)) return `${what} can only be texted to US and Canadian numbers — ${instead}.`;
  if (isFictionalNumber(to)) return `That is a sample phone number (555-01xx) — no text was sent. ${instead[0].toUpperCase()}${instead.slice(1)}.`;
  return null;
}

// Used by both the Payments tab (all bookings, transaction ledger) and the
// Cancellations tab (status=cancelled) — one endpoint, filtered by query param.
/** Payments' played-rounds feed holds this many; the page says so when it is full (until the ledger rework). */
const PLAYED_CAP = 1000;

export async function GET(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // SP-A: the full ledger needs "See payments". A login with only "See
  // cancellations" gets what the Cancellations tab uses — confirmed and
  // cancelled bookings — with the payment amounts taken out (below).
  const seesPayments = can(session, 'money.payments');
  if (!seesPayments) { const denied = requirePermission(session, 'money.cancellations'); if (denied) return denied; }
  const asked = req.nextUrl.searchParams.get('status') || undefined;
  const status = seesPayments ? asked : (asked === 'cancelled' || asked === 'confirmed' ? asked : { in: ['confirmed', 'cancelled'] });
  const date = req.nextUrl.searchParams.get('date') || undefined;
  // Revamp 3 audit (Cam 2026-10-29): Payments lists rounds already played, newest
  // tee time first. The default feed (newest 200 made) was mostly future rounds,
  // so "Not paid yet · 12 groups" opened a list of 2.
  const played = seesPayments && !date && req.nextUrl.searchParams.get('played') === '1';
  const courseToday = played ? todayIn((await prisma.course.findUnique({ where: { id: session.courseId }, select: { timezone: true } }))?.timezone) : '';

  const bookings = await prisma.booking.findMany({
    where: {
      courseId: session.courseId,
      ...(status ? { status } : {}),
      ...(date ? { teeTime: { date } } : played ? { teeTime: { date: { lte: courseToday } } } : {}),
    },
    // SD-8 review (MEDIUM): this used to ship WHOLE booking rows to the
    // browser — up to 200 of them — including `checkInToken`, the bearer token
    // behind /checkin/[id]?token=... that triggers a real card charge, plus the
    // Stripe customer/payment-method/intent ids. None of it was rendered. The
    // relation was already select-ed; the booking itself never was.
    select: {
      id: true, golferName: true, golferEmail: true, golferPhone: true, players: true,
      appliedRate: true, greenFeeTotal: true, cartFeeTotal: true, cartSelected: true,
      rangeBallsTotal: true, accessFeeTotal: true, totalAmount: true,
      cancellationFeeTotal: true, holdKeptCents: true, cancellationFeeChargedAt: true, cancelledAt: true,
      checkedInAt: true, noShowAt: true, paymentStatus: true, status: true, createdAt: true,
      // Server-side only, for noFeeReason — stripped before the response.
      cancellationHoursAtBooking: true, source: true,
      teeTime: { select: { date: true, time: true, holes: true } },
    },
    orderBy: played ? [{ teeTime: { date: 'desc' } }, { teeTime: { time: 'desc' } }] : { createdAt: 'desc' },
    take: date ? undefined : played ? PLAYED_CAP : 200,
  });

  // SP-A: contact details only with "See golfer email and phone"; payment
  // amounts only with "See payments" (the late fee stays — it IS the cancellation).
  const contact = can(session, 'sheet.golfer_contact');
  // Cancellations say why no fee was kept, from what the cancel recorded (lib/cancel-fee-reason).
  const noFee = bookings.filter(b => b.status === 'cancelled' && b.paymentStatus !== 'cancellation_fee_charged');
  const [course, failed, cancelEvents] = noFee.length ? await Promise.all([
    prisma.course.findUnique({ where: { id: session.courseId }, select: { timezone: true, cancellationHours: true } }),
    prisma.paymentEvent.findMany({ where: { bookingId: { in: noFee.map(b => b.id) }, kind: 'charge_failed', detail: { startsWith: 'Late-cancellation fee' } }, select: { bookingId: true, detail: true } }),
    prisma.bookingEvent.findMany({ where: { bookingId: { in: noFee.map(b => b.id) }, type: 'booking_cancelled' }, select: { bookingId: true, metadata: true } }),
  ]) : [null, [], []];
  const failedDetail = new Map(failed.map(f => [f.bookingId, f.detail]));
  const record = new Map(cancelEvents.map(e => [e.bookingId, (e.metadata ?? {}) as CancelRecord]));
  return NextResponse.json(bookings.map(({ cancellationHoursAtBooking: _h, source: _s, ...b }, i) => {
    const rec = record.get(b.id) ?? null;
    const why = course && b.status === 'cancelled' && b.paymentStatus !== 'cancellation_fee_charged'
      ? (rec?.noShowFeeKept ? { noShowFeeKeptCents: rec.noShowFeeKept } : { noFeeReason: noFeeReason(bookings[i], course, rec, failedDetail.get(b.id) ?? null) ?? undefined })
      : {};
    return {
    ...b,
    ...why,
    ...(contact ? {} : { golferEmail: '', golferPhone: '' }),
    ...(seesPayments ? {} : { greenFeeTotal: 0, cartFeeTotal: 0, rangeBallsTotal: 0, accessFeeTotal: 0, totalAmount: 0 }),
    };
  }));
}

// Lets the operator cancel a booking on a golfer's behalf (e.g. a phone-call
// cancellation), or check a golfer in and charge them for their round —
// staff-side counterpart to the golfer's self-checkin link.
export async function PATCH(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id, action, paymentMethodId, checkedInPlayers: cipRaw, waiveFee: waiveRaw, via: viaRaw, newTeeTimeId, reprice, dryRun, residentPlayers, cashTenderedCents, amountCents, reason, newPlayers, membershipId, smsConsent, splitPlayers, splitName, splitPhone, thenCash, riders, balls, buckets, to: toRawIn, approval } = await req.json();
  const waiveFee = action === 'cancel' && waiveRaw === true;
  // SD-5: partial party — how many actually showed (1 .. players-1); absent = all.
  const cip = cipRaw == null ? undefined : Number(cipRaw);
  if (cip !== undefined && (!Number.isInteger(cip) || cip < 1)) return NextResponse.json({ error: 'Invalid headcount.' }, { status: 400 });
  // CASH-1: 'take_cash' (the old 'paid_offline' still arrives from open tabs — it is the same cash sale).
  const ACTIONS = ['cancel', 'checkin', 'no_show', 'still_coming', 'take_cash', 'paid_offline', 'send_pay_link', 'move', 'set_residents', 'refund_round', 'waive_late_fee', 'change_players', 'charge_account', 'split', 'send_receipt', 'set_extras'];
  if (!id || !ACTIONS.includes(action)) {
    return NextResponse.json({ error: 'Missing id or unsupported action' }, { status: 400 });
  }
  // SP-A: each counter action is its own permission.
  const NEEDS: Record<string, PermissionKey> = { cancel: 'sheet.cancel', checkin: 'sheet.checkin', no_show: 'sheet.no_show', still_coming: 'sheet.no_show', take_cash: 'sheet.counter_payment', paid_offline: 'sheet.counter_payment', send_pay_link: 'sheet.checkin', send_receipt: 'sheet.checkin', move: 'sheet.move', set_residents: 'sheet.counter_payment',
    // Revamp 3 dead end 14: refunding a paid round is its own permission; giving back a kept late fee is waiving it.
    refund_round: 'money.refund_rounds', waive_late_fee: 'sheet.waive_fee',
    // Dead end 19: a group's party size changes its price at the counter, like residents.
    change_players: 'sheet.counter_payment',
    // MEM-ACCT: the group's round on a member's account — paid at the counter, settled later.
    charge_account: 'sheet.counter_payment',
    // CART-3: who rides and the range-ball buckets change the group's price at the counter, like residents.
    set_extras: 'sheet.counter_payment',
    // SPLIT-1: paying separately changes the group's price at the counter, like a party-size change.
    split: 'sheet.counter_payment' };
  const deniedAction = requirePermission(session, NEEDS[action]);
  // SP-A: cancelling WITHOUT the late fee refunds a hold already taken — its own permission.
  const deniedWaive = waiveFee ? requirePermission(session, 'sheet.waive_fee') : null;
  // COUNTER-MODE part 4b (Cam 2026-12-08, "Yes, manager PIN"): at a counter that shows the tee sheet, a session without
  // the key(s) for cancel, no-show, undo no-show, a round refund or giving a late fee back may do it with a manager's
  // PIN: `approval` is the token POST /api/counter/approve gave for exactly this booking, action and terms, used once
  // right before the action (lib/counter-approval useBookingApproval). Without one: 403 { approvalNeeded: true }. Every
  // email login is checked exactly as before (requirePermission above); the money moves through the same code.
  const approvalAction = deniedAction || deniedWaive ? BOOKING_ROUTE_ACTION[action] : undefined;
  const viaApproval = !!approvalAction && needsBookingApproval(session, approvalAction, waiveFee);
  if ((deniedAction || deniedWaive) && !viaApproval) return (deniedAction ?? deniedWaive)!;
  if (viaApproval && typeof approval !== 'string') return NextResponse.json({ error: APPROVAL_NEEDED, approvalNeeded: true }, { status: 403 });
  let approvalId: string | null = null;
  /** Part 4b: use the manager's approval now (right before the action); a NextResponse when it doesn't hold. */
  const useApprovalNow = async (): Promise<NextResponse | null> => {
    if (!viaApproval || !approvalAction) return null;
    const a = await useBookingApproval(session, approval, approvalAction, id, { amountCents, waiveFee });
    if (!a.ok) return NextResponse.json({ error: a.error, approvalNeeded: true }, { status: a.status });
    approvalId = a.approvalId;
    return null;
  };
  const approvalDone = async () => { if (approvalId) await recordApprovalResult(approvalId, id); };

  const booking = await prisma.booking.findUnique({ where: { id }, select: { courseId: true, status: true, paymentStatus: true, noShowAt: true, players: true, cancellationFeeChargeId: true, teeTime: { select: { date: true, time: true } }, course: { select: { timezone: true, stripeAccountId: true } }, totalAmount: true, checkedInPlayers: true } });
  if (!booking || booking.courseId !== session.courseId) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  // SD-5 lifecycle — recorded, never inferred:
  //   no_show      the counter says the group never arrived; the booking stays
  //                confirmed so the fee cron treats it exactly as before.
  //   still_coming clears a no-show marked in error.
  //   paid_offline the group paid at the counter (walk-ins, phone bookings, a
  //                declined card settled in cash) — checked in, no Stripe
  //                charge, and never counted as platform-collected.
  // FB-3 (Cam 2026-09-29): a no-show or a counter-paid round never reaches the
  // check-in charge that carries GreenReserve's $1.50/player, so the fee is
  // charged on its own (lib/access-fee.ts) — for a no-show, at the course's
  // midnight (hourly cron, NS-EOD). The staff action never waits
  // on it or fails because of it — the tee sheet is told what happened.
  const actorName = session.actorLabel;
  // EV-1: every counter action below is DB-only, so its event is written in the
  // same transaction as the state change.
  const staff: EventActor = eventActor(session);
  // ACT-1 (PLATFORM_ROADMAP_SPEC §2): move the group to another tee time.
  // `dryRun` returns what the move would do (price both ways, whether the new
  // time's free-cancellation window has closed) so the sheet can show it
  // before Confirm. The price is kept unless staff ask for the new time's rate.
  // RES-1: how many of the group are residents (they showed their card).
  // SPLIT-1 (Cam 2026-11-02, "they all want to pay separately … seamless"): split players off
  // into their own booking (lib/split-booking-db); with thenCash, take their cash in the same
  // request — the same register cash sale as Take cash.
  if (action === 'split') {
    // DRAWER-1: split + cash needs the register open — refuse before splitting anything.
    // Takes cash off: refused before splitting — a split can refund a hold share by card, so it must not run for cash that will be refused.
    if (thenCash === true) { const off = await cashRefused(session.courseId, (await registerFor(session)).drawer); if (off) return NextResponse.json({ error: off, cashOff: true }, { status: 409 }); }
    if (thenCash === true) { const closed = await requireRegisterOpen(session.courseId, 'payments', (await registerFor(session))); if (closed) return NextResponse.json({ error: closed, registerClosed: true }, { status: 409 }); }
    const r = await splitBooking(session.courseId, id, Number(splitPlayers), { name: typeof splitName === 'string' ? splitName : '', phone: typeof splitPhone === 'string' ? splitPhone : '', actor: staff });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    if (thenCash !== true) return NextResponse.json({ success: true, newBookingId: r.newBookingId, leaveCents: r.leaveCents, keepCents: r.keepCents, fee: r.note });
    const cash = await ringUpCash(session.courseId, { lines: [], bookingIds: [r.newBookingId], walkIns: [], cashTenderedCents, soldBy: session.actorLabel, actor: staff, drawer: (await registerFor(session)).drawer });
    // The split stands either way; a refused cash sale leaves the new group on the sheet, owing.
    if (!cash.ok) return NextResponse.json({ success: true, newBookingId: r.newBookingId, leaveCents: r.leaveCents, keepCents: r.keepCents, cashError: cash.error, fee: r.note });
    if (cash.value.skipped.length) return NextResponse.json({ success: true, newBookingId: r.newBookingId, leaveCents: r.leaveCents, keepCents: r.keepCents, cashError: cash.value.skipped.join(' '), fee: r.note });
    return NextResponse.json({ success: true, newBookingId: r.newBookingId, leaveCents: r.leaveCents, keepCents: r.keepCents, saleId: cash.value.sale.id, totalCents: cash.value.sale.totalCents, fee: [r.note, cash.value.notes.join(' ')].filter(Boolean).join(' ') || null });
  }
  if (action === 'change_players') {
    const n = Number(newPlayers);
    if (!Number.isInteger(n) || n < 1 || n > 8) return NextResponse.json({ error: 'Players must be 1 to 8.' }, { status: 400 });
    try {
      const r = await changePartySize(id, n, { by: 'staff', courseId: session.courseId, actor: staff });
      return NextResponse.json({ ok: true, ...r });
    } catch (err) {
      const e = err as { code?: string; max?: number; msg?: string };
      const words: Record<string, [number, string]> = {
        INVALID: [404, 'Not found'],
        NOT_CONFIRMED: [409, 'This group is checked in or cancelled — its party can’t change now.'],
        PAID: [409, 'This round is paid or being paid, or its hold was taken — refund or move it instead.'],
        STARTED: [409, 'This group is marked a no-show. Use “Undo no-show” first.'],
        SAME: [409, `The group is already ${n}.`],
        SIZE: [400, e.msg ?? 'That group size isn’t allowed on this round.'],
        FULL: [409, `Only ${e.max ?? 0} spot${e.max === 1 ? '' : 's'} left on this time.`],
        P2034: [409, 'The time just changed — try again.'],
      };
      const w = e.code ? words[e.code] : undefined;
      if (w) return NextResponse.json({ error: w[1] }, { status: w[0] });
      throw err;
    }
  }
  if (action === 'refund_round' || action === 'waive_late_fee') {
    { const no = await useApprovalNow(); if (no) return no; }
    const r = action === 'refund_round'
      ? await refundRound(session.courseId, id, { amountCents, reason, actorName, actor: staff })
      : await waiveLateFee(session.courseId, id, { reason, actorName, actor: staff });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    await approvalDone();
    return NextResponse.json(r);
  }
  if (action === 'set_extras') {
    const r = await setCheckoutExtras(session.courseId, id, { riders, balls, buckets }, staff);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    // RANGE-TAX: the round's buckets are taxed with its items — quote now so the sheet shows what checkout will take
    // (a quote Stripe can't give now is made again before any charge).
    if (buckets !== undefined) await ensureShopTax(id);
    return NextResponse.json(r);
  }
  if (action === 'set_residents') {
    const r = await setBookingResidents(session.courseId, id, residentPlayers, staff);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json(r);
  }
  if (action === 'move') {
    if (typeof newTeeTimeId !== 'string' || !newTeeTimeId) return NextResponse.json({ error: 'Pick a tee time to move to.' }, { status: 400 });
    const r = await moveBooking({ bookingId: id, newTeeTimeId, courseId: session.courseId, pricing: reprice === true ? 'new_slot' : 'keep', actor: staff, allowCheckedIn: true, dryRun: dryRun === true });
    if (!r.ok) return NextResponse.json({ error: r.message, code: r.code }, { status: r.code === 'NOT_FOUND' ? 404 : 409 });
    const seesPay = can(session, 'money.payments');
    const view = {
      ok: true, dryRun: dryRun === true, to: r.to, players: r.players, cutoffPassed: r.cutoffPassed, holdDue: r.holdDueCents > 0, priceChanged: r.priceChanged, checkedIn: r.checkedIn,
      ...(seesPay ? { totals: r.totals, newSlotTotals: r.newSlotTotals, holdDueCents: r.holdDueCents } : {}),
    };
    if (dryRun === true) return NextResponse.json(view);
    // Tell the golfer. Never fails the move — the sheet is told instead.
    let emailed: boolean | null = null;
    const moved = await prisma.booking.findUnique({ where: { id }, include: { teeTime: { select: { date: true, time: true, holes: true, product: { select: { label: true } } } }, course: { select: { name: true, slug: true } } } });
    if (moved && !isPlaceholderEmail(moved.golferEmail)) {
      emailed = await sendBookingModifiedEmail({
        golferName: moved.golferName, golferEmail: moved.golferEmail, courseName: moved.course.name, courseSlug: moved.course.slug,
        date: moved.teeTime.date, time: moved.teeTime.time, holes: moved.teeTime.holes, productLabel: moved.teeTime.product?.label ?? null,
        players: moved.players, greenFeeTotal: moved.greenFeeTotal, cartFeeTotal: moved.cartFeeTotal, rangeBallsTotal: moved.rangeBallsTotal,
        accessFeeTotal: moved.accessFeeTotal, totalAmount: moved.totalAmount, bookingId: moved.id, checkInToken: moved.checkInToken,
        shopTotalCents: moved.shopTotalCents, shopFeeCents: moved.shopFeeCents, shopTaxCents: moved.shopTaxCents,
        checkedIn: r.checkedIn,
      }).then(() => true, (err) => { console.error(JSON.stringify({ ev: 'move.email.fail', bookingId: id, error: err instanceof Error ? err.message : String(err) })); return false; });
    }
    return NextResponse.json({ ...view, emailed });
  }

  const evBase = { bookingId: id as string, courseId: booking.courseId, actor: staff, teeTimeAt: teeTimeInstant(booking.course.timezone, booking.teeTime.date, booking.teeTime.time) };
  // SP-B (Cam 2026-10-05: "push them to the pay link"): a golfer who booked
  // without a card pays through their check-in link — the round and
  // GreenReserve's fee in one charge — rather than at the counter, where the
  // fee can't be collected. Staff can (re)send that link from the sheet.
  if (action === 'send_pay_link') {
    // PAY-1 (Cam 2026-10-06: "the text link with apple pay"): the counter can
    // TEXT the link — the golfer standing there pays on their own phone (Apple
    // Pay / Google Pay / card), nobody types a card. Counter and phone bookings
    // ('manual') qualify too; one booked without an email has no token yet, so
    // it gets one here.
    const via = viaRaw === 'sms' ? 'sms' : 'email';
    const b = await prisma.booking.findUnique({ where: { id }, select: { golferName: true, golferEmail: true, golferPhone: true, checkInToken: true, status: true, totalAmount: true, shopTotalCents: true, shopFeeCents: true, shopTaxCents: true, accessFeeTotal: true, feePaidCents: true, course: { select: { name: true, timezone: true } }, teeTime: { select: { date: true, time: true } } } });
    if (!b || b.status !== 'confirmed') return NextResponse.json({ error: 'Only a confirmed booking can be sent a pay link.' }, { status: 409 });
    // Launch walk (Cam 2026-10-31): the pay link opens on the round's day — a link sent earlier wouldn't work yet.
    if (payLinkOpensOn(b.course.timezone, b.teeTime.date)) return NextResponse.json({ error: 'The pay link opens on the day of the round — send it then, or take payment at the counter.' }, { status: 409 });
    // PRICE-3: a group that owes nothing (fully on a round pack) is checked in, not sent a $0 link.
    if (roundChargeCents(b) === 0) return NextResponse.json({ error: 'This group owes nothing — check them in.' }, { status: 409 });
    if (via === 'sms') {
      const digits = (b.golferPhone || '').replace(/\D/g, '');
      if (digits.length < 10) return NextResponse.json({ error: 'There’s no mobile number on this booking — take payment at the counter.' }, { status: 409 });
      let token = b.checkInToken;
      if (!token) {
        token = randomUUID();
        await prisma.booking.update({ where: { id }, data: { checkInToken: token } });
      }
      const to = normalizePhone(b.golferPhone);
      // Texts not set up: say so first, as sendSms() would, and count nothing — never ask staff to read the
      // consent script for a text that can't go (PAY-1: the send fails loudly, 502).
      if (!smsConfigured()) return NextResponse.json({ error: 'The text didn’t send (Text messages are not set up (Twilio)) — try email, or take payment at the counter.' }, { status: 502 });
      // A number sendSms() would refuse (outside the US and Canada, or 555-01xx): say so now, before the consent
      // ask, any send is counted or any consent is recorded.
      const badNumber = untextableNumber(to, 'Pay links', 'email it instead, or take payment at the counter');
      if (badNumber) return NextResponse.json({ error: badNumber }, { status: 400 });
      // No consent yet and none given now: the "ask them" answer, before a send is counted (so the retry with
      // consent isn't counted twice).
      if (smsConsent !== 'verbal' && !(await hasSmsConsent(to))) return NextResponse.json({ error: SMS_NO_CONSENT_STAFF, needsConsent: true }, { status: 409 });
      // DUPLICATE-GUARD (Build 2026-12-08): the same pay link texted seconds ago is refused before anything is
      // counted, recorded or sent. A text that definitely didn't go gives the claim back (finally, below); one whose
      // fate is unknown (a timeout, a dropped connection) keeps it, so a fast retry can't text twice.
      const claim = await claimPayLinkSend(id, 'sms');
      if (!claim) return NextResponse.json({ error: JUST_SENT_MESSAGE, code: 'just_sent' }, { status: 409 });
      let keep = false;
      try {
        // Audit 2026-11-24 M11: capped per booking, per number and per course (lib/send-caps).
        if (!(await golferSendAllowed({ courseId: session.courseId, bookingId: id, kind: 'pay_link', via: 'sms', to }))) return NextResponse.json({ error: SEND_CAP_MESSAGE }, { status: 429 });
        const url = `${process.env.NEXT_PUBLIC_URL}/checkin/${id}?token=${token}`;
        // SMS-1: staff read the script and the golfer said yes — record it (verbal) before the link goes.
        if (smsConsent === 'verbal') await optInAndConfirm(to, { method: 'verbal', courseId: session.courseId, bookingId: id, recordedBy: recorderOf(session) });
        const link = await shortLink('p', url, { courseId: session.courseId });
        try {
          // Every non-code text carries the opt-out line (legal rewrite 2026-10-19).
          await sendSms(to, payLinkText(b.course.name, formatTeeTime(b.teeTime.time), link, roundChargeCents(b)), { kind: 'pay_link_text', bookingId: id });
        } catch (err) {
          keep = !sendDefinitelyRefused(err);
          if (err instanceof SmsNoConsentError) return NextResponse.json({ error: SMS_NO_CONSENT_STAFF, needsConsent: true }, { status: 409 });
          const why = err instanceof Error ? err.message : 'SMS error';
          return NextResponse.json({ error: keep
            ? `We couldn’t confirm the text went (${why}). Wait two minutes before sending it again, or take payment at the counter.`
            : `The text didn’t send (${why}) — try email, or take payment at the counter.` }, { status: 502 });
        }
        keep = true;
      } finally {
        if (!keep) await releasePayLinkSend(claim);
      }
      return NextResponse.json({ success: true, sentTo: `${to.slice(0, -4).replace(/\d/g, '•')}${to.slice(-4)}` });
    }
    if (!b.checkInToken) return NextResponse.json({ error: 'This booking has no pay link — check them in at the counter.' }, { status: 409 });
    if (!b.golferEmail || isPlaceholderEmail(b.golferEmail)) return NextResponse.json({ error: 'There’s no email on this booking to send the link to — check them in at the counter.' }, { status: 409 });
    // DUPLICATE-GUARD: as the text above — the same pay link emailed seconds ago is refused before anything goes.
    const claim = await claimPayLinkSend(id, 'email');
    if (!claim) return NextResponse.json({ error: JUST_SENT_MESSAGE, code: 'just_sent' }, { status: 409 });
    let keep = false;
    try {
      if (!(await golferSendAllowed({ courseId: session.courseId, bookingId: id, kind: 'pay_link', via: 'email', to: b.golferEmail }))) return NextResponse.json({ error: SEND_CAP_MESSAGE }, { status: 429 });
      try {
        await sendCheckInAvailableEmail({ golferName: b.golferName, golferEmail: b.golferEmail, courseName: b.course.name, date: b.teeTime.date, time: b.teeTime.time, bookingId: id, checkInToken: b.checkInToken });
      } catch (err) {
        keep = !sendDefinitelyRefused(err);
        const why = err instanceof Error ? err.message : 'email error';
        return NextResponse.json({ error: keep
          ? `We couldn’t confirm the pay link went (${why}). Wait two minutes before sending it again, or check them in at the counter.`
          : `The pay link didn’t send (${why}) — try again or check them in at the counter.` }, { status: 502 });
      }
      keep = true;
    } finally {
      if (!keep) await releasePayLinkSend(claim);
    }
    return NextResponse.json({ success: true, sentTo: b.golferEmail });
  }
  // RECEIPT-1 (Cam 2026-11-08): after they pay — Print (the receipt page, which prints), Text or Email the receipt.
  // Only for a round that has been paid; a text goes only to a number that agreed (SMS-1, sendSms refuses others).
  if (action === 'send_receipt') {
    const via = viaRaw === 'sms' ? 'sms' : viaRaw === 'print' ? 'print' : 'email';
    const b = await prisma.booking.findUnique({ where: { id }, select: { golferName: true, golferEmail: true, golferPhone: true, checkInToken: true, status: true, paymentStatus: true, roundChargedCents: true, course: { select: { name: true } }, teeTime: { select: { date: true, time: true } } } });
    const paid = !!b && b.paymentStatus !== 'refunded' && (b.status === 'completed' || ['paid', 'paid_offline', 'on_account'].includes(b.paymentStatus));
    if (!b || !paid) return NextResponse.json({ error: 'A receipt is for a round that’s been paid.' }, { status: 409 });
    let token = b.checkInToken;
    if (!token) {
      token = randomUUID();
      await prisma.booking.update({ where: { id }, data: { checkInToken: token } });
    }
    const url = `${process.env.NEXT_PUBLIC_URL}/receipt/${id}?token=${token}`;
    if (via === 'print') return NextResponse.json({ success: true, url: `/receipt/${id}?token=${token}&print=1` });
    const toRaw = typeof toRawIn === 'string' ? toRawIn.trim().slice(0, 200) : '';
    if (via === 'sms') {
      const phone = toRaw || b.golferPhone || '';
      if (phone.replace(/\D/g, '').length < 10) return NextResponse.json({ error: 'Enter a mobile number for the receipt.' }, { status: 400 });
      const to = normalizePhone(phone);
      if (!smsConfigured()) return NextResponse.json({ error: 'The text didn’t send (Text messages are not set up (Twilio)) — try email or print it.' }, { status: 502 });
      const badNumber = untextableNumber(to, 'Receipts', 'email it instead or print it');
      if (badNumber) return NextResponse.json({ error: badNumber }, { status: 400 });
      if (smsConsent !== 'verbal' && !(await hasSmsConsent(to))) return NextResponse.json({ error: SMS_NO_CONSENT_STAFF, needsConsent: true }, { status: 409 });
      // DUP-GUARD-2 (Cam 2026-12-11): the same receipt texted to the same number seconds ago is refused before anything
      // is counted, recorded or sent, as the pay link above (lib/send-caps claimSendOnce).
      const claim = await claimSendOnce('receipt', id, 'sms', to);
      if (!claim) return NextResponse.json({ error: JUST_SENT_RECEIPT_MESSAGE, code: 'just_sent' }, { status: 409 });
      let keep = false;
      try {
        // Audit 2026-11-24 M11: checked before the verbal consent is recorded, so a refused send records nothing.
        if (!(await golferSendAllowed({ courseId: session.courseId, bookingId: id, kind: 'receipt', via: 'sms', to }))) return NextResponse.json({ error: SEND_CAP_MESSAGE }, { status: 429 });
        if (smsConsent === 'verbal') await optInAndConfirm(to, { method: 'verbal', courseId: session.courseId, bookingId: id, recordedBy: recorderOf(session) });
        try {
          await sendSms(to, roundReceiptText(b.course.name, await shortLink('r', url, { courseId: session.courseId }), b.roundChargedCents), { kind: 'round_receipt_text', bookingId: id });
        } catch (err) {
          keep = !sendDefinitelyRefused(err);
          if (err instanceof SmsNoConsentError) return NextResponse.json({ error: SMS_NO_CONSENT_STAFF, needsConsent: true }, { status: 409 });
          const why = err instanceof Error ? err.message : 'SMS error';
          return NextResponse.json({ error: keep
            ? `We couldn’t confirm the text went (${why}). Wait two minutes before sending it again, or print it.`
            : `The text didn’t send (${why}) — try email or print it.` }, { status: 502 });
        }
        keep = true;
      } finally {
        if (!keep) await releaseSendOnce(claim);
      }
      return NextResponse.json({ success: true, sentTo: `${to.slice(0, -4).replace(/\d/g, '•')}${to.slice(-4)}` });
    }
    const email = (toRaw || b.golferEmail || '').toLowerCase();
    if (!email || isPlaceholderEmail(email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: 'Enter an email for the receipt.' }, { status: 400 });
    // DUP-GUARD-2: as the text above — the same receipt emailed to the same address seconds ago is refused.
    const claim = await claimSendOnce('receipt', id, 'email', email);
    if (!claim) return NextResponse.json({ error: JUST_SENT_RECEIPT_MESSAGE, code: 'just_sent' }, { status: 409 });
    let keep = false;
    try {
      if (!(await golferSendAllowed({ courseId: session.courseId, bookingId: id, kind: 'receipt', via: 'email', to: email }))) return NextResponse.json({ error: SEND_CAP_MESSAGE }, { status: 429 });
      try {
        await sendRoundReceiptLinkEmail({ golferName: b.golferName, to: email, courseName: b.course.name, date: b.teeTime.date, time: formatTeeTime(b.teeTime.time), bookingId: id, checkInToken: token });
      } catch (err) {
        keep = !sendDefinitelyRefused(err);
        const why = err instanceof Error ? err.message : 'email error';
        return NextResponse.json({ error: keep
          ? `We couldn’t confirm the receipt went (${why}). Wait two minutes before sending it again, or print it.`
          : `The receipt didn’t send (${why}) — try again or print it.` }, { status: 502 });
      }
      keep = true;
    } finally {
      if (!keep) await releaseSendOnce(claim);
    }
    return NextResponse.json({ success: true, sentTo: email });
  }
  if (action === 'no_show') {
    if (booking.status !== 'confirmed') return NextResponse.json({ error: 'Only a confirmed booking can be marked a no-show.' }, { status: 409 });
    if (roundPaid(booking)) return NextResponse.json({ error: 'This round is already paid, so it can’t be a no-show. Check the group in instead.' }, { status: 409 });
    // Review: a no-show now costs the golfer the booking fee, so it can only be
    // recorded once the tee time has actually passed.
    if (!isPastIn(booking.course.timezone, booking.teeTime.date, booking.teeTime.time)) {
      return NextResponse.json({ error: 'You can mark a no-show once their tee time has passed.' }, { status: 409 });
    }
    // NS-EOD: the mark only flags the booking; any no-show charge is taken at
    // the course's midnight if they still haven't checked in (lib/no-show-fee).
    { const no = await useApprovalNow(); if (no) return no; }
    await markNoShow(id, staff, { actorName });
    await approvalDone();
    // Tee audit 27: a past day's midnight has gone — the hourly run takes the charge on its next pass.
    // Tee audit 27: today → at midnight; a past day → the next hourly run; older than that run scans → never.
    const outcome = noShowMarkOutcome(booking.teeTime.date, booking.course.timezone, new Date());
    return NextResponse.json({ success: true, noShowAt: new Date().toISOString(), fee: outcome === 'never'
      ? 'Marked a no-show. The hourly charge no longer reaches that day, so no no-show charge is taken.'
      : outcome === 'next_hour'
      ? 'Marked a no-show. Any no-show charge is taken within the hour — “Undo no-show” before then cancels it.'
      : 'Marked a no-show. Any no-show charge is taken at midnight if they still haven’t checked in — “Undo no-show” or checking them in before then cancels it.' });
  }
  if (action === 'still_coming') {
    // G14 (review ledger): only a confirmed booking flagged a no-show has
    // no-show charges to give back — never a cancelled one's kept fees.
    if (booking.status !== 'confirmed' || !booking.noShowAt) return NextResponse.json({ error: 'This booking isn’t marked a no-show.' }, { status: 409 });
    { const no = await useApprovalNow(); if (no) return no; }
    await prisma.$transaction(async (tx) => {
      await tx.booking.update({ where: { id }, data: { noShowAt: null } });
      // Only a real reversal is an event — clearing a mark that was never set is not.
      if (booking.noShowAt) await recordBookingEvent(tx, { ...evBase, type: 'no_show_cleared', playerCount: booking.players });
    });
    // The no-show charges were taken in error — they are here after all.
    const r = await refundSeparateAccessFee(id, 'no-show marked in error (no-show undone)', 'operator', actorName);
    const c = await refundNoShowFee(id, actorName); // SP-B: the course's no-show fee too
    const notes = [r.ok ? null : `The booking fee could not be refunded (${r.error}) — GreenReserve will follow up.`, c.ok ? null : `The no-show fee could not be refunded (${c.error}) — refund it from Stripe.`].filter(Boolean);
    await approvalDone();
    return NextResponse.json({ success: true, ...(notes.length ? { fee: notes.join(' ') } : {}) });
  }
  if (action === 'charge_account') {
    // MEM-ACCT (Cam 2026-10-30): the whole group — the member's guests included — on one member's
    // account, checked in like cash at the counter (lib/counter-pay settleAtCounter).
    if (typeof membershipId !== 'string' || !membershipId) return NextResponse.json({ error: 'Pick the member whose account it goes on.' }, { status: 400 });
    const r = await settleAtCounter(session.courseId, id, { actor: staff, actorName, checkedInPlayers: cip, onAccount: { membershipId } });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json({ success: true, amountCents: r.amountCents, fee: r.note });
  }
  if (action === 'take_cash' || action === 'paid_offline') {
    // DRAWER-1 (Cam 2026-11-09): no cash goes in a drawer that isn't open.
    // Part 4b: the session's own register (a counter's drawer, or the course's).
    { const closed = await requireRegisterOpen(session.courseId, 'payments', (await registerFor(session))); if (closed) return NextResponse.json({ error: closed, registerClosed: true }, { status: 409 }); }
    // CASH-1 (Cam 2026-10-25: "can't just be paid at counter — it's either paid online
    // or rung up in store"): cash for a group is a register cash sale of its round —
    // checked in, paid, one receipt, and the close-out counts it exactly.
    const r = await ringUpCash(session.courseId, {
      lines: [], bookingIds: [id], walkIns: [], headcounts: cip !== undefined ? { [id]: cip } : undefined,
      cashTenderedCents, soldBy: session.actorLabel, actor: staff, drawer: (await registerFor(session)).drawer,
    });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    if (r.value.skipped.length) return NextResponse.json({ error: r.value.skipped.join(' ') }, { status: 409 });
    return NextResponse.json({ success: true, saleId: r.value.sale.id, totalCents: r.value.sale.totalCents, cashTenderedCents: r.value.sale.cashTenderedCents, fee: r.value.notes.join(' ') || null });
  }

  if (action === 'cancel') { const no = await useApprovalNow(); if (no) return no; }
  const result = action === 'cancel'
    ? await performCancellation(id, staff, waiveFee ? { waiveFee: true } : {})
    : await performCheckIn(id, staff, { ...(paymentMethodId ? { externalPaymentMethodId: paymentMethodId } : {}), ...(cip !== undefined ? { checkedInPlayers: cip } : {}) });
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status });
  if (action === 'cancel') await approvalDone();
  return NextResponse.json(result);
}

// SD-5: a walk-in or phone booking entered at the counter — the biggest
// functional gap the site already promised. Staff can do this (they run the
// sheet). Standard rates from the tee time; pays at the counter
// (paymentStatus 'manual'); optional confirmation email; "check in now" marks
// the group arrived and paid offline in the same step.
export async function POST(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const deniedWalkIn = requirePermission(session, 'sheet.walkin'); // SP-A
  if (deniedWalkIn) return deniedWalkIn;
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }); }

  const checkInNow = body.checkInNow === true;
  if (checkInNow) { const d = requirePermission(session, 'sheet.counter_payment'); if (d) return d; } // SP-A: checked in = paid at the counter
  const golferName = String(body.golferName ?? '').trim().slice(0, 120);
  const golferEmail = String(body.golferEmail ?? '').trim().toLowerCase().slice(0, 200);
  const players = Number(body.players);
  // DRAWER-1: "paying cash now" needs the register open — refuse before the booking is made.
  // Takes cash off: likewise refused before the booking is made.
  if (checkInNow) { const off = await cashRefused(session.courseId, (await registerFor(session)).drawer); if (off) return NextResponse.json({ error: off, cashOff: true }, { status: 409 }); }
  if (checkInNow) { const closed = await requireRegisterOpen(session.courseId, 'payments', (await registerFor(session))); if (closed) return NextResponse.json({ error: closed, registerClosed: true }, { status: 409 }); }
  // One place for a counter booking (lib/counter-pay) — the register calls it too.
  const made = await createCounterBooking(session.courseId, {
    teeTimeId: String(body.teeTimeId ?? ''), golferName, golferEmail, golferPhone: String(body.golferPhone ?? ''),
    players, cartSelected: body.cartSelected === true, source: body.source === 'phone' ? 'phone' : 'walk_in', late: body.late === true,
    rate: typeof body.rate === 'string' ? body.rate : undefined,
    promoCode: typeof body.promoCode === 'string' ? body.promoCode : undefined,
    // DUPLICATE-GUARD (Build 2026-12-08): the same booking made in the last two minutes is refused (409
    // duplicate_booking) unless staff chose "Add it anyway" (allowDuplicate: two real groups can share a name).
    // An assistant confirm card can never carry allowDuplicate (lib/birdie/proposal-types BODY_RULES).
    refuseRepeat: body.allowDuplicate !== true,
  }, eventActor(session));
  if (!made.ok) return NextResponse.json({ error: made.error, ...(made.code ? { code: made.code } : {}) }, { status: made.status });
  // SMS-1: the golfer said yes to texts when staff read them the script.
  if (body.smsConsent === 'verbal' && String(body.golferPhone ?? '').trim()) await optInAndConfirm(String(body.golferPhone), { method: 'verbal', courseId: session.courseId, bookingId: made.id, recordedBy: recorderOf(session) });
  // CASH-1: "paying cash now" — the booking is made, then its round is rung up in cash.
  if (checkInNow) {
    const cash = await ringUpCash(session.courseId, { lines: [], bookingIds: [made.id], walkIns: [], soldBy: session.actorLabel, actor: eventActor(session), drawer: (await registerFor(session)).drawer });
    if (!cash.ok || cash.value.skipped.length) {
      const failed = !cash.ok ? cash.error : cash.value.skipped.join(' ');
      return NextResponse.json({ success: true, bookingId: made.id, emailSent: null, cashError: `The group is booked, but the cash wasn’t recorded: ${failed} Take cash from their card on the tee sheet.` }, { status: 207 });
    }
    return NextResponse.json({ success: true, bookingId: made.id, emailSent: null, saleId: cash.value.sale.id, totalCents: cash.value.sale.totalCents });
  }
  const { greenFeeTotal, cartFeeTotal, totalAmount } = made;
  const accessFeeTotal = 0;
  const claimed = { id: made.id, checkInToken: made.checkInToken };
  const teeTime = { ...made.teeTime, course: made.course };

  let emailSent: boolean | null = null;
  // A walk-in who already played gets no confirmation (it would offer free cancellation
  // for a finished round); staff send the pay link from the card if they still owe.
  if (golferEmail && !checkInNow && body.late !== true) {
    try {
      await sendBookingConfirmation({
        golferName, golferEmail, courseName: teeTime.course.name,
        courseAddress: [teeTime.course.address, teeTime.course.city, teeTime.course.state].filter(Boolean).join(', '),
        courseSlug: teeTime.course.slug,
        date: teeTime.date, time: teeTime.time, players, holes: teeTime.holes,
        greenFeeTotal, cartFeeTotal, accessFeeTotal, totalAmount,
        bookingId: claimed.id, appliedRate: made.appliedRate, // the rate staff picked (resident, senior, a tier, a pack)
        cancellationHours: teeTime.course.cancellationHours,
        confirmationNote: teeTime.course.confirmationNote,
        parts: teeTime.course.confirmationParts,
        checkInToken: claimed.checkInToken ?? undefined,
        noCard: true,
      });
      emailSent = true;
    } catch (e) { console.error('walk-in confirmation email failed:', e); emailSent = false; }
  }
  return NextResponse.json({ success: true, bookingId: claimed.id, emailSent });
}

