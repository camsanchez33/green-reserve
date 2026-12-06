// Setup reminder wording (Cam 2026-12-06: "make the day 2, 4, 7 reminders each do a different job"). Pure.
//  1. Which reminder does which job: 1st a nudge, 2nd what's waiting, 3rd a call, every one after weekly
//     (lib/reminder-cadence reminderJob), and the 1st, 2nd and 3rd are the cadence's day 2, 4 and 7.
//  2. Each variant's exact subject and words (lib/email-staff setupReminderEmail), with and without a fresh link. The
//     3rd offers the call by reply and carries no Cal.com link (final review 2026-12-06). The 1st says "where you left
//     off" only to an owner who has used a link (no fresh one).
//  3. The kept and previewed copy (lib/setup-remind redactLink) hides the setup link in every variant.
// Run: npx tsx scripts/setup-reminder-copy-test.ts
import { setupReminderEmail } from '../src/lib/email-staff';
import { reminderJob, reminderDueDay, REMINDER_DAYS } from '../src/lib/reminder-cadence';
import { redactLink, LINK_PLACEHOLDER } from '../src/lib/setup-remind';

let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };

// ---------- 1. The count mapping ----------
ok('reminder 1 is the nudge, 2 what is waiting, 3 the call', reminderJob(1) === 'nudge' && reminderJob(2) === 'waiting' && reminderJob(3) === 'call');
ok('…every one after is the weekly one', [4, 5, 6, 12, 40].every(n => reminderJob(n) === 'weekly'));
ok('…a count of 0 or less (never claimed) reads as the first', reminderJob(0) === 'nudge' && reminderJob(-1) === 'nudge');
ok('…the 1st, 2nd and 3rd are the cadence\'s day 2, 4 and 7; the 4th is the first weekly', REMINDER_DAYS.length === 3
  && reminderDueDay(0) === 2 && reminderDueDay(1) === 4 && reminderDueDay(2) === 7 && reminderDueDay(3) === 14);

// ---------- 2. The words ----------
const LINK = 'https://greenreserve.app/setup?t=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde';
const PLAIN = 'https://greenreserve.app/dashboard/setup';
const base = { courseName: 'Pine Hollow', nextStep: 'Get paid', done: 2, total: 7 };
const build = (n: number, fresh: boolean) =>
  setupReminderEmail({ ...base, reminderNumber: n, url: fresh ? LINK : PLAIN, linkDays: fresh ? 7 : null });
const FOOT = '\n\n--\ngreenreserve.app\n';
const LINK_LINE = (u: string) => `Set up Pine Hollow: ${u}`;
const EXPIRY = 'The link works once and expires in 7 days.';

const expected: Record<string, { subject: string; body: string[] }> = {
  nudge: { subject: 'Pine Hollow: next, Get paid', body: [
    'Next for Pine Hollow: Get paid.',
    'When you have a few minutes, the link below opens your setup where you left off.',
  ] },
  nudgeFresh: { subject: 'Pine Hollow: next, Get paid', body: [
    'Next for Pine Hollow: Get paid.',
    'When you have a few minutes, the link below opens your setup.',
  ] },
  waiting: { subject: 'Pine Hollow is waiting on Get paid', body: [
    'Pine Hollow: 2 of 7 steps done.',
    'What’s waiting on you is Get paid.',
    'If you’re stuck on it, or on anything else, just reply to this email.',
  ] },
  call: { subject: 'Pine Hollow: finish your setup on a short call', body: [
    'Want to finish setting up Pine Hollow together?',
    'Next is Get paid. If it’s easier, reply to this email and we’ll set up a short call to go through the rest with you.',
  ] },
  weekly: { subject: 'Pine Hollow: setup reminder', body: [
    'Pine Hollow: Get paid is next.',
    'Reply to this email if anything’s in the way.',
  ] },
};
const textOf = (body: string[], url: string, fresh: boolean) => [...body, LINK_LINE(url), ...(fresh ? [EXPIRY] : [])].join('\n\n') + FOOT;

for (const [n, job] of [[1, 'nudge'], [2, 'waiting'], [3, 'call'], [4, 'weekly'], [9, 'weekly']] as const) {
  for (const fresh of [true, false]) {
    const e = build(n, fresh);
    const want = expected[job === 'nudge' && fresh ? 'nudgeFresh' : job];
    ok(`reminder ${n} (${job}, ${fresh ? 'fresh link' : 'plain link'}): the subject`, e.subject === want.subject, e.subject);
    ok(`…the plain text word for word`, e.text === textOf(want.body, fresh ? LINK : PLAIN, fresh), e.text);
    ok('…the setup link is the button, in the HTML too', e.html.includes(`href="${fresh ? LINK : PLAIN}"`) && e.html.includes('Set up Pine Hollow'));
    ok('…no exclamation marks, no emojis', !/!/.test(e.subject + e.text) && !/\p{Extended_Pictographic}/u.test(e.subject + e.text));
    ok(`…the expiry line ${fresh ? 'with' : 'never without'} a fresh link`, e.text.includes(EXPIRY) === fresh);
    // ---------- 3. Redaction (as kept and as previewed) ----------
    const url = fresh ? LINK : PLAIN;
    const kept = redactLink(e.text, url);
    ok('…kept: the setup link is replaced, its token gone', kept.includes(`Set up Pine Hollow: ${LINK_PLACEHOLDER}`) && !kept.includes(url) && !/setup\?t=/.test(kept), kept);
    ok('…kept: every other word as sent', kept === e.text.split(url).join(LINK_PLACEHOLDER));
    ok('…one link in all: the setup link (no Cal.com or other link)', (e.text.match(/https?:\/\//g) ?? []).length === 1 && !/cal\.com/i.test(e.html), e.text);
  }
}

const subjects = (['nudge', 'waiting', 'call', 'weekly'] as const).map(j => expected[j].subject);
ok('each job has its own subject', new Set(subjects).size === 4, subjects);

ok('the 1st says "where you left off" only without a fresh link', !build(1, true).text.includes('left off') && build(1, false).text.includes('where you left off'));

// Only the 3rd offers a call; the 2nd says how many steps are done.
ok('only the 3rd offers a call', [1, 2, 4].every(n => !/call/i.test(build(n, true).text)));
ok('the 2nd counts the steps (1 of 7, 6 of 7)', setupReminderEmail({ ...base, done: 1, reminderNumber: 2, url: PLAIN, linkDays: null }).text.startsWith('Pine Hollow: 1 of 7 steps done.')
  && setupReminderEmail({ ...base, done: 6, reminderNumber: 2, url: PLAIN, linkDays: null }).text.startsWith('Pine Hollow: 6 of 7 steps done.'));

if (failed) { console.error(`setup-reminder-copy: ${failed} failed`); process.exit(1); }
console.log('setup-reminder-copy: all passed');
