// The pieces every "make a course and its owner login" path shares: Admin → Create course
// (api/admin/create-course), the inquiry build (api/admin/inquiries build_course / create_draft_course) and
// onboarding v2's "Create course and send setup link" (api/admin/course-setup). Extracted with no behaviour
// change to the first two (Build 2026-12-03, onboarding v2 PR 2).
import { randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import { prisma } from './prisma';

/** A course name as a URL slug: lower case, runs of anything else become one hyphen, none at either end. One rule,
 *  in lib/course-identity (client-safe), so a rename before go-live (COURSE-IDENTITY) slugs the same way. */
export { slugFromName } from './course-identity';

/** `base` when no course has it, else `base-<6 hex>`. */
export async function uniqueCourseSlug(base: string): Promise<string> {
  const taken = await prisma.course.findUnique({ where: { slug: base }, select: { id: true } });
  return taken ? `${base}-${randomBytes(3).toString('hex')}` : base;
}

/** A new owner's password: random, hashed like every real one, and told to nobody. The owner chooses their own
 *  from the setup link (lib/operator-setup, lib/setup-link). */
export async function unusablePasswordHash(): Promise<string> {
  return bcrypt.hash(randomBytes(24).toString('hex'), 12);
}
