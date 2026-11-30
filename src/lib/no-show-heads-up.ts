// NS-HEADSUP (Build 2026-11-30, added to Cam's NS-MIDNIGHT rule for his approval): at about 9pm course
// time, an email to each of the course's people listing today's groups that midnight will charge a no-show fee — so a
// group that played but was never checked in can be checked in (or have its payment taken) before the
// charge. Sent only when there is at least one such group, once per recipient per course per day.
//
// Who gets it: the course's owner (the operator, as every other course alert — low stock, a closure,
// a new booking) plus each active staff login that can act on it (sheet.no_show: "Undo no-show"), with
// its access resolved the same way the dashboard resolves it (lib/team-access).
// Which groups: lib/no-show-fee dayEndChargeList — the same rules the midnight run charges by.
// Run from the hourly cron (step 3d). Never throws; returns what it did.
import { prisma } from './prisma';
import { todayIn, clockIn } from './course-time';
import { teeDateWindow } from './cron-windows';
import { rateLimit } from './rate-limit';
import { resolveMemberPermissions } from './team-access';
import { isPlaceholderEmail, sendNoShowHeadsUpEmail } from './email';
import { dayEndChargeList, OPEN_ROUND } from './no-show-fee';

/** The course-local time from which the heads-up goes out (the first hourly run at or after it). */
export const HEADS_UP_FROM = '21:00';

/** The addresses that get a course's heads-up: the owner, then active staff who can mark or undo no-shows. */
export async function headsUpRecipients(courseId: string): Promise<string[]> {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { operator: { select: { email: true } } } });
  const staff = await prisma.courseStaff.findMany({
    where: { courseId, active: true, removedAt: null, disabledAt: null },
    select: { courseId: true, email: true, permissions: true, permissionsSetAt: true, roleId: true, grantKeys: true, revokeKeys: true, invitedAt: true, passwordSetAt: true, courseRole: { select: { courseId: true, permissions: true } } },
    orderBy: { createdAt: 'asc' },
  });
  const out: string[] = [];
  const add = (e: string | null | undefined) => {
    const a = (e ?? '').trim().toLowerCase();
    if (a && !isPlaceholderEmail(a) && !out.includes(a)) out.push(a);
  };
  add(course?.operator?.email);
  for (const s of staff) {
    if (s.invitedAt && !s.passwordSetAt) continue; // invited, never signed in
    if (resolveMemberPermissions(s).includes('sheet.no_show')) add(s.email);
  }
  return out;
}

/** One claim per course, day and recipient: each address gets the day's email once, and one failure drops nobody else. */
const claimKey = (courseId: string, date: string, to: string) => `noshow-headsup:${courseId}:${date}:${to}`;

export async function sendNoShowHeadsUps(now: Date = new Date(), opts: { from?: string } = {}): Promise<{ courses: number; sent: number; failed: number }> {
  const out = { courses: 0, sent: 0, failed: 0 };
  try {
    // Courses with any open booking (flagged or not) carrying a no-show fee on a tee date that can be "today" somewhere.
    const rows = await prisma.booking.findMany({
      where: { ...OPEN_ROUND, noShowFeeTotal: { gt: 0 }, teeTime: { date: teeDateWindow(now, { back: 1, ahead: 1 }), eventId: null } },
      select: { courseId: true, course: { select: { timezone: true } } },
      distinct: ['courseId'],
    });
    for (const r of rows) {
      const tz = r.course.timezone;
      if (clockIn(tz, now) < HEADS_UP_FROM) continue;
      const date = todayIn(tz, now);
      try {
        const groups = await dayEndChargeList(r.courseId, date, opts);
        if (!groups.length) continue;
        out.courses++;
        const [course, recipients] = await Promise.all([
          prisma.course.findUnique({ where: { id: r.courseId }, select: { name: true } }),
          headsUpRecipients(r.courseId),
        ]);
        if (!course) continue;
        // Final review (6): one email per recipient, each claimed on its own; a failed send gives back only its claim.
        for (const to of recipients) {
          if (!(await rateLimit(claimKey(r.courseId, date, to), 1, 2 * 86_400))) continue;
          try {
            await sendNoShowHeadsUpEmail({ courseId: r.courseId, to, courseName: course.name, date, groups });
            out.sent++;
          } catch (err) {
            out.failed++;
            console.error(`[no-show heads-up] ${r.courseId} ${date} failed for one recipient:`, err instanceof Error ? err.message : err);
            await prisma.rateLimit.deleteMany({ where: { key: claimKey(r.courseId, date, to) } }).catch(() => {});
          }
        }
      } catch (err) {
        out.failed++;
        console.error(`[no-show heads-up] ${r.courseId} failed:`, err instanceof Error ? err.message : err);
      }
    }
  } catch (err) {
    console.error('[no-show heads-up] run failed:', err instanceof Error ? err.message : err);
  }
  return out;
}
