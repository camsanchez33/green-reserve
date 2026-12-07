// OPENS-LATER (Cam 2026-12-07: "when they are set live the booking page will be set live in 48 hours, not immediate").
// The one answer to "can golfers see and book this course now": the course is active and its booking page has opened
// (Course.bookingOpensAt null, as on every course set live before this, or not after now). A time comparison, so no cron.
// Every golfer-facing read and write uses it (public page, list, tee times, booking, member and alert paths, sitemap);
// the owner's dashboard, /preview and admin do not, so a course set live can be used and previewed while it waits.
// Callers keep their own liveStatus and archivedAt checks: this adds the time, it does not replace them.
// Client-safe: Intl only, no Node APIs (the Set live review's picker uses the zone helpers).
import { DEFAULT_TZ, isValidTimezone } from './course-time';

export function isPubliclyBookable(course: { active: boolean; bookingOpensAt?: Date | null }, now: Date = new Date()): boolean {
  return course.active && (course.bookingOpensAt == null || course.bookingOpensAt.getTime() <= now.getTime());
}

/** The time half of the same test as a Prisma where clause, for lists: put it in the where's AND beside `active: true`
 *  (it has its own OR, so it never collides with a search's). */
export function bookingOpenedClause(now: Date = new Date()) {
  return { OR: [{ bookingOpensAt: null }, { bookingOpensAt: { lte: now } }] };
}

const zoneOf = (tz: string | null | undefined) => (tz && isValidTimezone(tz) ? tz : DEFAULT_TZ);

/** Wall-clock parts of an instant in a zone, as the number of ms the zone's wall clock is ahead of UTC. */
function offsetMs(at: number, tz: string): number {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(at)).reduce<Record<string, number>>((m, x) => { if (x.type !== 'literal') m[x.type] = Number(x.value); return m; }, {});
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000;
}

/** "YYYY-MM-DDTHH:mm" read as the course's wall clock to the instant it is; null when it is not a real time. */
export function zonedLocalToUtc(local: string, tz: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const zone = zoneOf(tz);
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  if (Number.isNaN(wall)) return null;
  let guess = wall - offsetMs(wall, zone);
  guess = wall - offsetMs(guess, zone);
  return new Date(guess);
}

/** An instant as the course's wall clock, "YYYY-MM-DDTHH:mm" (what a date-time picker holds). */
export function utcToZonedLocal(at: Date, tz: string | null | undefined): string {
  return new Date(at.getTime() + offsetMs(at.getTime(), zoneOf(tz))).toISOString().slice(0, 16);
}

/** Set live's default: 48 hours on, rounded up to the next whole hour in the course's time zone. */
export function defaultBookingOpensAt(now: Date, tz: string | null | undefined): Date {
  const local = utcToZonedLocal(new Date(now.getTime() + 48 * 3600_000), tz);
  const hour = Date.UTC(+local.slice(0, 4), +local.slice(5, 7) - 1, +local.slice(8, 10), +local.slice(11, 13));
  const up = local.slice(14, 16) === '00' ? hour : hour + 3600_000;
  return zonedLocalToUtc(new Date(up).toISOString().slice(0, 16), tz)!;
}

/** "Thursday, Dec 10 at 9:00 AM" in the course's zone (the words of the email and the review). */
export function formatOpensAt(at: Date, tz: string | null | undefined): string {
  const zone = zoneOf(tz);
  const day = at.toLocaleDateString('en-US', { timeZone: zone, weekday: 'long', month: 'short', day: 'numeric' });
  const time = at.toLocaleTimeString('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' });
  return `${day} at ${time}`;
}
