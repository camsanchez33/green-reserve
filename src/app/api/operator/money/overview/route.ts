import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, requirePermission } from '@/lib/session';
import { todayIn, addDaysStr, clockIn } from '@/lib/course-time';
import { computeAnalytics } from '@/lib/analytics';
import { declinedCards } from '@/lib/operator-home';
import { ledgerHeadline } from '@/lib/analytics-page';

// Money rework (Cam 2026-10-19, OPERATOR_REWORK_SPEC): the line at the top of
// Money — this week's paid and not-yet-paid, the same definitions as Analytics,
// so the two pages never disagree. The last 7 days to today, course time (a
// Monday-start week reads $0 every Monday). Gated like the Payments tab it sits over.
//   paid      the ledger (cross-surface consistency, 2026-11-30): Analytics' Revenue tile for the same dates —
//             ledgerHeadline's grossCents, money that came in on those days (the course's part), however it
//             was paid. It used to be computeAnalytics' collected, counted by tee date, which disagreed.
//   not paid  lib/analytics notPaid, the dashboard's one rule (tee sheet, Home, Payments).
export async function GET() {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  { const denied = requirePermission(session, 'money.payments'); if (denied) return denied; }

  const course = await prisma.course.findUnique({ where: { id: session.courseId }, select: { timezone: true, stripeAccountActive: true, stripeAccountId: true } });
  const today = todayIn(course?.timezone);
  const from = addDaysStr(today, -6);
  const [a, ledger, declined] = await Promise.all([
    computeAnalytics(session.courseId, { from, to: today }),
    ledgerHeadline(session.courseId, { from, to: today }),
    // DASH-C: Money → Needs you, the same list Home shows.
    declinedCards(session.courseId, true, 50),
  ]);
  return NextResponse.json({
    week: { from, to: today },
    // Course time, so Payments sorts played from still-to-play by the course's clock, not the browser's.
    today, clock: clockIn(course?.timezone),
    // Money in on these days (the ledger, by when it moved), as Analytics' Revenue tile; refunds given back on them apart.
    paidCents: ledger?.grossCents ?? 0,
    refundsCents: ledger?.refundsCents ?? 0,
    // STRESS-1110 #15: the one Not paid yet (lib/analytics notPaid) — the tee sheet, Home, the paid list and
    // Payments' filter count the same groups. "See them" opens Payments on that set. No-shows are their own line.
    notPaidCents: a.revenue.notPaidCents,
    notPaidGroups: a.revenue.notPaidBookings,
    noShowToChargeCents: a.revenue.noShowToChargeCents,
    noShowToChargeGroups: a.revenue.noShowToChargeBookings,
    declined: declined.rows,
    declinedTotal: declined.total,
    stripeConnected: !!(course?.stripeAccountActive && course.stripeAccountId),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
