import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hashToken } from '@/lib/token-hash';
import { signAdminToken, signAdminSetPasswordToken } from '@/lib/admin-session';
import { rateLimit, clientIp, evidentiaryIp } from '@/lib/rate-limit';
import bcrypt from 'bcryptjs';
import { securityEvent } from '@/lib/security-events';
import { addressBlocked } from '@/lib/security-checker';
import { failUnknownLogin, unknownLoginLockedUntil, claimPasswordAttempt, clearPasswordAttempts, dummyPasswordCheck, lockoutMinutes, LOGIN_MAX_ATTEMPTS } from '@/lib/login-guard';
import { isRemovedAdmin } from '@/lib/admin-removed';

function lockoutResponse(lockoutUntil: Date) {
  const minutes = lockoutMinutes(lockoutUntil);
  return NextResponse.json({ error: `Too many attempts, try again in ${minutes} minute${minutes === 1 ? '' : 's'}` }, { status: 429 });
}

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  // SECURITY-CHECKER: an address the checker blocked gets the same answer as a throttled one (owner can Undo it).
  if (await addressBlocked(evidentiaryIp(req))) {
    await securityEvent(req, { kind: 'rate_limited', surface: 'admin', detail: 'sign-in, address blocked by the security checker' });
    return NextResponse.json({ error: 'Too many attempts from your network, try again in a few minutes.' }, { status: 429 });
  }
  const allowed = await rateLimit(`login:admin:${ip}`, 20, 600);
  if (!allowed) {
    await securityEvent(req, { kind: 'rate_limited', surface: 'admin', detail: 'sign-in' });
    return NextResponse.json({ error: 'Too many attempts from your network, try again in a few minutes.' }, { status: 429 });
  }

  const { email: rawEmail, password } = ((await req.json().catch(() => null)) ?? {}) as { email?: unknown; password?: unknown };
  // Strings only, before any lookup (audit 2026-11-24 M14): see /api/auth/login.
  if (typeof rawEmail !== 'string' || typeof password !== 'string' || !rawEmail || !password)
    return NextResponse.json({ error: 'Missing fields' }, { status: 400 });
  const email = String(rawEmail).trim().toLowerCase();

  const found = await prisma.adminUser.findUnique({ where: { email } });
  // #779: a removed login is no login. Its row (kept for the audit log) holds `<email>#removed:<id>`, which the
  // address they signed in with never matches; typed out in full it is still answered and recorded as unknown.
  const admin = found && !isRemovedAdmin(found) ? found : null;
  // SEC-3 audit: no usable employee account here — none, turned off, never
  // activated, or the owner's (who signs in at /admin/cam only, AW-1) — answers and
  // locks exactly like a real one (lib/login-guard), so nothing here says
  // whether the email exists. The owner's own lockout is never touched from
  // this door, so nobody can lock the owner out of /admin/cam by guessing here.
  if (!admin || !admin.active || !admin.passwordHash || admin.role === 'owner') {
    const detail = !admin ? 'unknown account' : !admin.active ? 'account turned off' : admin.role === 'owner' ? 'owner account at the employee door' : 'account never activated';
    const locked = await unknownLoginLockedUntil('admin', email);
    if (locked) {
      await securityEvent(req, { kind: 'signin_failed', surface: 'admin', email, accountId: admin?.id, detail: `${detail}, while locked out` });
      return lockoutResponse(locked);
    }
    const lock = await failUnknownLogin('admin', email, password);
    await securityEvent(req, { kind: lock ? 'locked_out' : 'signin_failed', surface: 'admin', email, accountId: admin?.id, detail });
    if (lock) return lockoutResponse(lock);
    return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
  }

  if (admin.lockoutUntil && admin.lockoutUntil > new Date()) {
    await securityEvent(req, { kind: 'signin_failed', surface: 'admin', email, accountId: admin.id, detail: 'while locked out' });
    return lockoutResponse(admin.lockoutUntil);
  }

  // Audit 2026-11-24 M3: the try is claimed atomically before the compare (lib/login-guard).
  const claim = await claimPasswordAttempt('admin', admin.id);
  if (!claim.claimed) {
    await dummyPasswordCheck(password);
    await securityEvent(req, { kind: 'signin_failed', surface: 'admin', email, accountId: admin.id, detail: 'while locked out' });
    return lockoutResponse(claim.lockoutUntil);
  }
  const valid = await bcrypt.compare(password, admin.passwordHash);
  // The answer to a wrong password. Also given below when the password stopped being theirs while it was checked.
  const wrongPassword = async () => {
    const lockoutUntil = claim.attempts >= LOGIN_MAX_ATTEMPTS ? claim.lockoutUntil : null;
    await securityEvent(req, { kind: lockoutUntil ? 'locked_out' : 'signin_failed', surface: 'admin', email, accountId: admin.id, detail: 'wrong password' });
    if (lockoutUntil) return lockoutResponse(lockoutUntil);
    return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
  };
  if (!valid) return wrongPassword();

  // Someone who must set their own password gets a set-password link, never a session. #769: the link is stored
  // only while the row is still as it was read (on, not yet set, the same password, the same sessions), and before
  // anything records a sign-in. If the owner reset them or sent a setup email in between (lib/admin-team
  // killPassword), the password just checked is no longer theirs: nothing is written over the owner's link, and
  // the answer is the one a wrong password gets.
  let setPasswordToken: string | null = null;
  if (admin.mustChangePassword) {
    const token = await signAdminSetPasswordToken({ adminId: admin.id, email: admin.email });
    const { count } = await prisma.adminUser.updateMany({
      where: { id: admin.id, active: true, mustChangePassword: true, passwordHash: admin.passwordHash, sessionVersion: admin.sessionVersion },
      data: {
        setPasswordToken: hashToken(token), // M9: only the hash is stored
        setPasswordTokenExpiry: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    if (count === 0) return wrongPassword();
    setPasswordToken = token;
  }

  await clearPasswordAttempts('admin', admin.id);
  await prisma.adminUser.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });
  await securityEvent(req, { kind: 'signin_ok', surface: 'admin', email, accountId: admin.id });

  if (setPasswordToken) return NextResponse.json({ mustChangePassword: true, setPasswordToken });

  const token = await signAdminToken({
    adminId: admin.id,
    email: admin.email,
    name: admin.name,
    role: admin.role,
    sv: admin.sessionVersion,
  });

  const res = NextResponse.json({ success: true, role: admin.role, name: admin.name });
  res.cookies.set('admin_session', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 60 * 60 * 12,
    path: '/',
  });
  return res;
}
