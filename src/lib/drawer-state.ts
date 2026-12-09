// COUNTER-MODE part 4b final review (Build 2026-12-09): is a drawer still waiting to be closed out? A drawer (lib/
// register-drawer: '' = the course's own register, else a Counter id) needs closing out while its latest opening (or
// reopen) has no close-out after it: open today, or opened on an earlier day and never closed out (registerOpenFor's
// "open" or notClosed). A counter whose drawer needs closing out can't be archived (lib/counter-pin archiveCounter), and
// a course with such a counter drawer never falls back to the course register for an email login (lib/register-drawer).
// No imports beyond Prisma, so any lib can use it.
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';

type Db = Pick<Prisma.TransactionClient, 'registerOpen' | 'registerClose'>;

export async function drawerNeedsCloseOut(courseId: string, drawer: string, db: Db = prisma): Promise<boolean> {
  const lastOpening = await db.registerOpen.findFirst({ where: { courseId, drawer, OR: [{ seq: 0 }, { kind: 'reopen' }] }, orderBy: { createdAt: 'desc' }, select: { day: true, createdAt: true } });
  if (!lastOpening) return false;
  const closed = await db.registerClose.findFirst({ where: { courseId, drawer, day: { gte: lastOpening.day }, createdAt: { gt: lastOpening.createdAt } }, select: { id: true } });
  return !closed;
}

/**
 * Fourth final review (2026-12-09): does a drawer's unclosed session hold anything? Its starting cash, or any cash or
 * sale named to the drawer since that opening. With counter mode off nobody can reach a counter's drawer, so archiving
 * is refused only when it still holds something (an empty one is nothing to strand).
 */
export async function drawerHoldsAnything(courseId: string, drawer: string, db: Pick<Prisma.TransactionClient, 'registerOpen' | 'shopSale' | 'shopSaleRefund' | 'moneyMove'> = prisma): Promise<boolean> {
  const opening = await db.registerOpen.findFirst({ where: { courseId, drawer, OR: [{ seq: 0 }, { kind: 'reopen' }] }, orderBy: { createdAt: 'desc' }, select: { day: true, seq: true, createdAt: true } });
  if (!opening) return false;
  const standing = await db.registerOpen.findFirst({ where: { courseId, drawer, day: opening.day, seq: { gte: opening.seq } }, orderBy: { seq: 'desc' }, select: { startingCashCents: true } });
  if ((standing?.startingCashCents ?? 0) > 0) return true;
  const since = { gte: opening.createdAt };
  const [sale, refund, move] = await Promise.all([
    db.shopSale.findFirst({ where: { courseId, drawer, createdAt: since }, select: { id: true } }),
    db.shopSaleRefund.findFirst({ where: { courseId, drawer, createdAt: since }, select: { id: true } }),
    db.moneyMove.findFirst({ where: { courseId, drawer, at: since }, select: { id: true } }),
  ]);
  return !!(sale || refund || move);
}

/** This course's counter drawers (never the course register) still waiting to be closed out. */
export async function counterDrawersNeedingCloseOut(courseId: string, db: Db = prisma): Promise<string[]> {
  const drawers = await db.registerOpen.findMany({ where: { courseId, drawer: { not: '' } }, distinct: ['drawer'], select: { drawer: true } });
  const out: string[] = [];
  for (const d of drawers) if (await drawerNeedsCloseOut(courseId, d.drawer, db)) out.push(d.drawer);
  return out;
}

/** The advisory lock a counter's drawer opening and that counter's archiving both take, so neither slips past the other. */
export const drawerLockKey = (courseId: string, drawer: string) => `register-drawer:${courseId}:${drawer}`;
