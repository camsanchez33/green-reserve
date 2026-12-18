// Admin Team (#769, Cam 2026-12-17: "adding a new worker ... they need to be sent a setup email"). The server side
// of adding an admin employee by email, the way the course dashboard's Team does it (lib/team.ts): the owner never
// sees or passes on a password. The account is made with a password nobody knows, and the person gets a setup email
// with a one-use link to /admin/set-password (48 hours); the owner's Reset password is a one-use link too (1 hour).
//
// The link is the existing set-password link (lib/admin-session signAdminSetPasswordToken): signed, and only its
// SHA-256 is stored on the row (AdminUser.setPasswordToken + its expiry). So a newer link replaces an older one,
// using a link clears it, and turning the person off clears it (api/admin/employees PATCH).
//
// The owner can always end a password: Reset password, and every setup email after the first, replace it with
// one nobody knows in the same write that stores the new link (killPassword), so an old temporary password stops
// the moment the owner acts. The hourly caps limit the EMAIL only, never that write.
//
// Called only from /api/admin/employees/** after the route's owner, step-up and reason checks. Every send is
// awaited and recorded: a SecurityEvent ('access_changed') here, an AdminAuditLog row in the route. No schema:
// "when the setup email went" and "was reset, no password set since" are read back from those audit rows
// (setupEmailStates, resetStates).
//
// Remove (#779, Cam 2026-12-17: "need to be able to delete the employees on admin"): removeLogin below. The row
// is kept and its address freed (lib/admin-removed.ts); nothing is deleted.
import { randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import { prisma } from './prisma';
import { hashToken } from './token-hash';
import { signAdminSetPasswordToken, type AdminLinkKind, type AdminSession } from './admin-session';
import { securityEvent } from './security-events';
import { passwordChanged } from './admin-password';
import { rateLimit } from './rate-limit';
import { adminSetupEmailPreview, isPlaceholderEmail, sendAdminResetLinkEmail, sendAdminSetupEmail } from './email';
import { emailSite } from './email-layout';
import { EMAIL_RE } from './golfer-otp';
import { ALL_AREAS, isAdminArea, type AdminArea } from './admin-areas';
import { ADMIN_REMOVED_MARK, isRemovedAdmin, removedAdminEmail } from './admin-removed';
import { ADMIN_TEAM_ROLES, PERSON_EMAIL_MAX, PERSON_NAME_MAX, RESET_LINK_HOURS, RESET_LINK_TTL, SETUP_LINK_HOURS, SETUP_LINK_TTL, type AdminSetupInput } from './admin-team-words';

const HOUR_MS = 3_600_000;
/** Setup emails to one person, and reset links to one person, in an hour. */
export const LINKS_PER_PERSON_PER_HOUR = 5;
/** People one owner can add in an hour (each add is an email to an address the owner typed). */
export const ADDS_PER_OWNER_PER_HOUR = 20;

// 'send:' keys fail CLOSED (lib/rate-limit): if the counter can't be read, no email goes and nobody is added.
/** May one more setup email or reset link go to this person this hour? Counts the ask. Limits the email only. */
export const mayEmail = (kind: 'setup' | 'reset', personId: string) => rateLimit(`send:admin-${kind}:${personId}`, LINKS_PER_PERSON_PER_HOUR, 3600);
/** May this owner add one more person this hour? Counts the ask. */
export const mayAdd = (ownerId: string) => rateLimit(`send:admin-add:${ownerId}`, ADDS_PER_OWNER_PER_HOUR, 3600);

/** The roles Team gives: the three tiles, nothing else. */
const GIVEN_ROLES: readonly string[] = ADMIN_TEAM_ROLES.map(r => r.value);

/** What Add someone and a role change both say to anything that isn't one of the three tiles. */
export const PICK_A_ROLE = 'Pick a role: Manager, Support or Viewer.';

/**
 * Is this one of the three roles Team gives? Add someone and a role change (PATCH) both ask it, so neither can
 * make an owner, and nothing unknown is ever stored as some default role (#779).
 */
export function isGivenRole(r: unknown): r is string {
  return typeof r === 'string' && GIVEN_ROLES.includes(r);
}

/** AW-11: an area list from the request, known areas only, each once, in catalog order. null when not sent. */
export function areasOf(v: unknown): AdminArea[] | null {
  if (!Array.isArray(v)) return null;
  const set = new Set(v.filter(isAdminArea));
  return ALL_AREAS.filter(a => set.has(a));
}

export type NewPerson = { name: string; email: string; role: string; areas: AdminArea[] | null };

/**
 * The Add dialog's fields, checked: a name, a well-formed email (trimmed, lowercased) that has an inbox, one of the
 * three roles (never owner, never a default), and at least one area when a list is sent (no list at all = every
 * area, as before). The same check runs for the preview and for the add.
 */
export function readNewPerson(body: unknown): { ok: true; person: NewPerson } | { ok: false; error: string } {
  const b = (body && typeof body === 'object' && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
  const name = typeof b.name === 'string' ? b.name.replace(/\s+/g, ' ').trim().slice(0, PERSON_NAME_MAX) : '';
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!name || !email) return { ok: false, error: 'Add their name and email.' };
  // #779: `#removed:` is how a removed login's row is marked (lib/admin-removed), so it is never part of a real address.
  if (email.length > PERSON_EMAIL_MAX || !EMAIL_RE.test(email) || email.includes(ADMIN_REMOVED_MARK)) return { ok: false, error: 'That email doesn’t look right.' };
  // An @noemail address has no inbox: the one sender skips it and answers as if it went. Never add a login on one.
  if (isPlaceholderEmail(email)) return { ok: false, error: NO_INBOX };
  if (!isGivenRole(b.role)) return { ok: false, error: PICK_A_ROLE };
  const areas = areasOf(b.areas);
  if (areas && areas.length === 0) return { ok: false, error: 'Tick at least one area they can open.' };
  return { ok: true, person: { name, email, role: b.role, areas } };
}

export const NO_INBOX = 'That address has no inbox, so the setup email can’t reach it. Use an address they read.';

/** What an address that already has an admin login is told. Owner only, so naming the address tells nothing new. */
export const emailTaken = (email: string) => `${email} already has an admin login. Find them on Team, or use another address.`;

/** A password nobody knows: the account can't be signed in to until its owner sets one from an emailed link. */
export async function unusablePasswordHash(): Promise<string> {
  return bcrypt.hash(randomBytes(32).toString('hex'), 12);
}

export type MintedLink = { url: string; tokenHash: string; expiry: Date };

/** A signed set-password link and what the row must hold for it to work. Nothing is stored here. */
export async function mintSetPasswordLink(admin: { id: string; email: string }, kind: AdminLinkKind): Promise<MintedLink> {
  const setup = kind === 'setup';
  const token = await signAdminSetPasswordToken({ adminId: admin.id, email: admin.email, kind }, setup ? SETUP_LINK_TTL : RESET_LINK_TTL);
  return {
    url: `${emailSite()}/admin/set-password?token=${encodeURIComponent(token)}`,
    tokenHash: hashToken(token),
    expiry: new Date(Date.now() + (setup ? SETUP_LINK_HOURS : RESET_LINK_HOURS) * HOUR_MS),
  };
}

type Person = { id: string; email: string; name: string; role: string; areas: readonly string[] | null };
type Account = Pick<Person, 'id' | 'email' | 'name' | 'role'>;

const surfaceOf = (role: string) => (role === 'owner' ? 'owner' as const : 'admin' as const);
const errName = (err: unknown) => (err instanceof Error ? err.name : 'unknown');

/**
 * The owner ends a password. ONE conditional write: the password becomes one nobody knows (with its date), the
 * lockout clears, every open session ends, and the stored link becomes `link` (null = no link is out). Then the
 * change is recorded (passwordChanged). `when` is what the route just read (on or off, set a password or not): if
 * the person changed since, nothing is written and null comes back. Otherwise the date written, which the route
 * puts in its audit row so Team can tell "reset, and no password set since" (resetStates).
 * `also` (#779, Remove only): the same write turns the login off and swaps its address for the removed mark, so
 * there is never a moment when a removed login still holds a password, a link, a session or its address.
 */
export async function killPassword(
  req: Request | null, p: Account, when: { active: boolean; mustChangePassword?: boolean; email?: string; role?: string },
  link: MintedLink | null, how: string, also: { email?: string; active?: false } = {},
): Promise<Date | null> {
  const passwordHash = await unusablePasswordHash();
  const passwordChangedAt = new Date();
  const { count } = await prisma.adminUser.updateMany({
    where: { id: p.id, ...when },
    // MP-2b: the lockout clears with the reset. Audit 2026-11-24 M5: and every session they have open ends now.
    data: { passwordHash, passwordChangedAt, failedLoginAttempts: 0, lockoutUntil: null, sessionVersion: { increment: 1 }, setPasswordToken: link?.tokenHash ?? null, setPasswordTokenExpiry: link?.expiry ?? null, ...also },
  });
  if (count === 0) return null;
  await passwordChanged(req, p, how);
  return passwordChangedAt;
}

/**
 * Remove (#779): the person leaves Team for good and their address is free to be added afresh. ONE write
 * (killPassword): the login is turned off, its address becomes `<email>#removed:<id>`, the password becomes one
 * nobody knows (with its date), any set-password link and the lockout clear, and every open session ends. The row
 * stays, so the audit log and everything that points at the person still shows their name; nothing is deleted or
 * reassigned. It lands only if the row is still as the route read it (same address, so not already removed; same
 * role, so never an owner; still on or off as read): otherwise nothing is written and null comes back. Then the
 * password change and the removal are recorded as security events, under the address they signed in with.
 * The caller (DELETE /api/admin/employees) has already refused the owner role and the owner's own row.
 */
export async function removeLogin(req: Request | null, p: Account & { active: boolean }): Promise<Date | null> {
  if (p.role === 'owner' || isRemovedAdmin(p)) return null;
  const at = await killPassword(req, p, { active: p.active, email: p.email, role: p.role }, null, 'made unusable, login removed by the owner', { email: removedAdminEmail(p.email, p.id), active: false });
  if (!at) return null;
  await securityEvent(req, { kind: 'access_changed', surface: 'admin', email: p.email, accountId: p.id, detail: 'admin login removed by the owner' });
  return at;
}

const setupInput = (session: Pick<AdminSession, 'name'>, p: Omit<Person, 'id'>): AdminSetupInput =>
  ({ personName: p.name, personEmail: p.email, ownerName: session.name || '', role: p.role, areas: p.areas });

/** The Add dialog's last step: the setup email exactly as it will be sent, with a dead link. */
export function setupEmailPreview(session: Pick<AdminSession, 'name'>, p: NewPerson) {
  const e = adminSetupEmailPreview(setupInput(session, p));
  return { to: p.email, toName: p.name, from: e.from, subject: e.subject, html: e.html };
}

export type SetupSend = { mail: 'sent' | 'failed' | 'gone'; passwordAt: Date | null };

/**
 * Send (or send again) the setup email: a new 48-hour link replaces whatever link the row held, then the email
 * goes. Only for someone who is on and hasn't set a password yet ('gone' otherwise: turned off, or they set one a
 * moment ago). `kill` (every send but the one that follows the add, whose password is already one nobody knows):
 * the write that stores the link also ends whatever password they held, so an old temporary password stops
 * working the moment the owner sends this. 'failed' = the link was made but the email did not go (Resend refused
 * it, or the address has no inbox); the caller says so and offers Send again.
 */
export async function sendSetupEmail(req: Request | null, session: Pick<AdminSession, 'name'>, p: Person, opts: { kill: boolean }): Promise<SetupSend> {
  const link = await mintSetPasswordLink(p, 'setup');
  const still = { active: true, mustChangePassword: true };
  let passwordAt: Date | null = null;
  if (opts.kill) {
    passwordAt = await killPassword(req, p, still, link, 'made unusable by the owner (new setup link)');
    if (!passwordAt) return { mail: 'gone', passwordAt: null };
  } else {
    const { count } = await prisma.adminUser.updateMany({ where: { id: p.id, ...still }, data: { setPasswordToken: link.tokenHash, setPasswordTokenExpiry: link.expiry } });
    if (count === 0) return { mail: 'gone', passwordAt: null };
  }
  try {
    // The one sender skips an address with no inbox and answers as if it went: that is not "sent".
    if (isPlaceholderEmail(p.email)) throw Object.assign(new Error('no inbox'), { name: 'NoInbox' });
    await sendAdminSetupEmail({ ...setupInput(session, p), setupLink: link.url });
  } catch (err) {
    // Never the address or the link: the error's name only.
    console.error(JSON.stringify({ ev: 'admin_team.setup_email.fail', adminId: p.id, error: errName(err) }));
    await securityEvent(req, { kind: 'access_changed', surface: surfaceOf(p.role), email: p.email, accountId: p.id, detail: 'admin setup link made by the owner, the email did not send' });
    return { mail: 'failed', passwordAt };
  }
  await securityEvent(req, { kind: 'access_changed', surface: surfaceOf(p.role), email: p.email, accountId: p.id, detail: `admin setup email sent by the owner (${SETUP_LINK_HOURS}-hour link)` });
  return { mail: 'sent', passwordAt };
}

/** Email the owner's reset link (the route has already stored it on the row, with the reset itself). */
export async function sendResetLink(req: Request | null, session: Pick<AdminSession, 'name'>, p: Pick<Person, 'id' | 'email' | 'role'>, link: MintedLink): Promise<'sent' | 'failed'> {
  try {
    if (isPlaceholderEmail(p.email)) throw Object.assign(new Error('no inbox'), { name: 'NoInbox' });
    await sendAdminResetLinkEmail({ adminEmail: p.email, ownerName: session.name || '', resetLink: link.url });
  } catch (err) {
    console.error(JSON.stringify({ ev: 'admin_team.reset_email.fail', adminId: p.id, error: errName(err) }));
    await securityEvent(req, { kind: 'access_changed', surface: surfaceOf(p.role), email: p.email, accountId: p.id, detail: 'admin password reset by the owner, the reset email did not send' });
    return 'failed';
  }
  await securityEvent(req, { kind: 'access_changed', surface: surfaceOf(p.role), email: p.email, accountId: p.id, detail: `admin password reset link sent by the owner (${RESET_LINK_HOURS}-hour link)` });
  return 'sent';
}

/** The audit actions that can carry a setup email's outcome (`after.setupEmail`). */
export const SETUP_EMAIL_ACTIONS = ['employee_create', 'employee_setup_email', 'employee_reset_password'];

export type SetupEmailState = { state: 'sent' | 'failed'; at: Date };

/**
 * For each of these people, how their latest setup email went and when, read from the audit log (kept by the
 * launch wipe; every send above is followed by its audit row). Nobody in the map = no setup email on record:
 * an older account that was given a temporary password.
 */
export async function setupEmailStates(ids: string[]): Promise<Map<string, SetupEmailState>> {
  const out = new Map<string, SetupEmailState>();
  if (!ids.length) return out;
  const rows = await prisma.adminAuditLog.findMany({
    where: { targetType: 'admin', targetId: { in: ids }, action: { in: SETUP_EMAIL_ACTIONS } },
    orderBy: { createdAt: 'desc' },
    select: { targetId: true, createdAt: true, after: true },
    take: 2000,
  });
  for (const r of rows) {
    if (out.has(r.targetId)) continue;
    const state = (r.after as { setupEmail?: unknown } | null)?.setupEmail;
    if (state === 'sent' || state === 'failed') out.set(r.targetId, { state, at: r.createdAt });
  }
  return out;
}

export type ResetEmail = 'sent' | 'failed' | 'off' | 'capped';
export type ResetState = { email: ResetEmail; at: Date };
const RESET_EMAILS: readonly string[] = ['sent', 'failed', 'off', 'capped'];

/**
 * For each of these people: were they reset by the owner with no password set since, and did a link go? Read from
 * the latest reset in the audit log, which carries the password date that reset wrote (`after.changedAt`; the audit
 * log hides any key with "password" in it): while the row still holds that exact date, nobody has set a password
 * since (every password write moves the date).
 * 'off' = reset while turned off (no email goes then); 'capped' = the hourly cap held the email back.
 */
export async function resetStates(people: { id: string; passwordChangedAt: Date | null }[]): Promise<Map<string, ResetState>> {
  const out = new Map<string, ResetState>();
  const dateOf = new Map(people.filter(p => p.passwordChangedAt).map(p => [p.id, p.passwordChangedAt!.toISOString()]));
  if (!dateOf.size) return out;
  const rows = await prisma.adminAuditLog.findMany({
    where: { targetType: 'admin', targetId: { in: [...dateOf.keys()] }, action: 'employee_reset_password' },
    orderBy: { createdAt: 'desc' },
    select: { targetId: true, createdAt: true, after: true },
    take: 2000,
  });
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.targetId)) continue;
    seen.add(r.targetId);
    const after = r.after as { resetEmail?: unknown; changedAt?: unknown } | null;
    if (typeof after?.resetEmail === 'string' && RESET_EMAILS.includes(after.resetEmail) && after.changedAt === dateOf.get(r.targetId)) {
      out.set(r.targetId, { email: after.resetEmail as ResetEmail, at: r.createdAt });
    }
  }
  return out;
}
