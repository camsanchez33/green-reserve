// Settings → Team (Cam approved the mockup 2026-11-16, lanes/admin/team-mockup.html; lanes/admin.md "Approved, to
// build: Settings → Team"). The page's pure helpers, pinned by scripts/admin-team-test.ts.
import { ADMIN_AREAS, ALL_AREAS, type AdminArea } from '@/lib/admin-areas';
import { ADMIN_TEAM_ROLES, adminRoleLabel, PERSON_EMAIL_MAX } from '@/lib/admin-team-words';
import { EMAIL_RE } from '@/lib/golfer-otp';

export interface Admin {
  id: string; email: string; name: string; role: string;
  active: boolean; mustChangePassword: boolean; lastLoginAt: string | null; createdAt: string;
  /** null = never set: every area the role reaches. */
  areas: AdminArea[] | null;
  /** #769: how their latest setup email went and when. null = none on record (an older login given a temporary password). */
  setupEmail: { state: 'sent' | 'failed'; at: string } | null;
  /** #769: until when their setup link works (a time behind now = it expired), only while they haven't set a password.
   *  null = none is out: never sent, or ended by a turn-off or by a reset that sent no email. */
  linkExpiresAt: string | null;
  /**
   * #769, the owner's list only: the owner reset this person and no password has been set since. `email` = what
   * happened to the link ('off' = reset while turned off, so none went; 'capped' = held back by the hourly cap);
   * `linkUntil` = until when the reset's own link works, null when none is out.
   */
  passwordReset?: { email: 'sent' | 'failed' | 'off' | 'capped'; at: string; linkUntil: string | null } | null;
}

/** The three roles the owner gives (the mockup's tiles), what each can do. The owner role is shown, never given here.
 *  One list with the setup email's words (lib/admin-team-words), so the tile and the email say the same. */
export const ROLES = ADMIN_TEAM_ROLES;

export const roleLabel = adminRoleLabel;

export function initials(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('') || '?';
}

export function areasText(a: Pick<Admin, 'role' | 'areas'>): string {
  if (a.role === 'owner') return 'Everything';
  if (a.areas === null) return 'Everything their role reaches';
  if (a.areas.length === 0) return 'Only Home and My profile';
  if (a.areas.length === ALL_AREAS.length) return 'Every area';
  return a.areas.map(k => ADMIN_AREAS.find(x => x.key === k)?.label ?? k).join(', ');
}

/** Ticking or unticking one area keeps the list in catalog order (as before). */
export function toggleArea(list: AdminArea[], key: AdminArea, on: boolean): AdminArea[] {
  return on ? ALL_AREAS.filter(k => k === key || list.includes(k)) : list.filter(k => k !== key);
}

const time = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "today, 8:02 AM" · "yesterday, 4:12 PM" · "Oct 2" · "Dec 31, 2025". */
export function whenSignedIn(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  if (sameDay(d, now)) return `today, ${time(d)}`;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return `yesterday, ${time(d)}`;
  return d.toLocaleDateString('en-US', d.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}

export type Tone = 'ok' | 'warn' | 'bad' | 'none';

type StatusInput = Pick<Admin, 'active' | 'lastLoginAt'> & Partial<Pick<Admin, 'mustChangePassword' | 'setupEmail' | 'linkExpiresAt'>>;

/** Is the password link they were last sent still good? */
export function linkLive(a: Pick<StatusInput, 'linkExpiresAt'>, now: Date = new Date()): boolean {
  return !!a.linkExpiresAt && new Date(a.linkExpiresAt).getTime() > now.getTime();
}

/**
 * The status on a row and on the person: green signed in, amber never signed in, grey turned off. #769: until they
 * set their own password, someone sent a setup email is Invited (amber) with when it went, Invite expired (red) once
 * its link has run out, or told plainly that the email did not send (red). A link that was ENDED (they were turned
 * off, or the owner reset them with no email) never reads "expired": it says no link is out (red).
 */
export function statusOf(a: StatusInput, now: Date = new Date()): { tone: Tone; row: string; detail: string } {
  if (!a.active) return { tone: 'none', row: 'Turned off', detail: 'Turned off' };
  if (a.mustChangePassword && a.setupEmail) {
    const w = whenSignedIn(a.setupEmail.at, now);
    if (a.setupEmail.state === 'failed') return { tone: 'bad', row: 'Setup email did not send', detail: `Setup email did not send · tried ${w}` };
    if (linkLive(a, now)) return { tone: 'warn', row: 'Invited', detail: `Invited · setup email sent ${w}` };
    if (!a.linkExpiresAt) return { tone: 'bad', row: 'No link out', detail: `No setup link is out · last email sent ${w}` };
    return { tone: 'bad', row: 'Invite expired', detail: `Invite expired · setup email sent ${w}` };
  }
  if (!a.lastLoginAt) return { tone: 'warn', row: 'Never signed in', detail: 'Never signed in' };
  const w = whenSignedIn(a.lastLoginAt, now);
  return { tone: 'ok', row: `Signed in ${w}`, detail: `Active · signed in ${w}` };
}

/** "today, 3:02 PM" · "tomorrow, 3:02 PM" · "Dec 19, 3:02 PM": when a link stops working. */
export function whenUntil(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  if (sameDay(d, now)) return `today, ${time(d)}`;
  const t = new Date(now); t.setDate(now.getDate() + 1);
  if (sameDay(d, t)) return `tomorrow, ${time(d)}`;
  return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${time(d)}`;
}

/**
 * The person's Password line, shown while they have no password of their own: where their link stands, and what
 * sends them one. '' = nothing to say (they have a password).
 */
export function passwordLine(a: Pick<Admin, 'setupEmail' | 'linkExpiresAt'> & Partial<Pick<Admin, 'active' | 'mustChangePassword' | 'passwordReset'>>, now: Date = new Date()): string {
  const off = a.active === false;
  if (a.mustChangePassword === false) {
    const r = a.passwordReset;
    if (!r) return '';
    if (off) return 'Reset · no link is out. After you turn them back on, Reset password sends one.';
    if (linkLive({ linkExpiresAt: r.linkUntil }, now)) return `Reset · their link works until ${whenUntil(r.linkUntil!, now)}`;
    if (r.email === 'sent') return 'Reset · their link no longer works. Reset password sends a new one.';
    return 'Reset · no link has reached them. Reset password sends one.';
  }
  if (off) return 'Not set yet · no link is out. After you turn them back on, send the setup email.';
  if (a.setupEmail?.state === 'sent' && linkLive(a, now)) return `Not set yet · their link works until ${whenUntil(a.linkExpiresAt!, now)}`;
  if (a.setupEmail?.state === 'sent') return a.linkExpiresAt ? 'Not set yet · their link has expired' : 'Not set yet · no link is out. Send the setup email again.';
  return 'Hasn’t set their own yet';
}

/** Does this person have no password of their own right now (never set one, or reset with none set since)? */
export function noPassword(a: Pick<Admin, 'mustChangePassword'> & Partial<Pick<Admin, 'passwordReset'>>): boolean {
  return a.mustChangePassword || !!a.passwordReset;
}

/** What the setup action reads: "again" once one is on record. */
export function setupAction(a: Pick<Admin, 'setupEmail'>): string {
  return a.setupEmail ? 'Send setup email again' : 'Send setup email';
}

/** The words Team says after a change that emails someone, and before one. */
export const TEAM_WORDS = {
  setupAsk: (name: string) => ({ title: `Send ${name} the setup email?`, body: 'They get a new link to set their password. It works once, for 48 hours. Any older link or temporary password stops working now.', ok: 'Send email' }),
  setupSent: (email: string) => `Setup email sent to ${email}.`,
  resetAsk: (name: string) => ({ title: `Reset ${name}’s password?`, body: 'Their password stops working now and they’re signed out everywhere. They get an email with a link to set a new one; it works once, for 1 hour.', ok: 'Reset password' }),
  resetSent: (email: string) => `Reset link sent to ${email}. It works for 1 hour.`,
  // Turned off: the reset still ends the password, but no email goes to a login that can't be used.
  resetOffAsk: (name: string) => ({ title: `Reset ${name}’s password?`, body: 'Their password stops working now. No email goes out while they’re turned off: after you turn them back on, send them a link from here.', ok: 'Reset password' }),
  resetOff: (name: string) => `${name}’s password no longer works. No email was sent: they’re turned off.`,
  /** Turning someone back on: say truthfully whether they can sign in, and what sends them a link if not. */
  turnOnAsk: (a: Pick<Admin, 'mustChangePassword'> & Partial<Pick<Admin, 'passwordReset'>>) => (
    a.mustChangePassword ? 'They haven’t set a password of their own yet. Send them the setup email after this so they can.'
      : a.passwordReset ? 'Their password was reset, so they can’t sign in until they get a link. Use Reset password after this to send one.'
        : 'They can sign in again with their own password.'),
  turnedOn: (a: Pick<Admin, 'mustChangePassword'> & Partial<Pick<Admin, 'passwordReset'>>) => (
    a.mustChangePassword ? 'Turned back on. Send them the setup email so they can set a password.'
      : a.passwordReset ? 'Turned back on. Use Reset password to send them a link.'
        : 'Turned back on.'),
  // #779 (Cam 2026-12-17): Remove takes the person off the list for good; the row stays for the audit log.
  removeAsk: (name: string) => ({ title: `Remove ${name}?`, body: 'They can’t sign in and leave the list. What they did stays in the audit log.', ok: 'Remove' }),
  removed: (name: string) => `${name} was removed.`,
  reviewTitle: (name: string) => `The email ${name.split(/\s+/)[0]} will get`,
  reviewNote: 'Their own link goes in when it is sent. Nothing is saved or sent until you press Add and send.',
  added: (name: string) => `${name} was added`,
  addedSent: (email: string) => `Setup email sent to ${email}. They show as Invited until they set their password; the link works for 48 hours.`,
  addedNotSent: (email: string) => `The setup email to ${email} did not send. They’re on the team, but can’t sign in until it reaches them.`,
};

/** What is wrong with the Add dialog's fields, or '' when they can go to the server (which checks the same again). */
export function addProblem(f: { name: string; email: string; areas: readonly string[] }): string {
  const email = f.email.trim();
  if (!f.name.trim() || !email) return 'Add their name and email.';
  if (email.length > PERSON_EMAIL_MAX || !EMAIL_RE.test(email)) return 'That email doesn’t look right.';
  if (f.areas.length === 0) return 'Tick at least one area they can open.';
  return '';
}
