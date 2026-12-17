// Admin Team (#769, Cam 2026-12-17: "adding a new worker ... they need to be sent a setup email"). The server side
// of adding an admin employee by email, the way the course dashboard's Team does it (lib/team.ts): the owner never
// sees or passes on a password. The account is made with a password nobody knows, and the person gets a setup email
// with a one-use link to /admin/set-password (48 hours); the owner's Reset password is a one-use link too (1 hour).
//
// The link is the existing set-password link (lib/admin-session signAdminSetPasswordToken): signed, and only its
// SHA-256 is stored on the row (AdminUser.setPasswordToken + its expiry). So a newer link replaces an older one,
// using a link clears it, and turning the person off clears it (api/admin/employees PATCH).
//
// Called only from /api/admin/employees/** after the route's owner, step-up and reason checks. Every send is
// awaited and recorded: a SecurityEvent ('access_changed') here, an AdminAuditLog row in the route. No schema:
// "when the setup email went" is read back from those audit rows (setupEmailStates).
import { randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import { prisma } from './prisma';
import { hashToken } from './token-hash';
import { signAdminSetPasswordToken, type AdminLinkKind, type AdminSession } from './admin-session';
import { securityEvent } from './security-events';
import { adminSetupEmailPreview, sendAdminResetLinkEmail, sendAdminSetupEmail } from './email';
import { emailSite } from './email-layout';
import { EMAIL_RE } from './golfer-otp';
import { ALL_AREAS, isAdminArea, type AdminArea } from './admin-areas';
import { PERSON_EMAIL_MAX, PERSON_NAME_MAX, RESET_LINK_HOURS, RESET_LINK_TTL, SETUP_LINK_HOURS, SETUP_LINK_TTL, type AdminSetupInput } from './admin-team-words';

const HOUR_MS = 3_600_000;
/** Setup emails to one person, and reset links to one person, in an hour. */
export const LINKS_PER_PERSON_PER_HOUR = 5;

const VALID_ROLES = ['owner', 'manager', 'support', 'viewer'];

/** As before: an unknown role is stored as manager. */
export function safeRole(r: unknown): string {
  return VALID_ROLES.includes(String(r)) ? String(r) : 'manager';
}

/** AW-11: an area list from the request, known areas only, each once, in catalog order. null when not sent. */
export function areasOf(v: unknown): AdminArea[] | null {
  if (!Array.isArray(v)) return null;
  const set = new Set(v.filter(isAdminArea));
  return ALL_AREAS.filter(a => set.has(a));
}

export type NewPerson = { name: string; email: string; role: string; areas: AdminArea[] | null };

/**
 * The Add dialog's fields, checked: a name, a well-formed email (trimmed, lowercased), and at least one area when
 * a list is sent (no list at all = every area, as before). The same check runs for the preview and for the add.
 */
export function readNewPerson(body: unknown): { ok: true; person: NewPerson } | { ok: false; error: string } {
  const b = (body && typeof body === 'object' && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
  const name = typeof b.name === 'string' ? b.name.replace(/\s+/g, ' ').trim().slice(0, PERSON_NAME_MAX) : '';
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!name || !email) return { ok: false, error: 'Add their name and email.' };
  if (email.length > PERSON_EMAIL_MAX || !EMAIL_RE.test(email)) return { ok: false, error: 'That email doesn’t look right.' };
  const areas = areasOf(b.areas);
  if (areas && areas.length === 0) return { ok: false, error: 'Tick at least one area they can open.' };
  return { ok: true, person: { name, email, role: safeRole(b.role), areas } };
}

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

const surfaceOf = (role: string) => (role === 'owner' ? 'owner' as const : 'admin' as const);
const errName = (err: unknown) => (err instanceof Error ? err.name : 'unknown');

const setupInput = (session: Pick<AdminSession, 'name'>, p: Omit<Person, 'id'>): AdminSetupInput =>
  ({ personName: p.name, personEmail: p.email, ownerName: session.name || '', role: p.role, areas: p.areas });

/** The Add dialog's last step: the setup email exactly as it will be sent, with a dead link. */
export function setupEmailPreview(session: Pick<AdminSession, 'name'>, p: NewPerson) {
  const e = adminSetupEmailPreview(setupInput(session, p));
  return { to: p.email, toName: p.name, from: e.from, subject: e.subject, html: e.html };
}

/**
 * Send (or send again) the setup email: a new 48-hour link replaces whatever link the row held, then the email
 * goes. Only for someone who is on and hasn't set a password yet ('gone' otherwise: turned off, or they set one a
 * moment ago). 'failed' = the link was made but Resend refused the email; the caller says so and offers Send again.
 */
export async function sendSetupEmail(req: Request | null, session: Pick<AdminSession, 'name'>, p: Person): Promise<'sent' | 'failed' | 'gone'> {
  const link = await mintSetPasswordLink(p, 'setup');
  const { count } = await prisma.adminUser.updateMany({
    where: { id: p.id, active: true, mustChangePassword: true },
    data: { setPasswordToken: link.tokenHash, setPasswordTokenExpiry: link.expiry },
  });
  if (count === 0) return 'gone';
  try {
    await sendAdminSetupEmail({ ...setupInput(session, p), setupLink: link.url });
  } catch (err) {
    // Never the address or the link: the error's name only.
    console.error(JSON.stringify({ ev: 'admin_team.setup_email.fail', adminId: p.id, error: errName(err) }));
    await securityEvent(req, { kind: 'access_changed', surface: surfaceOf(p.role), email: p.email, accountId: p.id, detail: 'admin setup link made by the owner, the email did not send' });
    return 'failed';
  }
  await securityEvent(req, { kind: 'access_changed', surface: surfaceOf(p.role), email: p.email, accountId: p.id, detail: `admin setup email sent by the owner (${SETUP_LINK_HOURS}-hour link)` });
  return 'sent';
}

/** Email the owner's reset link (the route has already stored it on the row, with the reset itself). */
export async function sendResetLink(req: Request | null, session: Pick<AdminSession, 'name'>, p: Pick<Person, 'id' | 'email' | 'role'>, link: MintedLink): Promise<'sent' | 'failed'> {
  try {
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
