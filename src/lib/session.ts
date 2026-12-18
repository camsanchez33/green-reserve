import { cookies } from 'next/headers';
import { getOperatorSession, type DashboardSession } from './auth';
import { NextResponse } from 'next/server';
import { prisma } from './prisma';
import { ALL_KEYS, deniedMessage, type PermissionKey } from './staff-permissions';
import { resolveMemberPermissions } from './team-access';
import { loginActor } from './actor';
import { COUNTER_DEVICE_COOKIE, COUNTER_SESSION_COOKIE, readCounterSessionToken, sessionMatches } from './counter-session';
import { readCounterDevice, type LiveDevice } from './counter-device';
import { counterStaffPermissions, counterLabel } from './counter-pin';
import { counterModeOn } from './counter-mode';
import { pairedLoginStands } from './paired-login';

export const ACTIVE_COURSE_COOKIE = 'gr_active_course';

// SD-1: staff run the tee sheet; they do not configure the course. "Staff (tee
// sheet access)" was a label the API never enforced — a staff login (which has
// no 2FA) could change fees, add or delete staff, and un-list the course. Every
// write on a configuration route returns this; reads stay open because the
// tee-sheet page needs the course's config to render.
export const STAFF_FORBIDDEN = 'Staff accounts run the tee sheet but cannot change course settings — ask the course operator.';

export interface ResolvedSession {
  courseId: string;
  email: string;
  operatorId: string | null;  // null for staff
  staffId: string | null;     // null for operators
  isStaff: boolean;
  /** SP-A: what this login may do. Owners have every key. */
  permissions: PermissionKey[];
  /** COUNTER-MODE: who is acting (lib/actor). The row id of the person signed in. */
  actorId: string;
  /** Their name on that row ('' when none). */
  actorName: string;
  /** What the text columns store (soldBy, closedBy …): the sign-in email for an owner or staff login. */
  actorLabel: string;
  /** COUNTER-MODE part 3: set only for a counter session (a PIN on a paired counter tablet); absent for an email login. */
  counter?: CounterInfo;
}

/**
 * A counter session (COUNTER-MODE part 3). Its ResolvedSession is always isStaff: true with operatorId and staffId
 * null and email '' — even for a manager's or the owner's PIN — so every owner-only door (Team, pairing, PINs,
 * agreements, Stripe, password) stays shut at a counter; what it may do is `permissions`, checked by requirePermission
 * like any staff login. The actor is the CounterPerson (`counter:<id>`, lib/actor).
 */
export interface CounterInfo {
  deviceId: string;
  counterId: string;
  counterName: string;
  /** The device's own name from pairing ('' when none: show the counter's). */
  deviceName: string;
  personId: string;
  /** 'staff' = a counter-staff PIN (shared or their own, no login): Front desk limited to the counter's tabs
   *  (counterStaffPermissions); 'login' = a staff login's PIN (a manager): that login's permissions; 'owner' = the
   *  owner's PIN: every permission key. */
  pin: 'staff' | 'login' | 'owner';
  /** The counter's tabs (lib/counter-pin COUNTER_TABS). The rail shows only these for a 'staff' PIN. */
  tabs: string[];
  /** Part 4a: whether this counter takes cash (Counter.takesCash). A card-only counter has no register to open or count. */
  takesCash: boolean;
}

/** SP-A: true when the login holds the permission (owners always do). */
export function can(session: Pick<ResolvedSession, 'isStaff' | 'permissions'>, key: PermissionKey): boolean {
  return !session.isStaff || session.permissions.includes(key);
}

/**
 * SP-A: the server-side gate. Returns a 403 to send back, or null when allowed.
 * The client hides what a login can't do; this is the control.
 */
export function requirePermission(session: Pick<ResolvedSession, 'isStaff' | 'permissions'>, key: PermissionKey): NextResponse | null {
  return can(session, key) ? null : NextResponse.json({ error: deniedMessage(key), permission: key }, { status: 403 });
}

const SEEN_EVERY_MS = 15 * 60 * 1000;

/**
 * AW-4b: "Staff seen" on the admin Today page — the last time anyone from the
 * course used the dashboard. One conditional write, a no-op inside 15 minutes.
 * Awaited (a route's un-awaited write dies with the function) and never fatal:
 * a failed write must not sign anyone out.
 */
export async function touchStaffSeen(courseId: string, now = new Date(), last?: Date | null) {
  // Perf: the session read already has the stored time, so a request inside the 15 minutes sends
  // no write at all (the conditional UPDATE below would have changed nothing). `undefined` = not read.
  if (last && now.getTime() - last.getTime() < SEEN_EVERY_MS) return;
  try {
    // Raw SQL on purpose: Prisma's update would also bump Course.updatedAt,
    // which the sitemap and Admin → System read as "the course changed".
    // The column is zone-less UTC, so the instants are written and compared in UTC.
    await prisma.$executeRaw`UPDATE "Course" SET "staffLastSeenAt" = (${now}::timestamptz AT TIME ZONE 'UTC')
      WHERE "id" = ${courseId} AND ("staffLastSeenAt" IS NULL OR "staffLastSeenAt" < (${new Date(now.getTime() - SEEN_EVERY_MS)}::timestamptz AT TIME ZONE 'UTC'))`;
  } catch (e) {
    console.error('[session] staffLastSeenAt write failed', e);
  }
}

/**
 * Team "last active" for one staff login: written only when the stored time is
 * over 15 minutes old (read with the row, so most requests write nothing).
 * Never fatal, like touchStaffSeen.
 */
async function touchPersonActive(staffId: string, last: Date | null, now = new Date()) {
  if (last && now.getTime() - last.getTime() < SEEN_EVERY_MS) return;
  try {
    await prisma.courseStaff.updateMany({
      where: { id: staffId, OR: [{ lastActiveAt: null }, { lastActiveAt: { lt: new Date(now.getTime() - SEEN_EVERY_MS) } }] },
      data: { lastActiveAt: now },
    });
  } catch (e) {
    console.error('[session] lastActiveAt write failed', e);
  }
}

/**
 * Audit 2026-11-24 L1/M4: the gr_operator session, but only while it is still live — the login exists,
 * a staff login is still on, and the token's sessionVersion matches the row (a password change, reset,
 * disable or remove bumps it). For the few routes that need no course (an owner with none
 * yet, the course switcher, the verify email); every other route uses resolveDashboardSession, which
 * checks the same. getOperatorSession() alone only checks the signature, so a killed cookie still worked.
 */
export async function liveOperatorSession(): Promise<DashboardSession | null> {
  const session = await getOperatorSession();
  if (!session) return null;
  // #794: an email login on a counter tablet stands only with that tablet's device (lib/paired-login).
  if (!(await pairedLoginStands(session))) return null;
  if (session.kind === 'staff') {
    const row = await prisma.courseStaff.findUnique({ where: { id: session.staffId }, select: { active: true, removedAt: true, sessionVersion: true } });
    if (!row || !row.active || row.removedAt || (session.sv ?? 0) !== row.sessionVersion) return null;
    return session;
  }
  const row = await prisma.courseOperator.findUnique({ where: { id: session.operatorId }, select: { sessionVersion: true } });
  if (!row || (session.sv ?? 0) !== row.sessionVersion) return null;
  return session;
}

/**
 * Perf (one round trip per request): the staff row, its role and its course's "staff seen" time in
 * ONE query. The same fields Prisma's findUnique + courseRole include read (that was two queries), so
 * every check below is unchanged; `courseRole` is null exactly when the row has no role (the FK
 * restricts a deleted role). Exported for scripts/session-auth-db-test.ts, which pins it to Prisma's read.
 */
export async function staffAuthRow(staffId: string) {
  const rows = await prisma.$queryRaw<{
    active: boolean; removedAt: Date | null; sessionVersion: number; courseId: string; name: string; permissions: string[]; permissionsSetAt: Date | null;
    lastActiveAt: Date | null; roleId: string | null; grantKeys: string[]; revokeKeys: string[];
    roleRowId: string | null; roleCourseId: string | null; rolePermissions: string[] | null; staffLastSeenAt: Date | null;
  }[]>`SELECT s."active", s."removedAt", s."sessionVersion", s."courseId", s."name", s."permissions", s."permissionsSetAt", s."lastActiveAt",
      s."roleId", s."grantKeys", s."revokeKeys", r."id" AS "roleRowId", r."courseId" AS "roleCourseId", r."permissions" AS "rolePermissions",
      c."staffLastSeenAt"
    FROM "CourseStaff" s
    LEFT JOIN "CourseRole" r ON r."id" = s."roleId"
    LEFT JOIN "Course" c ON c."id" = s."courseId"
    WHERE s."id" = ${staffId}
    LIMIT 1`;
  const r = rows[0];
  if (!r) return null;
  const { roleRowId, roleCourseId, rolePermissions, ...row } = r;
  return { ...row, courseRole: roleRowId ? { courseId: roleCourseId as string, permissions: rolePermissions ?? [] } : null };
}

/**
 * Perf: the operator's session version and their courses (oldest first, as the findUnique with
 * `course: { orderBy: { createdAt: 'asc' } }` read them in two queries), with each course's
 * "staff seen" time, in ONE query. `course` is empty for an operator with none. Pinned like staffAuthRow.
 */
export async function operatorAuthRow(operatorId: string) {
  const rows = await prisma.$queryRaw<{ sessionVersion: number; name: string; id: string | null; staffLastSeenAt: Date | null }[]>`
    SELECT o."sessionVersion", o."name", c."id", c."staffLastSeenAt"
    FROM "CourseOperator" o
    LEFT JOIN "Course" c ON c."operatorId" = o."id"
    WHERE o."id" = ${operatorId}
    ORDER BY c."createdAt" ASC`;
  if (!rows.length) return null;
  return {
    sessionVersion: rows[0].sessionVersion,
    name: rows[0].name,
    course: rows.filter((r): r is typeof r & { id: string } => r.id !== null).map(r => ({ id: r.id, staffLastSeenAt: r.staffLastSeenAt })),
  };
}

/**
 * Resolves the courseId for both operator and staff sessions.
 * Use this in all dashboard API routes instead of getOperatorSession() directly.
 *
 * Operators can now have more than one course (Course.operatorId is no longer
 * unique). Single-course operators behave exactly as before. Multi-course
 * operators pick the active one via the gr_active_course cookie (set by the
 * dashboard's course switcher) — falls back to the oldest course if the
 * cookie is missing, stale, or points at a course this operator doesn't own.
 */
export async function resolveDashboardSession(): Promise<ResolvedSession | null> {
  const session = await getOperatorSession();
  // COUNTER-MODE part 3: no email login in this browser — a counter tablet's PIN session, if it has a live one.
  // A standing email login always wins over a PIN session; #794: on a paired tablet it is the tablet's own login (below),
  // and an email sign-in there ends the device's PIN session while a right PIN ends the email login (lib/paired-login).
  if (!session) return resolveCounterSession();
  // #794: in a browser that is a working counter tablet, an email login stands only as that tablet's (it ends after 7
  // idle minutes, then the token no longer verifies and the line above falls back to the PIN pad's session). Any other
  // email login there, or a tablet login away from its tablet, is signed out (its cookie cleared), never passed over.
  if (!(await pairedLoginStands(session))) return null;

  if (session.kind === 'staff') {
    // HOTFIX after the SD review: the staff JWT was trusted for its whole
    // 7-day life. An operator who deactivated or deleted a staff account was
    // not actually locking them out — the cookie kept working, and the
    // sliding refresh kept reissuing it. Read the row on every request, like
    // the admin session does.
    // Team (Cam 2026-11-17): the person's role is read with the row, so a role
    // or override change applies on their next request, like disable does.
    const row = await staffAuthRow(session.staffId);
    if (!row || !row.active || row.removedAt) return null;
    // Team: disable, remove and a password reset bump the version, so older tokens die (pre-Team tokens count as 0).
    if ((session.sv ?? 0) !== row.sessionVersion) return null;
    await touchStaffSeen(row.courseId, new Date(), row.staffLastSeenAt);
    await touchPersonActive(session.staffId, row.lastActiveAt);
    return {
      courseId: row.courseId,
      email: session.email,
      operatorId: null,
      staffId: session.staffId,
      isStaff: true,
      permissions: resolveMemberPermissions(row),
      ...loginActor(session.staffId, session.email, row.name),
    };
  }

  // SD-5 session versioning: a token minted before the last password change
  // or reset is dead, whatever its expiry. Tokens from before this shipped
  // carry no version and count as 0.
  const operator = await operatorAuthRow(session.operatorId);
  if (!operator) return null;
  if ((session.sv ?? 0) !== operator.sessionVersion) return null;
  const courses = operator.course;
  if (courses.length === 0) return null;

  let courseId = courses[0].id;
  if (courses.length > 1) {
    const cookieStore = await cookies();
    const active = cookieStore.get(ACTIVE_COURSE_COOKIE)?.value;
    if (active && courses.some(c => c.id === active)) courseId = active;
  }

  await touchStaffSeen(courseId, new Date(), courses.find(c => c.id === courseId)!.staffLastSeenAt);
  return {
    courseId,
    email: session.email,
    operatorId: session.operatorId,
    staffId: null,
    isStaff: false,
    permissions: [...ALL_KEYS],
    ...loginActor(session.operatorId, session.email, operator.name),
  };
}

/**
 * COUNTER-MODE part 3: the counter session in this browser, checked in full on EVERY request (no cache), else null.
 * The cookie only says which device, person and session; everything else is read now:
 *   - the device cookie is a working device (lib/counter-device: not removed, not past 90 days, used in the last 14,
 *     counter not archived) and the same device the session names, of whatever course THAT device belongs to;
 *   - the session is the device's one live session (Lock, the idle lock and a newer PIN end it on the server);
 *   - the person is this course's, still active, with the PIN they typed (a reset or a removal ends the session), and
 *     their PIN still opens this counter (a shared PIN its own counter only; a person tied to a counter that one only);
 *   - a manager's PIN: that staff login is still on (not disabled or removed) at this course, and its permissions are
 *     read now (a role change applies at once); the owner's PIN: they still own this course.
 * The idle limit is the session token's own expiry (lib/counter-session), renewed only while someone touches the screen.
 */
export async function resolveCounterSession(now = new Date()): Promise<ResolvedSession | null> {
  const jar = await cookies();
  const claims = await readCounterSessionToken(jar.get(COUNTER_SESSION_COOKIE)?.value, now);
  if (!claims) return null;
  const device = await readCounterDevice(jar.get(COUNTER_DEVICE_COOKIE)?.value, now);
  if (!device || device.id !== claims.deviceId || !sessionMatches(claims.nonce, device.sessionHash)) return null;
  return counterSessionOf(device, claims.personId, claims.startedAt, now);
}

/**
 * The session a person's PIN (typed at `startedAt`) has on this working device, checked as resolveCounterSession does
 * from the person on (the device and its live session are the caller's to check). Part 4a: the PIN pad's route uses it
 * for the session it just started, to say whether the register must be opened first.
 */
export async function counterSessionOf(device: LiveDevice, personId: string, startedAt: number, now = new Date()): Promise<ResolvedSession | null> {
  const claims = { personId, startedAt };
  const person = await prisma.counterPerson.findFirst({
    where: { id: claims.personId, courseId: device.courseId, active: true },
    select: { id: true, kind: true, name: true, counterId: true, staffId: true, operatorId: true, pinHash: true, pinSetAt: true, course: { select: { operatorId: true, staffLastSeenAt: true, operator: { select: { name: true } } } } },
  });
  if (!person || !person.pinHash || !person.pinSetAt || person.pinSetAt.getTime() > claims.startedAt) return null;
  if (person.kind === 'shared' ? person.counterId !== device.counterId : person.counterId != null && person.counterId !== device.counterId) return null;
  if (person.staffId && person.operatorId) return null;

  let permissions: PermissionKey[];
  let pin: CounterInfo['pin'];
  let actorName = person.name;
  if (person.staffId) {
    const row = await staffAuthRow(person.staffId);
    if (!row || !row.active || row.removedAt || row.courseId !== device.courseId) return null;
    permissions = resolveMemberPermissions(row);
    pin = 'login';
    actorName = row.name.trim() || person.name;
  } else if (person.operatorId) {
    if (person.course.operatorId !== person.operatorId) return null;
    permissions = [...ALL_KEYS];
    pin = 'owner';
    actorName = person.course.operator?.name?.trim() || person.name;
  } else {
    permissions = counterStaffPermissions(device.counter.tabs, device.counter.takesCash && counterModeOn()) // 4b's own-drawer keys only in counter mode (lib/counter-mode);
    pin = 'staff';
  }

  await touchStaffSeen(device.courseId, now, person.course.staffLastSeenAt);
  return {
    courseId: device.courseId,
    email: '',
    operatorId: null,
    staffId: null,
    isStaff: true,
    permissions,
    actorId: person.id,
    actorName,
    actorLabel: counterLabel(person.id),
    counter: {
      deviceId: device.id, counterId: device.counterId, counterName: device.counter.name, deviceName: device.name,
      personId: person.id, pin, tabs: [...device.counter.tabs], takesCash: device.counter.takesCash,
    },
  };
}
