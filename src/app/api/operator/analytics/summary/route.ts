import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission, can } from '@/lib/session';
import { rateLimit } from '@/lib/rate-limit';
import { isSummaryTab, NOT_NOW } from '@/lib/analytics-summary';
import { tabSummary } from '@/lib/analytics-summary-data';

// ANALYTICS-6 part 3 (Cam 2026-12-18; issue #782): the written Summary at the bottom of an Analytics tab.
// POST { tab, from, to } (course-local dates, inclusive). The page sends the tab and the dates and nothing else: no
// rows and no course. The rows are rebuilt here for the session's course and cut to this login
// (lib/analytics-summary-data tabRows: money rows only with money.payments, cost and margin only for the owner), so a
// summary can only be written from, and can only quote, what this login's tab shows. Gated like the rest of
// Analytics, before any read. A POST because it can make a paid model call and store its text. The reply is the two
// paragraphs, or one plain line to show instead, or { wait: true } when another request is writing this same summary
// right now (the page asks once more shortly); a model failure is never an error here. Everything is awaited.
export const maxDuration = 60;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A date that is on the calendar: "2026-02-30" and "0000-00-00" are not. */
const realDate = (d: unknown): d is string => {
  if (typeof d !== 'string' || !DATE.test(d)) return false;
  const t = Date.parse(`${d}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d;
};
const MAX_DAYS = 400;
const ANALYTICS_CALLS_PER_HOUR = 600;
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  { const denied = requirePermission(session, 'analytics.view'); if (denied) return denied; }
  // The same per-login cap as the other Analytics routes, on every call. The caps on paid model calls are separate
  // and tighter (lib/analytics-summary-data).
  if (!(await rateLimit(`analytics-summary:${session.courseId}:${session.actorId}`, ANALYTICS_CALLS_PER_HOUR, 3600))) return NextResponse.json({ error: 'Too many refreshes this hour — try again in a few minutes.' }, { status: 429, headers: NO_STORE });

  const body = (await req.json().catch(() => null)) as { tab?: unknown; from?: unknown; to?: unknown } | null;
  const tab = body?.tab, from = body?.from, to = body?.to;
  if (!isSummaryTab(tab)) return NextResponse.json({ error: 'That tab has no summary.' }, { status: 400, headers: NO_STORE });
  if (!realDate(from) || !realDate(to)) return NextResponse.json({ error: 'Pick the dates first.' }, { status: 400, headers: NO_STORE });
  if (from > to) return NextResponse.json({ error: 'The start date is after the end date.' }, { status: 400, headers: NO_STORE });
  const span = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
  if (!Number.isFinite(span) || span > MAX_DAYS) return NextResponse.json({ error: `Pick a range of ${MAX_DAYS} days or fewer.` }, { status: 400, headers: NO_STORE });

  try {
    const r = await tabSummary({
      courseId: session.courseId, actorId: session.actorId, tab, range: { from, to },
      who: { money: can(session, 'money.payments'), cost: !session.isStaff },
    });
    return NextResponse.json(r.reply, { headers: NO_STORE });
  } catch (err) {
    // The tab above has already loaded; its Summary says so in one line and nothing else is touched.
    console.error(JSON.stringify({ ev: 'analytics.summary.error', error: err instanceof Error ? err.name : 'error' }));
    return NextResponse.json({ summary: null, line: NOT_NOW }, { headers: NO_STORE });
  }
}
