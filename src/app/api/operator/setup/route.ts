import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, requirePermission, type ResolvedSession } from '@/lib/session';
import { setupV2Switch } from '@/lib/onboarding-switch';
import { askToGoLive, type GoLiveRefusal } from '@/lib/course-golive';
import { ownerSetupView, pageDataMissing, isPageNow, isPageLater, PAGE_COURSE_SELECT, COMES_WITH_COUNTER_MODE, type SetupPageNow } from '@/lib/setup-owner';

// Onboarding v2 (Build 2026-12-03, lanes/build.md "Onboarding v2 — build plan"), PR 3: the owner's setup API, read
// by the setup frame (/dashboard/setup, PR 4). Answers 404 to everything while SETUP_V2_ON is off
// (lib/onboarding-switch), checked before the session, exactly like /api/admin/course-setup.
//
// Gate: a dashboard session (owner, or a staff login) holding 'settings.edit' — the key Settings → Your course
// gates on, so in practice the owner or a manager. The course is the session's, never the body's. A course with
// no CourseSetup row (not a v2 course) answers 404.
//
// GET   the frame's state (lib/setup-owner ownerSetupView): progress from real facts, per page done, the two
//       switches, the page each Go live row's Fix opens, whether this login may press We're ready to go live,
//       and whether the owner already has (waitingForApproval).
// POST { action }:
//   page_done { page }  stamps <page>DoneAt when pageDataMissing allows it: basics, rates and extras need their
//                       data saved. cancel needs a whole stored policy and records that the owner reviewed and
//                       accepted the policy shown (describePolicy()) by pressing Continue, defaults included, not
//                       that they edited it; owner only (the policy is, SP-A). look always stamps (Continue always
//                       works there; "Logo added" reads the real logo). rates also needs 'schedule.edit'.
//                       counters, tabs, pins, devices: 409 for now.
//   extras { hasMemberships, runsEvents }  saves both answers (booleans) and stamps extrasDoneAt.
//   ready               the owner only (a manager gets 403): askToGoLive(). The owner never sets the course live
//                       (Cam 2026-12-03: admin approves first); it stamps CourseSetup.readyAt once and tells admin@,
//                       and admin's Set live is the approval. This route sends nothing of its own.
// Every write is recorded as a CourseSettingChange row (field 'setup.<page>Done', 'setup.hasMemberships',
// 'setup.runsEvents'), as the neighbouring settings routes record theirs; ready's row is askToGoLive's own.

export const dynamic = 'force-dynamic';

const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 });
const OWNER_ONLY = (what: string) => NextResponse.json({ error: `Only the course owner can ${what}.` }, { status: 403 });

type Gate = { session: ResolvedSession } | { res: NextResponse };
async function gate(): Promise<Gate> {
  const session = await resolveDashboardSession();
  if (!session) return { res: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const denied = requirePermission(session, 'settings.edit');
  if (denied) return { res: denied };
  return { session };
}

/** Who is writing, from the signed-in login's own row (never from the request), as the booking-look route. */
async function actorOf(session: ResolvedSession) {
  if (session.isStaff) {
    const me = await prisma.courseStaff.findUnique({ where: { id: session.staffId ?? '' }, select: { name: true } });
    return { type: 'staff' as const, id: session.staffId ?? '', name: (me?.name ?? '').slice(0, 120) };
  }
  const me = await prisma.courseOperator.findUnique({ where: { id: session.operatorId ?? '' }, select: { name: true } });
  return { type: 'operator' as const, id: session.operatorId ?? '', name: (me?.name ?? '').slice(0, 120) };
}

async function view(session: ResolvedSession) {
  const v = await ownerSetupView(session.courseId, { isOwner: !session.isStaff });
  return v ? NextResponse.json(v) : notFound();
}

export async function GET() {
  if (!setupV2Switch.isOn()) return notFound();
  const g = await gate();
  if ('res' in g) return g.res;
  return view(g.session);
}

/** askToGoLive's refusal in the owner's words; `fix` is where the frame sends them. */
function goLiveAnswer(r: GoLiveRefusal): NextResponse {
  switch (r.missing) {
    case 'stripe': return NextResponse.json({ error: 'Connect Stripe before you go live.', missing: r.missing, fix: 'paid' }, { status: r.status });
    case 'agreement': return NextResponse.json({ error: 'Sign the agreements before you go live.', missing: r.missing, fix: 'agreements' }, { status: r.status });
    case 'setup':
      if (r.status === 404) return notFound();
      return NextResponse.json({ error: `Finish these before you go live: ${(r.blocking ?? []).join(', ')}.`, missing: r.missing, blocking: r.blocking ?? [] }, { status: r.status });
    case 'live': return NextResponse.json({ error: r.error, missing: r.missing }, { status: r.status });
    case 'owner': return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
}

export async function POST(req: NextRequest) {
  if (!setupV2Switch.isOn()) return notFound();
  const g = await gate();
  if ('res' in g) return g.res;
  const { session } = g;
  const courseId = session.courseId;
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const action = body.action;

  const setup = await prisma.courseSetup.findUnique({ where: { courseId }, select: { id: true, hasMemberships: true, runsEvents: true } });
  if (!setup) return notFound();

  if (action === 'page_done') {
    const page = body.page;
    if (isPageLater(page)) return NextResponse.json({ error: COMES_WITH_COUNTER_MODE }, { status: 409 });
    if (!isPageNow(page)) return NextResponse.json({ error: 'Unknown page' }, { status: 400 });
    // SP-A: the cancellation policy is the owner's alone, so only the owner accepts it for setup.
    if (page === 'cancel' && session.isStaff) return OWNER_ONLY('set the cancellation policy');
    // Rates and tee times is the Schedule page: marking it done needs the key that edits it.
    if (page === 'rates') { const denied = requirePermission(session, 'schedule.edit'); if (denied) return denied; }
    const course = await prisma.course.findUnique({ where: { id: courseId }, select: PAGE_COURSE_SELECT });
    if (!course) return notFound();
    const missing = pageDataMissing(page as SetupPageNow, course, setup);
    if (missing) return NextResponse.json({ error: missing, page }, { status: 409 });
    const field = `${page}DoneAt` as const;
    const now = new Date();
    const actor = await actorOf(session);
    await prisma.$transaction(async tx => {
      // The first stamp stays: a later save of the same page changes nothing here.
      const r = await tx.courseSetup.updateMany({ where: { courseId, [field]: null }, data: { [field]: now } });
      if (r.count === 1) {
        await tx.courseSettingChange.create({ data: { courseId, actorType: actor.type, actorId: actor.id, actorName: actor.name, field: `setup.${page}Done`, before: '', after: now.toISOString() } });
      }
    });
    return view(session);
  }

  if (action === 'extras') {
    const { hasMemberships, runsEvents } = body;
    if (typeof hasMemberships !== 'boolean' || typeof runsEvents !== 'boolean') return NextResponse.json({ error: 'Answer both questions.' }, { status: 400 });
    const now = new Date();
    const actor = await actorOf(session);
    await prisma.$transaction(async tx => {
      const before = await tx.courseSetup.findUniqueOrThrow({ where: { courseId }, select: { hasMemberships: true, runsEvents: true, extrasDoneAt: true } });
      await tx.courseSetup.update({ where: { courseId }, data: { hasMemberships, runsEvents, ...(before.extrasDoneAt ? {} : { extrasDoneAt: now }) } });
      const changes = [
        { field: 'setup.hasMemberships', before: before.hasMemberships == null ? '' : String(before.hasMemberships), after: String(hasMemberships) },
        { field: 'setup.runsEvents', before: before.runsEvents == null ? '' : String(before.runsEvents), after: String(runsEvents) },
      ].filter(c => c.before !== c.after);
      if (changes.length) {
        await tx.courseSettingChange.createMany({ data: changes.map(c => ({ courseId, actorType: actor.type, actorId: actor.id, actorName: actor.name, ...c })) });
      }
    });
    return view(session);
  }

  if (action === 'ready') {
    if (session.isStaff || !session.operatorId) return OWNER_ONLY('tell GreenReserve the course is ready to go live');
    const actor = await actorOf(session);
    const r = await askToGoLive(courseId, { operatorId: session.operatorId, name: actor.name });
    if (!r.ok) return goLiveAnswer(r);
    return view(session);
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
