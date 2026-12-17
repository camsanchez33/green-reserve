import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { resolveAdminSession, requireRole, OWNER_ONLY, MANAGER_PLUS, ownerGateError, stepUpRequired, areaGate } from '@/lib/admin-session';
import { needReason, reasonOf, auditAdmin, changedFields } from '@/lib/admin-audit';
import { passwordChanged } from '@/lib/admin-password';
import { rateLimit } from '@/lib/rate-limit';
import { securityEvent } from '@/lib/security-events';
import {
  areasOf, emailTaken, LINKS_PER_PERSON_PER_HOUR, mintSetPasswordLink, readNewPerson, safeRole, sendResetLink, sendSetupEmail,
  setupEmailStates, unusablePasswordHash,
} from '@/lib/admin-team';

// Admin Team (#769, Cam 2026-12-17): adding someone sends them a setup email with a one-use link to set their own
// password (lib/admin-team.ts). No password is ever made up here to be shown, returned or passed on by hand.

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
      // Only to say whether a password link is still out and until when. The hash itself never leaves here.
      setPasswordToken: true, setPasswordTokenExpiry: true,
    },
  });
  // Invited (#769): how the latest setup email went, for everyone who hasn't set a password yet.
  const setup = await setupEmailStates(admins.filter(a => a.mustChangePassword).map(a => a.id));

  // AW-11: areas null = never set (every area the role reaches).
  return NextResponse.json(admins.map(({ areasSetAt, areas, setPasswordToken, setPasswordTokenExpiry, ...a }) => {
    const sent = setup.get(a.id);
    return {
      ...a,
      areas: areasSetAt ? areas : null,
      setupEmail: sent ? { state: sent.state, at: sent.at.toISOString() } : null,
      linkExpiresAt: setPasswordToken && setPasswordTokenExpiry ? setPasswordTokenExpiry.toISOString() : null,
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
  // Checked before the reason box opens: a name, a well-formed email (trimmed, lowercased), at least one area.
  const read = readNewPerson(body);
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: 400 });
  const { name, email, role, areas } = read.person;

  const existing = await prisma.adminUser.findUnique({ where: { email }, select: { id: true } });
  if (existing) return NextResponse.json({ error: emailTaken(email) }, { status: 409 });
  const nr = needReason('employee_create', body); if (nr) return nr;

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
  const mail = await sendSetupEmail(req, session, { id: created.id, email: created.email, name: created.name, role: created.role, areas });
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
  // old one, which stops working. Recorded with the owner's reason when one is sent, else a fixed one.
  if (action === 'setup_email') {
    const target = await prisma.adminUser.findUnique({ where: { id }, select: { id: true, email: true, name: true, role: true, active: true, mustChangePassword: true, areas: true, areasSetAt: true } });
    if (!target) return NextResponse.json({ error: 'That employee no longer exists — refresh the page.' }, { status: 404 });
    if (target.role === 'owner') return NextResponse.json({ error: 'The owner signs in at their own door and is not set up from here.' }, { status: 403 });
    return setupEmailAgain(req, session, target, auditAction, reasonOf(body) || 'Sent the setup email again');
  }

  // Owner resets someone else's password — cannot reset another owner's password
  if (action === 'reset_password') {
    const target = await prisma.adminUser.findUnique({ where: { id }, select: { id: true, email: true, name: true, role: true, active: true, mustChangePassword: true, areas: true, areasSetAt: true } });
    if (!target) return NextResponse.json({ error: 'That employee no longer exists — refresh the page.' }, { status: 404 });
    if (target.role === 'owner') {
      return NextResponse.json({ error: 'Owner passwords cannot be reset by other owners. The owner must change their own password via the Change password form or use Forgot password.' }, { status: 403 });
    }
    if (!target.active) return NextResponse.json({ error: `${target.name} is turned off. Turn them back on first.` }, { status: 409 });
    // Someone who never set a password has nothing to reset: they get their setup email again instead
    // (as the course Team does). An old temporary password, if they still hold one, works until they set their own.
    if (target.mustChangePassword) return setupEmailAgain(req, session, target, auditAction, reasonOf(body));

    if (!(await rateLimit(`admin-team:reset:${target.id}`, LINKS_PER_PERSON_PER_HOUR, 3600))) {
      await securityEvent(req, { kind: 'rate_limited', surface: 'admin', email: target.email, accountId: target.id, detail: 'owner reset link, too many for this person this hour' });
      return NextResponse.json({ error: `Several reset links were sent to ${target.name} this hour. Try again later.` }, { status: 429 });
    }
    // #769: a one-use link (1 hour) instead of a temporary password. As before, the old password stops working at
    // once: it is replaced by one nobody knows, in the same write that stores the link.
    const passwordHash = await unusablePasswordHash();
    const link = await mintSetPasswordLink(target, 'owner_reset');
    // Conditional on what was just read: turned off (or changed) a moment ago, and no link is stored for them.
    const { count } = await prisma.adminUser.updateMany({
      where: { id, active: true, mustChangePassword: false },
      // MP-2b: MP-2 cleared the lockout on the forgot-password path and left
      // this one — an owner resetting a locked-out employee still handed them a
      // password that answered "Too many attempts". Same bug, other door.
      // Audit 2026-11-24 M5: and every session they have open ends now.
      data: { passwordHash, passwordChangedAt: new Date(), failedLoginAttempts: 0, lockoutUntil: null, sessionVersion: { increment: 1 }, setPasswordToken: link.tokenHash, setPasswordTokenExpiry: link.expiry },
    });
    if (count === 0) return NextResponse.json({ error: `${target.name} was just changed by someone else. Refresh the page.` }, { status: 409 });
    await passwordChanged(req, target, 'made unusable, reset by the owner (reset link emailed)');
    const mail = await sendResetLink(req, session, target, link);
    await auditAdmin(session, { action: auditAction, targetType: 'admin', targetId: id, after: { resetEmail: mail }, reason: reasonOf(body) });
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
  // #769: turning someone off ends any setup or reset link they were sent, for good. Turned back on, they need a new one.
  if (active !== undefined && !Boolean(active)) { data.setPasswordToken = null; data.setPasswordTokenExpiry = null; }

  const prior = await prisma.adminUser.findUnique({ where: { id }, select: { role: true, active: true } });
  if (!prior) return NextResponse.json({ error: 'That employee no longer exists — refresh the page.' }, { status: 404 });
  const updated = await prisma.adminUser.update({ where: { id }, data });
  const diff = changedFields(prior, { role: updated.role, active: updated.active });
  await auditAdmin(session, { action: auditAction, targetType: 'admin', targetId: id, ...diff, reason: reasonOf(body) });
  return NextResponse.json({ success: true, id: updated.id, role: updated.role, active: updated.active });
}

type SetupTarget = { id: string; email: string; name: string; role: string; active: boolean; mustChangePassword: boolean; areas: string[]; areasSetAt: Date | null };

/** Send the setup email again and answer for it. Capped per person per hour; every outcome is recorded. */
async function setupEmailAgain(req: NextRequest, session: { adminId: string; name: string }, target: SetupTarget, auditAction: string, reason: string): Promise<NextResponse> {
  if (!target.active) return NextResponse.json({ error: `${target.name} is turned off. Turn them back on first.` }, { status: 409 });
  if (!target.mustChangePassword) return NextResponse.json({ error: `${target.name} has already set a password. Use Reset password instead.` }, { status: 409 });
  if (!(await rateLimit(`admin-team:setup:${target.id}`, LINKS_PER_PERSON_PER_HOUR, 3600))) {
    await securityEvent(req, { kind: 'rate_limited', surface: 'admin', email: target.email, accountId: target.id, detail: 'setup email, too many for this person this hour' });
    return NextResponse.json({ error: `The setup email was sent to ${target.name} several times this hour. Try again later.` }, { status: 429 });
  }
  const mail = await sendSetupEmail(req, session, { id: target.id, email: target.email, name: target.name, role: target.role, areas: target.areasSetAt ? target.areas : null });
  if (mail === 'gone') return NextResponse.json({ error: `${target.name} was just changed by someone else. Refresh the page.` }, { status: 409 });
  await auditAdmin(session, { action: auditAction, targetType: 'admin', targetId: target.id, after: { setupEmail: mail }, reason });
  if (mail === 'failed') {
    return NextResponse.json({ error: `The setup email to ${target.email} did not send. Check the address and send it again.` }, { status: 502 });
  }
  return NextResponse.json({ success: true, id: target.id, sent: 'setup', email: target.email });
}
