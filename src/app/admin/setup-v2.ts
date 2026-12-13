// Onboarding v2, PR 6 (lanes/build.md "Onboarding v2 — build plan", "Admin, one place"): what the admin Setup tab,
// the inquiry's "Create course and send setup link" and the /admin/onboarding index read from
// /api/admin/course-setup. Pure (no React, no server imports) so scripts/admin-setup-v2-test.ts can pin it.
//
// ON/OFF: the route answers 404 to everything while SETUP_V2_ON is off. So every piece here asks first, once per
// page load (never retried), and shows nothing new unless it answers: a course's Setup tab GETs ?courseId= (200 =
// this course has a v2 setup; anything else = the old tab, untouched); the inquiry button and /admin/onboarding GET
// ?probe=1, which answers 200 {on:true} once it is on and this login may use it (404 off, 401/403 not allowed).
import type { SetupProgress, StepKey } from '@/lib/setup-steps';

export const SETUP_API = '/api/admin/course-setup';

export type SetupLinkRow = {
  id: string; role: string; email: string | null; staffId: string | null;
  sentAt: string; sentBy: string | null; openedAt: string | null; usedAt: string | null;
  expiresAt: string; revokedAt: string | null; state: 'sent' | 'opened' | 'used' | 'expired' | 'revoked';
};
/** REMINDER-HISTORY (Cam 2026-12-05): a reminder that went. to, subject and text are null below support (the
 *  route's contact rule); text is exactly as sent with the link as "[setup link]". */
export type SentReminderRow = {
  id: string; sentAt: string; automatic: boolean; sentByName: string | null; stepKey: string; stepLabel: string; newLink: boolean;
  to: string | null; subject: string | null; text: string | null;
};
/** The reminder the owner would get next (the route builds it with the email's own builder); null when none would go. */
export type NextReminderRow = { stepKey: string; stepLabel: string; newLink: boolean; to: string | null; subject: string | null; text: string | null };
export type SetupV2Status = {
  courseId: string; live: boolean; progress: SetupProgress;
  checks: { ratesReal: boolean; cancelReal: boolean };
  setup: { startedAt: string; reminderCount: number; lastReminderAt: string | null; hasMemberships: boolean | null; runsEvents: boolean | null; readyAt?: string | null };
  links: SetupLinkRow[];
  /** Whether this login sees the reminders' words (support and up). */
  reminderWords?: boolean;
  reminders?: SentReminderRow[];
  /** How many reminders are kept in all (reminders holds the latest 20). */
  reminderTotal?: number;
  nextReminder?: NextReminderRow | null;
};

type Fetcher = (url: string, init?: RequestInit) => Promise<{ status: number; json: () => Promise<unknown> }>;

/** The course's v2 setup, or null for the old tab: 404 (switch off, or no CourseSetup), 401/403, errors. */
export async function loadSetupV2(courseId: string, f: Fetcher = fetch): Promise<SetupV2Status | null> {
  try {
    const r = await f(`${SETUP_API}?courseId=${encodeURIComponent(courseId)}`, { cache: 'no-store' });
    if (r.status !== 200) return null;
    const body = (await r.json()) as SetupV2Status | null;
    return body && body.progress ? body : null;
  } catch { return null; }
}

/** True only when GET ?probe=1 answers 200 {on:true}: the route is on and this login may use it. */
export async function setupV2On(f: Fetcher = fetch): Promise<boolean> {
  try {
    const r = await f(`${SETUP_API}?probe=1`, { cache: 'no-store' });
    if (r.status !== 200) return false;
    return ((await r.json()) as { on?: unknown } | null)?.on === true;
  } catch { return false; }
}

/** The probe in three states, for a page that must not guess (Pipeline): 'on' (200 {on:true}), 'off' (404 switch off,
 *  401/403 not allowed, or 200 without on:true), 'unknown' (any other answer, or no answer at all). */
export type SetupProbe = 'on' | 'off' | 'unknown';
export async function setupV2Probe(f: Fetcher = fetch): Promise<SetupProbe> {
  try {
    const r = await f(`${SETUP_API}?probe=1`, { cache: 'no-store' });
    if (r.status === 404 || r.status === 401 || r.status === 403) return 'off';
    if (r.status !== 200) return 'unknown';
    const b = (await r.json().catch(() => undefined)) as { on?: unknown } | null | undefined;
    return b === undefined ? 'unknown' : b?.on === true ? 'on' : 'off';
  } catch { return 'unknown'; }
}

/** One row of GET ?list=1 (lib/setup-index SetupIndexRow): a course with a v2 setup. waitingOn is the owner's first
 *  name (support+), 'Owner' (a viewer), 'Stripe', or null (live, or nothing left to wait on). */
export type SetupListRow = { courseId: string; courseName: string; done: number; total: number; nextStep: string | null; waitingOn: string | null; startedAt: string; live: boolean; readyAt?: string | null; opensText?: string | null };

/** The v2 setups (GET ?list=1 answers { courses }), or null when the list can't be read. */
export async function loadSetupList(f: Fetcher = fetch): Promise<SetupListRow[] | null> {
  try {
    const r = await f(`${SETUP_API}?list=1`, { cache: 'no-store' });
    if (r.status !== 200) return null;
    const b = (await r.json()) as { courses?: SetupListRow[] } | null;
    const rows = b?.courses;
    return Array.isArray(rows) ? rows : null;
  } catch { return null; }
}

/** The index's "Waiting on": the API's first name or 'Stripe'; nothing when live, nothing is left, or ready to go live. */
export const indexWaiting = (r: SetupListRow) => (r.live ? null : r.waitingOn || null);

/** The owner pressed We're ready to go live and the course is not live yet: admin's Set live is the approval
 *  (Cam 2026-12-03). The index and the Setup tab both say "Ready to go live". */
export const isReadyToGoLive = (r: { live: boolean; readyAt?: string | null }) => !r.live && !!r.readyAt;
export const READY_WORD = 'Ready to go live';

/** The index's Setup column: Live, Ready to go live, or "x of 7". */
export const indexSetup = (r: SetupListRow) => (r.live ? (r.opensText ? `Opens ${r.opensText}` : 'Live') : isReadyToGoLive(r) ? READY_WORD : `${r.done} of ${r.total}`);

export const firstName = (name: string | null | undefined) => (name ?? '').trim().split(/\s+/)[0] || '';

const TZ = 'America/New_York';
export const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
const when = (d: Date) => d.toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** "x of 7 · next: <step>", or Live. */
export function setupSummary(s: Pick<SetupV2Status, 'live' | 'progress'> & { setup?: { readyAt?: string | null } }): string {
  if (s.live) return 'Live';
  if (s.setup?.readyAt) return READY_WORD;
  const p = s.progress;
  return p.next ? `${p.done} of ${p.total} · next: ${p.next.label}` : `${p.done} of ${p.total}`;
}

/** Who the current step waits on: Stripe while it reviews their details, else the owner. */
export function waitingOn(p: SetupProgress, owner: string | null | undefined): string | null {
  if (!p.next) return null;
  const cur = p.steps.find(x => x.n === p.next!.n);
  if (cur?.key === 'paid' && cur.state === 'waiting') return 'Stripe';
  // READER-LEND: the owner has asked for the card reader and it has not shipped yet.
  if (cur?.key === 'devices' && cur.state === 'waiting') return 'the card reader';
  return firstName(owner) || 'the owner';
}

export type StepRow = { n: number; key: StepKey; label: string; word: 'Done' | 'Waiting' | 'To do' | 'Can wait'; tone: 'ok' | 'warn' | 'neutral'; note: string | null; current: boolean };

/** Steps 4-6 (SETUP-COUNTERS-FORMS, Cam 2026-12-07): the owner can answer them now; what they set up is built with
 *  counter mode, and until then they never block Set live. Done = the owner answered that step. The course page's
 *  tracker (stepRows) and the Onboarding page (onboarding/setup-page stepLines) say it in these same words. */
export const COUNTER_ANSWERED = 'Answered by the owner. Set up when counter mode turns on.';
export const COUNTER_NOT_ANSWERED = 'Not answered yet. Optional until counter mode.';
/** COUNTER-MODE part 4c: with counter mode on, a done step 4-6 is real (counters, PINs, tablets), not an answer. */
export const COUNTER_SET_UP = 'Set up on Team → Counters.';
export const counterDoneNote = (p: Pick<SetupProgress, 'countersBuilt'>) => (p.countersBuilt ? COUNTER_SET_UP : COUNTER_ANSWERED);
const COUNTER_STEPS: StepKey[] = ['counters', 'pins', 'devices'];

/** The mockup's rows: Done; the current step Waiting (on whom under it); a step that comes with counter mode Can
 *  wait with COUNTER_NOT_ANSWERED under it (never a bare Can wait), or Done with COUNTER_ANSWERED once the owner
 *  answered it; every other step To do. */
export function stepRows(s: Pick<SetupV2Status, 'live' | 'progress'> & { setup?: { readyAt?: string | null } }, owner: string | null | undefined): StepRow[] {
  const p = s.progress;
  const who = waitingOn(p, owner);
  const ready = !s.live && s.setup?.readyAt ? s.setup.readyAt : null;
  return p.steps.map(st => {
    // Go live once the owner pressed We're ready to go live: admin's Set live is the approval (Cam 2026-12-03).
    if (st.key === 'live' && ready) return { n: st.n, key: st.key, label: st.label, word: 'Waiting', tone: 'warn', note: `${READY_WORD} since ${day(ready)}`, current: false };
    const done = st.state === 'done' || (st.key === 'live' && s.live);
    const current = !done && !s.live && p.next?.n === st.n;
    if (done) return { n: st.n, key: st.key, label: st.label, word: 'Done', tone: 'ok', note: COUNTER_STEPS.includes(st.key) ? counterDoneNote(p) : null, current: false };
    if (current) return { n: st.n, key: st.key, label: st.label, word: 'Waiting', tone: 'warn', note: who ? `Waiting on ${who}` : null, current: true };
    if (st.state === 'later') return { n: st.n, key: st.key, label: st.label, word: 'Can wait', tone: 'neutral', note: COUNTER_NOT_ANSWERED, current: false };
    return { n: st.n, key: st.key, label: st.label, word: 'To do', tone: 'neutral', note: null, current: false };
  });
}

export const COUNTER_MODE = 'Comes with counter mode';
export const REMIND_EVERY_MS = 24 * 60 * 60 * 1000;

/** Why "Email them a reminder" can't be pressed yet (the route's one-per-24-hours rule), or null. */
export function reminderBlocked(lastReminderAt: string | null, now = new Date()): string | null {
  if (!lastReminderAt) return null;
  const next = new Date(new Date(lastReminderAt).getTime() + REMIND_EVERY_MS);
  return next > now ? `Reminder sent ${day(lastReminderAt)} · another after ${when(next)}` : null;
}

export type LinkRow = { key: string; staffId: string | null; name: string; role: string; email: string | null; text: string; tone: 'ok' | 'warn' | 'bad' };

/** One row per person (their newest link): sent, opened, used, expired or turned off. */
export function linkRows(links: SetupLinkRow[], owner: { name: string; email: string } | null, staff: { id: string; name: string }[]): LinkRow[] {
  const newest = new Map<string, SetupLinkRow>();
  for (const l of links) { const k = l.staffId ?? 'owner'; if (!newest.has(k)) newest.set(k, l); } // the route sends newest first
  const rows: LinkRow[] = [];
  if (owner && !newest.has('owner')) rows.push({ key: 'owner', staffId: null, name: owner.name, role: 'Owner', email: owner.email, text: 'Not sent', tone: 'bad' });
  for (const [k, l] of newest) {
    const name = k === 'owner' ? owner?.name ?? 'Owner' : staff.find(x => x.id === l.staffId)?.name ?? 'Manager';
    const sent = `Sent ${day(l.sentAt)}`;
    const [text, tone]: [string, LinkRow['tone']] =
      l.state === 'used' ? [`${sent} · used ${day(l.usedAt!)}`, 'ok']
      : l.state === 'opened' ? [`${sent} · opened ${day(l.openedAt!)}`, 'ok']
      : l.state === 'expired' ? [`${sent} · expired ${day(l.expiresAt)}`, 'bad']
      : l.state === 'revoked' ? [`${sent} · turned off ${day(l.revokedAt!)}`, 'bad']
      : [`${sent} · not opened`, 'warn'];
    rows.push({ key: k, staffId: l.staffId, name, role: l.role === 'owner' ? 'Owner' : 'Manager', email: l.email ?? (k === 'owner' ? owner?.email ?? null : null), text, tone });
  }
  return rows.sort((a, b) => (a.key === 'owner' ? -1 : b.key === 'owner' ? 1 : 0));
}

/** Whole days since the setup started (the index's "days waiting"). */
export function daysSince(iso: string, now = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000));
}

export type CreateForm = { courseName: string; city: string; state: string; ownerName: string; ownerEmail: string };
