import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, STAFF_FORBIDDEN } from '@/lib/session';
import { bonusSlots, contractPlansLive, nextBonusCents, setContractPlan, HoldsBonusError, PlanChangedError } from '@/lib/contract-plans';
import { CONTRACT_PLANS, PLANS_AGREEMENT_VERSION, isContractPlan, ownerMayChoose } from '@/lib/contract-plan-terms';
import { agreementStatus } from '@/lib/agreement-gate';

// CONTRACT-PLANS (Cam 2026-12-17): the course owner's own contract plan, shown in setup beside the agreements.
// #795: once the agreement that offers the plans is current (contractPlansLive), the owner picks a plan when signing
// it (/api/operator/sign) and may later move a trial to one year or month-to-month, or month-to-month to one year,
// here (ownerMayChoose). Before that it is read only. The owner alone (a staff login is refused, as for signing).
// Course-scoped by the session; the bonus line says only how many slots are left, never which courses claimed them.

export const dynamic = 'force-dynamic';

/** Review of #796: the owner chooses only under the agreement that sets the plans out, signed at that version or
 *  later (an older signature still counts as "signed" until Publish starts the re-sign window). */
async function signedPlansAgreement(courseId: string): Promise<boolean> {
  const oa = (await agreementStatus(courseId)).documents.find(d => d.document === 'operator_agreement');
  return !!oa && !oa.needsSigning && !!oa.acceptedVersion && oa.acceptedVersion >= PLANS_AGREEMENT_VERSION;
}

export async function GET() {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.isStaff) return NextResponse.json({ error: STAFF_FORBIDDEN }, { status: 403 });
  const live = contractPlansLive();
  const [c, slots, nextBonus] = await Promise.all([
    prisma.course.findUnique({
      where: { id: session.courseId },
      select: { contractPlan: true, contractStartedAt: true, trialEndsAt: true, contractEndsAt: true, isTest: true, archivedAt: true, launchBonus: { select: { amountCents: true, releasedAt: true } } },
    }),
    bonusSlots(),
    live ? nextBonusCents() : Promise.resolve(null),
  ]);
  if (!c) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const mayChoose = live && !c.archivedAt && await signedPlansAgreement(session.courseId);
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
    nextBonusCents: live && !c.launchBonus && !c.isTest && !c.archivedAt ? nextBonus : null,
    // Plans the owner may move to here, once signed under the plans agreement (a course that signed but has no plan,
    // say the plan write failed, picks any).
    canChoose: mayChoose ? CONTRACT_PLANS.filter(p => ownerMayChoose(c.contractPlan, p)) : [],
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
  const course = await prisma.course.findUnique({ where: { id: session.courseId }, select: { contractPlan: true, archivedAt: true } });
  if (!course) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (course.archivedAt) return NextResponse.json({ error: 'This course is archived. Email us to change its plan.' }, { status: 409 });
  if (!(await signedPlansAgreement(session.courseId))) return NextResponse.json({ error: 'Sign the current course agreement first.' }, { status: 409 });
  if (!ownerMayChoose(course.contractPlan, plan)) return NextResponse.json({ error: 'That change isn’t available for your plan. Email us and we’ll sort it out.' }, { status: 409 });
  // The bonus the owner was shown: if the next slot changed since, say so before committing them to a year.
  if (plan === 'one_year' && typeof body?.quotedCents === 'number') {
    const now = await nextBonusCents();
    if ((now ?? 0) !== body.quotedCents) return NextResponse.json({ error: now ? `The bonus available now is $${(now / 100).toLocaleString('en-US')}. Check it and choose again.` : 'The launch bonuses are all taken now. Check and choose again.', nextBonusCents: now }, { status: 409 });
  }
  try {
    const r = await setContractPlan(session.courseId, { plan, from: course.contractPlan, audit: { actorType: 'operator', actorId: session.operatorId ?? '', actorName: session.actorLabel } }, session.actorLabel);
    if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json({ success: true, plan: r.plan, bonus: r.bonus });
  } catch (e) {
    if (e instanceof PlanChangedError || e instanceof HoldsBonusError) return NextResponse.json({ error: e.message }, { status: 409 });
    throw e;
  }
}
