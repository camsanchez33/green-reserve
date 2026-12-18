import { NextRequest, NextResponse, after } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyAdminSetPasswordToken } from '@/lib/admin-session';
import { validatePasswordStrength } from '@/lib/password';
import { sendAdminPasswordChangedNotification } from '@/lib/email';
import bcrypt from 'bcryptjs';
import { passwordChanged } from '@/lib/admin-password';
import { tokenMatches, hashToken } from '@/lib/token-hash';
import { linkRefusalEvent } from '@/lib/security-events';
import { revokeAllOwnerSessions } from '@/lib/owner-session';
import { isRemovedAdmin } from '@/lib/admin-removed';

export async function POST(req: NextRequest) {
  const { token, password } = ((await req.json().catch(() => null)) ?? {}) as { token?: unknown; password?: unknown };
  if (typeof token !== 'string' || typeof password !== 'string' || !token || !password)
    return NextResponse.json({ error: 'token and password required' }, { status: 400 });
  const passwordError = validatePasswordStrength(String(password));
  if (passwordError) return NextResponse.json({ error: passwordError }, { status: 400 });

  const payload = await verifyAdminSetPasswordToken(token);
  if (!payload) {
    await linkRefusalEvent(req, { surface: 'admin', detail: 'set password, bad or expired link' });
    return NextResponse.json({ error: 'Invalid or expired token' }, { status: 400 });
  }

  const admin = await prisma.adminUser.findUnique({ where: { id: payload.adminId } });
  // A genuinely signed link whose account is gone (deleted since it was sent). The link itself
  // carried the email, so recording it reveals nothing the caller did not already send.
  // #779: a removed login (its row is kept for the audit log) answers exactly as one that is gone, never as
  // "deactivated": a link from before the removal says nothing about who was on the team.
  if (!admin || isRemovedAdmin(admin)) {
    await linkRefusalEvent(req, { surface: 'admin', email: payload.email, accountId: payload.adminId, detail: 'set password, account no longer exists' });
    return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  }

  // MP-2b: MP-2 stopped this route setting active:true (so a pre-deactivation
  // token could not reactivate an account) but left it happily writing a
  // password for one — reporting "Your account is ready", then /admin/login
  // saying "Invalid credentials", then forgot-password returning a fake
  // "check your email" because it refuses inactive accounts by design. Three
  // false confirmations and no way out. Say the true thing instead.
  if (!admin.active) {
    await linkRefusalEvent(req, { surface: admin.role === 'owner' ? 'owner' : 'admin', email: admin.email, accountId: admin.id, detail: 'set password, account deactivated' });
    return NextResponse.json({ error: 'This account has been deactivated — contact an owner to have it re-enabled.' }, { status: 403 });
  }

  // Single-use: the hash stored in the DB must match (audit 2026-11-24 M9: hashed, and compared in constant time).
  if (!tokenMatches(token, admin.setPasswordToken)) {
    await linkRefusalEvent(req, { surface: admin.role === 'owner' ? 'owner' : 'admin', email: admin.email, accountId: admin.id, detail: 'set password, link already used or replaced' });
    return NextResponse.json({ error: 'Token already used or invalid' }, { status: 400 });
  }

  const now = new Date();
  if (admin.setPasswordTokenExpiry && admin.setPasswordTokenExpiry < now) {
    await linkRefusalEvent(req, { surface: admin.role === 'owner' ? 'owner' : 'admin', email: admin.email, accountId: admin.id, detail: 'set password, link expired' });
    return NextResponse.json({ error: 'Token expired' }, { status: 400 });
  }

  // If mustChangePassword was already false, this is a forgot-password reset
  // (not first-time account activation) — worth a security notification.
  const isReset = !admin.mustChangePassword;

  const passwordHash = await bcrypt.hash(String(password), 12);
  // M9: conditional on the link still being there, so two submits of one link can't both land.
  const { count } = await prisma.adminUser.updateMany({
    where: { id: admin.id, setPasswordToken: hashToken(token) },
    data: {
      passwordHash,
      passwordChangedAt: now,
      setPasswordToken: null,
      setPasswordTokenExpiry: null,
      mustChangePassword: false,
      // MP-2 fix-now #10: clear the lockout. A locked-out admin who completed
      // forgot-password still got "Too many attempts" with their brand-new
      // password — the reset appeared to work and then didn't.
      failedLoginAttempts: 0,
      lockoutUntil: null,
      // Audit 2026-11-24 M5: every employee cookie from before the new password stops working.
      sessionVersion: { increment: 1 },
      // NOT `active: true` any more. This used to reactivate unconditionally, so
      // a deactivated admin holding a token minted before deactivation could let
      // themselves back in inside its 24h window. forgot-password already
      // refuses inactive accounts (route.ts:20); this closes the other end.
      // First-time activation still works: employees are created active.
    },
  });
  if (count === 0) {
    await linkRefusalEvent(req, { surface: admin.role === 'owner' ? 'owner' : 'admin', email: admin.email, accountId: admin.id, detail: 'set password, link used by another submit at the same moment' });
    return NextResponse.json({ error: 'Token already used or invalid' }, { status: 400 });
  }

  // The owner's sessions live in OwnerSession rows: a new password ends every one of them too.
  if (admin.role === 'owner') await revokeAllOwnerSessions(admin.id);
  // #769: a link from the owner's setup email or Reset password says so in the record; the others read as before.
  const how = payload.kind === 'setup' ? 'set from the setup email'
    : payload.kind === 'owner_reset' ? 'set from the owner’s reset link'
    : isReset ? 'reset with Forgot password' : 'set in place of a temporary password';
  await passwordChanged(req, admin, how);
  // The owner's change is emailed by passwordChanged() (with device and place), so not twice.
  if (isReset && admin.role !== 'owner') {
    after(sendAdminPasswordChangedNotification({ adminName: admin.name, adminEmail: admin.email })
      .catch(err => console.error('Admin password-changed notification failed:', err)));
  }

  // Role is returned so the success screen can send the account to a door it
  // will actually be admitted through — /admin/login rejects owners.
  return NextResponse.json({ success: true, role: admin.role });
}
