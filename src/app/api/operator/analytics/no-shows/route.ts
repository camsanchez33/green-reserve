import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, requirePermission, can } from '@/lib/session';
import { todayIn, addDaysStr } from '@/lib/course-time';
import { noShowReport, noShowWithoutMoney } from '@/lib/analytics-page';
import { previousRange } from '@/lib/analytics';
import { periodHasData } from '@/lib/analytics-overview';
import { noShowDetail } from '@/lib/analytics-tabs';
import { rateLimit } from '@/lib/rate-limit';

// Analytics → No-shows (Cam 2026-11-17, lanes/dashboard.md item 5): no-shows by how they booked, spots filled
// again by how far ahead the golfer cancelled, and late cancels (lib/analytics-page). ?from&to course-local,
// inclusive, default the last 30 days. Gated like the rest of Analytics; the session's course only.
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 400;
const ANALYTICS_CALLS_PER_HOUR = 600;

export async function GET(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  { const denied = requirePermission(session, 'analytics.view'); if (denied) return denied; }
  // #781 (security review): the same per-login cap as the Overview route, set where normal use cannot reach it. The
  // page calls this once or twice per load and once per change of dates; 600 an hour is one call every six seconds.
  if (!(await rateLimit(`analytics-no-shows:${session.courseId}:${session.actorId}`, ANALYTICS_CALLS_PER_HOUR, 3600))) return NextResponse.json({ error: 'Too many refreshes this hour — try again in a few minutes.' }, { status: 429 });
  const course = await prisma.course.findUnique({ where: { id: session.courseId }, select: { timezone: true } });
  const today = todayIn(course?.timezone);
  const sp = req.nextUrl.searchParams;
  const from = sp.get('from') ?? '', to = sp.get('to') ?? '';
  const range = DATE.test(from) && DATE.test(to) ? { from, to } : { from: addDaysStr(today, -29), to: today };
  if (range.from > range.to) return NextResponse.json({ error: 'The start date is after the end date.' }, { status: 400 });
  const span = (Date.parse(range.to) - Date.parse(range.from)) / 86400000 + 1;
  if (!Number.isFinite(span) || span > MAX_DAYS) return NextResponse.json({ error: `Pick a range of ${MAX_DAYS} days or fewer.` }, { status: 400 });
  // #781: the period before too, read once, and only when it counts by part 1's first-tee rule.
  const first = await prisma.teeTime.findFirst({ where: { courseId: session.courseId }, orderBy: { date: 'asc' }, select: { date: true } });
  const prev = previousRange(range), firstTee = first?.date ?? null;
  const counts: [boolean, boolean] = [periodHasData(prev, firstTee, false), periodHasData(range, firstTee, true)];
  const [r, before] = await Promise.all([noShowReport(session.courseId, range), counts[0] ? noShowReport(session.courseId, prev) : Promise.resolve(null)]);
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // Money (value lost, fees, refills, net) only with money.payments, the Revenue page's gate; counts and rates for everyone.
  // The key numbers and detail tables (lib/analytics-tabs) leave their money rows and columns out by the same gate.
  const detail = noShowDetail(r, before, counts, { money: can(session, 'money.payments'), cost: !session.isStaff });
  return NextResponse.json({ ...(can(session, 'money.payments') ? r : noShowWithoutMoney(r)), ...detail }, { headers: { 'Cache-Control': 'no-store' } });
}
