// Onboarding v2, admin pages (Cam 2026-12-03: "One course's onboarding lives on its own page under Onboarding";
// lanes/admin/onboarding-v2-admin-mockup.html): what the Onboarding list and a course's own page work out from
// the data the product already returns. Pure (no React, no server imports).
//
// Reads, all existing routes, none changed:
//   GET /api/admin/course-setup?list=1        the list (x of 7, next step, waiting on, started, live)
//   GET /api/admin/course-setup?courseId=     one course: progress, the Go live checks, reminders (count, the last 20
//                                             kept with their words, and the next one built ahead), every link
//   GET /api/admin/course-detail?courseId=    owner (name, email, phone, last sign-in), town, team, the activity feed
//                                             (Courses area, support+; a login without it sees those rows as not shown)
//   GET /api/admin/onboarding (and ?key=)     the inquiry the course came from: source, notes, expected launch
// Writes, all existing routes: POST /api/admin/course-setup (resend, remind, revoke, create_and_send), PATCH
// /api/admin/course-detail { active: true } (Set live), PATCH /api/admin/course-reminders (pause), PATCH
// /api/admin/inquiries (add_note, set_expected_launch).
//
// GAPS: parts of the approved mockup the product has no data for. Each is marked GAP where it would go.
//   GAP idle       no last-activity time per course, so there is no "Stuck or idle" group and no idle days.
//   GAP list       ?list=1 carries no town, link state, reminder count or launch date, and no go-live date
//                  (so the Live group is every live v2 course, not "this week").
//   GAP pause      the pause is the old PATCH /api/admin/course-reminders (Courses area, manager+), which needs a linked
//                  inquiry; a course added by hand can't be paused, and the daily chase skips it anyway.
//   GAP notes      notes and the expected launch live on the inquiry (PATCH /api/admin/inquiries add_note,
//                  set_expected_launch); a course with no inquiry has neither. Notes are one text, not dated entries.
//   GAP dates      no date a step or page was finished; no "who" on a sent link (only an admin id).
import type { GoLiveCheck, GoLiveRowKey, StepKey } from '@/lib/setup-steps';
import { REMINDER_DAYS, REMINDER_THEN_EVERY_DAYS, reminderDueDay, reminderDueAt, nextCronRun } from '@/lib/reminder-cadence';
import { REMIND_EVERY_MS, day, daysSince, firstName, isReadyToGoLive, type SentReminderRow, type SetupLinkRow, type SetupListRow, type SetupV2Status } from '../setup-v2';

export type Tone = 'ok' | 'warn' | 'bad' | 'neutral';

/** A course's own page under Onboarding. */
export const courseHref = (id: string) => `/admin/onboarding/${encodeURIComponent(id)}`;

const TZ = 'America/New_York';
export const dayTime = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// ── The list ──
export type Group = 'ready' | 'progress' | 'live';
/** Ready = the owner pressed We're ready to go live and nothing blocks (the route's readyAt); Set live is the approval. */
export const groupOf = (r: SetupListRow): Group => (r.live ? 'live' : isReadyToGoLive(r) ? 'ready' : 'progress');
export const GROUPS: { key: Group; title: string; hint: string }[] = [
  { key: 'ready', title: 'Ready to go live', hint: 'The owner says they’re ready. Check and set live.' },
  { key: 'progress', title: 'In progress', hint: 'Waiting on the owner or on Stripe.' },
  { key: 'live', title: 'Live', hint: 'Set up and taking bookings. Also on Golf courses.' },
];
/** Longest in setup first; live courses newest first. */
export function sortRows(rows: SetupListRow[], group: Group): SetupListRow[] {
  const t = (r: SetupListRow) => new Date(r.startedAt).getTime();
  return [...rows].sort((a, b) => (group === 'live' ? t(b) - t(a) : t(a) - t(b)));
}

// ── Links ──
export const ownerLinks = (links: SetupLinkRow[]) => links.filter(l => l.role === 'owner' && !l.staffId); // newest first, as sent
export const everUsed = (links: SetupLinkRow[]) => ownerLinks(links).some(l => l.state === 'used');
/** The owner's newest link when it still works. */
export function workingLink(links: SetupLinkRow[]): SetupLinkRow | null {
  const l = ownerLinks(links)[0];
  return l && (l.state === 'sent' || l.state === 'opened') ? l : null;
}
/** The owner has no way in: never used a link and none works now. */
export const noWayIn = (s: Pick<SetupV2Status, 'live' | 'links'>) => !s.live && !everUsed(s.links) && !workingLink(s.links);

/** A link's state in a word. `newest`: an older link turned off was replaced by a newer one, which is not a problem. */
export function linkWord(l: SetupLinkRow, newest: boolean): { tone: Tone; text: string } {
  if (l.state === 'used') return { tone: 'ok', text: `Used ${day(l.usedAt!)}` };
  if (l.state === 'opened') return { tone: 'ok', text: `Opened ${day(l.openedAt!)}` };
  if (l.state === 'sent') return { tone: 'warn', text: 'Not opened' };
  if (l.state === 'expired') return { tone: newest ? 'bad' : 'neutral', text: `Expired ${day(l.expiresAt)}` };
  return { tone: newest ? 'bad' : 'neutral', text: `Turned off ${day(l.revokedAt!)}` };
}
export function linkSentLine(l: SetupLinkRow): string {
  const works = l.state === 'sent' || l.state === 'opened';
  return `Sent ${dayTime(l.sentAt)}${l.sentBy ? '' : ' automatically'}${works ? ` · works until ${day(l.expiresAt)}` : ''}${l.openedAt && l.state !== 'opened' ? ` · opened ${day(l.openedAt)}` : ''}`;
}

// ── The header's status line ──
export type HeaderAction = 'setlive' | 'resend' | null;
export function statusLine(s: SetupV2Status, o: { owner: string | null; waiting: string | null; liveAt?: string | null }): { tone: Tone; say: string; facts: string; action: HeaderAction } {
  const who = firstName(o.owner) || 'The owner';
  const p = s.progress;
  const dayN = daysSince(s.setup.startedAt) + 1;
  if (s.live) return { tone: 'ok', say: 'Live.', facts: o.liveAt ? `Went live ${day(o.liveAt)} · ${p.done} of ${p.total} steps done` : `${p.done} of ${p.total} steps done`, action: null };
  const facts = [p.next ? `Step ${p.next.n} of ${p.total}` : `${p.done} of ${p.total} done`, o.waiting ? `Waiting on ${o.waiting}` : null, `Day ${dayN} in setup`].filter(Boolean).join(' · ');
  // The owner asks (We're ready to go live); admin's Set live is the approval (Cam 2026-12-03).
  if (s.setup.readyAt) return { tone: 'ok', say: `${who} says they’re ready to go live. Nothing is blocking.`, facts: facts.replace(/Waiting on [^·]+?(?= ·|$)/, 'Waiting on you'), action: 'setlive' };
  if (p.canGoLive) return { tone: 'warn', say: `Nothing is blocking. Waiting on ${who === 'The owner' ? 'the owner' : who} to press We’re ready to go live.`, facts, action: null };
  if (noWayIn(s)) {
    const l = ownerLinks(s.links)[0];
    const why = !l ? `${who} has no setup link.`
      : l.state === 'expired' ? `${who} can’t get in. The setup link expired ${day(l.expiresAt)}${l.openedAt ? '.' : ' and was never opened.'}`
      : `${who} can’t get in. The setup link was turned off ${day(l.revokedAt!)}.`;
    return { tone: 'bad', say: why, facts, action: 'resend' };
  }
  if (o.waiting === 'Stripe') return { tone: 'warn', say: `Stripe is reviewing ${firstName(o.owner) ? `${who}’s` : 'their'} details. Nothing for you to do.`, facts, action: null };
  const w = workingLink(s.links);
  if (w && w.state === 'sent' && !everUsed(s.links)) return { tone: 'neutral', say: `Setup link sent ${dayTime(w.sentAt)}. Not opened yet.`, facts, action: null };
  return { tone: 'neutral', say: p.next ? `Waiting on ${o.waiting ?? 'the owner'}: ${p.next.label}.` : 'Nothing left to do.', facts, action: null }; // GAP idle
}

// ── The seven steps, each with its own state ──
export type SubLine = { key: string; label: string; note: string; word: string; tone: Tone };
export type StepLine = { n: number; key: StepKey; label: string; done: boolean; current: boolean; later: boolean; note: string; waitingOn: string | null; word: string; tone: Tone; subs: SubLine[] };

/** Steps 4-6 (SETUP-COUNTERS-FORMS, Cam 2026-12-07): the owner can answer them now; what they set up is built with
 *  counter mode, and until then they never block Set live. Done = the owner answered that step. */
export const COUNTER_ANSWERED = 'Answered by the owner. Set up when counter mode turns on.';
export const COUNTER_NOT_ANSWERED = 'Not answered yet. Optional until counter mode.';

const lineTone = (line: GoLiveCheck['line']): Tone => (line === 'Ready' ? 'ok' : line === 'Blocking' ? 'bad' : 'neutral');
const PAGE_ROW: Record<string, GoLiveRowKey> = { rates: 'rates', cancel: 'cancel' };

/** Each step: Done, Blocking or Can wait on the step itself; the pages under step 2 until it is done; what Set live
 *  checks under step 7 until the course is live. Blocking is the server's Go live checklist, never a guess. */
export function stepLines(s: SetupV2Status, o: { owner: string | null; waiting: string | null; signedAt?: string | null }): StepLine[] {
  const p = s.progress;
  const who = firstName(o.owner) || 'the owner';
  const row = (k: GoLiveRowKey) => p.goLive.find(r => r.key === k);
  const blocks = (k: StepKey) => p.goLive.some(r => r.step === k && r.line === 'Blocking');
  const blocking = p.goLive.filter(r => r.line === 'Blocking');
  return p.steps.map(st => {
    const done = st.state === 'done' || (st.key === 'live' && s.live);
    const current = !done && !s.live && p.next?.n === st.n;
    const later = !done && st.state === 'later';
    let note = '';
    if (st.key === 'agreements') note = done ? (o.signedAt ? `Signed ${day(o.signedAt)}` : 'Signed') : 'Not signed';
    else if (st.key === 'course') { const n = st.pages.filter(x => x.done).length; note = n === st.pages.length ? `All ${n} pages` : `${n} of ${st.pages.length} pages`; }
    else if (st.key === 'paid') note = done ? 'Can take payments' : o.waiting === 'Stripe' ? 'Stripe is reviewing their details' : 'Stripe isn’t taking payments yet';
    else if (st.key === 'live') note = s.live ? 'Golfers can book' : s.setup.readyAt ? `${firstName(o.owner) || 'The owner'} pressed We’re ready to go live · ${dayTime(s.setup.readyAt)}` : p.canGoLive ? 'Nothing blocking' : `Opens for ${who} when nothing is blocking`;
    else note = done ? COUNTER_ANSWERED : later ? COUNTER_NOT_ANSWERED : '';
    let word = 'Done'; let tone: Tone = 'ok';
    if (!done) {
      if (st.key === 'live') { word = s.setup.readyAt ? 'Ready to go live' : p.canGoLive ? `Waiting on ${who}` : `${blocking.length} blocking`; tone = s.setup.readyAt ? 'ok' : p.canGoLive ? 'warn' : 'bad'; }
      else if (later || !blocks(st.key)) { word = 'Can wait'; tone = 'neutral'; }
      else { word = 'Blocking'; tone = 'bad'; }
    }
    let subs: SubLine[] = [];
    if (st.key === 'course' && !done) {
      subs = st.pages.map(pg => {
        const gate = PAGE_ROW[pg.key] ? row(PAGE_ROW[pg.key]) : null;
        const w = pg.done ? 'Done' : gate?.line === 'Blocking' ? 'Blocking' : 'Can wait';
        return { key: pg.key, label: pg.label, note: '', word: w, tone: pg.done ? 'ok' : w === 'Blocking' ? 'bad' : 'neutral' };
      });
    }
    if (st.key === 'live' && !s.live) subs = p.goLive.map(r => ({ key: r.key, label: r.label, note: '', word: r.line, tone: lineTone(r.line) }));
    return { n: st.n, key: st.key, label: st.label, done, current, later, note, waitingOn: current && !(st.key === 'live' && p.canGoLive) ? o.waiting : null, word, tone, subs };
  });
}

/** What the Set live box lists: every row that blocks (today the four; the counter rows too once counter mode is
 *  built), then what can wait. */
const GATE: GoLiveRowKey[] = ['agreements', 'stripe', 'rates', 'cancel'];
export function setLiveChecks(s: SetupV2Status): { checks: GoLiveCheck[]; canWait: string[] } {
  const checks = s.progress.goLive.filter(r => GATE.includes(r.key) || r.line === 'Blocking');
  const canWait = s.progress.goLive.filter(r => r.line === 'Can wait').map(r => r.label);
  return { checks, canWait };
}

// ── Reminders ──
/** "Mon, Dec 9": the card's dates for the schedule and the status line. */
export const dayW = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' });

/** When the next automatic reminder goes: the first daily chase run (CHASE_CRON_UTC_HOUR) at or after the moment it
 *  is due by lib/reminder-cadence (its day from the start, and the cadence's gap after the last reminder of any kind;
 *  the cron decides with the same reminderNotDue), never within 24 hours of the last one. A display only. */
export function nextAutomatic(s: SetupV2Status, now = Date.now()): string | null {
  if (s.live || !s.progress.next) return null;
  const last = s.setup.lastReminderAt ? new Date(s.setup.lastReminderAt).getTime() : null;
  let at = reminderDueAt({ startedAt: new Date(s.setup.startedAt).getTime(), count: s.setup.reminderCount, lastAt: last });
  if (last != null) at = Math.max(at, last + REMIND_EVERY_MS);
  return new Date(nextCronRun(Math.max(at, now))).toISOString();
}

/** Why automatic reminders are not going, or on. The cron's own stop rules only: it has no stored Stripe review
 *  state (only stripeAccountActive), so it still sends while Stripe reviews and the card says On then too. */
export type ReminderMode = 'on' | 'paused' | 'stopped' | 'off';
export function reminderMode(s: SetupV2Status, o: { hasInquiry: boolean; paused: boolean }): ReminderMode {
  if (s.live || !s.progress.next || s.setup.readyAt) return 'stopped';
  if (!o.hasInquiry) return 'off';
  return o.paused ? 'paused' : 'on';
}
/** The card's status line: "On · next Mon, Dec 9", Paused, Stopped, Off. */
export function reminderStatus(mode: ReminderMode, next: string | null): { tone: Tone; label: string } {
  if (mode === 'stopped') return { tone: 'neutral', label: 'Stopped' };
  if (mode === 'off') return { tone: 'warn', label: 'Off, no inquiry' };
  if (mode === 'paused') return { tone: 'warn', label: 'Paused' };
  return { tone: 'ok', label: next ? `On · next ${dayW(next)}` : 'On' };
}

/** Who sent a kept reminder: "automatic" or "by Cam". */
export const sentByWord = (r: Pick<SentReminderRow, 'automatic' | 'sentByName'>) => (r.automatic ? 'automatic' : `by ${firstName(r.sentByName) || 'an admin'}`);

/** One line of the schedule: a reminder that went (with when and who), or one to come (with its run day when on). */
export type ScheduleLine = { key: string; label: string; done: boolean; text: string };
/** How many sent reminders the schedule lists; earlier ones are counted in `earlier`. */
export const SCHEDULE_SENT_SHOWN = 3;
/** The schedule as steps: the last few reminders that went, the cadence's fixed days, the next one after them, then
 *  the weekly rule. A reminder counts on the cadence whoever sent it (the cron counts admin's presses too), so step i
 *  is the (i+1)th reminder; kept records line up from the newest (reminders sent before history was kept have none).
 *  Each upcoming date is the chase run that would send it (nextAutomatic, then the cadence's gap after the one before). */
export function reminderSchedule(s: SetupV2Status, mode: ReminderMode, now = Date.now()): { lines: ScheduleLine[]; earlier: number; then: string } {
  const count = s.setup.reminderCount;
  const kept = [...(s.reminders ?? [])].sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime());
  const offset = count - kept.length;
  const shown = Math.max(REMINDER_DAYS.length, count + (count >= REMINDER_DAYS.length ? 1 : 0));
  const from = Math.max(0, count - SCHEDULE_SENT_SHOWN);
  const start = new Date(s.setup.startedAt).getTime();
  const lines: ScheduleLine[] = [];
  let prev = 0;
  for (let i = from; i < shown; i++) {
    const label = `Day ${reminderDueDay(i)}`;
    if (i < count) {
      const rec = i - offset >= 0 ? kept[i - offset] : null;
      const at = rec?.sentAt ?? (i === count - 1 ? s.setup.lastReminderAt : null);
      lines.push({ key: `r${i}`, label, done: true, text: at ? `sent ${day(at)}${rec ? ` (${sentByWord(rec)})` : ''}` : 'sent' });
      continue;
    }
    let text = '';
    if (mode === 'on') {
      const at = i === count ? new Date(nextAutomatic(s, now) ?? now).getTime() : nextCronRun(reminderDueAt({ startedAt: start, count: i, lastAt: prev }));
      prev = at;
      text = dayW(new Date(at).toISOString());
    }
    lines.push({ key: `r${i}`, label, done: false, text });
  }
  return { lines, earlier: from, then: `then every ${REMINDER_THEN_EVERY_DAYS} days until live` };
}

// ── Activity ──
export type ActivityLine = { at: string; text: string };
/** What the setup itself records: each link sent, opened, used, turned off or run out, and the last reminder. */
export function setupActivity(s: SetupV2Status, nameOf: (l: SetupLinkRow) => string): ActivityLine[] {
  const out: ActivityLine[] = [{ at: s.setup.startedAt, text: 'Setup started' }];
  const now = Date.now();
  for (const l of s.links) {
    const who = nameOf(l);
    out.push({ at: l.sentAt, text: `Setup link sent to ${who}${l.sentBy ? '' : ' (automatic)'}` });
    if (l.openedAt) out.push({ at: l.openedAt, text: `${who} opened the setup link` });
    if (l.usedAt) out.push({ at: l.usedAt, text: `${who} used the setup link and set a password` });
    if (l.revokedAt) out.push({ at: l.revokedAt, text: `Setup link to ${who} turned off` });
    if (l.state === 'expired' && new Date(l.expiresAt).getTime() <= now) out.push({ at: l.expiresAt, text: `Setup link to ${who} expired${l.openedAt ? '' : ', never opened'}` });
  }
  if (s.setup.lastReminderAt) out.push({ at: s.setup.lastReminderAt, text: `Reminder ${s.setup.reminderCount} sent` });
  return out;
}
export const mergeActivity = (...lists: ActivityLine[][]): ActivityLine[] =>
  lists.flat().sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
