import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveAdminSession, requireRole, MANAGER_PLUS, areaGate } from '@/lib/admin-session';
import { roundChargedTotal, roundApplicationFeeCents } from '@/lib/shop';
import { isDisputeRow } from '@/app/api/admin/bookings/plan';
import { REVENUE_PERIODS, resolveRevenuePeriod, type RevenuePeriodKind } from '@/lib/revenue-period';

// MP-6c: a transaction-level export for an accountant. One row per money
// event across every course in the period: round charges (placed by
// when charged — the money ledger, one row per charge; a charge with no ledger row by its check-in), late-cancellation fees charged by the cron, and refunds (from
// the PaymentEvent ledger). The per-course table's CSV is a summary; this is
// the ledger. Manager+ — it carries golfer names.
//
// GET /api/admin/transactions/export?from=YYYY-MM-DD&to=YYYY-MM-DD  (UTC days)
// GET /api/admin/transactions/export?period=month|last_month|30d|year  (the Revenue page's window)

const esc = (v: string | number) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const money = (cents: number) => (cents / 100).toFixed(2);

export async function GET(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const noArea = areaGate(session, 'money');
  if (noArea) return noArea;
  if (!requireRole(session, MANAGER_PLUS)) return NextResponse.json({ error: 'The transaction export needs manager access.' }, { status: 403 });

  const sp = req.nextUrl.searchParams;
  // ADMIN-REDO Revenue: ?period=month|last_month|30d|year is the Revenue page's own window
  // (platform clock, lib/revenue-period) — exactly the ledger's [start, now). Otherwise the
  // older from/to, read as UTC days.
  const periodKind = sp.get('period');
  let from: string, to: string, win: { gte: Date; lt?: Date; lte?: Date };
  if (periodKind && (REVENUE_PERIODS as string[]).includes(periodKind)) {
    const rp = resolveRevenuePeriod(periodKind as RevenuePeriodKind, new Date());
    from = rp.from; to = rp.to;
    win = { gte: rp.current.start, lt: rp.current.end };
  } else {
    from = sp.get('from') ?? '';
    to = sp.get('to') ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      return NextResponse.json({ error: 'from and to must be YYYY-MM-DD, or period one of month, last_month, 30d, year' }, { status: 400 });
    }
    const start = new Date(from + 'T00:00:00.000Z');
    const end = new Date(to + 'T23:59:59.999Z');
    if (end.getTime() - start.getTime() > 400 * 86400000) return NextResponse.json({ error: 'Export at most 400 days at a time.' }, { status: 400 });
    win = { gte: start, lte: end };
  }

  const bookingSelect = {
    id: true, golferName: true, golferEmail: true, players: true,
    totalAmount: true, greenFeeTotal: true, cartFeeTotal: true, rangeBallsTotal: true, accessFeeTotal: true, cancellationFeeTotal: true,
    shopTotalCents: true, shopFeeCents: true, shopTaxCents: true, roundChargedCents: true,
    checkedInAt: true, cancellationFeeChargedAt: true, roundPaymentIntentId: true, cancellationFeeChargeId: true,
    course: { select: { name: true } }, teeTime: { select: { date: true, time: true } },
  } as const;

  const [charges, roundMoves, lateFees, refunds] = await Promise.all([
    // Older rows only: a round charge with NO ledger row (before LEDGER-1, Oct 30 2026, or a ledger write that
    // failed), placed by its check-in as before. Filtered below against the ledger.
    prisma.booking.findMany({ where: { paymentStatus: { in: ['paid', 'refunded'] }, roundPaymentIntentId: { not: '' }, checkedInAt: win }, select: bookingSelect, orderBy: { checkedInAt: 'asc' } }),
    // Every round charge the ledger holds (LEDGER-1), one row each, placed by when it was charged — never by check-in,
    // so a round paid ahead lands in one period's export and stays there, whatever happens to the booking after.
    // A dispute's bank movements (mirrorMove's ":withdrawn" / ":reinstated" rows) are not charges.
    prisma.moneyMove.findMany({
      where: { what: 'round', direction: 'in', method: { in: ['card', 'card_present'] }, stripeId: { not: null }, bookingId: { not: null }, at: win,
        NOT: [{ stripeId: { endsWith: ':withdrawn' } }, { stripeId: { endsWith: ':reinstated' } }] },
      select: { at: true, amountCents: true, platformFeeCents: true, stripeId: true, bookingId: true },
      orderBy: { at: 'asc' },
    }),
    // A fee the ledger can't trace to a Stripe charge is not a transaction (Cam 2026-10-28: sample data stamps the time with no charge).
    prisma.booking.findMany({ where: { cancellationFeeChargedAt: win, cancellationFeeChargeId: { not: '' } }, select: bookingSelect, orderBy: { cancellationFeeChargedAt: 'asc' } }),
    prisma.paymentEvent.findMany({
      // hold_refunded: the cutoff hold or late fee given back — the course's money, no GreenReserve fee in it.
      // duplicate_refunded: a second card-reader payment given back (reader-rounds) — it nets its own ledger charge row.
      where: { kind: { in: ['refund', 'hold_refunded', 'duplicate_refunded'] }, createdAt: win },
      select: { id: true, kind: true, amountCents: true, stripeId: true, actor: true, actorName: true, detail: true, createdAt: true, booking: { select: bookingSelect } },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  const ledgerCharges = roundMoves.filter(m => !isDisputeRow(m));
  const ids = [...new Set(ledgerCharges.map(m => m.bookingId as string))];
  const byId = new Map((ids.length ? await prisma.booking.findMany({ where: { id: { in: ids } }, select: bookingSelect }) : []).map(b => [b.id, b]));
  const chargedLedger = ledgerCharges.flatMap(m => { const b = byId.get(m.bookingId as string); return b ? [{ ...m, booking: b }] : []; });
  // A check-in charge the ledger already holds (in any period) is its ledger row, never a second one.
  const pis = [...new Set(charges.map(b => b.roundPaymentIntentId))];
  const inLedger = new Set((pis.length ? await prisma.moneyMove.findMany({ where: { stripeId: { in: pis } }, select: { stripeId: true } }) : []).map(m => m.stripeId));
  const unledgered = charges.filter(b => !inLedger.has(b.roundPaymentIntentId));

  // A duplicate reader payment's refund gives back exactly the fee its charge took: the ledger's OUT row says how much.
  const dupIds = refunds.filter(r => r.kind === 'duplicate_refunded' && r.stripeId).map(r => r.stripeId);
  const dupFee = new Map((dupIds.length ? await prisma.moneyMove.findMany({ where: { stripeId: { in: dupIds }, direction: 'out' }, select: { stripeId: true, platformFeeCents: true } }) : []).map(m => [m.stripeId, m.platformFeeCents]));

  type Row = { at: Date; kind: string; course: string; golfer: string; email: string; teeDate: string; teeTime: string; players: number; gross: number; green: number; cart: number; range: number; grFee: number; courseNet: number; stripeRef: string; note: string; bookingId: string };
  const rows: Row[] = [];
  for (const b of unledgered) {
    rows.push({ at: b.checkedInAt as Date, kind: 'round_charge', course: b.course.name, golfer: b.golferName, email: b.golferEmail, teeDate: b.teeTime.date, teeTime: b.teeTime.time, players: b.players,
      // POS-1a: the round's charge also carried any pro-shop items (and their fee).
      gross: roundChargedTotal(b), green: b.greenFeeTotal, cart: b.cartFeeTotal, range: b.rangeBallsTotal, grFee: roundApplicationFeeCents(b), courseNet: roundChargedTotal(b) - roundApplicationFeeCents(b), stripeRef: b.roundPaymentIntentId, note: b.shopTotalCents > 0 ? `includes pro-shop items $${(b.shopTotalCents / 100).toFixed(2)}` : '', bookingId: b.id });
  }
  for (const m of chargedLedger) {
    const b = m.booking;
    rows.push({ at: m.at, kind: 'round_charge', course: b.course.name, golfer: b.golferName, email: b.golferEmail, teeDate: b.teeTime.date, teeTime: b.teeTime.time, players: b.players,
      gross: m.amountCents, green: b.greenFeeTotal, cart: b.cartFeeTotal, range: b.rangeBallsTotal, grFee: m.platformFeeCents, courseNet: m.amountCents - m.platformFeeCents, stripeRef: m.stripeId ?? '',
      note: b.shopTotalCents > 0 ? `includes pro-shop items $${(b.shopTotalCents / 100).toFixed(2)}` : '', bookingId: b.id });
  }
  for (const b of lateFees) {
    rows.push({ at: b.cancellationFeeChargedAt as Date, kind: 'late_cancellation_fee', course: b.course.name, golfer: b.golferName, email: b.golferEmail, teeDate: b.teeTime.date, teeTime: b.teeTime.time, players: b.players,
      gross: b.cancellationFeeTotal, green: 0, cart: 0, range: 0, grFee: 0, courseNet: b.cancellationFeeTotal, stripeRef: b.cancellationFeeChargeId, note: 'course revenue; GreenReserve takes $0', bookingId: b.id });
  }
  for (const r of refunds) {
    const b = r.booking;
    const hold = r.kind === 'hold_refunded';
    // GreenReserve's fee reverses pro rata on a refund (refund_application_fee); a late fee carries none.
    const charged = roundChargedTotal(b);
    const proRata = charged > 0 ? Math.round(r.amountCents * (roundApplicationFeeCents(b) / charged)) : 0;
    const dup = r.kind === 'duplicate_refunded';
    const feeShare = hold ? 0 : dup ? (dupFee.get(r.stripeId) ?? proRata) : proRata;
    rows.push({ at: r.createdAt, kind: hold ? 'late_cancellation_fee_refund' : dup ? 'duplicate_payment_refund' : 'refund', course: b.course.name, golfer: b.golferName, email: b.golferEmail, teeDate: b.teeTime.date, teeTime: b.teeTime.time, players: b.players,
      gross: -r.amountCents, green: 0, cart: 0, range: 0, grFee: -feeShare, courseNet: -(r.amountCents - feeShare), stripeRef: r.stripeId, note: `${r.actor}${r.actorName ? ' ' + r.actorName : ''}: ${r.detail}`.slice(0, 200), bookingId: b.id });
  }
  rows.sort((a, b) => a.at.getTime() - b.at.getTime());

  const header = ['Date (UTC)', 'Type', 'Course', 'Golfer', 'Email', 'Tee date', 'Tee time', 'Players', 'Gross', 'Green fee', 'Cart fee', 'Range balls', 'GreenReserve fee', 'Course net', 'Stripe ref', 'Note', 'Booking ID'];
  const lines = [
    `# GreenReserve transactions ${from} to ${to} · ${rows.length} rows · amounts in USD · round charges placed by when they were charged (the money ledger; a charge from before it, by check-in) · refunds reduce GreenReserve's fee pro rata · exported by ${session.name} ${new Date().toISOString()}`,
    header.map(esc).join(','),
    ...rows.map(r => [r.at.toISOString(), r.kind, r.course, r.golfer, r.email, r.teeDate, r.teeTime, r.players, money(r.gross), money(r.green), money(r.cart), money(r.range), money(r.grFee), money(r.courseNet), r.stripeRef, r.note, r.bookingId].map(esc).join(',')),
  ];

  return new NextResponse(lines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="greenreserve-transactions_${from}_to_${to}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
