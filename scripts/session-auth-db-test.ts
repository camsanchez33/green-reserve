// Perf (server requests): resolveDashboardSession reads the login in ONE query (staffAuthRow / operatorAuthRow,
// raw SQL joins) instead of Prisma's findUnique + relation reads, and skips the "staff seen" write when the row
// it read says the course was seen inside 15 minutes. Auth must not change at all, so this pins both readers to
// the exact Prisma reads they replaced, field for field, over every case resolveDashboardSession decides on:
// no role, own keys, a role (with grants and revokes), a role from ANOTHER course (resolves to the floor),
// removed, disabled, a bumped session version, an operator with no / one / several courses (oldest first),
// unknown ids. And it pins the seen-write rule: fresh → no write, stale or never → written, as before.
// Needs a database. Run: DATABASE_URL=postgresql://… npx tsx scripts/session-auth-db-test.ts
import { readFileSync } from 'fs';
import { prisma } from '../src/lib/prisma';
import { staffAuthRow, operatorAuthRow, touchStaffSeen } from '../src/lib/session';
import { resolveMemberPermissions } from '../src/lib/team-access';

const TAG = 'sessauthdbtest';
let failed = 0;
const ok = (label: string, pass: boolean, detail?: unknown) => {
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${pass ? '' : ` — ${JSON.stringify(detail)}`}`);
  if (!pass) failed++;
};
const j = (v: unknown) => JSON.stringify(v, (_k, x) => (x instanceof Date ? `D:${x.toISOString()}` : x));

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseRole.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

/** The read resolveDashboardSession made before (its select, verbatim), plus the course's seen time. */
const prismaStaff = async (id: string) => {
  const row = await prisma.courseStaff.findUnique({
    where: { id },
    select: {
      active: true, removedAt: true, sessionVersion: true, courseId: true, name: true, permissions: true, permissionsSetAt: true, lastActiveAt: true,
      roleId: true, grantKeys: true, revokeKeys: true, courseRole: { select: { courseId: true, permissions: true } },
      course: { select: { staffLastSeenAt: true } },
    },
  });
  if (!row) return null;
  const { course, ...rest } = row;
  return { ...rest, staffLastSeenAt: course.staffLastSeenAt };
};
const prismaOperator = async (id: string) => prisma.courseOperator.findUnique({
  where: { id },
  select: { sessionVersion: true, name: true, course: { select: { id: true, staffLastSeenAt: true }, orderBy: { createdAt: 'asc' } } },
});
const sortKeys = (o: Record<string, unknown> | null) => (o ? Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b))) : o);

async function main() {
  await cleanup();
  const op = await prisma.courseOperator.create({ data: { name: 'x', email: `${TAG}-op@test.local`, password: 'x', sessionVersion: 4 } });
  const mk = (n: number, createdAt: string, extra: Record<string, unknown> = {}) => prisma.course.create({ data: { name: `S ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '1', city: 'T', state: 'CA', zipCode: '9', holes: 18, createdAt: new Date(createdAt), ...extra } });
  // Created out of order, so "oldest first" is tested, not insertion order.
  const c2 = await mk(2, '2026-03-01T00:00:00Z', { staffLastSeenAt: new Date('2031-01-01T10:00:00.123Z') });
  const c1 = await mk(1, '2026-01-01T00:00:00Z');
  const c3 = await mk(3, '2026-05-01T00:00:00Z');
  const lonely = await prisma.courseOperator.create({ data: { name: 'x', email: `${TAG}-none@test.local`, password: 'x' } });

  const role = await prisma.courseRole.create({ data: { courseId: c1.id, name: 'Desk', permissions: ['sheet.view', 'sheet.book', 'money.payments'] } });
  const foreignRole = await prisma.courseRole.create({ data: { courseId: c2.id, name: 'Other', permissions: ['sheet.view', 'analytics.view'] } });
  const staff = (k: string, extra: Record<string, unknown> = {}) => prisma.courseStaff.create({ data: { email: `${TAG}-${k}@test.local`, password: 'x', name: k, courseId: c1.id, ...extra } });
  const rows = [
    await staff('legacy'),
    await staff('own', { permissions: ['sheet.view', 'money.payments'], permissionsSetAt: new Date('2031-02-02T02:02:02.002Z') }),
    await staff('role', { roleId: role.id, grantKeys: ['analytics.view'], revokeKeys: ['sheet.book'], lastActiveAt: new Date('2031-03-03T03:03:03.003Z') }),
    await staff('foreign', { roleId: foreignRole.id }),
    await staff('removed', { removedAt: new Date('2031-04-04T00:00:00Z') }),
    await staff('disabled', { active: false }),
    await staff('bumped', { sessionVersion: 7 }),
    await prisma.courseStaff.create({ data: { email: `${TAG}-c2@test.local`, password: 'x', name: 'c2', courseId: c2.id } }),
  ];

  for (const r of rows) {
    const [a, b] = await Promise.all([staffAuthRow(r.id), prismaStaff(r.id)]);
    ok(`staff ${r.name}: the one-query row equals Prisma's read, field for field (types too)`, j(sortKeys(a)) === j(sortKeys(b)), { raw: a, prisma: b });
    ok(`staff ${r.name}: …so the permissions resolve the same`, !!a && !!b && j(resolveMemberPermissions(a)) === j(resolveMemberPermissions(b)));
    ok(`staff ${r.name}: dates are Dates, arrays are arrays`, !!a && (a.removedAt === null || a.removedAt instanceof Date) && (a.lastActiveAt === null || a.lastActiveAt instanceof Date) && Array.isArray(a.permissions) && Array.isArray(a.grantKeys) && typeof a.sessionVersion === 'number' && typeof a.active === 'boolean');
  }
  const foreign = await staffAuthRow(rows[3].id);
  ok('a role from another course is carried as that course\'s (so it resolves to the floor)', foreign?.courseRole?.courseId === c2.id && j(resolveMemberPermissions(foreign!)) === j(resolveMemberPermissions({ ...foreign!, courseRole: null })));
  ok('no role → courseRole null', (await staffAuthRow(rows[0].id))?.courseRole === null);
  ok('an unknown staff id → null', (await staffAuthRow('nope')) === null);

  for (const id of [op.id, lonely.id]) {
    const [a, b] = await Promise.all([operatorAuthRow(id), prismaOperator(id)]);
    ok(`operator ${id === op.id ? 'with three courses' : 'with none'}: equals Prisma's read (oldest course first)`, j(a) === j(b), { raw: a, prisma: b });
  }
  const three = await operatorAuthRow(op.id);
  ok('…the order is by createdAt, not insertion', j(three?.course.map(c => c.id)) === j([c1.id, c2.id, c3.id]) && three?.sessionVersion === 4);
  ok('…an operator with no course has an empty list (resolveDashboardSession then refuses)', j(await operatorAuthRow(lonely.id)) === j({ sessionVersion: 0, name: lonely.name, course: [] }));
  ok('an unknown operator id → null', (await operatorAuthRow('nope')) === null);

  // The seen write: fresh → nothing; stale or never → written; an un-read time (undefined) writes as before.
  const seen = async (id: string) => (await prisma.course.findUnique({ where: { id }, select: { staffLastSeenAt: true, updatedAt: true } }))!;
  const t0 = new Date('2031-06-01T12:00:00.000Z');
  const u0 = (await seen(c3.id)).updatedAt;
  await touchStaffSeen(c3.id, t0, null);
  ok('never seen → written, and Course.updatedAt untouched', (await seen(c3.id)).staffLastSeenAt?.getTime() === t0.getTime() && (await seen(c3.id)).updatedAt.getTime() === u0.getTime());
  const t1 = new Date(t0.getTime() + 10 * 60_000);
  await prisma.course.update({ where: { id: c3.id }, data: { staffLastSeenAt: new Date(t0.getTime() - 60 * 60_000) } });
  await touchStaffSeen(c3.id, t1, new Date(t1.getTime() - 5 * 60_000)); // the read said fresh (5 minutes ago): no write
  ok('read as fresh → no write at all', (await seen(c3.id)).staffLastSeenAt?.getTime() === t0.getTime() - 60 * 60_000);
  await touchStaffSeen(c3.id, t1, new Date(t1.getTime() - 16 * 60_000));
  ok('read as stale → written', (await seen(c3.id)).staffLastSeenAt?.getTime() === t1.getTime());
  const t2 = new Date(t1.getTime() + 60_000);
  await touchStaffSeen(c3.id, t2);
  ok('no time passed in → the conditional write decides, as before (inside 15 minutes: unchanged)', (await seen(c3.id)).staffLastSeenAt?.getTime() === t1.getTime());

  // The decisions themselves are unchanged in resolveDashboardSession (team-db-test pins the same lines).
  const src = readFileSync('src/lib/session.ts', 'utf8');
  const body = src.slice(src.indexOf('export async function resolveDashboardSession'));
  ok('staff: the row is read every request, and removed / disabled / a bumped version are refused', body.includes('const row = await staffAuthRow(session.staffId);') && body.includes('if (!row || !row.active || row.removedAt) return null;') && body.includes('if ((session.sv ?? 0) !== row.sessionVersion) return null;') && body.includes('permissions: resolveMemberPermissions(row)'));
  ok('operator: version checked, no course refused, the active-course cookie only picks one of their own', body.includes('if ((session.sv ?? 0) !== operator.sessionVersion) return null;') && body.includes('if (courses.length === 0) return null;') && body.includes('if (active && courses.some(c => c.id === active)) courseId = active;'));
  ok('both readers take the id from the signed token only', body.includes('staffAuthRow(session.staffId)') && body.includes('operatorAuthRow(session.operatorId)'));
}

main().then(async () => { await cleanup(); await prisma.$disconnect(); if (failed) { console.error(`${failed} failed`); process.exit(1); } console.log('session-auth: all passed'); })
  .catch(async e => { console.error(e); await cleanup().catch(() => {}); await prisma.$disconnect(); process.exit(1); });
