import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { resolveAdminSession, requireRole, OWNER_ONLY, MANAGER_PLUS, ownerGateError, stepUpRequired, areaGate } from '@/lib/admin-session';
import { needReason, reasonOf, auditAdmin, changedFields, bodyWithReason } from '@/lib/admin-audit';
import { passwordChanged } from '@/lib/admin-password';
import { securityEvent } from '@/lib/security-events';
import {
  ADDS_PER_OWNER_PER_HOUR, areasOf, emailTaken, isGivenRole, killPassword, mayAdd, mayEmail, mintSetPasswordLink, PICK_A_ROLE, readNewPerson, removeLogin, resetStates,
  sendResetLink, sendSetupEmail, setupEmailStates, unusablePasswordHash, type ResetState,
} from '@/lib/admin-team';
import { RESET_LINK_HOURS } from '@/lib/admin-team-words';
import { isRemovedAdmin, NOT_REMOVED } from '@/lib/admin-removed';

// Admin Team (#769, Cam 2026-12-17): adding someone sends them a setup email with a one-use link to set their own
// password (lib/admin-team.ts). No password is ever made up here to be shown, returned or passed on by hand.
// The owner can always end a password: Reset password and Send setup email again replace it with one nobody knows
// in the same write that stores the new link. The hourly caps hold back the email only, never that. Turning someone
// off ends their sessions for good (sessionVersion), so a cookie from before never works again once they are back on.
// Remove (#779, Cam 2026-12-17): DELETE below. The person leaves the list and their address is freed; the row is
// kept for the audit log. A removed login is gone for every action here: it is never listed, turned back on, reset
// or sent a link, and the same address added again is a new person.

export async function GET() {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // MP-2: the employee roster is org structure — who exists, their roles, who
  // is deactivated. Manager-plus, not any session.
  if (!requireRole(session, MANAGER_PLUS)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const noArea = areaGate(session, 'company');
  if (noArea) return noArea;

  const admins = await prisma.adminUser.findMany({
    // #779: someone removed is not on Team (their row is kept only for the audit log).
    where: NOT_REMOVED,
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
  // #779: a role change gives one of the three tiles, exactly as Add someone does. Never owner, and nothing unknown
  // is stored as a default (it used to become manager). Refused before the reason box opens.
  if (role !== undefined && !isGivenRole(role)) return NextResponse.json({ error: PICK_A_ROLE }, { status: 400 });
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
    if (!target || isRemovedAdmin(target)) return gone();
    if (target.role === 'owner') return NextResponse.json({ error: 'The owner signs in at their own door and is not set up from here.' }, { status: 403 });
    return setupEmailAgain(req, session, target, auditAction, reasonOf(body) || 'Sent the setup email again', false);
  }

  // Owner resets someone else's password — cannot reset another owner's password
  if (action === 'reset_password') {
    const target = await prisma.adminUser.findUnique({ where: { id }, select: PERSON });
    if (!target || isRemovedAdmin(target)) return gone();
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
    const target = await prisma.adminUser.findUnique({ where: { id }, select: { email: true, role: true, areas: true, areasSetAt: true } });
    if (!target || isRemovedAdmin(target)) return gone();
    if (target.role === 'owner') return NextResponse.json({ error: 'The owner always has everything.' }, { status: 400 });
    // #779: lands only while the row still holds the address just read, so it can never land on a removed row
    // (a Remove that got in between this read and this write).
    const { count } = await prisma.adminUser.updateMany({ where: { id, email: target.email }, data: { areas, areasSetAt: new Date() } });
    if (count === 0) return gone();
    await auditAdmin(session, { action: auditAction, targetType: 'admin', targetId: id, before: { areas: target.areasSetAt ? target.areas : 'all' }, after: { areas }, reason: reasonOf(body) });
    return NextResponse.json({ success: true, id, areas });
  }

  const data: Record<string, unknown> = {};
  if (role !== undefined) data.role = role;
  if (active !== undefined) data.active = Boolean(active);
  // #769: turning someone off ends any setup or reset link they were sent, for good (turned back on, they need a new
  // one), and every session they have: the confirm says "signed out everywhere", so a cookie from before must not
  // work again after Turn back on.
  if (active !== undefined && !Boolean(active)) { data.setPasswordToken = null; data.setPasswordTokenExpiry = null; data.sessionVersion = { increment: 1 }; }

  const prior = await prisma.adminUser.findUnique({ where: { id }, select: { email: true, role: true, active: true } });
  if (!prior || isRemovedAdmin(prior)) return gone();
  // #779: lands only while the row still holds the address just read, so a Remove that got in between this read
  // and this write is never undone by it (a removed login is never turned back on or given a role).
  // (Nothing to write when neither a role nor on/off was sent: answered and recorded as before.)
  if (Object.keys(data).length) {
    const { count } = await prisma.adminUser.updateMany({ where: { id, email: prior.email }, data });
    if (count === 0) return gone();
  }
  const updated = await prisma.adminUser.findUnique({ where: { id }, select: { id: true, role: true, active: true } });
  if (!updated) return gone();
  const diff = changedFields({ role: prior.role, active: prior.active }, { role: updated.role, active: updated.active });
  await auditAdmin(session, { action: auditAction, targetType: 'admin', targetId: id, ...diff, reason: reasonOf(body) });
  return NextResponse.json({ success: true, id: updated.id, role: updated.role, active: updated.active });
}

// DELETE { id, reason } — Remove (#779, Cam 2026-12-17: "need to be able to delete the employees on admin"). Owner
// only, step-up, with a reason. The person leaves Team and can't sign in again; their address is free to be added
// afresh as a new person. Nothing is deleted: the row stays (its address stored as `<email>#removed:<id>`,
// lib/admin-removed), so the audit log and everything that points at them still shows their name, and nothing they
// held is reassigned. Never the owner role, never your own login.
export async function DELETE(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!requireRole(session, OWNER_ONLY)) return NextResponse.json({ error: ownerGateError(session) }, { status: 403 });
  const su = stepUpRequired(session); if (su) return su;

  const body = await bodyWithReason(req);
  const id = typeof body.id === 'string' ? body.id : '';
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  // Refused before the reason box opens: yourself, the owner, and someone already gone.
  if (id === session.adminId) return NextResponse.json({ error: 'You can’t remove your own login.' }, { status: 400 });
  const target = await prisma.adminUser.findUnique({ where: { id }, select: PERSON });
  if (!target || isRemovedAdmin(target)) return gone();
  if (target.role === 'owner') return NextResponse.json({ error: 'The owner can’t be removed.' }, { status: 403 });
  const nr = needReason('employee_remove', body); if (nr) return nr;

  // One write (lib/admin-team removeLogin): off, address freed, password unusable, link and lockout cleared, every
  // session ended; then the security events. Null = the row changed since it was read, and nothing was written.
  const removedAt = await removeLogin(req, target);
  if (!removedAt) return justChanged(target.name);
  // The audit row names them as they were, so the record reads on its own once they are off the list.
  await auditAdmin(session, {
    action: 'employee_remove', targetType: 'admin', targetId: id,
    before: { name: target.name, email: target.email, role: target.role, active: target.active, areas: target.areasSetAt ? target.areas : 'all' },
    after: { removed: true, active: false, changedAt: removedAt.toISOString() },
    detail: `${target.name} (${target.email})`,
    reason: reasonOf(body),
  });
  return NextResponse.json({ success: true, id, removed: true, name: target.name });
}

const PERSON = { id: true, email: true, name: true, role: true, active: true, mustChangePassword: true, areas: true, areasSetAt: true } as const;
type SetupTarget = { id: string; email: string; name: string; role: string; active: boolean; mustChangePassword: boolean; areas: string[]; areasSetAt: Date | null };

/** No such login, or one that was removed (#779): the two answer alike. */
const gone = () => NextResponse.json({ error: 'That employee no longer exists — refresh the page.' }, { status: 404 });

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
