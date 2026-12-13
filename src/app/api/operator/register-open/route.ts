import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission, can } from '@/lib/session';
import { registerOpenFor, openRegister } from '@/lib/register-open';
import { prisma } from '@/lib/prisma';
import { registerFor, drawerChoice, mayPickDrawer, inCounterMode } from '@/lib/register-drawer';

// POS-7: opening the register — today's starting cash, locked once confirmed. Reading needs shop.sell (the register
// and Home show whether it's open); opening needs shop.open; changing it after needs shop.open_fix, with a reason.
// The course is always the session's. COUNTER-MODE part 4b (Cam 2026-12-08, "One drawer per counter"): the register
// is the session's (lib/register-drawer): a counter session opens its own counter's drawer, an email login the
// course's. A card-only counter has none (takesCash false, as with cash off). "Count by bill and coin": `counts`
// (lib/cash-count) is the opening count; the locked starting cash is its total.
export async function GET() {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // Part 4b: a cash counter's PIN that opens its drawer without selling on the Register (shop.open) reads it too.
  // Second review: any login that takes cash reads it (it shows where to pick the drawer), not only Sell.
  // Final review (2026-12-09): that wider gate only in counter mode (a counter tablet, or an email login at a course in
  // it: lib/counter-mode); otherwise Sell, exactly as before.
  if (!can(session, 'shop.sell') && !((can(session, 'shop.open') || mayPickDrawer(session)) && await inCounterMode(session))) {
    return requirePermission(session, 'shop.sell') ?? NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const at = (await registerFor(session));
  const r = await registerOpenFor(session.courseId, undefined, at.drawer);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  // Home asks a course that runs a pro shop (Settings) or sells something (an active item).
  const [course, item] = await Promise.all([
    prisma.course.findUnique({ where: { id: session.courseId }, select: { hasProShop: true, takesCash: true } }),
    prisma.shopItem.findFirst({ where: { courseId: session.courseId, active: true }, select: { id: true } }),
  ]);
  const hasShop = !!course?.hasProShop || !!item;
  // Cam 2026-12-07: with cash off there is no register to count, so the card hides (lib/takes-cash).
  // Part 4b: a card-only counter has no drawer, so the card hides there too; `cashOff` says which reason it is.
  return NextResponse.json({ ...r.value, hasShop, takesCash: !!course?.takesCash && at.takesCash, cashOff: !course?.takesCash, counter: !!session.counter,
    // Cam 2026-12-08 ("Pick a counter's drawer"): an email login at a course with counters picks the counter it's at.
    drawerPick: course?.takesCash ? await drawerChoice(session) : null, canOpen: can(session, 'shop.open'), canFix: can(session, 'shop.open_fix') }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => ({})) as { action?: unknown; startingCashCents?: unknown; reason?: unknown; counts?: unknown };
  const mode = body.action === 'fix' ? 'fix' : 'open';
  { const denied = requirePermission(session, mode === 'fix' ? 'shop.open_fix' : 'shop.open'); if (denied) return denied; }
  // Second review: once a course has counters its own register is only finished (closed out), never opened again.
  if (mode === 'open' && (await registerFor(session)).drawer === '' && (await drawerChoice(session)) !== null) {
    return NextResponse.json({ error: 'Close out the course register, then open a counter’s.' }, { status: 409 });
  }
  const r = await openRegister(session.courseId, { startingCashCents: body.startingCashCents, reason: body.reason, counts: body.counts }, session.actorLabel, mode, (await registerFor(session)).drawer);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r.value);
}
