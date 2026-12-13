import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission, can } from '@/lib/session';
import { daySummary, closeDay, recentCloses, drawerBase, blindSummary, sessionCloses } from '@/lib/register-close';
import { registerOpenFor } from '@/lib/register-open';
import { prisma } from '@/lib/prisma';
import { registerFor, drawerChoice } from '@/lib/register-drawer';

// POS-3 R4: the end-of-day close-out. Seeing the day's money and counting the
// drawer is "Close out the register" (shop.close). The course is always the session's.
// REGISTER-FIX (2026-12-01): the count is blind on the server. Until the register session that stands on the day
// (each opening or reopen) has a count, nothing that says what the drawer should hold is sent: the day's cash
// figures, the cash payments and what earlier close-outs that day counted. A login that sees Revenue (money.payments:
// the owner's and manager's money view) already sees that cash there, so it keeps the figures. The staff assistant's
// get_register (lib/birdie/tools) follows the same rule.
// A day nobody opened is closed out only by a login with shop.open_fix (the owner gives it).
// COUNTER-MODE part 4b (Cam 2026-12-08, "One drawer per counter"): the drawer is the session's (lib/register-drawer):
// a counter session counts and closes out its own counter's, an email login the course's. `counts` is the count by
// bill and coin (lib/cash-count), stored with the close-out.

async function gate() {
  const session = await resolveDashboardSession();
  if (!session) return { res: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const denied = requirePermission(session, 'shop.close');
  if (denied) return { res: denied };
  return { session };
}

export async function GET(req: NextRequest) {
  const g = await gate();
  if ('res' in g) return g.res;
  const day = new URL(req.url).searchParams.get('day') ?? undefined;
  const at = (await registerFor(g.session));
  const s = await daySummary(g.session.courseId, day || undefined, at.drawer);
  if (!s.ok) return NextResponse.json({ error: s.error }, { status: s.status });
  // POS-7: the day's locked starting cash, when the register was opened.
  const opened = await registerOpenFor(g.session.courseId, s.value.day, at.drawer);
  // DRAWER-1: the drawer this close-out counts against (a reopened session counts only what came in since).
  const base = await drawerBase(g.session.courseId, s.value.day, at.drawer);
  const counted = base.sessionCloses > 0;
  const revealed = counted || can(g.session, 'money.payments');
  const [recent, session, course] = await Promise.all([recentCloses(g.session.courseId, 30, at.drawer), counted ? sessionCloses(g.session.courseId, s.value.day, base.openSeq, at.drawer) : Promise.resolve([]),
    prisma.course.findUnique({ where: { id: g.session.courseId }, select: { takesCash: true } })]);
  return NextResponse.json({
    summary: revealed ? s.value : blindSummary(s.value),
    revealed,
    recent,
    // This session's counts, newest first (only once it has one: the count is blind until then).
    session,
    opened: opened.ok ? opened.value.current : null, status: opened.ok ? opened.value.status : null,
    base: { floatCents: base.floatCents, takenBaseCents: revealed ? base.takenBaseCents : null, opened: base.opened, sessionCloses: base.sessionCloses },
    canCloseUnopened: can(g.session, 'shop.open_fix'),
    // CASH-OFF-REGISTER (Cam 2026-12-07): with cash off there is no drawer to count, so the page says so instead.
    // Part 4b: a card-only counter has no drawer either; cashOff says which reason it is.
    takesCash: !!course?.takesCash && at.takesCash, cashOff: !course?.takesCash,
    // Cam 2026-12-08 ("Pick a counter's drawer"): the counter an email login picked, or the list to pick from.
    drawerPick: course?.takesCash ? await drawerChoice(g.session) : null,
  }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  const g = await gate();
  if ('res' in g) return g.res;
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const r = await closeDay(
    g.session.courseId,
    { day: body.day, openingFloatCents: body.openingFloatCents, countedCashCents: body.countedCashCents, leaveInCents: body.leaveInCents, note: body.note, closes: body.closes, counts: body.counts },
    g.session.actorLabel,
    { mayCloseUnopened: can(g.session, 'shop.open_fix'), drawer: (await registerFor(g.session)).drawer },
  );
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ close: r.value });
}
