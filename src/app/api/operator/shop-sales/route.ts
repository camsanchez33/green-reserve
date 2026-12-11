import { shopPayText, shopReceiptText } from '@/lib/sms-copy';
import { shortLink } from '@/lib/short-links';
import { SMS_NO_CONSENT_STAFF } from '@/lib/sms-consent-copy';
import { requireRegisterOpen } from '@/lib/register-open';
import { cashRefused, cashOr } from '@/lib/takes-cash';
import { shopReceiptUrl, staffShopReceipt } from '@/lib/shop-receipt';
import { optInAndConfirm } from '@/lib/sms-consent';
import { NextRequest, NextResponse } from 'next/server';
import { requireAgreementCurrent } from '@/lib/agreement-required';
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, requirePermission, can } from '@/lib/session';
import { eventActor, recorderOf } from '@/lib/actor';
import { createSale, findSales, voidCashSale, settleOpenSale, saleView, reconcileStuckSale, cancelSaleIntent, whyNotOpen, refundSale, sendShopRefund, reverseShopRefundTax, hasDiscount, SALE_INCLUDE, saleCardCents, serviceFeeBackCents, type SaleView } from '@/lib/shop-sales';
import { rateLimit } from '@/lib/rate-limit';
import { claimSendOnce, releaseSendOnce, sendDefinitelyRefused, JUST_SENT_RECEIPT_MESSAGE } from '@/lib/send-caps';
import { approvalTerms, needsApproval, useApproval, recordApprovalResult, APPROVAL_NEEDED } from '@/lib/counter-approval';
import { registerFor, requireShopCash, inCounterMode, PICK_DRAWER } from '@/lib/register-drawer';
import { DRAWER_NOT_PICKED } from '@/lib/drawer-words';
import { todayIn, DEFAULT_TZ, isValidTimezone } from '@/lib/course-time';
import { teeToUtcMs } from '@/lib/tee-time-utils';
import { ringUpCash } from '@/lib/register';
import { readSubmitKey, claimSubmit, finishSubmit, releaseSubmit, spendSubmit, SUBMIT_BUSY, SUBMIT_UNKNOWN } from '@/lib/register-submit';
import { startReaderPayment, readerSaleStatus, cancelReaderPayment, simulateTap } from '@/lib/card-reader';
import { sendSms, SmsNoConsentError } from '@/lib/twilio';
import { normalizePhone } from '@/lib/golfer-otp';
import { sendShopSalePayLinkEmail, sendShopReceiptEmail, isPlaceholderEmail } from '@/lib/email';

// POS-2 (Cam 2026-10-19): walk-up pro-shop sales. Selling needs shop.sell;
// recording cash also needs sheet.counter_payment (the same power as marking a
// round paid at the counter). Only card pay links need a current agreement —
// cash is never blocked. The course is always the session's.
// POS-3 (Cam 2026-10-24): a discount needs shop.discount; a refund needs
// money.refund (cash recorded, card through Stripe) — or, for a return by item,
// shop.return (Cam 2026-10-31); receipts go to whoever
// asks, by email or text.
// POS-3 R3: pay 'reader' sends the sale to the course's card reader (shop.sell,
// a current agreement and Stripe, as for a pay link); the register then asks
// reader_status until it is paid, declined or cancelled.
// MEM-ACCT 1b (Cam 2026-10-31): pay 'account' puts the items on a member's account (their
// monthly statement) — sheet.counter_payment like cash, and like cash never waits on Stripe.
// COUNTER-MODE part 4a: at a counter tablet, a session without the key for a return or refund (counter staff's PIN)
// may do it with a manager's PIN: `approval` is the token POST /api/counter/approve gave for exactly this sale and
// these terms, used once (lib/counter-approval). Without one it is 403 { approvalNeeded: true }. A void of a paid
// sale at a counter needs the same (Return items or Issue refunds, or a manager's PIN). Email logins are unchanged.
// COUNTER-MODE part 4b (Cam 2026-12-08): "Front desk can void": a counter session voids a paid sale itself (Sell, as an
// email login does), saying why ("Why is it being voided?", required at a counter), only a sale rung up in its own
// drawer; who and why are kept on the sale (voidedBy, voidReason). Returns and refunds still need a manager's PIN.
// "One drawer per counter": every sale, settlement, refund and void is the session's register's (lib/register-drawer):
// cash goes in and out of that drawer, which must be open; a card-only counter never needs one open for a card.

async function gate() {
  const session = await resolveDashboardSession();
  if (!session) return { res: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const denied = requirePermission(session, 'shop.sell');
  if (denied) return { res: denied };
  return { session };
}

/** Today's sales and any still waiting on a pay link, newest first. */
export async function GET(req: NextRequest) {
  const g = await gate();
  if ('res' in g) return g.res;
  // RECEIPT-3 (Cam 2026-11-09: "if I click receipt as the course I should be able to see it"): one paid sale's receipt.
  const receiptOf = req.nextUrl.searchParams.get('receipt');
  if (receiptOf) {
    const r = await staffShopReceipt(g.session.courseId, receiptOf);
    if (!r) return NextResponse.json({ error: 'No receipt — the sale isn’t paid, or it isn’t this course’s.' }, { status: 404 });
    return NextResponse.json({ receipt: r });
  }
  // Dead end 15: a past day, or a search across 90 days (the register's history).
  const day = req.nextUrl.searchParams.get('day') ?? '';
  const q = req.nextUrl.searchParams.get('q') ?? '';
  if (day || q) {
    // Audit 2026-10-31: the 90-day history shows and searches customers' email and phone only to a
    // login with sheet.golfer_contact (as round packs and bookings do). Today's register keeps them —
    // the cashier typed them in, and Send again / Receipt use them.
    const contact = can(g.session, 'sheet.golfer_contact');
    const r = await findSales(g.session.courseId, { day: day || undefined, q, contact });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json({ sales: contact ? r.value : r.value.map(s => ({ ...s, customerEmail: '', customerPhone: '' })) });
  }
  // Shop audit 2/27 (2026-11-01): "Today's sales" is the course's own today (its time zone), not the
  // last 36 hours, so yesterday's sales never sit under it and the header total matches.
  const course = await prisma.course.findUnique({ where: { id: g.session.courseId }, select: { timezone: true } });
  const tz = course?.timezone && isValidTimezone(course.timezone) ? course.timezone : DEFAULT_TZ;
  const since = new Date(teeToUtcMs(todayIn(tz), '00:00', tz));
  // A card payment whose request never finished is settled from Stripe here.
  const stuck = await prisma.shopSale.findMany({ where: { courseId: g.session.courseId, status: 'paying' }, select: { id: true }, take: 10 });
  for (const s of stuck) {
    try { await reconcileStuckSale(g.session.courseId, s.id); }
    catch (err) { console.error(JSON.stringify({ ev: 'shop_sale.reconcile.fail', saleId: s.id, error: err instanceof Error ? err.message : String(err) })); }
  }
  const sales = await prisma.shopSale.findMany({
    // PRICE-3: a golfer's unpaid online pack sale isn't the counter's to chase — listed only while recent.
    where: { courseId: g.session.courseId, OR: [{ createdAt: { gte: since } }, { paidAt: { gte: since } }, { status: { in: ['open', 'paying'] }, NOT: { status: 'open', soldBy: 'online' } }] },
    orderBy: { createdAt: 'desc' }, take: 200, include: SALE_INCLUDE,
  });
  return NextResponse.json({ sales: sales.map(saleView), dayStart: since.toISOString() });
}

/** Text or email an open sale's pay link. Never throws; says what went wrong. */
async function sendLink(courseId: string, sale: SaleView, payToken: string, via: 'sms' | 'email', courseName: string): Promise<string | null> {
  // Security review: links cost us a text each; a staff login can't send unlimited.
  if (!(await rateLimit(`shop-link:course:${courseId}`, 60, 3600))) return cashOr(courseId, 'Too many pay links this hour — take cash, or try again later.', 'Too many pay links this hour — try again later, or void the sale and ring it up again on the reader.');
  if (!(await rateLimit(`shop-link:sale:${sale.id}`, 5, 3600))) return cashOr(courseId, 'This sale’s link has been sent 5 times this hour — take cash instead.', 'This sale’s link has been sent 5 times this hour — try again later, or void it and ring it up again on the reader.');
  const payUrl = `${process.env.NEXT_PUBLIC_URL}/pay/shop/${sale.id}?token=${payToken}`;
  try {
    if (via === 'sms') {
      if ((sale.customerPhone || '').replace(/\D/g, '').length < 10) return 'Add a mobile number to text the link.';
      const to = normalizePhone(sale.customerPhone);
      if (!to.startsWith('+1')) return 'Pay links can only be texted to US and Canadian numbers — email it instead.';
      // SHOP-FEE-1: the link pays by card, so its amount includes GreenReserve's service fee.
      await sendSms(to, shopPayText(courseName, saleCardCents(sale), await shortLink('p', payUrl, { courseId })), { kind: 'shop_pay_link_text', courseId });
    } else {
      if (!sale.customerEmail || isPlaceholderEmail(sale.customerEmail) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(sale.customerEmail)) return 'Add an email address to send the link.';
      await sendShopSalePayLinkEmail({ courseId, email: sale.customerEmail, name: sale.customerName, courseName, totalCents: saleCardCents(sale), serviceFeeCents: sale.serviceFeeCents, taxCents: sale.taxCents, lines: sale.lines, payUrl, discountCents: sale.discountCents, discountNote: sale.discountNote });
    }
    return null;
  } catch (err) {
    if (err instanceof SmsNoConsentError) return SMS_NO_CONSENT_STAFF;
    return `The ${via === 'sms' ? 'text' : 'email'} didn’t send (${err instanceof Error ? err.message : 'unknown error'}).`;
  }
}

export async function POST(req: NextRequest) {
  const g = await gate();
  if ('res' in g) return g.res;
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const pay = body.pay === 'cash' ? 'cash' : body.pay === 'link' ? 'link' : body.pay === 'reader' ? 'reader' : body.pay === 'account' ? 'account' : null;
  if (!pay) return NextResponse.json({ error: 'Choose cash, the card reader or a pay link.' }, { status: 400 });
  const readerId = typeof body.readerId === 'string' ? body.readerId : '';
  if (pay === 'reader' && !readerId) return NextResponse.json({ error: 'Pick a card reader.' }, { status: 400 });
  // DRAWER-1 (Cam 2026-11-09: "shouldn't be able to start taking charges until the register is open").
  const at = (await registerFor(g.session));
  { const closed = await requireRegisterOpen(g.session.courseId, 'payments', at); if (closed) return NextResponse.json({ error: closed, registerClosed: true }, { status: 409 }); }
  // Part 4b ("Yes, cash for its own sales"): cash for items is also a cash counter's own staff PIN's (Register tab);
  // on account and rounds stay the counter-payment power (rounds are checked again below).
  if (pay === 'cash' || pay === 'account') {
    const denied = pay === 'cash' ? requireShopCash(g.session) : requirePermission(g.session, 'sheet.counter_payment');
    if (denied) return denied;
  } else {
    const agreementBlock = await requireAgreementCurrent(g.session.courseId); // AG-3 §3
    if (agreementBlock) return agreementBlock;
  }
  if (hasDiscount(body.discount as never)) {
    const denied = requirePermission(g.session, 'shop.discount');
    if (denied) return denied;
  }
  // COUNTER-MODE part 4c: a cash (or on-account) checkout rings up once per submit. The register sends a key it makes
  // for each checkout; it is claimed after every check and right before anything is rung up (lib/register-submit), so
  // a double tap, a retry or two copies at once make one sale, and the repeat gets the first sale back.
  const submitKey = pay === 'cash' || pay === 'account' ? readSubmitKey(body.submitKey) : null;
  if (submitKey === 'bad') return NextResponse.json({ error: 'Refresh the page and ring it up again.' }, { status: 400 });
  const claimOrRepeat = async (): Promise<NextResponse | null> => {
    if (!submitKey) return null;
    const c = await claimSubmit(g.session.courseId, submitKey);
    if (c.claimed) return null;
    if (c.saleId) {
      const row = await prisma.shopSale.findFirst({ where: { id: c.saleId, courseId: g.session.courseId }, include: SALE_INCLUDE });
      if (row) return NextResponse.json({ sale: saleView(row), skipped: [], notes: [], repeat: true });
    }
    const busy = c.saleId === null && c.busy;
    return NextResponse.json({ error: busy ? SUBMIT_BUSY : SUBMIT_UNKNOWN, code: busy ? 'submit_busy' : 'submit_unknown' }, { status: 409 });
  };
  // POS-3 R2: green fees at the register — today's groups and walk-ins, paid in cash with the items.
  const bookingIds = Array.isArray(body.bookingIds) ? body.bookingIds.filter((x): x is string => typeof x === 'string') : [];
  const walkIns = Array.isArray(body.walkIns) ? body.walkIns as Record<string, unknown>[] : [];
  if (bookingIds.length || walkIns.length) {
    if (pay === 'account') return NextResponse.json({ error: 'Put a round on account from its tee time on the tee sheet; the register puts items on account.' }, { status: 400 });
    if (pay !== 'cash') return NextResponse.json({ error: await cashOr(g.session.courseId, 'Rounds are paid in cash at the register for now — send a pay link from the tee sheet instead.', 'This course doesn’t take cash, so rounds aren’t paid at the register — use the card reader or send a pay link from the tee sheet.') }, { status: 400 });
    { const denied = requirePermission(g.session, 'sheet.counter_payment'); if (denied) return denied; } // a round's payment
    if (walkIns.length) { const denied = requirePermission(g.session, 'sheet.walkin'); if (denied) return denied; }
    { const repeat = await claimOrRepeat(); if (repeat) return repeat; }
    const r = await ringUpCash(g.session.courseId, {
      lines: Array.isArray(body.lines) ? body.lines : [], discount: body.discount as never, cashTenderedCents: body.cashTenderedCents, expectedItemsCents: body.expectedItemsCents,
      taxCalculationId: typeof body.taxCalculationId === 'string' ? body.taxCalculationId : undefined,
      bookingIds,
      // DUPLICATE-GUARD (part 4c): the register's walk-ins are refused as an identical booking made a moment ago, as
      // the tee sheet's are, unless staff chose "Add it anyway" (allowDuplicate exactly true).
      walkIns: walkIns.map(w => ({ teeTimeId: String(w.teeTimeId ?? ''), golferName: String(w.golferName ?? ''), golferPhone: String(w.golferPhone ?? ''), golferEmail: String(w.golferEmail ?? ''), players: Number(w.players), cartSelected: w.cartSelected === true, rate: typeof w.rate === 'string' ? w.rate : undefined, refuseRepeat: body.allowDuplicate !== true })),
      soldBy: g.session.actorLabel, actor: eventActor(g.session),
      customerName: body.customerName as string, customerPhone: body.customerPhone as string, customerEmail: body.customerEmail as string,
      drawer: at.drawer,
    });
    // Rounds already settled when the items failed: the page takes them out of the sale.
    if (!r.ok) {
      if (submitKey) await ('settled' in r && r.settled.length ? spendSubmit(g.session.courseId, submitKey) : releaseSubmit(g.session.courseId, submitKey));
      return NextResponse.json({ error: r.error, ...('settled' in r ? { settled: r.settled } : {}), ...('code' in r && r.code ? { code: r.code } : {}) }, { status: r.status });
    }
    if (submitKey) await finishSubmit(g.session.courseId, submitKey, r.value.sale.id);
    return NextResponse.json(r.value);
  }
  const via = body.via === 'email' ? 'email' : 'sms';
  const course = await prisma.course.findUnique({ where: { id: g.session.courseId }, select: { name: true, stripeAccountId: true, stripeAccountActive: true } });
  if (!course) return NextResponse.json({ error: 'Course not found.' }, { status: 404 });
  if ((pay === 'link' || pay === 'reader') && (!course.stripeAccountId || !course.stripeAccountActive)) {
    return NextResponse.json({ error: `Connect Stripe on Money → Payouts before ${pay === 'reader' ? 'taking cards' : 'sending pay links'}.${await cashOr(g.session.courseId, ' Cash works now.', '')}` }, { status: 409 });
  }
  if (pay === 'link') {
    // Check the address before anything is created, so a typo doesn't leave an orphan sale.
    const phone = String(body.customerPhone ?? '');
    const email = String(body.customerEmail ?? '').trim();
    if (via === 'sms' && phone.replace(/\D/g, '').length < 10) return NextResponse.json({ error: 'Add a mobile number to text the link.' }, { status: 400 });
    if (via === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return NextResponse.json({ error: 'Add an email address to send the link.' }, { status: 400 });
  }
  { const repeat = await claimOrRepeat(); if (repeat) return repeat; }
  const r = await createSale({
    courseId: g.session.courseId, lines: body.lines, pay, soldBy: g.session.actorLabel,
    customerName: body.customerName as string, customerPhone: body.customerPhone as string, customerEmail: body.customerEmail as string,
    taxCalculationId: typeof body.taxCalculationId === 'string' ? body.taxCalculationId : undefined,
    discount: body.discount as never, cashTenderedCents: pay === 'cash' ? body.cashTenderedCents : undefined,
    expectedItemsCents: pay === 'cash' || pay === 'account' ? body.expectedItemsCents : undefined,
    membershipId: pay === 'account' && typeof body.membershipId === 'string' ? body.membershipId : undefined,
    drawer: at.drawer,
  });
  if (!r.ok) {
    if (submitKey) await releaseSubmit(g.session.courseId, submitKey); // createSale refused: nothing was rung up
    return NextResponse.json({ error: r.error }, { status: r.status });
  }
  const { payToken, ...sale } = r.value;
  if (submitKey) await finishSubmit(g.session.courseId, submitKey, sale.id);
  if (pay === 'cash' || pay === 'account') return NextResponse.json({ sale });
  if (pay === 'reader') {
    const started = await startReaderPayment(g.session.courseId, sale.id, readerId);
    // The sale exists either way: the register offers the reader again, cash, or void.
    if (!started.ok) return NextResponse.json({ sale, readerError: started.error }, { status: 207 });
    return NextResponse.json({ sale, reader: 'waiting' });
  }
  // SMS-1: staff read the script and the customer said yes — record it (verbal) before the link goes.
  if (via === 'sms' && body.smsConsent === 'verbal' && sale.customerPhone) await optInAndConfirm(sale.customerPhone, { method: 'verbal', courseId: g.session.courseId, recordedBy: recorderOf(g.session) });
  const sendError = await sendLink(g.session.courseId, sale, payToken, via, course.name);
  // The sale exists either way; staff can resend or take cash for it from the list.
  return NextResponse.json({ sale, sent: !sendError, ...(sendError ? { sendError } : {}) }, { status: sendError ? 207 : 200 });
}

export async function PATCH(req: NextRequest) {
  const g = await gate();
  if ('res' in g) return g.res;
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const id = typeof body.id === 'string' ? body.id : '';
  if (!id) return NextResponse.json({ error: 'Missing sale.' }, { status: 400 });
  if (body.action === 'void' || body.action === 'paid_cash') {
    if (body.action === 'paid_cash') {
      // Takes cash off: refused first — before the sale's card payment is stopped, which would leave it unpayable.
      { const off = await cashRefused(g.session.courseId, (await registerFor(g.session)).drawer); if (off) return NextResponse.json({ error: off, cashOff: true }, { status: 409 }); }
      // DRAWER-1: cash for an open sale goes in the drawer — only while the register is open (part 4b: this session's).
      { const closed = await requireRegisterOpen(g.session.courseId, 'payments', (await registerFor(g.session))); if (closed) return NextResponse.json({ error: closed, registerClosed: true }, { status: 409 }); }
      const denied = requireShopCash(g.session); // part 4b: a cash counter's own staff PIN too
      if (denied) return denied;
    }
    // Only an open sale: never stop the card payment of a customer paying right
    // now. A stale 'paying' claim is settled from Stripe first.
    try { await reconcileStuckSale(g.session.courseId, id); }
    catch (err) { console.error(JSON.stringify({ ev: 'shop_sale.reconcile.fail', saleId: id, error: err instanceof Error ? err.message : String(err) })); }
    const current = await prisma.shopSale.findFirst({ where: { id, courseId: g.session.courseId }, select: { status: true } });
    if (!current) return NextResponse.json({ error: 'Sale not found.' }, { status: 404 });
    if (current.status !== 'open') return NextResponse.json({ error: whyNotOpen(current.status) }, { status: 409 });
    // A sale with a card payment started: stop that payment first, so it can
    // never go through after the sale is voided or taken in cash.
    try {
      const blocked = await cancelSaleIntent(g.session.courseId, id);
      if (blocked) return NextResponse.json({ error: blocked }, { status: 409 });
    } catch (err) {
      return NextResponse.json({ error: `Couldn’t stop the card payment link (${err instanceof Error ? err.message : 'Stripe error'}). Nothing was changed — try again.` }, { status: 502 });
    }
    const r = await settleOpenSale(g.session.courseId, id, body.action, '', (await registerFor(g.session)).drawer);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json({ sale: r.value });
  }
  if (body.action === 'reader_start') {
    // DRAWER-1 (security audit 2026-11-09): a sale on the card reader is a register payment — refused while it's closed.
    { const closed = await requireRegisterOpen(g.session.courseId, 'payments', (await registerFor(g.session))); if (closed) return NextResponse.json({ error: closed, registerClosed: true }, { status: 409 }); }
    const agreementBlock = await requireAgreementCurrent(g.session.courseId); // AG-3 §3: card payments
    if (agreementBlock) return agreementBlock;
    const r = await startReaderPayment(g.session.courseId, id, typeof body.readerId === 'string' ? body.readerId : '');
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json(r.value);
  }
  if (body.action === 'reader_status' || body.action === 'reader_cancel') {
    const r = body.action === 'reader_status' ? await readerSaleStatus(g.session.courseId, id) : await cancelReaderPayment(g.session.courseId, id);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json(r.value);
  }
  if (body.action === 'reader_simulate') {
    const r = await simulateTap(g.session.courseId, id, body.card === 'declined' ? 'declined' : 'ok');
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json({ tapped: true });
  }
  if (body.action === 'resend') {
    const agreementBlock = await requireAgreementCurrent(g.session.courseId); // AG-3 §3
    if (agreementBlock) return agreementBlock;
    const s = await prisma.shopSale.findFirst({ where: { id, courseId: g.session.courseId }, include: { ...SALE_INCLUDE, course: { select: { name: true } } } });
    if (!s) return NextResponse.json({ error: 'Sale not found.' }, { status: 404 });
    if (s.status !== 'open' || !s.payToken) return NextResponse.json({ error: 'Only an unpaid link sale can be sent again.' }, { status: 409 });
    const err = await sendLink(g.session.courseId, saleView(s), s.payToken, body.via === 'email' ? 'email' : 'sms', s.course.name);
    if (err) return NextResponse.json({ error: err }, { status: 502 });
    return NextResponse.json({ sent: true });
  }
  // Dead end 23 (Cam 2026-10-29: "Same day, before close-out", anyone with the shop permission).
  if (body.action === 'void_cash') {
    // MEM-ACCT 1b: taking a sale off a member's account needs the power that put it on.
    const acct = await prisma.shopSale.findFirst({ where: { id, courseId: g.session.courseId, status: 'paid_account' }, select: { id: true } });
    if (acct) { const denied = requirePermission(g.session, 'sheet.counter_payment'); if (denied) return denied; }
    // Part 4b (Cam 2026-12-08, "Front desk can void"; reverses 4a's manager PIN for voids): at a counter the session
    // voids it itself, says why, and only a sale of its own drawer (the cash comes back out of the drawer it went in).
    const reason = typeof body.reason === 'string' ? body.reason.replace(/[\r\n]+/g, ' ').trim().slice(0, 200) : '';
    if (g.session.counter) {
      if (reason.length < 3) return NextResponse.json({ error: 'Say why it is being voided.' }, { status: 400 });
      const own = await prisma.shopSale.findFirst({ where: { id, courseId: g.session.courseId }, select: { drawer: true, status: true } });
      if (!own) return NextResponse.json({ error: 'Sale not found.' }, { status: 404 });
      if (own.status === 'paid_cash' && own.drawer !== (await registerFor(g.session)).drawer) return NextResponse.json({ error: 'This sale was rung up at another register — void it there.' }, { status: 409 });
    } else if (await inCounterMode(g.session)) {
      // Final review (2026-12-09; Build's choice, not yet seen by Cam): an email login at a course in counter mode voids
      // a cash sale only from the drawer it has picked, the same rule as a counter (the cash comes back out of the drawer
      // it is standing at). Outside counter mode, unchanged.
      const own = await prisma.shopSale.findFirst({ where: { id, courseId: g.session.courseId }, select: { drawer: true, status: true } });
      if (own?.status === 'paid_cash') {
        const at = await registerFor(g.session);
        if (at.drawer === PICK_DRAWER) return NextResponse.json({ error: DRAWER_NOT_PICKED }, { status: 409 });
        if (own.drawer !== at.drawer) return NextResponse.json({ error: 'This sale was rung up at another register — void it there.' }, { status: 409 });
      }
    }
    const r = await voidCashSale(g.session.courseId, id, { by: g.session.actorLabel, reason });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json({ sale: r.value });
  }
  if (body.action === 'refund') {
    // Launch walk (Cam 2026-10-31): a return by item needs Return items or Issue refunds; a typed amount, Issue refunds.
    const byItem = Array.isArray(body.lines) && body.lines.length > 0;
    const denied = byItem && can(g.session, 'shop.return') ? null : requirePermission(g.session, 'money.refund');
    // Part 4a: at a counter, a manager's PIN for exactly this refund (checked below, used last before the refund).
    const approve = denied && needsApproval(g.session, 'shop.refund', byItem) ? approvalTerms('shop.refund', { amountCents: body.amountCents, lines: body.lines, restock: body.restock }) : null;
    if (denied && !approve) return denied;
    if (approve && (!approve.ok || typeof body.approval !== 'string')) return NextResponse.json({ error: APPROVAL_NEEDED, approvalNeeded: true }, { status: 403 });
    // DRAWER-1 (security audit 2026-11-09): cash handed back comes out of the drawer, so not while it's closed — the
    // next opener's count would be off. Card and account refunds don't touch the drawer and are never refused.
    const paidCash = await prisma.shopSale.findFirst({ where: { id, courseId: g.session.courseId, status: 'paid_cash' }, select: { id: true } });
    if (paidCash) { const closed = await requireRegisterOpen(g.session.courseId, 'refunds', (await registerFor(g.session))); if (closed) return NextResponse.json({ error: closed, registerClosed: true }, { status: 409 }); }
    let approvalId: string | null = null;
    if (approve?.ok) {
      const a = await useApproval(g.session, body.approval, 'shop.refund', id, approve.terms);
      if (!a.ok) return NextResponse.json({ error: a.error, approvalNeeded: true }, { status: a.status });
      approvalId = a.approvalId;
    }
    const startedAt = new Date(Date.now() - 5_000);
    const r = await refundSale(g.session.courseId, id, { amountCents: body.amountCents, reason: body.reason, restock: body.restock, lines: body.lines }, g.session.actorLabel, (await registerFor(g.session)).drawer);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    if (approvalId) {
      const made = await prisma.shopSaleRefund.findFirst({ where: { saleId: id, courseId: g.session.courseId, createdBy: g.session.actorLabel, createdAt: { gte: startedAt } }, orderBy: { createdAt: 'desc' }, select: { id: true } });
      await recordApprovalResult(approvalId, made?.id ?? '');
    }
    return NextResponse.json(r.value);
  }
  if (body.action === 'refund_retry') {
    const refundId = typeof body.refundId === 'string' ? body.refundId : '';
    const owned = await prisma.shopSaleRefund.findFirst({ where: { id: refundId, saleId: id, courseId: g.session.courseId }, select: { id: true, returnedLines: true } });
    if (!owned) return NextResponse.json({ error: 'Refund not found.' }, { status: 404 });
    // Audit 2026-10-31: Return items may retry a return by item; a refund of a typed amount, as to start one, needs Issue refunds.
    const denied = owned.returnedLines != null && can(g.session, 'shop.return') ? null : requirePermission(g.session, 'money.refund');
    if (denied) return denied;
    const r = await sendShopRefund(g.session.courseId, refundId);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    if (r.value.status === 'done') await reverseShopRefundTax(refundId); // never throws; the hourly cron retries
    const sale = await prisma.shopSale.findUniqueOrThrow({ where: { id }, include: SALE_INCLUDE });
    return NextResponse.json({ status: r.value.status, sale: saleView(sale) });
  }
  if (body.action === 'receipt') {
    const s = await prisma.shopSale.findFirst({ where: { id, courseId: g.session.courseId }, include: { ...SALE_INCLUDE, course: { select: { name: true, timezone: true } } } });
    if (!s) return NextResponse.json({ error: 'Sale not found.' }, { status: 404 });
    if (s.status !== 'paid_cash' && s.status !== 'paid_card' && s.status !== 'paid_account') return NextResponse.json({ error: 'A receipt is for a paid sale.' }, { status: 409 });
    const via = body.via === 'sms' ? 'sms' : 'email';
    const to = String(body.to ?? '').trim() || (via === 'sms' ? s.customerPhone : s.customerEmail);
    // DUP-GUARD-2 (Cam 2026-12-11): the same receipt to the same number or address seconds apart is refused before
    // it is counted or sent (lib/send-caps claimSendOnce, the pay links' claim). A send that definitely didn't go gives
    // the claim back; one whose fate is unknown keeps it, so a fast retry can't send twice.
    // A number is claimed as it will be texted (one number typed two ways is one destination).
    const claim = await claimSendOnce('shop_receipt', id, via, via === 'sms' ? normalizePhone(to) : to);
    if (!claim) return NextResponse.json({ error: JUST_SENT_RECEIPT_MESSAGE, code: 'just_sent' }, { status: 409 });
    let keep = false;
    try {
      if (!(await rateLimit(`shop-receipt:course:${g.session.courseId}`, 120, 3600))) return NextResponse.json({ error: 'Too many receipts this hour — try again later.' }, { status: 429 });
      if (!(await rateLimit(`shop-receipt:sale:${id}`, 5, 3600))) return NextResponse.json({ error: 'This receipt has been sent 5 times this hour.' }, { status: 429 });
      const v = saleView(s);
      const paidWith = s.status === 'paid_card' ? 'Card' : s.status === 'paid_account' ? 'On account' : 'Cash';
      const paidAt = (s.paidAt ?? s.createdAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: s.course.timezone || 'America/New_York' });
      // RECEIPT-3 (Cam 2026-11-09: "this is the receipt text, not even a link"): the text is the link; the page is the
      // receipt. Made before the send's try, so a database error here gives the claim back (nothing was sent).
      const url = via === 'sms' ? await shopReceiptUrl(g.session.courseId, s.id) : null;
      if (via === 'sms' && !url) return NextResponse.json({ error: 'The receipt link couldn’t be made — try again.' }, { status: 500 });
      try {
        if (via === 'sms') {
          if (to.replace(/\D/g, '').length < 10) return NextResponse.json({ error: 'Enter a mobile number for the receipt.' }, { status: 400 });
          const phone = normalizePhone(to);
          if (!phone.startsWith('+1')) return NextResponse.json({ error: 'Receipts can only be texted to US and Canadian numbers — email it instead.' }, { status: 400 });
          await sendSms(phone, shopReceiptText(s.course.name, saleCardCents(s), await shortLink('r', url!, { courseId: g.session.courseId })), { kind: 'shop_receipt_text', courseId: g.session.courseId });
        } else {
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to) || isPlaceholderEmail(to)) return NextResponse.json({ error: 'Enter an email address for the receipt.' }, { status: 400 });
          await sendShopReceiptEmail({ email: to.toLowerCase(), name: s.customerName, courseName: s.course.name, courseId: g.session.courseId, saleId: s.id, saleNumber: s.number, lines: v.lines,
            discountCents: s.discountCents, discountNote: s.discountNote, taxCents: s.taxCents, totalCents: saleCardCents(s), serviceFeeCents: s.serviceFeeCents, paidWith, paidAt, cashTenderedCents: s.cashTenderedCents, refundedCents: s.refundedCents + serviceFeeBackCents(s.refundedCents, s) });
        }
      } catch (err) {
        keep = !sendDefinitelyRefused(err);
        // SMS-1: a receipt can't ask for consent at this point — email it instead.
        if (err instanceof SmsNoConsentError) return NextResponse.json({ error: 'This number hasn’t agreed to texts — email the receipt instead.' }, { status: 409 });
        const why = err instanceof Error ? err.message : 'unknown error';
        return NextResponse.json({ error: keep
          ? `We couldn’t confirm the receipt went (${why}). Wait two minutes before sending it again.`
          : `The receipt didn’t send (${why}). Try again.` }, { status: 502 });
      }
      keep = true;
    } finally {
      if (!keep) await releaseSendOnce(claim);
    }
    // Keep the address the customer gave, so a later receipt or refund note can reach them.
    await prisma.shopSale.update({ where: { id }, data: { receiptSentAt: new Date(), ...(via === 'sms' && !s.customerPhone ? { customerPhone: to.slice(0, 30) } : {}), ...(via === 'email' && !s.customerEmail ? { customerEmail: to.toLowerCase().slice(0, 200) } : {}) } });
    return NextResponse.json({ sent: via });
  }
  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
}
