// AUDIT-SEARCH (Cam approved 2026-11-18, lanes/build.md "Audit data"): the owner's Audit page searches every entry,
// across all dates, by what was done (the action and the words the page shows for it), who did it, the course, the
// reason and the changed fields (before and after), and narrows by a From/Until date range. Server-only.
//
// One SQL query picks the page's ids: the search runs over the whole table, never over a page already loaded. Every
// typed value is a bound parameter, and the search text goes through likeExact so % and _ are taken literally.
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { likeExact } from '@/lib/like-exact';
import { ACTION_LABELS } from '@/lib/admin-audit';
import { startOfDayKey } from '@/lib/admin-day';

/** Longest search text read; anything past it is ignored. */
export const AUDIT_Q_MAX = 200;

export type AuditFilters = {
  q?: string;
  adminId?: string;
  action?: string;
  courseId?: string;
  /** Entries at or after this instant. */
  from?: Date;
  /** Entries strictly before this instant. */
  until?: Date;
  /** Paging cursor: entries strictly before this instant. */
  before?: Date;
};

/** The search text as read: trimmed and capped; empty means no search. */
export function auditQuery(raw: string | null | undefined): string {
  return (raw ?? '').trim().slice(0, AUDIT_Q_MAX);
}

/** The day after a YYYY-MM-DD key, as a key. */
function nextDayKey(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + 1));
  return t.toISOString().slice(0, 10);
}

/**
 * From/Until as typed on the page: a calendar day (YYYY-MM-DD, Eastern, the platform day) or a full timestamp.
 * A From day starts at that day's midnight; an Until day includes the whole day (up to the next midnight).
 * Anything that is not a real day or timestamp is `undefined` (ignored), and the route says so.
 */
export function auditBound(raw: string | null | undefined, side: 'from' | 'until'): Date | undefined | 'bad' {
  const v = (raw ?? '').trim();
  if (!v) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const start = startOfDayKey(v);
    if (!start) return 'bad';
    return side === 'from' ? start : startOfDayKey(nextDayKey(v)) ?? 'bad';
  }
  // A full timestamp must carry a time and a zone, so it can't be read two ways.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(v)) return 'bad';
  // The calendar part must be a real day: Date.parse rolls Feb 30 over to Mar 2.
  const [y, m, d] = v.slice(0, 10).split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  if (day.getUTCFullYear() !== y || day.getUTCMonth() !== m - 1 || day.getUTCDate() !== d) return 'bad';
  const t = Date.parse(v);
  return Number.isNaN(t) ? 'bad' : new Date(t);
}

/** Actions whose on-page words contain the search ("viewed golfer" finds golfer_view). */
export function actionsLabelled(q: string): string[] {
  const needle = q.toLowerCase();
  return Object.entries(ACTION_LABELS).filter(([, label]) => label.toLowerCase().includes(needle)).map(([action]) => action);
}

/** The WHERE clause for the filters, over "AdminAuditLog" a, "AdminUser" u and "Course" c. */
export function auditWhere(f: AuditFilters): Prisma.Sql {
  const parts: Prisma.Sql[] = [];
  if (f.adminId) parts.push(Prisma.sql`a."adminId" = ${f.adminId}`);
  if (f.action) parts.push(Prisma.sql`a."action" = ${f.action}`);
  if (f.courseId) parts.push(Prisma.sql`a."courseId" = ${f.courseId}`);
  // createdAt is a timestamp without time zone holding UTC; a bound Date arrives as timestamptz, which Postgres would
  // read in the session's time zone. Turned back to UTC wall time first, so the comparison never depends on it.
  const utc = (d: Date) => Prisma.sql`(${d}::timestamptz AT TIME ZONE 'UTC')`;
  if (f.from) parts.push(Prisma.sql`a."createdAt" >= ${utc(f.from)}`);
  if (f.until) parts.push(Prisma.sql`a."createdAt" < ${utc(f.until)}`);
  if (f.before) parts.push(Prisma.sql`a."createdAt" < ${utc(f.before)}`);
  const q = auditQuery(f.q);
  if (q) {
    // Backslash is Postgres's default LIKE escape; it is named anyway so the rule is visible where the pattern is built.
    const pat = `%${likeExact(q)}%`;
    const like = (col: Prisma.Sql) => Prisma.sql`${col} ILIKE ${pat} ESCAPE '\\'`;
    const ors: Prisma.Sql[] = [
      like(Prisma.sql`a."action"`),
      like(Prisma.sql`a."actorName"`),
      like(Prisma.sql`u."name"`),
      like(Prisma.sql`c."name"`),
      like(Prisma.sql`a."reason"`),
      like(Prisma.sql`a."detail"`),
      like(Prisma.sql`a."before"::text`),
      like(Prisma.sql`a."after"::text`),
    ];
    const labelled = actionsLabelled(q);
    if (labelled.length) ors.push(Prisma.sql`a."action" IN (${Prisma.join(labelled)})`);
    parts.push(Prisma.sql`(${Prisma.join(ors, ' OR ')})`);
  }
  return parts.length ? Prisma.sql`WHERE ${Prisma.join(parts, ' AND ')}` : Prisma.empty;
}

/** Ids of the newest `take` entries matching the filters, newest first. */
export async function auditPageIds(f: AuditFilters, take: number): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT a."id" FROM "AdminAuditLog" a
    LEFT JOIN "AdminUser" u ON u."id" = a."adminId"
    LEFT JOIN "Course" c ON c."id" = a."courseId"
    ${auditWhere(f)}
    ORDER BY a."createdAt" DESC, a."id" DESC
    LIMIT ${take}`;
  return rows.map(r => r.id);
}
