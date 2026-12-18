import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, STAFF_FORBIDDEN } from '@/lib/session';
import { bonusSlots, contractPlansLive, bonusQuoteFor, bonusChoiceEnd, BONUS_WINDOW_SELECT, setContractPlan, HoldsBonusError, PlanChangedError } from '@/lib/contract-plans';
import { settingActor } from '@/lib/actor';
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
  if (!oa || oa.needsSigning || !oa.acceptedVersion || oa.acceptedVersion < PLANS_AGREEMENT_VERSION) return false;
  // A full signing (name, title, authority), never the older one-click accept, which leaves the signer's name empty.
  return !!(await prisma.agreementAcceptance.findFirst({ where: { courseId, document: 'operator_agreement', version: { gte: PLANS_AGREEMENT_VERSION }, signerName: { not: '' } }, select: { id: true } }));
}

export async function GET() {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.isStaff) return NextResponse.json({ error: STAFF_FORBIDDEN }, { status: 403 });
  const live = contractPlansLive();
  const [c, slots] = await Promise.all([
    prisma.course.findUnique({
      where: { id: session.courseId },
      select: { contractEndsAt: true, isTest: true, archivedAt: true, active: true, liveStatus: true, firstWentLiveAt: true, welcomeEmailSentAt: true, ...BONUS_WINDOW_SELECT, launchBonus: { select: { amountCents: true, releasedAt: true } } },
    }),
    bonusSlots(),
  ]);
  if (!c) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const quote = live ? await bonusQuoteFor(c) : null;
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
    // Cam 2026-12-18: a one-year course's bonus place is confirmed by GreenReserve (Cam) once it is live; never at the click.
    liveNow: c.active && c.liveStatus === 'live',
    // Cam 2026-12-18: a one-year term chosen before launch starts the day the course first goes live.
    termAtGoLive: c.contractPlan === 'one_year' && !c.firstWentLiveAt && !c.active && !c.welcomeEmailSentAt,
    // The next place a one-year course could be given (a test or archived course, or one that already held a slot, gets none).
    nextBonusCents: quote,
    // Cam 2026-12-18: the last day a trial or month-to-month course may choose one year for a bonus place, only while it
    // could still get one (window open, a place left, never held one, not test or archived: the quote says all that).
    bonusChoiceUntil: quote !== null && c.contractPlan !== 'one_year' ? bonusChoiceEnd(c)?.toISOString() ?? null : null,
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
  try {
    const r = await setContractPlan(session.courseId, { plan, from: course.contractPlan, audit: settingActor(session) }, session.actorLabel);
    if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json({ success: true, plan: r.plan, bonus: r.bonus });
  } catch (e) {
    if (e instanceof PlanChangedError || e instanceof HoldsBonusError) return NextResponse.json({ error: e.message }, { status: 409 });
    throw e;
  }
}
