import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, requirePermission, can } from '@/lib/session';
import { rateLimit } from '@/lib/rate-limit';
import { todayIn, addDaysStr } from '@/lib/course-time';
import { overviewData } from '@/lib/analytics-overview-data';

// ANALYTICS-6 (Cam 2026-12-17; issue #780): Analytics → Overview. One block per area, each row a number for these
// dates, the equal-length period before and the last six periods (lib/analytics-overview-data: every number is an
// existing definition, read per period). ?from&to course-local, inclusive, default the last 30 whole days. Gated like
// the rest of Analytics; the session's course only. The number rows that are money go only to logins with
// money.payments (the Revenue page's gate) and margin only to the owner (the Pro shop tab's rule): they are left out
// of the reply here, the page only hides. The latest monthly review's summary is sent to every login with
// analytics.view, as the Reviews tab sends it: its words are the review's own and can speak of revenue.
// It is a heavy read (several reports per period), so each login is capped per hour.
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 400;

export async function GET(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  { const denied = requirePermission(session, 'analytics.view'); if (denied) return denied; }
  if (!(await rateLimit(`analytics-overview:${session.courseId}:${session.actorId}`, 240, 3600))) return NextResponse.json({ error: 'Too many refreshes this hour — try again in a few minutes.' }, { status: 429 });
  const course = await prisma.course.findUnique({ where: { id: session.courseId }, select: { timezone: true } });
  const today = todayIn(course?.timezone);
  const sp = req.nextUrl.searchParams;
  const from = sp.get('from') ?? '', to = sp.get('to') ?? '';
  const range = DATE.test(from) && DATE.test(to) ? { from, to } : { from: addDaysStr(today, -30), to: addDaysStr(today, -1) };
  if (range.from > range.to) return NextResponse.json({ error: 'The start date is after the end date.' }, { status: 400 });
  const span = (Date.parse(range.to) - Date.parse(range.from)) / 86400000 + 1;
  if (!Number.isFinite(span) || span > MAX_DAYS) return NextResponse.json({ error: `Pick a range of ${MAX_DAYS} days or fewer.` }, { status: 400 });
  const r = await overviewData(session.courseId, range, { money: can(session, 'money.payments'), cost: !session.isStaff });
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(r, { headers: { 'Cache-Control': 'no-store' } });
}
