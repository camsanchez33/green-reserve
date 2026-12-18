import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, liveOperatorSession } from '@/lib/session';
import { ALL_KEYS } from '@/lib/staff-permissions';
import { IDLE_MS, ACTIVITY_EVERY_MS } from '@/lib/counter-session';
import { courseInCounterMode } from '@/lib/register-drawer';
import { counterModeOn } from '@/lib/counter-mode';
import { courseTakesCash } from '@/lib/takes-cash';

// Lists every course this operator owns, plus which one is currently active
// (per resolveDashboardSession's cookie logic) — feeds the dashboard's course
// switcher. Staff belong to exactly one course and never see a switcher.
export async function GET() {
  const session = await liveOperatorSession(); // audit 2026-11-24 L1: a killed cookie (old sessionVersion) is refused
  if (!session) {
    // COUNTER-MODE part 3: no live email login here, so a counter tablet's PIN session if there is one (an email
    // login, even a dead one, is never passed over for it: resolveDashboardSession only reads the counter session
    // when this browser has no email login cookie). What the rail needs, never a token or an id.
    const c = await resolveDashboardSession();
    if (!c?.counter) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({
      courses: [], activeCourseId: null, isStaff: true, permissions: c.permissions,
      counterMode: counterModeOn(), takesCash: await courseTakesCash(c.courseId), counter: { name: c.counter.deviceName || c.counter.counterName, counterName: c.counter.counterName, person: c.actorName, pin: c.counter.pin, tabs: c.counter.tabs, takesCash: c.counter.takesCash, idleMs: IDLE_MS, activityEveryMs: ACTIVITY_EVERY_MS },
    });
  }
  // #794: an email login on a counter tablet (lib/paired-login) locks after the same idle time as a PIN session; the
  // rail's idle timer and activity pings run for it as for a PIN session. Absent for every other email login.
  const tabletLogin = session.cd ? { idleMs: IDLE_MS, activityEveryMs: ACTIVITY_EVERY_MS } : null;
  // SD-1: the sidebar hides the configuration tabs for staff — no point
  // offering doors that now 403.
  // SP-A: the login's permissions ride along — the sidebar, the tee sheet and
  // every page hide what this login can't do (the routes enforce it).
  if (session.kind !== 'operator') {
    const staff = await resolveDashboardSession();
    if (!staff) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ courses: [], activeCourseId: null, isStaff: true, permissions: staff.permissions, counterMode: await courseInCounterMode(staff.courseId), takesCash: await courseTakesCash(staff.courseId), tabletLogin });
  }

  const courses = await prisma.course.findMany({
    where: { operatorId: session.operatorId },
    select: { id: true, name: true, slug: true, active: true, liveStatus: true },
    orderBy: { createdAt: 'asc' },
  });

  const resolved = await resolveDashboardSession();

  // CASH-OFF-WORDS (Cam 2026-12-11): takesCash = the active course's Course.takesCash, so every dashboard page can leave
  // out cash buttons, labels and hints when it is off (display only; the routes refuse cash on their own).
  // Part 4b final review (2026-12-09): counterMode = this course is in counter mode (lib/counter-mode switched on and the
  // course has counters): only then do the register's wider read gates show (OpenRegister).
  return NextResponse.json({ courses, activeCourseId: resolved?.courseId ?? courses[0]?.id ?? null, isStaff: false, permissions: ALL_KEYS, counterMode: resolved ? await courseInCounterMode(resolved.courseId) : false, takesCash: resolved ? await courseTakesCash(resolved.courseId) : false, tabletLogin });
}
