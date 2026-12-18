import { NextRequest, NextResponse, after } from 'next/server';
import { prisma } from '@/lib/prisma';
import bcrypt from 'bcryptjs';
import { validatePasswordStrength } from '@/lib/password';
import { sendPasswordChangedNotification } from '@/lib/email';
import { verifyStaffResetToken, signToken } from '@/lib/auth';
import { noteSignInDevice } from '@/lib/operator-device';
import { securityEvent, linkRefusalEvent } from '@/lib/security-events';
import { hashToken } from '@/lib/token-hash';
import { revokeLinksOnPasswordChange } from '@/lib/setup-link';
import { ownsNewSetupCourse, OLD_LINK_OWNER_MESSAGE } from '@/lib/operator-setup';
import { ACTIVE_COURSE_COOKIE } from '@/lib/session';
import { ownerSetupLanding, landingOrNull, landingPath } from '@/lib/setup-landing';
import { setDashboardLogin } from '@/lib/paired-login';

// Audit 2026-11-24 M9: an owner's reset or setup link is looked up by its SHA-256; the column never holds the token.

// SD-9c: an operator's reset token is 64 hex chars stored in a column; a staff
// member's is a signed JWT (see lib/auth.ts signStaffResetToken).
const isStaffToken = (t: string) => t.split('.').length === 3;

async function staffFromToken(token: string) {
  const staffId = await verifyStaffResetToken(token, async id =>
    prisma.courseStaff.findUnique({ where: { id }, select: { password: true, sessionVersion: true } }));
  if (!staffId) return null;
  const staff = await prisma.courseStaff.findUnique({ where: { id: staffId } });
  return staff?.active && !staff.removedAt ? staff : null;
}

/** SETUP-LINK-CODE: is this an older set-your-password link (7 days; a forgot-password link lasts 1 hour) of an owner
 *  whose course is on the new setup? The one rule GET and POST both refuse by. */
async function olderLinkRefused(operator: { id: string; resetTokenExpiry: Date | null }): Promise<boolean> {
  return !!operator.resetTokenExpiry && operator.resetTokenExpiry.getTime() - Date.now() > 60 * 60 * 1000 && await ownsNewSetupCourse(operator.id);
}

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') || '';
  if (!token) return NextResponse.json({ error: 'Missing token' }, { status: 400 });

  if (isStaffToken(token)) {
    const staff = await staffFromToken(token);
    if (!staff) return NextResponse.json({ error: 'This reset link is invalid or has expired.' }, { status: 400 });
    return NextResponse.json({ valid: true, email: staff.email });
  }

  const operator = await prisma.courseOperator.findUnique({ where: { resetToken: hashToken(token) } });
  if (!operator || !operator.resetTokenExpiry || operator.resetTokenExpiry < new Date()) {
    return NextResponse.json({ error: 'This reset link is invalid or has expired.' }, { status: 400 });
  }
  // SETUP-LINK-CODE: the POST's refusal, here too, so a refused older link never shows the password form.
  if (await olderLinkRefused(operator)) {
    await linkRefusalEvent(req, { surface: 'course', email: operator.email, accountId: operator.id, detail: 'owner set-your-password link refused when opened, the course is on the new setup' });
    return NextResponse.json({ error: OLD_LINK_OWNER_MESSAGE, useSetupLink: true }, { status: 400 });
  }

  return NextResponse.json({ valid: true, email: operator.email });
}

export async function POST(req: NextRequest) {
  const { token, password, setup } = ((await req.json().catch(() => null)) ?? {}) as { token?: unknown; password?: unknown; setup?: unknown };
  if (typeof token !== 'string' || typeof password !== 'string' || !token || !password) return NextResponse.json({ error: 'Missing fields' }, { status: 400 });
  const passwordError = validatePasswordStrength(password);
  if (passwordError) return NextResponse.json({ error: passwordError }, { status: 400 });

  if (isStaffToken(token)) {
    const staff = await staffFromToken(token);
    if (!staff) {
      await linkRefusalEvent(req, { surface: 'course', detail: 'staff reset password, bad or expired link' });
      return NextResponse.json({ error: 'This reset link is invalid or has expired.' }, { status: 400 });
    }
    // The new hash changes the fingerprint, which kills this link. Clearing the
    // lockout lets a staff member who locked themselves out back in at once.
    // Team (Cam 2026-11-17): CourseStaff.sessionVersion now exists, so a reset
    // signs out every other session, like an operator's.
    // RV-2: conditional on the hash the link was issued against, so two
    // simultaneous submits of one link cannot both land — the loser matches
    // zero rows and is told the link is spent.
    // Team (Cam 2026-11-17): the first password set ends "Invited" (passwordSetAt).
    // Onboarding v2: their unused setup links (lib/setup-link) stop working in the same step.
    const newHash = await bcrypt.hash(password, 12);
    const count = await prisma.$transaction(async tx => {
      const r = await tx.courseStaff.updateMany({
        where: { id: staff.id, password: staff.password },
        data: { password: newHash, failedLoginAttempts: 0, lockoutUntil: null, passwordSetAt: new Date(), sessionVersion: { increment: 1 } },
      });
      if (r.count === 1) await revokeLinksOnPasswordChange(tx, { staffId: staff.id });
      return r.count;
    });
    if (count === 0) {
      await linkRefusalEvent(req, { surface: 'course', email: staff.email, accountId: staff.id, detail: 'staff reset password, link used by another submit at the same moment' });
      return NextResponse.json({ error: 'This reset link is invalid or has expired.' }, { status: 400 });
    }
    const firstPassword = !!staff.invitedAt && !staff.passwordSetAt;
    await securityEvent(req, { kind: 'password_changed', surface: 'course', email: staff.email, accountId: staff.id, detail: firstPassword ? 'staff, first password from the invite link' : 'staff, reset link' });
    // Choosing a first password is not a "your password was changed" moment.
    if (!firstPassword) {
      after(sendPasswordChangedNotification({ operatorName: staff.name, operatorEmail: staff.email })
        .catch(err => console.error('Password-changed notification failed:', err)));
    }
    return NextResponse.json({ success: true });
  }

  const operator = await prisma.courseOperator.findUnique({ where: { resetToken: hashToken(token) } });
  // Every refusal is recorded; the reply stays the same either way, so nothing tells the caller which one it was.
  if (!operator) {
    await linkRefusalEvent(req, { surface: 'course', detail: 'owner reset password, bad or already used link' });
    return NextResponse.json({ error: 'This reset link is invalid or has expired.' }, { status: 400 });
  }
  if (!operator.resetTokenExpiry || operator.resetTokenExpiry < new Date()) {
    await linkRefusalEvent(req, { surface: 'course', email: operator.email, accountId: operator.id, detail: 'owner reset password, link expired' });
    return NextResponse.json({ error: 'This reset link is invalid or has expired.' }, { status: 400 });
  }

  // SETUP-LINK-CODE (Cam 2026-12-07, final review): an older set-your-password link (minted for 7 days; a forgot-
  // password link lasts 1 hour) is not honoured for an owner of a new-setup course: that course's setup link asks
  // for an emailed code first, and this one would skip it. Decided by the token's own lifetime, never by the
  // `setup` flag the caller sends. Old-era courses and forgot-password links are untouched.
  if (await olderLinkRefused(operator)) {
    await linkRefusalEvent(req, { surface: 'course', email: operator.email, accountId: operator.id, detail: 'owner set-your-password link refused, the course is on the new setup' });
    return NextResponse.json({ error: OLD_LINK_OWNER_MESSAGE, useSetupLink: true }, { status: 400 });
  }

  // Cam 2026-10-27 — the "set your password" link (lib/operator-setup) lands here
  // with setup: true. Following it proves the inbox, so it also confirms the email.
  // On an owner's FIRST setup it signs them in too, when their sign-in codes go to
  // that same inbox (the link is the same factor as the emailed code); an owner who
  // gets codes by text signs in normally, so the link never skips their phone.
  // Setup mode only on a token minted as a setup link (7 days) — a forgot-password
  // token (1 hour) sent back with setup: true is an ordinary reset.
  const isSetup = setup === true && operator.resetTokenExpiry.getTime() - Date.now() > 60 * 60 * 1000;
  const signIn = isSetup && !operator.lastLoginAt && !(operator.twoFactorMethod === 'sms' && operator.phone);
  const hashed = await bcrypt.hash(password, 12);
  // Conditional on the token still being there, so two submits of one link can't both land.
  // Onboarding v2: their unused setup links (lib/setup-link) stop working in the same step.
  const count = await prisma.$transaction(async tx => {
    // Lock order (lib/owner-email-change): the owner's setup links, then the owner. revokeLinksOnPasswordChange below
    // writes the links after the owner row, which would deadlock against an admin email change taking them first.
    await tx.$queryRaw`SELECT 1 FROM "SetupLink" WHERE "operatorId" = ${operator.id} ORDER BY "id" FOR UPDATE`;
    const r = await tx.courseOperator.updateMany({
      where: { id: operator.id, resetToken: hashToken(token) },
      // SD-5: a reset signs every existing session out.
      data: {
        password: hashed, resetToken: null, resetTokenExpiry: null, sessionVersion: { increment: 1 },
        ...(isSetup ? { emailVerified: true, verificationToken: null, onboardingStep: Math.max(operator.onboardingStep, 1) } : {}),
        ...(signIn ? { lastLoginAt: new Date(), failedLoginAttempts: 0, lockoutUntil: null } : {}),
      },
    });
    if (r.count === 1) await revokeLinksOnPasswordChange(tx, { operatorId: operator.id });
    return r.count;
  });
  if (count === 0) {
    await linkRefusalEvent(req, { surface: 'course', email: operator.email, accountId: operator.id, detail: 'owner reset password, link used by another submit at the same moment' });
    return NextResponse.json({ error: 'This reset link is invalid or has expired.' }, { status: 400 });
  }

  await securityEvent(req, { kind: 'password_changed', surface: 'course', email: operator.email, accountId: operator.id, detail: isSetup ? 'owner, set-your-password link' : 'owner, reset link' });
  // Choosing a first password is not a "your password was changed" moment.
  if (!isSetup) {
    after(sendPasswordChangedNotification({ operatorName: operator.name, operatorEmail: operator.email })
      .catch(err => console.error('Password-changed notification failed:', err)));
  }
  if (!signIn) return NextResponse.json({ success: true, signedIn: false });

  await securityEvent(req, { kind: 'signin_ok', surface: 'course', email: operator.email, accountId: operator.id, detail: 'owner, set-your-password link' });
  const session = await signToken({ operatorId: operator.id, email: operator.email, sv: operator.sessionVersion + 1 });
  // Onboarding v2 (behind SETUP_V2_ON, lib/setup-landing): a v2 course not yet live lands in the setup frame.
  const redirect = landingPath(await landingOrNull(ownerSetupLanding(operator.id, req.cookies.get(ACTIVE_COURSE_COOKIE)?.value)), operator.onboardingStep < 3 ? '/dashboard/onboarding' : '/dashboard');
  const res = NextResponse.json({ success: true, signedIn: true, redirect });
  // #794: on a paired counter tablet this is a counter tablet's login, which ends after 7 idle minutes (lib/paired-login).
  await setDashboardLogin(req, res, session);
  // DEVICE-NAMES: keep or start this browser's device (its name shows in the ribbon). Never throws, never blocks.
  await noteSignInDevice(req, res, { operatorId: operator.id });
  return res;
}
