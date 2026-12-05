// REMINDER-CADENCE (Cam 2026-12-05: "Faster: day 2, 4, 7, then weekly"): ONE constant (lib/reminder-cadence) behind
// the chase cron and the admin Reminders card, so the two can't drift. Pins the days, that the cron and the card
// both read the constant (and keep no list of their own), and what the card shows from it. Pure.
// Run: npx tsx scripts/reminder-cadence-test.ts
import { readFileSync } from 'fs';
import { REMINDER_DAYS, REMINDER_THEN_EVERY_DAYS, CHASE_CRON_UTC_HOUR, CHASE_CRON_PATH, reminderDueDay, reminderGapDays, reminderDueAt, reminderNotDue, nextCronRun } from '../src/lib/reminder-cadence';
import { nextAutomatic, reminderMode, reminderStatus, reminderSchedule, sentByWord, dayW } from '../src/app/admin/onboarding/setup-page';
import type { SetupV2Status, SentReminderRow } from '../src/app/admin/setup-v2';

let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const src = (p: string) => readFileSync(p, 'utf8');
const DAY = 86_400_000;

ok('the days: 2, 4, 7, then every 7', JSON.stringify(REMINDER_DAYS) === '[2,4,7]' && REMINDER_THEN_EVERY_DAYS === 7);
ok('due day by reminders already sent: 2, 4, 7, 14, 21, 28', [0, 1, 2, 3, 4, 5].map(reminderDueDay).join() === '2,4,7,14,21,28', [0, 1, 2, 3, 4, 5].map(reminderDueDay));

const cron = src('src/app/api/cron/chase-onboarding/route.ts');
ok('the cron decides with the shared constant', /import \{ reminderDueDay, reminderNotDue \} from '@\/lib\/reminder-cadence'/.test(cron) && /const thresholdFor = reminderDueDay;/.test(cron));
ok('the cron keeps no list of days of its own', !/THRESHOLDS_DAYS|\[\s*3\s*,\s*7\s*,\s*14\s*\]/.test(cron));
const page = src('src/app/admin/onboarding/setup-page.ts');
ok('the card reads the shared constant and the same due rule as the cron', /from '@\/lib\/reminder-cadence'/.test(page) && /reminderDueAt\(/.test(page) && /nextCronRun\(/.test(page));
ok('the cron decides with the shared due rule (day and gap) on both paths', (cron.match(/reminderNotDue\(/g) ?? []).length === 2);
ok('the card keeps no list of days of its own', !/const REMINDER_DAYS\s*=|\[\s*3\s*,\s*7\s*,\s*14\s*\]/.test(page));
ok('no "3, 7 and 14" left in the card\'s words', !/3, 7 and 14|Day 3, 7/.test(src('src/app/admin/onboarding/setup-terms.ts')));

// What the card shows.
const NOW = Date.parse('2026-12-05T15:00:00Z');
const iso = (t: number) => new Date(t).toISOString();
const status = (o: { startedDaysAgo: number; count: number; last?: number | null; live?: boolean; ready?: boolean; reminders?: SentReminderRow[] }): SetupV2Status => ({
  courseId: 'c', live: !!o.live,
  progress: { steps: [], done: 0, total: 7, next: o.live ? null : { n: 3, key: 'paid', label: 'Get paid' }, goLive: [], canGoLive: false },
  checks: { ratesReal: false, cancelReal: false },
  setup: { startedAt: iso(NOW - o.startedDaysAgo * DAY), reminderCount: o.count, lastReminderAt: o.last == null ? null : iso(o.last), hasMemberships: null, runsEvents: null, readyAt: o.ready ? iso(NOW) : null },
  links: [], reminders: o.reminders ?? [],
});
const Z = (t: string) => Date.parse(t);
// NOW is Dec 5 15:00 UTC, after that day's 14:00 UTC chase run: each date is the run that will send.
const s0 = status({ startedDaysAgo: 1, count: 0 });
ok('next automatic: day 2 from the start, at the next 14:00 UTC run after it', nextAutomatic(s0, NOW) === iso(Z('2026-12-07T14:00:00Z')), nextAutomatic(s0, NOW));
const s1 = status({ startedDaysAgo: 3, count: 1, last: NOW - 1 * DAY });
ok('next automatic: day 4 for the second', nextAutomatic(s1, NOW) === iso(Z('2026-12-07T14:00:00Z')), nextAutomatic(s1, NOW));
const s3 = status({ startedDaysAgo: 8, count: 3, last: NOW - 1 * DAY });
ok('next automatic: day 14 after the third (weekly)', nextAutomatic(s3, NOW) === iso(Z('2026-12-12T14:00:00Z')), nextAutomatic(s3, NOW));
const sGap = status({ startedDaysAgo: 5, count: 1, last: NOW - 2 * 3600_000 });
ok('next automatic: a Remind now pushes the next one a full step out (2 days after it, then the run)', nextAutomatic(sGap, NOW) === iso(Z('2026-12-07T14:00:00Z')), nextAutomatic(sGap, NOW));
// The reviewer's example: started Tue Dec 1, 2:00 PM Eastern (19:00 UTC), none sent. Due Thu Dec 3 19:00 UTC, after
// that day's run, so the run that sends is Fri Dec 4 14:00 UTC.
const ex = { ...status({ startedDaysAgo: 0, count: 0 }), setup: { ...s0.setup, startedAt: '2026-12-01T19:00:00Z', reminderCount: 0, lastReminderAt: null } };
ok('reviewer example: started Tue Dec 1 2:00 PM Eastern, none sent: the card says Fri, Dec 4', dayW(nextAutomatic(ex, Z('2026-12-02T12:00:00Z'))!) === 'Fri, Dec 4', nextAutomatic(ex, Z('2026-12-02T12:00:00Z')));
ok('nextCronRun: the same day before 14:00 UTC, the next day after it, exactly 14:00 stays',
  nextCronRun(Z('2026-12-03T10:00:00Z')) === Z('2026-12-03T14:00:00Z') && nextCronRun(Z('2026-12-03T19:00:00Z')) === Z('2026-12-04T14:00:00Z') && nextCronRun(Z('2026-12-03T14:00:00Z')) === Z('2026-12-03T14:00:00Z'));
const vercel = JSON.parse(src('vercel.json')) as { crons: { path: string; schedule: string }[] };
ok('the cron hour is vercel.json\'s schedule for the chase', vercel.crons.find(c => c.path === CHASE_CRON_PATH)?.schedule === `0 ${CHASE_CRON_UTC_HOUR} * * *`, vercel.crons.find(c => c.path === CHASE_CRON_PATH));

// The gap guard (final review): never two reminders closer than the cadence's own step.
ok('gap: 0 before the first, then 2, 3, 7, 7', [0, 1, 2, 3, 4].map(reminderGapDays).join() === '0,2,3,7,7');
const T0 = Z('2026-11-01T00:00:00Z');
const nd = (startDay: number, count: number, lastDay: number | null, nowDay: number) => reminderNotDue({ startedAt: T0, count, lastAt: lastDay == null ? null : T0 + lastDay * DAY }, T0 + nowDay * DAY);
ok('day 2.5, none sent: due', nd(0, 0, null, 2.5) === null);
ok('day 5, 1 sent on day 4.5: waits for the 2-day gap less 12 hours (not two a day apart)', /^gap/.test(nd(0, 1, 4.5, 5) ?? '') && /^gap/.test(nd(0, 1, 4.5, 5.5) ?? '') && /^gap/.test(nd(0, 1, 4.5, 5.99) ?? '') && nd(0, 1, 4.5, 6) === null);
ok('day 10, 2 sent (last day 9.5): waits 3 days less 12 hours', /^gap/.test(nd(0, 2, 9.5, 10) ?? '') && /^gap/.test(nd(0, 2, 9.5, 11.9) ?? '') && nd(0, 2, 9.5, 12) === null);
ok('one day after the last is refused for every gap (the burst guard holds with the tolerance)', [1, 2, 3, 4, 5].every(c => /^gap/.test(reminderNotDue({ startedAt: T0 - 400 * DAY, count: c, lastAt: T0 }, T0 + DAY + 1000) ?? '')));
ok('due by the gap but not yet by the day: not due', /^not due/.test(nd(0, 1, 0.5, 3) ?? ''));
ok('reminderDueAt is the later of the day and the gap', reminderDueAt({ startedAt: T0, count: 1, lastAt: T0 + 4.5 * DAY }) === T0 + 6 * DAY && reminderDueAt({ startedAt: T0, count: 1, lastAt: T0 }) === T0 + 4 * DAY);
ok('next automatic: none once live', nextAutomatic(status({ startedDaysAgo: 5, count: 1, live: true }), NOW) === null);

const on = { hasInquiry: true, paused: false };
ok('mode: on, paused, off with no inquiry, stopped when live or ready',
  reminderMode(s0, on) === 'on' && reminderMode(s0, { ...on, paused: true }) === 'paused' && reminderMode(s0, { ...on, hasInquiry: false }) === 'off'
  && reminderMode(status({ startedDaysAgo: 1, count: 0, live: true }), on) === 'stopped' && reminderMode(status({ startedDaysAgo: 1, count: 0, ready: true }), on) === 'stopped');
ok('the card never says reminders are held for Stripe (the cron has no stored review state and still sends)', !/held while Stripe/i.test(src('src/app/admin/onboarding/setup-page.ts')) && !/held while Stripe/i.test(src('src/app/admin/onboarding/SetupCourse.tsx')) && !/held while Stripe/i.test(src('src/app/admin/onboarding/setup-terms.ts')));
const st = reminderStatus('on', iso(NOW + DAY));
ok('status line: "On · next <weekday, date>"', st.tone === 'ok' && st.label === `On · next ${dayW(iso(NOW + DAY))}` && /^On · next [A-Z][a-z]{2}, [A-Z][a-z]{2} \d+$/.test(st.label), st);
ok('status line: Paused, Stopped, Off', reminderStatus('paused', null).label === 'Paused' && reminderStatus('stopped', null).label === 'Stopped' && reminderStatus('off', null).label.startsWith('Off'));

// A fixed daily cron at 14:00:00 UTC that stamps each reminder a few seconds after its run (final re-review): the
// sends land on the cadence's own steps (gaps 2, 3, 7, 7 days, never slipping a day), and the card's dates (the
// schedule before any went, then nextAutomatic after each) are exactly the runs that send.
{
  const start = Z('2026-12-01T13:00:00Z');
  const LAG = 4_000;
  let count = 0; let last: number | null = null; const sends: number[] = [];
  const mk = () => ({ ...s0, setup: { ...s0.setup, startedAt: iso(start), reminderCount: count, lastReminderAt: last == null ? null : iso(last) } });
  const planned = reminderSchedule(mk(), 'on', start).lines.map(l => l.text);
  const predicted: (string | null)[] = [];
  for (let k = 0; k < 40 && sends.length < 6; k++) {
    const run = Z('2026-12-01T14:00:00Z') + k * DAY;
    if (reminderNotDue({ startedAt: start, count, lastAt: last }, run)) continue;
    sends.push(run); last = run + LAG + (k % 3) * 1500; count++;
    predicted.push(nextAutomatic(mk(), last + 60_000));
  }
  const gaps = sends.slice(1).map((t, i) => (t - sends[i]) / DAY);
  ok('fixed 14:00 UTC cron, stamps seconds after each run: gaps 2, 3, 7, 7, 7', gaps.join() === '2,3,7,7,7', { gaps, sends: sends.map(iso) });
  ok('the first send is the run the card showed (day 2 of a course started 13:00 UTC: that day\'s 14:00 run)', sends[0] === Z('2026-12-03T14:00:00Z'), iso(sends[0]));
  ok('the schedule shown before any went names the run of each of the first three sends', planned.join() === sends.slice(0, 3).map(t => dayW(iso(t))).join(), { planned, sends: sends.slice(0, 3).map(iso) });
  ok('after each send, the card\'s next date is the run that sends the next one', predicted.slice(0, -1).every((p, i) => p === iso(sends[i + 1])), { predicted, sends: sends.map(iso) });
}

const rec = (at: number, by: string | null): SentReminderRow => ({ id: String(at), sentAt: iso(at), automatic: !by, sentByName: by, stepKey: 'paid', stepLabel: 'Get paid', newLink: false, to: null, subject: null, text: null });
const sSched = status({ startedDaysAgo: 5, count: 2, last: NOW - 1 * DAY, reminders: [rec(NOW - 1 * DAY, null), rec(NOW - 4 * DAY, 'Cam Tester')] });
const sch = reminderSchedule(sSched, 'on', NOW);
ok('schedule: Day 2, Day 4 sent (with who), Day 7 to come with its date, then weekly',
  sch.lines.map(l => l.label).join() === 'Day 2,Day 4,Day 7' && sch.lines[0].done && sch.lines[1].done && !sch.lines[2].done
  && sch.lines[0].text.endsWith('(by Cam)') && sch.lines[1].text.endsWith('(automatic)') && sch.lines[2].text === dayW(iso(Z('2026-12-08T14:00:00Z'))) && sch.then === 'then every 7 days until live', sch);
const sLate = reminderSchedule(status({ startedDaysAgo: 9, count: 3, last: NOW - 2 * DAY }), 'on', NOW);
ok('schedule past the fixed days: the next weekly one is listed (Day 14)', sLate.lines.map(l => l.label).join() === 'Day 2,Day 4,Day 7,Day 14' && !sLate.lines[3].done, sLate.lines);
ok('schedule: a reminder sent before history was kept still shows as sent', sLate.lines[0].done && sLate.lines[0].text === 'sent' && sLate.lines[2].text.startsWith('sent '), sLate.lines);
const sMany = reminderSchedule(status({ startedDaysAgo: 30, count: 6, last: NOW - 2 * DAY }), 'on', NOW);
ok('schedule: only the last 3 sent are listed, the rest counted', sMany.earlier === 3 && sMany.lines.map(l => l.label).join() === 'Day 14,Day 21,Day 28,Day 35' && sMany.lines.filter(l => l.done).length === 3, sMany);
ok('schedule: no dates while paused', reminderSchedule(sSched, 'paused', NOW).lines[2].text === '');
ok('who: automatic, or by the first name', sentByWord({ automatic: true, sentByName: null }) === 'automatic' && sentByWord({ automatic: false, sentByName: 'Cam Tester' }) === 'by Cam');

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
