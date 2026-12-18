import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { resolveAdminSession, requireRole, OWNER_ONLY, MANAGER_PLUS, ownerGateError, stepUpRequired, areaGate } from '@/lib/admin-session';
import { needReason, reasonOf, auditAdmin, changedFields } from '@/lib/admin-audit';
import { passwordChanged } from '@/lib/admin-password';
import { securityEvent } from '@/lib/security-events';
import {
  ADDS_PER_OWNER_PER_HOUR, areasOf, emailTaken, killPassword, mayAdd, mayEmail, mintSetPasswordLink, readNewPerson, resetStates, safeRole,
  sendResetLink, sendSetupEmail, setupEmailStates, unusablePasswordHash, type ResetState,
} from '@/lib/admin-team';
import { RESET_LINK_HOURS } from '@/lib/admin-team-words';

// Admin Team (#769, Cam 2026-12-17): adding someone sends them a setup email with a one-use link to set their own
// password (lib/admin-team.ts). No password is ever made up here to be shown, returned or passed on by hand.
// The owner can always end a password: Reset password and Send setup email again replace it with one nobody knows
// in the same write that stores the new link. The hourly caps hold back the email only, never that. Turning someone
// off ends their sessions for good (sessionVersion), so a cookie from before never works again once they are back on.

export async function GET() {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // MP-2: the employee roster is org structure — who exists, their roles, who
  // is deactivated. Manager-plus, not any session.
  if (!requireRole(session, MANAGER_PLUS)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const noArea = areaGate(session, 'company');
  if (noArea) return noArea;

  const admins = await prisma.adminUser.findMany({
    orderBy: { createdAt: 'asc' },
    select: {
      id: true, email: true, name: true, role: true,
      active: true, mustChangePassword: true, lastLoginAt: true, createdAt: true,
      areas: true, areasSetAt: true,
      // Only to say whether a password link is still out and until when, and whether a reset still stands.
      // Neither the hash nor the date itself ever leaves here.
      setPasswordToken: true, setPasswordTokenExpiry: true, passwordChangedAt: true,
    },
  });
  // Invited (#769): how the latest setup email went, for everyone who hasn't set a password yet.
  const setup = await setupEmailStates(admins.filter(a => a.mustChangePassword).map(a => a.id));
  // For the owner only (who alone can act on it): who was reset and has set no password since.
  const reset = session.role === 'owner' ? await resetStates(admins.filter(a => !a.mustChangePassword && a.role !== 'owner')) : new Map<string, ResetState>();

  // AW-11: areas null = never set (every area the role reaches).
  return NextResponse.json(admins.map(({ areasSetAt, areas, setPasswordToken, setPasswordTokenExpiry, passwordChangedAt, ...a }) => {
    const sent = setup.get(a.id);
    const rs = reset.get(a.id);
    const linkUntil = setPasswordToken && setPasswordTokenExpiry ? setPasswordTokenExpiry : null;
    return {
      ...a,
      areas: areasSetAt ? areas : null,
      setupEmail: sent ? { state: sent.state, at: sent.at.toISOString() } : null,
      // Only while they haven't set a password. For anyone else a link out would say they asked Forgot password.
      linkExpiresAt: a.mustChangePassword && linkUntil ? linkUntil.toISOString() : null,
      // linkUntil: the reset's own link only (a Forgot password link runs 24 hours and is never shown).
      passwordReset: rs ? {
        email: rs.email, at: rs.at.toISOString(),
        linkUntil: rs.email === 'sent' && linkUntil && linkUntil.getTime() <= rs.at.getTime() + RESET_LINK_HOURS * 3_600_000 + 60_000 ? linkUntil.toISOString() : null,
      } : null,
    };
  }));
}

export async function POST(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // MP-2 fix-now #8 — see broadcasts: raw role check skipped the mfa assertion.
  if (!requireRole(session, OWNER_ONLY)) return NextResponse.json({ error: ownerGateError(session) }, { status: 403 });
  const su = stepUpRequired(session); if (su) return su;

  const body = await req.json().catch(() => null);
  // Checked before the reason box opens: a name, a well-formed email with an inbox (trimmed, lowercased), one of the
  // three roles (never owner, nothing defaults), at least one area.
  const read = readNewPerson(body);
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: 400 });
  const { name, email, role, areas } = read.person;

  const existing = await prisma.adminUser.findUnique({ where: { email }, select: { id: true } });
  if (existing) return NextResponse.json({ error: emailTaken(email) }, { status: 409 });
  const nr = needReason('employee_create', body); if (nr) return nr;
  // Each add emails an address the owner typed: capped per owner per hour, counted only once the add is good to go.
  if (!(await mayAdd(session.adminId))) {
    await securityEvent(req, { kind: 'rate_limited', surface: 'owner', email: session.email, accountId: session.adminId, detail: 'adding admin employees, too many this hour' });
    return NextResponse.json({ error: `You’ve added ${ADDS_PER_OWNER_PER_HOUR} people this hour. Try again later.` }, { status: 429 });
  }

  // A password nobody knows. They set their own from the setup email; until then nobody can sign in as them.
  const passwordHash = await unusablePasswordHash();
  let created;
  try {
    created = await prisma.adminUser.create({
      data: {
        email,
        name,
        passwordHash,
        passwordChangedAt: new Date(),
        role,
        active: true,
        mustChangePassword: true,
        // AW-11: a new employee gets exactly the areas the owner ticked (none sent = every area).
        ...(areas ? { areas, areasSetAt: new Date() } : {}),
      },
    });
  } catch (e) {
    // Two adds of one address at the same moment: the second is told the same as any other duplicate.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return NextResponse.json({ error: emailTaken(email) }, { status: 409 });
    throw e;
  }

  await passwordChanged(req, created, 'new account with no usable password yet (setup email)');
  // Awaited, never fire-and-forget. A failed email does not undo the add: the answer says so, and Team offers Send again.
  // (No kill here: the password just written is already one nobody knows.)
  const { mail } = await sendSetupEmail(req, session, { id: created.id, email: created.email, name: created.name, role: created.role, areas }, { kill: false });
  await auditAdmin(session, { action: 'employee_create', targetType: 'admin', targetId: created.id, after: { email: created.email, name: created.name, role: created.role, areas: areas ?? 'all', setupEmail: mail === 'sent' ? 'sent' : 'failed' }, reason: reasonOf(body) });
  return NextResponse.json({ success: true, id: created.id, name: created.name, email: created.email, emailSent: mail === 'sent' });
}

export async function PATCH(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // MP-2 fix-now #8 — see broadcasts: raw role check skipped the mfa assertion.
  if (!requireRole(session, OWNER_ONLY)) return NextResponse.json({ error: ownerGateError(session) }, { status: 403 });
  const su = stepUpRequired(session); if (su) return su;

  const body = await req.json();
  const { id, action, role, active } = body;
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  if (id === session.adminId) return NextResponse.json({ error: 'Cannot modify your own account here' }, { status: 400 });
  // BRAIN-1a: every change to someone's access is said with a reason.
  const auditAction = action === 'reset_password' ? 'employee_reset_password'
    : action === 'setup_email' ? 'employee_setup_email'
    : action === 'areas' ? 'employee_areas'
    : role !== undefined ? 'employee_role'
    : active === false ? 'employee_deactivate' : 'employee_reactivate';
  const nr = needReason(auditAction, body); if (nr) return nr;

  // Send the setup email again (#769): for someone who hasn't set a password yet. A new 48-hour link replaces the
  // old one, and whatever password they held (an old temporary one) stops working in the same write. Recorded
  // with the owner's reason when one is sent, else a fixed one.
  if (action === 'setup_email') {
    const target = await prisma.adminUser.findUnique({ where: { id }, select: PERSON });
    if (!target) return NextResponse.json({ error: 'That employee no longer exists — refresh the page.' }, { status: 404 });
    if (target.role === 'owner') return NextResponse.json({ error: 'The owner signs in at their own door and is not set up from here.' }, { status: 403 });
    return setupEmailAgain(req, session, target, auditAction, reasonOf(body) || 'Sent the setup email again', false);
  }

  // Owner resets someone else's password — cannot reset another owner's password
  if (action === 'reset_password') {
    const target = await prisma.adminUser.findUnique({ where: { id }, select: PERSON });
    if (!target) return NextResponse.json({ error: 'That employee no longer exists — refresh the page.' }, { status: 404 });
    if (target.role === 'owner') {
      return NextResponse.json({ error: 'Owner passwords cannot be reset by other owners. The owner must change their own password via the Change password form or use Forgot password.' }, { status: 403 });
    }
    const reason = reasonOf(body);
    // #769: a reset ALWAYS ends the password, the sessions and the lockout, as it did before (killPassword: one
    // conditional write, then the password_changed record). What differs by person is only the email.
    // Each audit row carries the date that write put on the row, as `changedAt` (the audit log hides any key with
    // "password" in it), so Team can tell a reset with no password set since (lib/admin-team resetStates).

    // Turned off: no email goes to a login that can't be used. The password and any stored link end now; the owner
    // sends a link (Reset password, or the setup email) after turning them back on.
    if (!target.active) {
      const passwordAt = await killPassword(req, target, { active: false }, null, 'made unusable, reset by the owner while turned off (no email)');
      if (!passwordAt) return justChanged(target.name);
      await auditAdmin(session, { action: auditAction, targetType: 'admin', targetId: id, after: { resetEmail: 'off', changedAt: passwordAt.toISOString() }, reason });
      return NextResponse.json({ success: true, id, sent: 'off' });
    }
    // Never set a password: what they get is the setup email again (48 hours), with the same kill.
    if (target.mustChangePassword) return setupEmailAgain(req, session, target, auditAction, reason, true);

    // A one-use link (1 hour) instead of a temporary password. Over the hourly cap the reset still happens; only
    // the email is held back, and the answer says so.
    const allowed = await mayEmail('reset', target.id);
    const link = allowed ? await mintSetPasswordLink(target, 'owner_reset') : null;
    const passwordAt = await killPassword(req, target, { active: true, mustChangePassword: false }, link, link ? 'made unusable, reset by the owner' : 'made unusable, reset by the owner (no email: hourly cap)');
    if (!passwordAt) return justChanged(target.name);
    if (!link) {
      await securityEvent(req, { kind: 'rate_limited', surface: 'admin', email: target.email, accountId: target.id, detail: 'owner reset link, too many for this person this hour' });
      await auditAdmin(session, { action: auditAction, targetType: 'admin', targetId: id, after: { resetEmail: 'capped', changedAt: passwordAt.toISOString() }, reason });
      return NextResponse.json({ error: `${target.name}’s password was reset and they’re signed out, but no email was sent: several reset links went to them this hour. Send one later with Reset password.`, reset: true }, { status: 429 });
    }
    const mail = await sendResetLink(req, session, target, link);
    await auditAdmin(session, { action: auditAction, targetType: 'admin', targetId: id, after: { resetEmail: mail, changedAt: passwordAt.toISOString() }, reason });
    if (mail === 'failed') {
      return NextResponse.json({ error: `${target.name}’s password was reset and they’re signed out, but the email to ${target.email} did not send. Reset it again to send a new link.`, reset: true }, { status: 502 });
    }
    return NextResponse.json({ success: true, id, sent: 'reset', email: target.email });
  }

  // AW-11: what this employee can open. Stored as a list even with every box
  // ticked, so an area added later reaches them only when the owner ticks it.
  if (action === 'areas') {
    const areas = areasOf(body.areas);
    if (!areas) return NextResponse.json({ error: 'Send the areas as a list.' }, { status: 400 });
    const target = await prisma.adminUser.findUnique({ where: { id }, select: { role: true, areas: true, areasSetAt: true } });
    if (!target) return NextResponse.json({ error: 'That employee no longer exists — refresh the page.' }, { status: 404 });
    if (target.role === 'owner') return NextResponse.json({ error: 'The owner always has everything.' }, { status: 400 });
    await prisma.adminUser.update({ where: { id }, data: { areas, areasSetAt: new Date() } });
    await auditAdmin(session, { action: auditAction, targetType: 'admin', targetId: id, before: { areas: target.areasSetAt ? target.areas : 'all' }, after: { areas }, reason: reasonOf(body) });
    return NextResponse.json({ success: true, id, areas });
  }

  const data: Record<string, unknown> = {};
  if (role !== undefined) data.role = safeRole(role);
  if (active !== undefined) data.active = Boolean(active);
  // #769: turning someone off ends any setup or reset link they were sent, for good (turned back on, they need a new
  // one), and every session they have: the confirm says "signed out everywhere", so a cookie from before must not
  // work again after Turn back on.
  if (active !== undefined && !Boolean(active)) { data.setPasswordToken = null; data.setPasswordTokenExpiry = null; data.sessionVersion = { increment: 1 }; }

  const prior = await prisma.adminUser.findUnique({ where: { id }, select: { role: true, active: true } });
  if (!prior) return NextResponse.json({ error: 'That employee no longer exists — refresh the page.' }, { status: 404 });
  const updated = await prisma.adminUser.update({ where: { id }, data });
  const diff = changedFields(prior, { role: updated.role, active: updated.active });
  await auditAdmin(session, { action: auditAction, targetType: 'admin', targetId: id, ...diff, reason: reasonOf(body) });
  return NextResponse.json({ success: true, id: updated.id, role: updated.role, active: updated.active });
}

const PERSON = { id: true, email: true, name: true, role: true, active: true, mustChangePassword: true, areas: true, areasSetAt: true } as const;
type SetupTarget = { id: string; email: string; name: string; role: string; active: boolean; mustChangePassword: boolean; areas: string[]; areasSetAt: Date | null };

/** The person was turned off, turned on or set a password between the read and the write: nothing was changed. */
const justChanged = (name: string) => NextResponse.json({ error: `${name} was just changed by someone else. Refresh the page.` }, { status: 409 });

/**
 * Send the setup email again and answer for it: a new link, and the password they held ends with it. Capped per
 * person per hour; every outcome is recorded. The cap (or a counter that can't be read, which fails closed) holds
 * back the EMAIL only: the password, the sessions and any link still end, and the answer says no email was sent.
 * `asReset` = the owner pressed Reset password on someone who never set one (it only changes the words).
 */
async function setupEmailAgain(req: NextRequest, session: { adminId: string; name: string }, target: SetupTarget, auditAction: string, reason: string, asReset: boolean): Promise<NextResponse> {
  if (!target.active) return NextResponse.json({ error: `${target.name} is turned off. Turn them back on first.` }, { status: 409 });
  if (!target.mustChangePassword) return NextResponse.json({ error: `${target.name} has already set a password. Use Reset password instead.` }, { status: 409 });
  if (!(await mayEmail('setup', target.id))) {
    const passwordAt = await killPassword(req, target, { active: true, mustChangePassword: true }, null, asReset ? 'made unusable, reset by the owner (no email: hourly cap)' : 'made unusable by the owner (setup email held back: hourly cap)');
    if (!passwordAt) return justChanged(target.name);
    await securityEvent(req, { kind: 'rate_limited', surface: 'admin', email: target.email, accountId: target.id, detail: 'setup email, too many for this person this hour' });
    await auditAdmin(session, { action: auditAction, targetType: 'admin', targetId: target.id, after: { [asReset ? 'resetEmail' : 'setupEmail']: 'capped', changedAt: passwordAt.toISOString() }, reason });
    return NextResponse.json({ error: `The setup email was not sent: it went to ${target.name} several times this hour. Their password and any link they held no longer work. Send it again later.`, reset: true }, { status: 429 });
  }
  const { mail, passwordAt } = await sendSetupEmail(req, session, { id: target.id, email: target.email, name: target.name, role: target.role, areas: target.areasSetAt ? target.areas : null }, { kill: true });
  if (mail === 'gone') return justChanged(target.name);
  await auditAdmin(session, { action: auditAction, targetType: 'admin', targetId: target.id, after: { setupEmail: mail, changedAt: passwordAt?.toISOString() ?? null }, reason });
  if (mail === 'failed') {
    return NextResponse.json({ error: `The setup email to ${target.email} did not send, and any older link or temporary password of theirs no longer works. Check the address and send it again.` }, { status: 502 });
  }
  return NextResponse.json({ success: true, id: target.id, sent: 'setup', email: target.email });
}
