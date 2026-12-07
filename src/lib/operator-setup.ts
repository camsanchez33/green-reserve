// Cam 2026-10-27 (onboarding walk): "change the whole email structure and make it
// just the set your password, and then in there they can be prompted to approve
// their golfer-facing page along with other things."
//
// A course owner is never emailed a password. Every "here's your dashboard" email
// (build, resend welcome, dashboard access, preview) carries ONE single-use link
// that opens /dashboard/reset-password in setup mode. Setting the password there
// confirms the email (the link proves the inbox) and signs them in when their
// sign-in codes go to that same inbox. The Getting Started list takes it from there.
//
// The link reuses the reset-password columns (resetToken / resetTokenExpiry):
// 32 random bytes, single use (cleared on use), expiring after SETUP_LINK_DAYS.
// A later setup or forgot-password email replaces it, so only the newest works.
// Audit 2026-11-24 M9: the column holds a SHA-256 of the token, never the token (lib/token-hash).
import { randomBytes } from 'crypto';
import { prisma } from './prisma';
import { hashToken } from './token-hash';
import { setupV2Switch } from './onboarding-switch';

export const SETUP_LINK_DAYS = 7;

// SETUP-LINK-CODE (Cam 2026-12-07, final review): a course of the new setup (it has a CourseSetup row) is set up
// through its setup link (lib/setup-link), which asks for an emailed code before a password can be chosen. This
// older link has no such step, so it is neither minted nor honoured for an owner of such a course. Courses of the
// old era (no CourseSetup) are untouched.
/** Said to admin when a route would have sent the older link. */
export const OLD_LINK_ADMIN_MESSAGE = 'This course is on the new setup. Send its setup link from the course’s page instead; the older set-your-password email is not used for it.';
/** Said to someone who follows an older link already in their inbox. */
export const OLD_LINK_OWNER_MESSAGE = 'This link is from the older setup and no longer works. Use the setup link in your latest GreenReserve email, or ask GreenReserve to send you a new one.';

export class NewSetupCourseError extends Error {
  constructor() { super(OLD_LINK_ADMIN_MESSAGE); this.name = 'NewSetupCourseError'; }
}

/** Does this owner have a course of the new setup (a CourseSetup row)? Always no while the new setup is switched
 *  off (lib/onboarding-switch): /setup is not found then, so the older link is the only way in. */
export async function ownsNewSetupCourse(operatorId: string): Promise<boolean> {
  if (!setupV2Switch.isOn()) return false;
  return (await prisma.course.count({ where: { operatorId, setup: { isNot: null } } })) > 0;
}

/** Mint a fresh setup link for this owner. The current password is left alone. Throws NewSetupCourseError for an
 *  owner of a new-setup course (their sign-in is untouched). */
export async function issueSetupLink(operatorId: string): Promise<string> {
  // Refused here, so no caller can mint one for a new-setup course whatever its own checks.
  if (await ownsNewSetupCourse(operatorId)) throw new NewSetupCourseError();
  const token = randomBytes(32).toString('hex');
  await prisma.courseOperator.update({
    where: { id: operatorId },
    data: { resetToken: hashToken(token), resetTokenExpiry: new Date(Date.now() + SETUP_LINK_DAYS * 86_400_000) },
  });
  return `${process.env.NEXT_PUBLIC_URL || ''}/dashboard/reset-password?token=${token}&setup=1`;
}

/**
 * Has this owner already got into their dashboard? Then a preview or access email
 * must not touch their sign-in — it says "it's in your dashboard" instead of
 * sending a setup link. (The old preview email reset the password every time,
 * locking out an owner who had chosen their own.)
 * Signed in at least once: lastLoginAt is stamped on every completed sign-in, the
 * setup link's included. NOT emailVerified — the admin "create course" route sets
 * that at creation, before the owner has a password.
 */
export function hasSetUp(op: { lastLoginAt: Date | null }): boolean {
  return !!op.lastLoginAt;
}
