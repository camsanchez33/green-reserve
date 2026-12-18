import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, STAFF_FORBIDDEN } from '@/lib/session';
import { bonusSlots, contractPlansLive, nextBonusCents, setContractPlan } from '@/lib/contract-plans';
import { CONTRACT_PLANS, isContractPlan, ownerMayChoose } from '@/lib/contract-plan-terms';
import { agreementStatus } from '@/lib/agreement-gate';

// CONTRACT-PLANS (Cam 2026-12-17): the course owner's own contract plan, shown in setup beside the agreements.
// #795: once the agreement that offers the plans is current (contractPlansLive), the owner picks a plan when signing
// it (/api/operator/sign) and may later move a trial to one year or month-to-month, or month-to-month to one year,
// here (ownerMayChoose). Before that it is read only. The owner alone (a staff login is refused, as for signing).
// Course-scoped by the session; the bonus line says only how many slots are left, never which courses claimed them.

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.isStaff) return NextResponse.json({ error: STAFF_FORBIDDEN }, { status: 403 });
  const live = contractPlansLive();
  const [c, slots, nextBonus] = await Promise.all([
    prisma.course.findUnique({
      where: { id: session.courseId },
      select: { contractPlan: true, contractStartedAt: true, trialEndsAt: true, contractEndsAt: true, launchBonus: { select: { amountCents: true, releasedAt: true } } },
    }),
    bonusSlots(),
    live ? nextBonusCents() : Promise.resolve(null),
  ]);
  if (!c) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({
    live,
    plan: c.contractPlan,
    startedAt: c.contractStartedAt?.toISOString() ?? null,
    trialEndsAt: c.trialEndsAt?.toISOString() ?? null,
    contractEndsAt: c.contractEndsAt?.toISOString() ?? null,
    bonusCents: c.launchBonus && !c.launchBonus.releasedAt ? c.launchBonus.amountCents : null,
    // Review of #786: the platform's slot count is shown to courses only once the plans are offered in the agreement.
    slotsLeft: live ? slots.tiers.reduce((n, t) => n + t.remaining, 0) : null,
    // What a one-year signing would claim now (a course that already held a slot gets none).
    nextBonusCents: live && !c.launchBonus ? nextBonus : null,
    // Plans the owner may move to here; a course with no plan picks one when it signs.
    canChoose: live && isContractPlan(c.contractPlan) ? CONTRACT_PLANS.filter(p => ownerMayChoose(c.contractPlan, p)) : [],
  });
}

export async function POST(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.isStaff) return NextResponse.json({ error: STAFF_FORBIDDEN }, { status: 403 });
  if (!contractPlansLive()) return NextResponse.json({ error: 'Plans aren’t open yet.' }, { status: 409 });
  const body = await req.json().catch(() => ({}));
  const plan = body?.plan;
  if (!isContractPlan(plan)) return NextResponse.json({ error: 'Choose one year or month-to-month.' }, { status: 400 });
  const course = await prisma.course.findUnique({ where: { id: session.courseId }, select: { contractPlan: true } });
  if (!course) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // A course with no plan yet chooses it when it signs the agreement that sets the plans out.
  if (!isContractPlan(course.contractPlan)) return NextResponse.json({ error: 'Sign the course agreement to choose your plan.' }, { status: 409 });
  if (!ownerMayChoose(course.contractPlan, plan)) return NextResponse.json({ error: 'That change isn’t available for your plan. Email us and we’ll sort it out.' }, { status: 409 });
  const oa = (await agreementStatus(session.courseId)).documents.find(d => d.document === 'operator_agreement');
  if (!oa || oa.needsSigning) return NextResponse.json({ error: 'Sign the current course agreement first.' }, { status: 409 });
  const r = await setContractPlan(session.courseId, { plan }, `owner:${session.email}`);
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ success: true, plan: r.plan, bonus: r.bonus });
}
