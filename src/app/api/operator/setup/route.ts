import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { counterModeOn } from '@/lib/counter-mode';
import { countersFromSetupOnce } from '@/lib/counter-admin';
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, requirePermission, type ResolvedSession } from '@/lib/session';
import { settingActor } from '@/lib/actor';
import { setupV2Switch } from '@/lib/onboarding-switch';
import { askToGoLive, type GoLiveRefusal } from '@/lib/course-golive';
import { ownerSetupView, pageDataMissing, isPageNow, isPageLater, PAGE_COURSE_SELECT, COMES_WITH_COUNTER_MODE, type SetupPageNow } from '@/lib/setup-owner';
import { anyInstalled, countersLine, devicesLine, parseCountersAnswers, parseNewDevice, readCountersAnswers, readDevices, MAX_DEVICES, type SetupDevice } from '@/lib/setup-counters';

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
//                       counters, tabs, pins, devices: 409 (they are stamped by their own actions below).
// SETUP-COUNTERS-FORMS (Cam 2026-12-07: "why does it just say can wait what if they want to fill it out"): steps 4-6
// can be answered now. They save ANSWERS (lib/setup-counters): no PIN, device pairing or Course.takesCash changes
// here, and none of them gates going live while counter mode is not built. One exception (#778, Beast 2026-12-17):
// with counter mode on, the OWNER's counters save also makes the counters once (countersFromSetupOnce), as Team →
// Counters' first open does.
//   counters { answers }            what they run, payments, overnight cash, close-out: saved whole, and stamps
//                                   countersDoneAt and tabsDoneAt (what each counter shows follows from the answers).
//   pins_just_me                    the owner only: "Just me for now". Stamps pinsDoneAt.
//   pins_team                       the owner only: stamps pinsDoneAt once the course has someone on its team (people
//                                   are added through Team's own invite, /api/operator/staff/invite); 409 with nobody.
//   device_add { name, type }       names a device they'll use.
//   device_remove { id }
//   device_installed { id, installed }  "Done on this device". devicesDoneAt is set while at least one listed
//                                   device is installed, and cleared when none is.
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
  const a = settingActor(session);
  return { ...a, name: a.name.slice(0, 120) };
}

/** One writer at a time on a course's setup row, so two saves can't each read the list the other is replacing. */
const lockSetup = (tx: Prisma.TransactionClient, courseId: string) => tx.$queryRaw`SELECT id FROM "CourseSetup" WHERE "courseId" = ${courseId} FOR UPDATE`;

type Actor = Awaited<ReturnType<typeof actorOf>>;
/** One CourseSettingChange row, only when the value really changed. */
async function logChange(tx: Prisma.TransactionClient, courseId: string, actor: Actor, field: string, before: string, after: string) {
  if (before === after) return;
  await tx.courseSettingChange.create({ data: { courseId, actorType: actor.type, actorId: actor.id, actorName: actor.name, field, before, after } });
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

  if (action === 'counters') {
    const parsed = parseCountersAnswers(body.answers);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const now = new Date();
    const actor = await actorOf(session);
    await prisma.$transaction(async tx => {
      await lockSetup(tx, courseId);
      const before = await tx.courseSetup.findUniqueOrThrow({ where: { courseId }, select: { countersAnswers: true, countersDoneAt: true, tabsDoneAt: true } });
      await tx.courseSetup.update({ where: { courseId }, data: {
        countersAnswers: parsed.value as Prisma.InputJsonValue,
        ...(before.countersDoneAt ? {} : { countersDoneAt: now }), ...(before.tabsDoneAt ? {} : { tabsDoneAt: now }),
      } });
      await logChange(tx, courseId, actor, 'setup.counters', countersLine(readCountersAnswers(before.countersAnswers)), countersLine(parsed.value));
    });
    // Beast 2026-12-17 (#778: "it should just all be right there"): with counter mode on, the owner's answers make the
    // counters at once (the same one-time make Team → Counters does on first open; never again once any exist).
    // Counters are the owner's alone (COUNTER-MODE point 5), so a manager's save only records answers.
    if (counterModeOn() && !session.isStaff && session.operatorId) await countersFromSetupOnce(courseId);
    return view(session);
  }

  if (action === 'pins_just_me' || action === 'pins_team') {
    // Who works here is the owner's alone (Team's own rule, lib/team-route).
    if (session.isStaff || !session.operatorId) return OWNER_ONLY('say who works here');
    const justMe = action === 'pins_just_me';
    if (!justMe && (await prisma.courseStaff.count({ where: { courseId, removedAt: null } })) === 0) {
      return NextResponse.json({ error: 'Add someone first, or choose Just me for now.' }, { status: 409 });
    }
    const now = new Date();
    const actor = await actorOf(session);
    await prisma.$transaction(async tx => {
      await lockSetup(tx, courseId);
      const before = await tx.courseSetup.findUniqueOrThrow({ where: { courseId }, select: { pinsJustMe: true, pinsDoneAt: true } });
      await tx.courseSetup.update({ where: { courseId }, data: { pinsJustMe: justMe, ...(before.pinsDoneAt ? {} : { pinsDoneAt: now }) } });
      await logChange(tx, courseId, actor, 'setup.pinsJustMe', before.pinsJustMe == null ? '' : String(before.pinsJustMe), String(justMe));
    });
    return view(session);
  }

  if (action === 'device_add' || action === 'device_remove' || action === 'device_installed') {
    const added = action === 'device_add' ? parseNewDevice(body) : null;
    if (added && !added.ok) return NextResponse.json({ error: added.error }, { status: 400 });
    if (action !== 'device_add' && (typeof body.id !== 'string' || !body.id)) return NextResponse.json({ error: 'Unknown device' }, { status: 400 });
    if (action === 'device_installed' && typeof body.installed !== 'boolean') return NextResponse.json({ error: 'Unknown device' }, { status: 400 });
    const now = new Date();
    const actor = await actorOf(session);
    const refused = await prisma.$transaction(async tx => {
      await lockSetup(tx, courseId);
      const before = await tx.courseSetup.findUniqueOrThrow({ where: { courseId }, select: { devicesList: true, devicesDoneAt: true } });
      const was = readDevices(before.devicesList);
      let list: SetupDevice[];
      if (added?.ok) {
        if (was.length >= MAX_DEVICES) return `You can list up to ${MAX_DEVICES} devices.`;
        list = [...was, { id: randomUUID(), name: added.value.name, type: added.value.type, installedAt: null, installedByOwner: false }];
      } else {
        if (!was.some(d => d.id === body.id)) return 'That device isn’t on your list any more.';
        list = action === 'device_remove'
          ? was.filter(d => d.id !== body.id)
          : was.map(d => (d.id !== body.id ? d : body.installed
            ? (d.installedAt ? d : { ...d, installedAt: now.toISOString(), installedByOwner: !session.isStaff })
            : { ...d, installedAt: null, installedByOwner: false }));
      }
      // Done while at least one listed device has the app; not done again when none has.
      const doneAt = anyInstalled(list) ? (before.devicesDoneAt ?? now) : null;
      await tx.courseSetup.update({ where: { courseId }, data: { devicesList: list as Prisma.InputJsonValue, devicesDoneAt: doneAt } });
      await logChange(tx, courseId, actor, 'setup.devices', devicesLine(was), devicesLine(list));
      return null;
    });
    if (refused) return NextResponse.json({ error: refused }, { status: 409 });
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
