// Onboarding v2 (Build 2026-12-03, lanes/build.md "Onboarding v2 — build plan"), PR 7: where an owner or manager
// lands after signing in, behind SETUP_V2_ON (lib/onboarding-switch). Every place that sends someone mid-onboarding
// to /dashboard/onboarding asks this first: the login route (a staff login), the 2FA verify route, reset-password's
// set-your-password sign-in, and the dashboard pages that read /api/operator/profile (home, Support, Verify).
//
// The rule, only while the switch is on and only for a course that has a CourseSetup row (a v2 course):
//   - not live (Course.active false) and never live (firstWentLiveAt null): the setup frame, /dashboard/setup;
//   - archived, or live, or once live: /dashboard, whatever the old onboardingStep says (goLive() never moves it, so a v2 owner would
//     otherwise be sent to the old onboarding after going live).
// Anything else (switch off, a course with no CourseSetup row, a staff login without 'settings.edit') answers null:
// the caller keeps exactly today's rule. With the switch off nothing here reads the database.
//
// "Owner or manager": the owner (a CourseOperator), or a staff login holding 'settings.edit', the key the setup
// API (/api/operator/setup) gates on. The course is the one the dashboard session would resolve: a staff login's
// own course; an owner's course from the gr_active_course cookie when it is theirs, else their oldest
// (lib/session resolveDashboardSession).
import { prisma } from './prisma';
import { setupV2Switch } from './onboarding-switch';
import { staffAuthRow } from './session';
import { resolveMemberPermissions } from './team-access';

export const SETUP_V2_HOME = '/dashboard/setup';
export type SetupLanding = 'setup' | 'dashboard';

/** Pure: the landing for a course, or null when the old rule applies. */
export function setupLandingFor(isOn: boolean, course: { active: boolean; firstWentLiveAt: Date | null; archivedAt?: Date | null; setup: unknown } | null): SetupLanding | null {
  if (!isOn || !course || !course.setup) return null;
  return !course.archivedAt && !course.active && !course.firstWentLiveAt ? 'setup' : 'dashboard';
}

async function courseLanding(courseId: string): Promise<SetupLanding | null> {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { active: true, firstWentLiveAt: true, archivedAt: true, setup: { select: { id: true } } } });
  return setupLandingFor(true, course);
}

/** An owner's landing. `activeCourse`: the gr_active_course cookie's value, when the request has one. */
export async function ownerSetupLanding(operatorId: string, activeCourse?: string | null): Promise<SetupLanding | null> {
  if (!setupV2Switch.isOn()) return null;
  const courses = await prisma.course.findMany({ where: { operatorId }, select: { id: true }, orderBy: { createdAt: 'asc' } });
  if (!courses.length) return null;
  const courseId = activeCourse && courses.some(c => c.id === activeCourse) ? activeCourse : courses[0].id;
  return courseLanding(courseId);
}

/** A staff login's landing: only a manager ('settings.edit') of a v2 course is sent anywhere new. */
export async function staffSetupLanding(staffId: string): Promise<SetupLanding | null> {
  if (!setupV2Switch.isOn()) return null;
  const row = await staffAuthRow(staffId);
  if (!row || !row.active || row.removedAt) return null;
  if (!resolveMemberPermissions(row).includes('settings.edit')) return null;
  return courseLanding(row.courseId);
}

/** For a session already resolved (lib/session): the course is the session's own. */
export async function sessionSetupLanding(s: { courseId: string; isStaff: boolean; permissions: readonly string[] }): Promise<SetupLanding | null> {
  if (!setupV2Switch.isOn()) return null;
  if (s.isStaff && !s.permissions.includes('settings.edit')) return null;
  return courseLanding(s.courseId);
}

/** For a sign-in route, after the password or code has been spent: a failed lookup must never fail the sign-in,
 *  so it is logged and the old rule applies (null). */
export async function landingOrNull(p: Promise<SetupLanding | null>): Promise<SetupLanding | null> {
  try { return await p; } catch (e) {
    console.error('[setup-landing] lookup failed, using the old landing:', e instanceof Error ? e.message : String(e));
    return null;
  }
}

/** The path for a landing, or `fallback` (today's rule) when there is none. */
export function landingPath(l: SetupLanding | null, fallback: string): string {
  return l === 'setup' ? SETUP_V2_HOME : l === 'dashboard' ? '/dashboard' : fallback;
}
