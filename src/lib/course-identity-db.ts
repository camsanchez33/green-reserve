// COURSE-IDENTITY, server side: the slug a rename saves (lib/course-identity slugForRename, against the database).
import { randomBytes } from 'crypto';
import type { Prisma } from '@prisma/client';
import { slugForRename, slugFromName } from './course-identity';

/** In a write transaction: the slug to save with a rename (slugForRename against the database), or null. */
export async function renamedSlug(tx: Prisma.TransactionClient, courseId: string, newName: string): Promise<string | null> {
  const cur = await tx.course.findUnique({ where: { id: courseId }, select: { slug: true, firstWentLiveAt: true, active: true } });
  if (!cur) return null;
  const base = slugFromName(newName);
  const taken = base ? !!(await tx.course.findFirst({ where: { slug: base, NOT: { id: courseId } }, select: { id: true } })) : false;
  return slugForRename(cur, newName, taken, randomBytes(3).toString('hex'));
}
