// Settings → Security (Cam approved the mockup 2026-11-17, lanes/admin/security-mockup.html). The page's types, the
// plain-English words for each sign-in event, and the date formatting. No data is made up here: every number and line
// on the page comes from GET /api/admin/security (today's route) or, once Build ships it, GET /api/admin/security/checker.
import type { Check } from '@/lib/security-checklist';
import type { SentryIssuesResult } from '@/lib/sentry-issues';

export type Kind = 'signin_failed' | 'signin_ok' | 'locked_out' | 'second_factor_failed' | 'step_up_failed' | 'rate_limited' | 'new_device' | 'password_changed' | 'access_changed' | 'second_factor_changed' | 'reset_requested' | 'setup_link_opened' | 'account_email_changed' | 'setup_code_sent' | 'setup_code_verified' | 'setup_code_send_failed'
  | 'dashboard_device' | 'counter_locked' | 'counter_approved' | 'checker_action' | 'checker_undo' | 'checker_decision';
export type Tone = 'ok' | 'warn' | 'bad' | 'neutral';

export interface SecurityEventRow { at: string; kind: Kind; surface: string; ip: string; email: string; detail: string; browser: string }
export interface SecurityData {
  checklist: Check[];
  sentry: SentryIssuesResult;
  overview: {
    last24h: Partial<Record<Kind, number>>; last30d: Partial<Record<Kind, number>>;
    topIps: { ip: string; failed: number }[]; topEmails: { email: string; failed: number }[];
    recent: SecurityEventRow[];
    lockedNow: { who: string; email: string; until: string }[];
  };
}

/** The checker (Build's job): the shape Build's routes return (Build, 2026-11-17). */
export type IncidentStatus = 'fixed' | 'watching' | 'needs_you';
export type FixedHow = 'auto' | 'open' | 'none' | 'you';
export interface CheckerData {
  state: 'all_clear' | 'needs_you';
  summary: string; aiAvailable: boolean;
  lastRunAt: string | null; nextRunAt: string | null; lastTrigger?: string | null;
  done: { id: string; at: string; text: string; undoable: boolean }[];
  proposals: { incidentId: string; text: string; button: string }[];
}
export interface CheckerCourse { courseId: string; name: string; state: 'ok' | 'warn' | 'bad'; note: string; incidentId: string | null }
export interface CheckerIncidentRow { id: string; title: string; course: string | null; at: string; status: IncidentStatus }
export interface CheckerIncident {
  title: string; status: IncidentStatus; course: string | null; at: string; affected: string; fixed: FixedHow;
  timeline: { at: string; step: string; text: string }[];
  actions: { id: string; type: string; text: string; undoable: boolean; undoneAt: string | null }[];
  proposal: { text: string; button: string } | null;
}

/** [label, tone, what it means in plain words] — the mockup's wording. */
export const KIND: Record<Kind, [string, Tone, string]> = {
  signin_failed: ['Sign-in failed', 'warn', 'Someone typed a wrong password. Normal in small numbers.'],
  signin_ok: ['Signed in', 'ok', 'A good sign-in.'],
  locked_out: ['Locked out', 'bad', 'Too many wrong tries, so that account is paused for 15 minutes.'],
  second_factor_failed: ['Wrong second factor', 'bad', 'The password was right but the code from the phone was not. Worth a look if it repeats.'],
  step_up_failed: ['Confirm-it’s-you failed', 'bad', 'Someone signed in tried a sensitive action and failed the extra check.'],
  rate_limited: ['Too many tries', 'warn', 'One address hammered a sign-in page and was slowed down automatically.'],
  new_device: ['New owner device', 'warn', 'A new phone or computer was approved to sign in as you.'],
  password_changed: ['Password changed', 'neutral', 'A person changed their own password.'],
  access_changed: ['Login access changed', 'neutral', 'A course owner invited, turned off, turned back on or removed a staff login, or sent one a reset link.'],
  reset_requested: ['Reset link asked for', 'neutral', 'Someone asked for an admin password-reset link. A link goes out only to a real, active login, at most 3 an hour.'],
  account_email_changed: ['Sign-in email changed', 'warn', 'GreenReserve changed the email a course owner signs in with. Both addresses were told if the owner had already signed in.'],
  setup_link_opened: ['Setup link opened', 'neutral', 'A course owner or manager opened the setup link GreenReserve emailed them.'],
  setup_code_sent: ['Setup code sent', 'neutral', 'Someone with a setup link asked for its 6-digit code. It went to the email the link was sent to.'],
  setup_code_send_failed: ['Setup code not sent', 'warn', 'The email with a setup link’s 6-digit code could not be sent. The person was told to try again.'],
  setup_code_verified: ['Setup code entered', 'ok', 'The code emailed for a setup link was typed back correctly, so a password can be chosen.'],
  dashboard_device: ['Dashboard device', 'neutral', 'A course’s dashboard was signed in on a new computer or tablet, or the course owner removed one from Team → Devices.'],
  counter_locked: ['Counter locked', 'neutral', 'A counter tablet went back to its PIN pad: someone pressed Lock, or nobody touched it for 7 minutes.'],
  counter_approved: ['Counter approval', 'neutral', 'A manager’s or the owner’s PIN approved one return, refund or void for the person at a counter tablet.'],
  second_factor_changed: ['Authenticator changed', 'warn', 'The owner’s authenticator app was set up or moved to a new phone, or new recovery codes were made. If that wasn’t you, act at once.'],
  checker_action: ['Checker acted', 'warn', 'The security checker took a safe step on its own, such as blocking an address.'],
  checker_undo: ['Checker undone', 'neutral', 'You undid something the security checker did.'],
  checker_decision: ['Fix decided', 'neutral', 'You approved a fix or said not now. It is recorded for a person to do.'],
};
export const kindOf = (k: string): [string, Tone, string] => KIND[k as Kind] ?? [k, 'neutral', ''];

export const DOOR: Record<string, string> = { admin: 'Admin', owner: 'Owner (/admin/cam)', course: 'Course dashboard', golfer: 'Golfer', member: 'Member' };

export const INCIDENT_STATUS: Record<IncidentStatus, [string, Tone]> = { fixed: ['Fixed', 'ok'], watching: ['Watching', 'warn'], needs_you: ['Needs you', 'bad'] };
export const FIXED_HOW: Record<FixedHow, string> = {
  auto: 'Fixed by the checker on its own.', open: 'Not fixed yet.', none: 'Nothing needed fixing.', you: 'Fixed with your approval.',
};

export const failedOf = (c: Partial<Record<Kind, number>>) => (c.signin_failed ?? 0) + (c.locked_out ?? 0) + (c.second_factor_failed ?? 0) + (c.step_up_failed ?? 0);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const TZ = 'America/New_York';
const ymd = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: TZ });

/** "Today" / "Yesterday" / "Nov 14", and "9:58 AM", in the company's time zone. */
export function dayAndTime(iso: string, now = new Date()): { day: string; time: string } {
  if (!iso) return { day: '—', time: '' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { day: '—', time: '' };
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
  const today = ymd(now);
  const yesterday = ymd(new Date(now.getTime() - 24 * 3600 * 1000));
  const tomorrow = ymd(new Date(now.getTime() + 24 * 3600 * 1000));
  const day = ymd(d) === today ? 'Today' : ymd(d) === yesterday ? 'Yesterday' : ymd(d) === tomorrow ? 'Tomorrow'
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: TZ });
  return { day, time };
}
export const when = (iso: string, now = new Date()) => { const w = dayAndTime(iso, now); return w.time ? `${w.day} ${w.time}` : w.day; };

/** The Protections lead, as today's page words it. */
export function protectionsLead(checks: Check[]): string {
  const bad = checks.filter(c => c.status === 'bad').length;
  const warn = checks.filter(c => c.status === 'warn').length;
  if (bad) return `${plural(bad, 'protection')} ${bad === 1 ? 'is' : 'are'} off. Fix ${bad === 1 ? 'it' : 'them'} first.`;
  if (warn) return `Everything essential is on. ${plural(warn, 'thing')} could be stronger.`;
  return 'Every protection is on.';
}
