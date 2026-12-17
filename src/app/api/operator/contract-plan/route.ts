import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, STAFF_FORBIDDEN } from '@/lib/session';
import { bonusSlots } from '@/lib/contract-plans';
import { CONTRACT_PLANS_LIVE } from '@/lib/contract-plan-terms';

// CONTRACT-PLANS (Cam 2026-12-17): the course owner's own contract plan, shown in setup beside the agreements.
// Read only: until CONTRACT_PLANS_LIVE (the agreement with these terms approved), GreenReserve records the plan in
// Admin. The owner alone (a staff login is refused, as for signing). Course-scoped by the session; the bonus line
// says only how many slots are left, never which other courses claimed them.

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.isStaff) return NextResponse.json({ error: STAFF_FORBIDDEN }, { status: 403 });
  const [c, slots] = await Promise.all([
    prisma.course.findUnique({
      where: { id: session.courseId },
      select: { contractPlan: true, contractStartedAt: true, trialEndsAt: true, contractEndsAt: true, launchBonus: { select: { amountCents: true, releasedAt: true } } },
    }),
    bonusSlots(),
  ]);
  if (!c) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({
    live: CONTRACT_PLANS_LIVE,
    plan: c.contractPlan,
    startedAt: c.contractStartedAt?.toISOString() ?? null,
    trialEndsAt: c.trialEndsAt?.toISOString() ?? null,
    contractEndsAt: c.contractEndsAt?.toISOString() ?? null,
    bonusCents: c.launchBonus && !c.launchBonus.releasedAt ? c.launchBonus.amountCents : null,
    // Review of #786: the platform's slot count is shown to courses only once the plans are offered in the agreement.
    slotsLeft: CONTRACT_PLANS_LIVE ? slots.tiers.reduce((n, t) => n + t.remaining, 0) : null,
  });
}
