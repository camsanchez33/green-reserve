// REMINDER-CADENCE (Cam 2026-12-05: "Faster: day 2, 4, 7, then weekly"): THE one schedule of setup reminders. The
// chase cron (api/cron/chase-onboarding) decides with it and the admin onboarding card (admin/onboarding/setup-page
// nextAutomatic) shows it, so the two can never drift. Pure: no database, no server imports.
//
// A reminder is due when BOTH hold: the course is at least reminderDueDay(count) days from its start, and at least
// reminderGapDays(count) days have passed since the last reminder of any kind (the cron's, or an admin's Remind
// now). The gap is the cadence's own step (2, 3, then 7 days), so a course part-way through when the cadence changed
// catches up one reminder at a time instead of getting two a day apart, and a Remind now pushes the next automatic
// one out by a full step (Build 2026-12-05, final review).

/** The days (counted from the start) of the first reminders; index = reminders already sent. */
export const REMINDER_DAYS = [2, 4, 7] as const;
/** After the last of REMINDER_DAYS, one more every this many days until the course is live. */
export const REMINDER_THEN_EVERY_DAYS = 7;

/** What a setup reminder is for, by which reminder it is (Cam 2026-12-06: "make the day 2, 4, 7 reminders each do a
 *  different job"). `n` is its place in the course's count, 1 for the first (reminderCount after it is claimed):
 *  1 (day 2) a short nudge naming the next step, 2 (day 4) what's waiting and how many steps are done with "reply if
 *  you're stuck", 3 (day 7) an offer of a short call (by reply), and every one after (weekly) brief and plain. lib/email-staff's
 *  setupReminderEmail writes each; the cron and admin's Remind now both count, so a Remind now is the next job. */
export type ReminderJob = 'nudge' | 'waiting' | 'call' | 'weekly';
export function reminderJob(n: number): ReminderJob {
  const k = Math.floor(n);
  return k <= 1 ? 'nudge' : k === 2 ? 'waiting' : k === 3 ? 'call' : 'weekly';
}

/** The chase cron runs once a day at this hour (UTC). vercel.json's "0 14 * * *" for /api/cron/chase-onboarding;
 *  scripts/reminder-cadence-test.ts pins the two equal. */
export const CHASE_CRON_UTC_HOUR = 14;
export const CHASE_CRON_PATH = '/api/cron/chase-onboarding';

const DAY_MS = 86_400_000;
/** The gap is measured between two cron runs, but each reminder is stamped a few seconds (or minutes) after its run
 *  started. Without slack the next run would sit milliseconds short of the gap and the reminder would slip a day
 *  (weekly turning into every 8 days). 12 hours is far below the smallest gap, so the burst guard still refuses a
 *  reminder one day after the last for every gap. */
export const GAP_TOLERANCE_MS = 12 * 3600_000;
/** The least time between the last reminder and the next one, in ms: the cadence's gap less the tolerance. 0 before the first. */
export const reminderGapMs = (count: number) => (Math.floor(count) <= 0 ? 0 : reminderGapDays(count) * DAY_MS - GAP_TOLERANCE_MS);

/** The day (since the start) the next reminder is due on, given how many have gone. */
export function reminderDueDay(count: number): number {
  const n = Math.max(0, Math.floor(count));
  const last = REMINDER_DAYS[REMINDER_DAYS.length - 1];
  return n < REMINDER_DAYS.length ? REMINDER_DAYS[n] : last + (n - REMINDER_DAYS.length + 1) * REMINDER_THEN_EVERY_DAYS;
}

/** The least number of days between the last reminder and the next one: the cadence's own step. 0 before the first. */
export function reminderGapDays(count: number): number {
  const n = Math.max(0, Math.floor(count));
  return n === 0 ? 0 : reminderDueDay(n) - reminderDueDay(n - 1);
}

/** The moment the next reminder becomes due (ms): its day from the start, and its gap after the last one. */
export function reminderDueAt(o: { startedAt: number; count: number; lastAt: number | null }): number {
  const byDay = o.startedAt + reminderDueDay(o.count) * DAY_MS;
  return o.lastAt == null || o.count === 0 ? byDay : Math.max(byDay, o.lastAt + reminderGapMs(o.count));
}

/** Why a reminder is not due now, or null when it is. The cron's one test. */
export function reminderNotDue(o: { startedAt: number; count: number; lastAt: number | null }, now: number): string | null {
  if (o.count > 0 && o.lastAt != null && now - o.lastAt < reminderGapMs(o.count)) {
    return `gap (${((now - o.lastAt) / DAY_MS).toFixed(1)} of ${reminderGapDays(o.count)} days since the last)`;
  }
  const day = (now - o.startedAt) / DAY_MS;
  const due = reminderDueDay(o.count);
  return day < due ? `not due (day ${day.toFixed(1)} of ${due})` : null;
}

/** The first daily chase run at or after `t` (ms): the run that will actually send a reminder due at `t`. */
export function nextCronRun(t: number): number {
  const d = new Date(t);
  const run = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), CHASE_CRON_UTC_HOUR);
  return run >= t ? run : run + DAY_MS;
}
