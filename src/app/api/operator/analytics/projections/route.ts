import { NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission, can } from '@/lib/session';
import { prisma } from '@/lib/prisma';
import { projections, projectionsWithoutMoney } from '@/lib/analytics-page';
import { nextThirtyRows, nextThirtyShows, nextThirtyCounts } from '@/lib/analytics-overview-data';
import { shapeTable, type Two } from '@/lib/analytics-tabs';
import { valueText } from '@/lib/analytics-overview';
import { rateLimit } from '@/lib/rate-limit';

const ANALYTICS_CALLS_PER_HOUR = 600;

// Analytics → Tee sheet → Projections (Cam 2026-11-17): the next 30 days against the last 30, and the next
// 7 days' pace (lib/analytics-page projections). Always from the course's today, not a chosen range. The
// revenue figure is an estimate from the ledger's last 30 days. Gated like the rest of Analytics; this course only.
export async function GET() {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  { const denied = requirePermission(session, 'analytics.view'); if (denied) return denied; }
  // #781 (security review): the same per-login cap as the Overview route, set where normal use cannot reach it. The
  // page calls this once or twice per load and once per change of dates; 600 an hour is one call every six seconds.
  if (!(await rateLimit(`analytics-projections:${session.courseId}:${session.actorId}`, ANALYTICS_CALLS_PER_HOUR, 3600))) return NextResponse.json({ error: 'Too many refreshes this hour — try again in a few minutes.' }, { status: 429 });
  const [r, first] = await Promise.all([
    projections(session.courseId),
    prisma.teeTime.findFirst({ where: { courseId: session.courseId }, orderBy: { date: 'asc' }, select: { date: true } }),
  ]);
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // #781: the Tee sheet tab's "Next 30 days" table — the Overview block's own rows and its rule for when the last 30
  // days count (lib/analytics-overview-data), so the two cannot disagree. The revenue row only with money.payments.
  const money = can(session, 'money.payments');
  const table = nextThirtyShows(r) ? shapeTable({
    key: 'next', first: 'Number', measure: 'Expected', beforeHead: 'Last 30 days',
    rows: nextThirtyRows(r).map(x => ({ key: x.key, label: x.label, unit: x.unit, good: x.good, money: x.money, values: [x.values[0], x.values[1]] as Two })),
    answer: rows => { const rounds = rows.find(x => x.key === 'rounds'); return rounds?.now != null ? `${valueText('count', rounds.now)} rounds expected.` : ''; },
  }, nextThirtyCounts(r, first?.date ?? null), { money, cost: !session.isStaff }) : null;
  // The revenue estimate only with money.payments (the Revenue page's gate); players and fill for everyone.
  return NextResponse.json({ ...(can(session, 'money.payments') ? r : projectionsWithoutMoney(r)), table }, { headers: { 'Cache-Control': 'no-store' } });
}
