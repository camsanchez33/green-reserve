import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveAdminSession, requireOwner, ownerGateError } from '@/lib/admin-session';
import { auditLabel } from '@/lib/admin-audit';
import { auditBound, auditPageIds, auditQuery } from '@/lib/admin-audit-search';
import { isRemovedAdmin } from '@/lib/admin-removed';

// BRAIN-1a (Cam 2026-10-22): the owner reads every admin action — filter by
// person, action or course; newest first, 50 a page. Owner only: it names
// golfers, money and who on the team did what.
// AUDIT-SEARCH (Cam approved 2026-11-18): q searches every entry across all dates (action, person, course, reason,
// changed fields; lib/admin-audit-search), and from/until narrow it to a date range (a YYYY-MM-DD day, Eastern, or a
// full timestamp; until includes its whole day).
const PAGE = 50;

export async function GET(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Your session ended — sign in again.' }, { status: 401 });
  if (!requireOwner(session)) return NextResponse.json({ error: ownerGateError(session) }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const adminId = sp.get('admin') || undefined;
  const action = sp.get('action') || undefined;
  const courseId = sp.get('course') || undefined;
  const before = sp.get('before');
  const beforeAt = before && !Number.isNaN(Date.parse(before)) ? new Date(before) : undefined;
  const from = auditBound(sp.get('from'), 'from');
  const until = auditBound(sp.get('until'), 'until');
  if (from === 'bad' || until === 'bad') {
    return NextResponse.json({ error: 'Pick the dates again — a date reads like 2026-11-18.' }, { status: 400 });
  }
  const q = auditQuery(sp.get('q'));

  const [ids, admins] = await Promise.all([
    auditPageIds({ q, adminId, action, courseId, from, until, before: beforeAt }, PAGE + 1),
    // #779: someone removed from Team stays in this filter, marked removed, so what they did can still be read.
    // The address is read only to tell that; it never leaves here.
    prisma.adminUser.findMany({ select: { id: true, name: true, role: true, active: true, email: true }, orderBy: { name: 'asc' } }),
  ]);
  const found = ids.length ? await prisma.adminAuditLog.findMany({
    where: { id: { in: ids } },
    include: { admin: { select: { name: true } } },
  }) : [];
  const byId = new Map(found.map(r => [r.id, r]));
  const rows = ids.map(id => byId.get(id)).filter((r): r is NonNullable<typeof r> => !!r);
  const page = rows.slice(0, PAGE);
  const courseIds = [...new Set(page.map(r => r.courseId).filter((x): x is string => !!x))];
  const courses = courseIds.length ? await prisma.course.findMany({ where: { id: { in: courseIds } }, select: { id: true, name: true } }) : [];
  const courseName = new Map(courses.map(c => [c.id, c.name]));

  return NextResponse.json({
    entries: page.map(r => ({
      id: r.id, at: r.createdAt.toISOString(),
      who: r.actorName || r.admin.name, adminId: r.adminId,
      // A golfer view's detail is the golfer's name, already in the label ("Viewed golfer <name>").
      action: r.action, label: auditLabel(r.action, r.detail),
      targetType: r.targetType, targetId: r.targetId,
      courseId: r.courseId, courseName: r.courseId ? courseName.get(r.courseId) ?? null : null,
      reason: r.reason, detail: r.action === 'golfer_view' ? '' : r.detail, before: r.before, after: r.after,
    })),
    next: rows.length > PAGE ? page[page.length - 1].createdAt.toISOString() : null,
    admins: admins.map(({ email, ...a }) => ({ ...a, removed: isRemovedAdmin({ email }) })),
  });
}
