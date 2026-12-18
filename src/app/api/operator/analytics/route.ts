import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, requirePermission, can } from '@/lib/session';
import { todayIn, addDaysStr } from '@/lib/course-time';
import { computeAnalytics, headline, previousRange, type Range } from '@/lib/analytics';
import { ledgerHeadline, analyticsWithoutMoney } from '@/lib/analytics-page';
import { periodHasData } from '@/lib/analytics-overview';
import { tabDetails } from '@/lib/analytics-tabs';

// AN-1: the operator Analytics tab. GET ?from=YYYY-MM-DD&to=YYYY-MM-DD
// (course-local, inclusive; default the last 30 days) &compare=1 for the
// previous equal-length period's headline numbers. Every figure is computed in
// lib/analytics.ts from the course's own rows. Owner-only: revenue and customer
// spend are not for staff logins (the Money tab draws the same line).
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 400;

export async function GET(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  { const denied = requirePermission(session, 'analytics.view'); if (denied) return denied; } // SP-A

  const course = await prisma.course.findUnique({ where: { id: session.courseId }, select: { timezone: true } });
  const today = todayIn(course?.timezone);
  const sp = req.nextUrl.searchParams;
  const from = sp.get('from') ?? '', to = sp.get('to') ?? '';
  // AN-3: the page opens on the last 7 days (`days=7`) before it knows the course's date.
  const days = Math.min(MAX_DAYS, Math.max(1, Number(sp.get('days')) || 30));
  const range: Range = DATE.test(from) && DATE.test(to) ? { from, to } : { from: addDaysStr(today, -(days - 1)), to: today };
  if (range.from > range.to) return NextResponse.json({ error: 'The start date is after the end date.' }, { status: 400 });
  const span = (Date.parse(range.to) - Date.parse(range.from)) / 86400000 + 1;
  if (!Number.isFinite(span) || span > MAX_DAYS) return NextResponse.json({ error: `Pick a range of ${MAX_DAYS} days or fewer.` }, { status: 400 });

  // Analytics page (Cam 2026-11-17): the Revenue tile and chart read `ledger` — the Revenue page's own figure
  // (lib/revenue-extras allSegments), so the two pages can't disagree. revenue.* (tee-date) stays for older readers.
  // DENSE-1: the previous period's series too, for the dashed line under the chart. Read-only and independent of the
  // current period, so all three go out together (perf: it waited for the current period before).
  const [current, ledger, before, first] = await Promise.all([
    computeAnalytics(session.courseId, range),
    ledgerHeadline(session.courseId, range),
    sp.get('compare') === '1' ? computeAnalytics(session.courseId, previousRange(range)) : Promise.resolve(null),
    // #781: the first tee date, for part 1's rule on which periods count. This course only.
    prisma.teeTime.findFirst({ where: { courseId: session.courseId }, orderBy: { date: 'asc' }, select: { date: true } }),
  ]);
  const compare = before ? { range: before.range, headline: headline(before), series: before.revenue.series } : null;
  // SEG-1 review: golfers' email and phone (and the record link, whose key IS one) only with
  // "See golfer email and phone" — the same rule as the sheet, bookings and search.
  const customers = can(session, 'sheet.golfer_contact') ? current.customers : {
    ...current.customers,
    goneQuiet: current.customers.goneQuiet.map(r => ({ ...r, email: '', phone: '' })),
    segments: { ...current.customers.segments, rows: current.customers.segments.rows.map(r => ({ ...r, key: '', email: '', phone: '' })) },
  };
  // Analytics page (Cam 2026-11-17, through Build): money only with money.payments (the Revenue page's gate) — for a
  // login without it every money field is left out at every depth (lib/analytics-page analyticsWithoutMoney: revenue,
  // headline and compare, unsold value, no-show and cancellation dollars, spend, residents' fees, the ledger block).
  // The page hides; this is the control.
  const money = can(session, 'money.payments');
  const head = headline(current);
  const body = { ...current, customers, headline: head, compare, ledger };
  const out = money ? body : analyticsWithoutMoney(body);
  // #781 (ANALYTICS-6 part 2): the key numbers and detail tables of the Tee sheet, Bookings, Golfers and No-shows
  // tabs, from the two reports already run above (no further report). lib/analytics-tabs leaves money rows out
  // without money.payments and reads no golfer's name or contact; a period counts by part 1's first-tee rule.
  const prev = previousRange(range), firstTee = first?.date ?? null;
  const tabs = tabDetails(current, before, {
    counts: [periodHasData(prev, firstTee, false), periodHasData(range, firstTee, true)],
    beforeBefore: periodHasData(previousRange(prev), firstTee, false),
    who: { money, cost: !session.isStaff },
  });
  return NextResponse.json({ ...out, tabs }, { headers: { 'Cache-Control': 'no-store' } });
}
