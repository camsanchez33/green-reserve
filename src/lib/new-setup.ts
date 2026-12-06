// One page per course (Cam 2026-12-04, decision 2): the old setup sheet is retired for every course of the new setup.
// This is the one place that says which inquiries those are, for the lists that still read the old pipeline rules
// (the Pipeline board, Overview's Needs attention, the old Onboarding list):
//   - while the new setup is on (lib/onboarding-switch), an open inquiry with NO course built yet, unless it is mid-way
//     through the old sheet (sheet out, or back and waiting to be built: OLD_SHEET_STATUSES), and
//   - an inquiry whose built course has a CourseSetup row.
// An inquiry whose course was built the old way (from its sheet, no CourseSetup) is not, and keeps every old rule:
// "Old courses already live are untouched". With the switch off, only the second case counts.
import { prisma } from './prisma';
import { setupV2Switch } from './onboarding-switch';
import { OLD_SHEET_STATUSES } from './course-path';
import { oldGates } from './old-golive';
import type { OldGate } from './inquiry-status';

/** The ids of the courses that have a v2 setup, among `courseIds`. */
export async function coursesWithSetup(courseIds: string[]): Promise<Set<string>> {
  if (!courseIds.length) return new Set();
  const rows = await prisma.courseSetup.findMany({ where: { courseId: { in: courseIds } }, select: { courseId: true } });
  return new Set(rows.map(r => r.courseId));
}

/** Pure: whether one inquiry is of the new setup, given the courses that have one. */
export function isNewSetup(inq: { builtCourseId: string | null; status: string }, withSetup: Set<string>, on = setupV2Switch.isOn()): boolean {
  return inq.builtCourseId ? withSetup.has(inq.builtCourseId) : on && !OLD_SHEET_STATUSES.includes(inq.status);
}

/** Each inquiry with `newSetup` set (one read for all of them), and, for one whose course was built from the old
 *  sheet and is in setup (status building, no CourseSetup), `oldGate`: goLive()'s two checks for it (lib/old-golive),
 *  so its next step is the one its page offers (RETIRE-OLD-INQUIRY). */
export async function withNewSetup<T extends { builtCourseId: string | null; status: string }>(inquiries: T[]): Promise<(T & { newSetup: boolean; oldGate: OldGate | null })[]> {
  const set = await coursesWithSetup(inquiries.map(i => i.builtCourseId).filter((v): v is string => !!v));
  const on = setupV2Switch.isOn();
  const flagged = inquiries.map(i => ({ ...i, newSetup: isNewSetup(i, set, on) }));
  const gates = await oldGates(flagged.filter(isOldBuilding).map(i => i.builtCourseId!));
  return flagged.map(i => ({ ...i, oldGate: isOldBuilding(i) ? gates.get(i.builtCourseId!) ?? null : null }));
}

/** A course of the old setup-sheet era in setup: built (no CourseSetup), the inquiry at building. */
export const isOldBuilding = (i: { builtCourseId: string | null; status: string; newSetup: boolean }) => !!i.builtCourseId && !i.newSetup && i.status === 'building';
