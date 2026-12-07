// GreenReserve's fees, ONE definition (Cam 2026-11-30, cross-surface consistency): the ledger's (LEDGER-1)
// GreenReserve part — Σ MoneyMove.platformFeeCents, money in less money given back, placed by when it moved.
// It is what the admin Revenue page has shown since the ledger moved there (Nov 17): round fees, booking fees
// charged on their own, dues 1%, member statement fees, shop service fees, event fees, all less refunds.
// NOT a card reader sold to a course (READER-1, MoneyMove.what 'hardware'): that is a sale of hardware at its
// price, not a fee, so every reader here leaves it out (the raw queries in api/admin/finance and business too).
// Admin Home, Today, Goals, Golf Courses, the course page's Money tab and Revenue read it from here, so the same
// window is the same number everywhere.
//
// TEST-2: platform-wide (no course given) a test course is left out. Given a course, it counts like any course
// (its own admin page). A month before the ledger (Oct 30 2026) has no rows, so it reads $0 there — the ledger
// is the record from then on.
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { PLATFORM_TZ } from './admin-day';
import { HARDWARE } from './money-ledger';

/** A ledger row that carries a GreenReserve part, real courses only — Revenue's own filter. */
export const OURS = { platformFeeCents: { gt: 0 }, what: { not: HARDWARE }, course: { isTest: false } } as const;

/** The rows to read: one course's (any course, test included), or every real course's. */
export function oursWhere(courseIds?: string | string[]): Prisma.MoneyMoveWhereInput {
  if (courseIds === undefined) return OURS;
  return { platformFeeCents: { gt: 0 }, what: { not: HARDWARE }, courseId: typeof courseIds === 'string' ? courseIds : { in: courseIds } };
}

type DirSum = { direction: string; _sum: { platformFeeCents: number | null } };
/** In less out. */
export const signedFee = (rows: DirSum[]) => rows.reduce((t, r) => t + (r.direction === 'out' ? -1 : 1) * (r._sum.platformFeeCents ?? 0), 0);

/** GreenReserve's fees between two instants (from inclusive, to exclusive), in cents. */
export async function platformFeesCents(from: Date, to: Date, courseId?: string): Promise<number> {
  const rows = await prisma.moneyMove.groupBy({ by: ['direction'], where: { ...oursWhere(courseId), at: { gte: from, lt: to } }, _sum: { platformFeeCents: true } });
  return signedFee(rows);
}

/** The same, per course, for the courses given (each counted like any course — the list's own rule decides who is listed). */
export async function platformFeesByCourse(courseIds: string[], from: Date, to: Date): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!courseIds.length) return out;
  const rows = await prisma.moneyMove.groupBy({ by: ['courseId', 'direction'], where: { ...oursWhere(courseIds), at: { gte: from, lt: to } }, _sum: { platformFeeCents: true } });
  for (const r of rows) out.set(r.courseId, (out.get(r.courseId) ?? 0) + (r.direction === 'out' ? -1 : 1) * (r._sum.platformFeeCents ?? 0));
  return out;
}

/** GreenReserve's fees per platform (Eastern) day, real courses only — Revenue's chart. Summed in the database. */
export async function platformFeesPerDay(from: Date, to: Date): Promise<{ day: string; cents: number }[]> {
  // m."at" is zone-less UTC, so the bounds are cast to UTC, not left to the session's TimeZone.
  const rows = await prisma.$queryRaw<{ day: string; cents: bigint }[]>`
    SELECT to_char((m."at" AT TIME ZONE 'UTC') AT TIME ZONE ${PLATFORM_TZ}, 'YYYY-MM-DD') AS day,
           SUM(CASE WHEN m."direction" = 'out' THEN -m."platformFeeCents" ELSE m."platformFeeCents" END)::bigint AS cents
    FROM "MoneyMove" m JOIN "Course" c ON c."id" = m."courseId"
    WHERE c."isTest" = false AND m."platformFeeCents" > 0 AND m."what" <> ${HARDWARE} AND m."at" >= (${from}::timestamptz AT TIME ZONE 'UTC') AND m."at" < (${to}::timestamptz AT TIME ZONE 'UTC')
    GROUP BY 1`;
  return rows.map(r => ({ day: r.day, cents: Number(r.cents) }));
}
