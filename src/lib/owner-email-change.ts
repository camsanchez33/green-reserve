// Cam 2026-12-05 ("need to be able to change this email if needed, if something happens"): admin changes the email a
// course owner (CourseOperator) signs in with, from the onboarding page's Who's setting it up card
// (POST /api/admin/course-setup { action: 'change_owner_email' }; the route holds the gates).
//
// Two cases. Which one is decided inside the change's transaction AFTER row-locking the owner's setup links and then
// their CourseOperator row (the order useSetupLink and reset-password write them in), so nothing that makes the owner
// live can land between the check and the change: useSetupLink and reset-password wait on those row locks and then
// find their link revoked or their token gone; the 2FA sign-in's write is conditional on the code this change
// clears. One that committed first is seen, and the answer is 409 (reload) with nothing changed. The setup-link
// advisory lock (withSetupLinkLock) serialises it with admin's own resend and remind.
//  (a) the owner has no password of their own yet (recipientHasPassword false: never signed in, never used a setup
//      link). Usually a typo during setup. The email changes, every unused setup link to the old address stops
//      working, and admin may then send a setup link to the new one (the route's resend).
//  (b) the owner already signs in. This changes a live login: the route lets only the GreenReserve owner do it, with
//      step-up and a reason. The caller emails both addresses.
// In both: every session ends (sessionVersion bumped; in (a) there should be none, but a password set by a forgot-
// password reset leaves no mark recipientHasPassword reads, so nothing is left to chance), the new email is unconfirmed until they prove it (a setup link, or an emailed sign-in code), any reset
// link or sign-in code already sent to the old address dies, and the linked inquiry's contact email (its own column
// and any contact row) follows when it was the old address, so the one-page brief and this card never disagree.
//
// The address must be free: no other owner, staff login (a removed one is stored as `<email>#removed:<id>`, so it
// doesn't count) or admin may use it, compared without case. Admin-only, so saying so is fine; no public answer
// ever learns anything from this.
import { randomBytes } from 'crypto';
import { Prisma } from '@prisma/client';
import { withSetupLinkLock, recipientHasPassword } from './setup-link';
import { EMAIL_RE } from './outreach';
import { ciEquals } from './like-exact';

/** The one rule for a contact or owner email typed in admin (the brief's contact edit uses the same: lib/outreach
 *  validateContact): trimmed, lower case, and shaped like an email. null = it doesn't look right. */
export function normalizeOwnerEmail(v: unknown): string | null {
  const e = typeof v === 'string' ? v.trim().toLowerCase().slice(0, 200) : '';
  return e && EMAIL_RE.test(e) ? e : null;
}

export const OWNER_EMAIL_WORDS = {
  bad: 'That email doesn’t look right.',
  same: 'That is already the owner’s email.',
  owner: 'That email is already the sign-in for another course owner.',
  staff: 'That email already signs in as staff at a course.',
  admin: 'That email is a GreenReserve admin login.',
  raced: 'The owner just set their password. Reload the page and try again.',
} as const;

export type OwnerEmailChange =
  | { ok: true; live: boolean; oldEmail: string; email: string; revoked: number; inquiryId: string | null }
  | { ok: false; status: number; error: string };

class Refused extends Error { constructor(public status: number, msg: string) { super(msg); } }

/**
 * Change it. `live` is what the route gated on (case b needs the owner role, step-up and a reason): if the owner's
 * state no longer matches it under the lock, nothing changes and the answer says to reload.
 */
export async function changeOwnerEmail(input: { courseId: string; operatorId: string; email: string; live: boolean; actorName: string; now?: Date }): Promise<OwnerEmailChange> {
  const now = input.now ?? new Date();
  const { email } = input;
  try {
    return await withSetupLinkLock(input.courseId, { operatorId: input.operatorId }, async tx => {
      // The same lock create_and_send takes for a new owner email, so the two can't hand one address to two logins.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`setup-create:${email}`}))`;
      // Row locks, links first then the owner (useSetupLink's and reset-password's order; the other way deadlocks), so
      // the live check below reads what every writer that could make them live has committed (see the header).
      await tx.$queryRaw`SELECT 1 FROM "SetupLink" WHERE "operatorId" = ${input.operatorId} ORDER BY "id" FOR UPDATE`;
      await tx.$queryRaw`SELECT 1 FROM "CourseOperator" WHERE "id" = ${input.operatorId} FOR UPDATE`;
      const op = await tx.courseOperator.findUnique({ where: { id: input.operatorId }, select: { email: true } });
      if (!op) throw new Refused(404, 'Not found');
      if (op.email.toLowerCase() === email) throw new Refused(400, OWNER_EMAIL_WORDS.same);
      const live = await recipientHasPassword(input.courseId, { operatorId: input.operatorId }, tx);
      if (live !== input.live) throw new Refused(409, OWNER_EMAIL_WORDS.raced);
      // ciEquals: _ in an address is literal, never a LIKE wildcard (lib/like-exact).
      const ci = ciEquals(email);
      if (await tx.courseOperator.count({ where: { email: ci, id: { not: input.operatorId } } })) throw new Refused(409, OWNER_EMAIL_WORDS.owner);
      if (await tx.courseStaff.count({ where: { email: ci } })) throw new Refused(409, OWNER_EMAIL_WORDS.staff);
      if (await tx.adminUser.count({ where: { email: ci } })) throw new Refused(409, OWNER_EMAIL_WORDS.admin);

      await tx.courseOperator.update({ where: { id: input.operatorId }, data: {
        email, emailVerified: false, verificationToken: randomBytes(32).toString('hex'),
        resetToken: null, resetTokenExpiry: null, twoFactorCode: null, twoFactorCodeExpiry: null, twoFactorAttempts: 0,
        // Every session ends, so a live owner signs in again with the new email.
        sessionVersion: { increment: 1 },
      } });
      const revoked = (await tx.setupLink.updateMany({ where: { operatorId: input.operatorId, usedAt: null, revokedAt: null }, data: { revokedAt: now } })).count;

      // The inquiry the course was made from: its contact email follows when it was the old address.
      const oldEmail = op.email;
      const inq = await tx.courseInquiry.findFirst({ where: { builtCourseId: input.courseId }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, email: true } });
      if (inq) {
        if (inq.email.trim().toLowerCase() === oldEmail.toLowerCase()) await tx.courseInquiry.update({ where: { id: inq.id }, data: { email } });
        await tx.courseContact.updateMany({ where: { inquiryId: inq.id, email: ciEquals(oldEmail) }, data: { email } });
        // The one page's timeline (support and up see it; the words carry no address).
        await tx.inquiryStatusEvent.create({ data: { inquiryId: inq.id, fromStatus: inq.status, toStatus: inq.status, trigger: 'admin',
          actorName: live ? `Owner’s sign-in email changed by ${input.actorName}` : `Owner’s email corrected by ${input.actorName}` } });
      }
      return { ok: true as const, live, oldEmail, email, revoked, inquiryId: inq?.id ?? null };
    });
  } catch (e) {
    if (e instanceof Refused) return { ok: false, status: e.status, error: e.message };
    // The unique index caught an address taken at the same moment.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { ok: false, status: 409, error: OWNER_EMAIL_WORDS.owner };
    throw e;
  }
}

/** The date the change emails name, in words (Eastern, as the rest of admin's emails). */
export function changeDay(d: Date): string {
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });
}
