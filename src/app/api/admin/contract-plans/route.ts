import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveAdminSession, requireRole, requireOwner, ownerGateError, areaGate, stepUpRequired, MANAGER_PLUS, VIEWER_PLUS, type AdminSession } from '@/lib/admin-session';
import { auditAdmin, needReason, reasonOf } from '@/lib/admin-audit';
import { bonusSlots, bonusWindowOk, releaseLaunchBonus, setContractPlan, claimLaunchBonus, HoldsBonusError, PlanChangedError } from '@/lib/contract-plans';
import { isContractPlan } from '@/lib/contract-plan-terms';
import { REAL_COURSE } from '@/lib/real-courses';
import { todayIn } from '@/lib/course-time';

// CONTRACT-PLANS and LAUNCH-BONUS (Cam 2026-12-17). Admin's contract plans and launch signing-bonus slots.
// Gate: the Courses area, then the role for what is asked.
// GET              viewer or above: slots per bonus tier (claimed, remaining), every claim, how many real courses are
//                  on each plan, the trials ending in the next 14 days, and the live one-year courses waiting for a place.
// GET ?courseId=   viewer or above: that course's plan, dates and bonus claim, plus the slots left.
// POST { action: 'set', courseId, plan, startedAt? }   manager or above: put the course on a plan (lib/contract-plans
//                  setContractPlan). Recording a plan never takes a bonus place (the claim action does); 'one_year'
//                  is a twelve-month commitment for the course, so putting a course on it or taking one off it stays
//                  the owner's alone, with step-up; the plan the gate read is re-checked under the claim lock (409 if it moved).
// POST { action: 'claim', courseId }                   owner only, with step-up: take the next bonus place for a live
//                  one-year course (Cam 2026-12-18: the only way a place is taken).
// POST { action: 'release', claimId, reason }          owner only, with step-up and a reason: free a claimed slot (the course
//                  did not keep its one-year contract). The record stays, marked released.
// Every write is recorded in the admin audit log. Nothing here moves money: GreenReserve pays a bonus outside the app.

export const dynamic = 'force-dynamic';

async function gate(roles: string[]): Promise<{ session: AdminSession } | { res: NextResponse }> {
  const session = await resolveAdminSession();
  if (!session) return { res: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const noArea = areaGate(session, 'courses');
  if (noArea) return { res: noArea };
  if (!requireRole(session, roles)) return { res: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  return { session };
}

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

export async function GET(req: NextRequest) {
  const g = await gate(VIEWER_PLUS);
  if ('res' in g) return g.res;
  const courseId = req.nextUrl.searchParams.get('courseId');
  const slots = await bonusSlots();
  if (courseId) {
    const c = await prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, isTest: true, archivedAt: true, active: true, liveStatus: true, firstWentLiveAt: true, welcomeEmailSentAt: true, contractPlan: true, contractStartedAt: true, trialEndsAt: true, contractEndsAt: true, timezone: true, bonusChoiceUntil: true, oneYearChosenAt: true },
    });
    if (!c) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json({
      course: { id: c.id, isTest: c.isTest, archived: !!c.archivedAt, liveNow: c.active && c.liveStatus === 'live', termAtGoLive: c.contractPlan === 'one_year' && !c.firstWentLiveAt && !c.active && !c.welcomeEmailSentAt, plan: c.contractPlan, startedAt: iso(c.contractStartedAt), trialEndsAt: iso(c.trialEndsAt), contractEndsAt: iso(c.contractEndsAt), today: todayIn(c.timezone), bonusChoiceUntil: iso(c.bonusChoiceUntil), bonusWindowOk: bonusWindowOk(c) },
      claim: slots.claims.find(x => x.courseId === c.id) ?? null,
      tiers: slots.tiers,
    });
  }
  const soon = new Date(Date.now() + 14 * 86_400_000);
  const [byPlan, trialsEnding, waiting] = await Promise.all([
    prisma.course.groupBy({ by: ['contractPlan'], where: { ...REAL_COURSE, archivedAt: null }, _count: { _all: true } }),
    prisma.course.findMany({
      where: { ...REAL_COURSE, archivedAt: null, contractPlan: 'trial', trialEndsAt: { lte: soon } },
      orderBy: { trialEndsAt: 'asc' }, select: { id: true, name: true, trialEndsAt: true },
    }),
    // Cam 2026-12-18: places wait for him; these are the live one-year courses still waiting, in the order their
    // one-year term began (go-live day for a course that chose it before launch, the day of the choice otherwise).
    prisma.course.findMany({
      where: { ...REAL_COURSE, archivedAt: null, contractPlan: 'one_year', active: true, liveStatus: 'live', launchBonus: { is: null } },
      orderBy: [{ contractStartedAt: 'asc' }, { name: 'asc' }], select: { id: true, name: true, contractStartedAt: true, contractPlan: true, bonusChoiceUntil: true, oneYearChosenAt: true },
    }).then(rows => rows.filter(r => bonusWindowOk(r))),
  ]);
  return NextResponse.json({
    ...slots,
    plans: Object.fromEntries(byPlan.map(p => [p.contractPlan || 'none', p._count._all])),
    trialsEnding: trialsEnding.map(t => ({ id: t.id, name: t.name, trialEndsAt: iso(t.trialEndsAt) })),
    waiting: waiting.map(w => ({ id: w.id, name: w.name, since: iso(w.contractStartedAt) })),
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  if (body.action === 'set') {
    const g = await gate(MANAGER_PLUS);
    if ('res' in g) return g.res;
    const courseId = typeof body.courseId === 'string' ? body.courseId : '';
    if (!isContractPlan(body.plan)) return NextResponse.json({ error: 'Pick a plan.' }, { status: 400 });
    // A one-year contract is a twelve-month commitment: putting a course on it, or taking one off it (a live course
    // may be waiting for its bonus place), is the owner's alone, with step-up (security review of #796).
    const current = courseId ? (await prisma.course.findUnique({ where: { id: courseId }, select: { contractPlan: true } }))?.contractPlan : undefined;
    if (body.plan === 'one_year' || current === 'one_year') {
      if (!requireOwner(g.session)) return NextResponse.json({ error: 'Only the owner can put a course on, or take it off, a one-year contract.' }, { status: 403 });
      const su = stepUpRequired(g.session);
      if (su) return su;
    }
    let startedAt: Date | undefined;
    if (body.startedAt !== undefined && body.startedAt !== null && body.startedAt !== '') {
      const raw = typeof body.startedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.startedAt) ? body.startedAt : '';
      // A term date: the picked calendar day at 00:00 UTC (termDay, Cam 2026-12-18).
      const d = raw ? new Date(`${raw}T00:00:00Z`) : null;
      // A real calendar day (no Feb 31) from 2026 to a year from today.
      const latest = new Date(Date.now() + 366 * 86_400_000);
      if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw || raw < '2026-01-01' || d > latest) {
        return NextResponse.json({ error: 'The start date must be a real date from 2026 to a year from today.' }, { status: 400 });
      }
      startedAt = d;
    }
    const before = await prisma.course.findUnique({ where: { id: courseId }, select: { contractPlan: true, contractStartedAt: true } });
    if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    let r: Awaited<ReturnType<typeof setContractPlan>>;
    try {
      r = await setContractPlan(courseId, { plan: body.plan, startedAt, from: current ?? '' }, g.session.name || 'admin');
    } catch (e) {
      if (e instanceof HoldsBonusError) return NextResponse.json({ error: e.message }, { status: 409 });
      // The owner gate above decided on `current`; re-checked under the claim lock so a race can't slip past it.
      if (e instanceof PlanChangedError) return NextResponse.json({ error: 'This course’s plan just changed. Refresh and try again.' }, { status: 409 });
      throw e;
    }
    if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    await auditAdmin(g.session, {
      action: 'contract_plan_set', targetType: 'course', targetId: courseId, courseId,
      before: { plan: before.contractPlan, startedAt: iso(before.contractStartedAt) },
      after: { plan: r.plan, startedAt: iso(r.startedAt), bonus: r.bonus },
    });
    return NextResponse.json({ ok: true, plan: r.plan, bonus: r.bonus });
  }
  if (body.action === 'claim') {
    const session = await resolveAdminSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const noArea = areaGate(session, 'courses');
    if (noArea) return noArea;
    if (!requireOwner(session)) return NextResponse.json({ error: ownerGateError(session) }, { status: 403 });
    const su = stepUpRequired(session);
    if (su) return su;
    const courseId = typeof body.courseId === 'string' ? body.courseId : '';
    const bonus = await claimLaunchBonus(courseId, session.name || 'owner');
    if (!bonus.claimed && bonus.why === 'not_found') return NextResponse.json({ error: 'Not found' }, { status: 404 });
    await auditAdmin(session, { action: 'launch_bonus_claim', targetType: 'course', targetId: courseId, courseId, after: { bonus } });
    return NextResponse.json({ ok: true, bonus });
  }
  if (body.action === 'release') {
    const session = await resolveAdminSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const noArea = areaGate(session, 'courses');
    if (noArea) return noArea;
    if (!requireOwner(session)) return NextResponse.json({ error: ownerGateError(session) }, { status: 403 });
    const su = stepUpRequired(session);
    if (su) return su;
    const nr = needReason('launch_bonus_release', body);
    if (nr) return nr;
    const claimId = typeof body.claimId === 'string' ? body.claimId : '';
    const claim = await prisma.launchBonusClaim.findUnique({ where: { id: claimId }, select: { courseId: true, tier: true, slot: true, releasedAt: true } });
    if (!claim) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (claim.releasedAt) return NextResponse.json({ error: 'That slot is already free.' }, { status: 409 });
    const ok = await releaseLaunchBonus(claimId, session.name || 'owner', reasonOf(body));
    if (!ok) return NextResponse.json({ error: 'That slot is already free.' }, { status: 409 });
    await auditAdmin(session, { action: 'launch_bonus_release', targetType: 'launch_bonus', targetId: claimId, courseId: claim.courseId, before: { tier: claim.tier, slot: claim.slot }, reason: reasonOf(body) });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
