// AUDIT-SEARCH (Cam approved 2026-11-18): /api/admin/audit gains q — a search over action, person, course, reason
// and changed fields across all dates, LIKE-escaped through lib/like-exact — plus from/until. Owner only.
// Proves: each field is searched; % and _ are literal; the search reaches past the newest page; from/until bound the
// dates (Until includes its whole Eastern day); bad dates are refused; the route stays owner-only.
// Needs a database. Run: npx tsx scripts/admin-audit-search-db-test.ts
import { readFileSync } from 'fs';
import { prisma } from '../src/lib/prisma';
import { Prisma } from '@prisma/client';
import { auditBound, auditPageIds, auditQuery, actionsLabelled, auditWhere, AUDIT_Q_MAX } from '../src/lib/admin-audit-search';

const TAG = 'auditsearchtest';
let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };

async function cleanup() {
  const admins = await prisma.adminUser.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } });
  await prisma.adminAuditLog.deleteMany({ where: { adminId: { in: admins.map(a => a.id) } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

async function main() {
  // ── the route ──
  const route = readFileSync('src/app/api/admin/audit/route.ts', 'utf8');
  const gate = route.indexOf('if (!requireOwner(session))');
  ok('the route is owner only, checked before anything is read', gate > 0 && gate < route.indexOf("sp.get('q')") && gate < route.indexOf('auditPageIds('));
  ok('…and refuses everyone else with 403', /if \(!requireOwner\(session\)\) return NextResponse\.json\(\{ error: ownerGateError\(session\) \}, \{ status: 403 \}\)/.test(route));
  ok('q, from and until reach the query', /auditPageIds\(\{ q, adminId, action, courseId, from, until, before: beforeAt \}/.test(route));
  ok('bad dates answer 400', /from === 'bad' \|\| until === 'bad'[\s\S]{0,200}status: 400/.test(route));
  const lib = readFileSync('src/lib/admin-audit-search.ts', 'utf8');
  ok('the search text goes through likeExact', /`%\$\{likeExact\(q\)\}%`/.test(lib));
  ok('no raw string is spliced into the SQL', !/\$queryRawUnsafe|Prisma\.raw\(/.test(lib));

  // ── the pure parts ──
  ok('q is trimmed and capped', auditQuery('  hi  ') === 'hi' && auditQuery('x'.repeat(500)).length === AUDIT_Q_MAX && auditQuery(null) === '');
  ok('"viewed golfer" names the golfer_view action', actionsLabelled('viewed golfer').includes('golfer_view'));
  const f = auditBound('2026-11-18', 'from'), u = auditBound('2026-11-18', 'until');
  ok('From a day starts at Eastern midnight', f instanceof Date && f.toISOString() === '2026-11-18T05:00:00.000Z', f);
  ok('Until a day runs to the next Eastern midnight', u instanceof Date && u.toISOString() === '2026-11-19T05:00:00.000Z', u);
  ok('Until in summer uses daylight time', (auditBound('2026-07-04', 'until') as Date).toISOString() === '2026-07-05T04:00:00.000Z');
  ok('a full timestamp is read as given', (auditBound('2026-11-18T12:00:00Z', 'from') as Date).toISOString() === '2026-11-18T12:00:00.000Z');
  ok('not-a-day and zone-less times are refused', auditBound('2026-02-30', 'from') === 'bad' && auditBound('yesterday', 'until') === 'bad' && auditBound('2026-11-18T12:00', 'from') === 'bad');
  ok('an impossible day with a time is refused too', auditBound('2026-02-30T12:00:00Z', 'from') === 'bad');
  ok('empty dates are no filter', auditBound('', 'from') === undefined && auditBound(null, 'until') === undefined);

  // ── against the database ──
  const owner = await prisma.adminUser.create({ data: { email: `${TAG}-o@test.local`, name: 'Owner Olive', role: 'owner', passwordHash: 'x' } });
  const sup = await prisma.adminUser.create({ data: { email: `${TAG}-s@test.local`, name: 'Support Quinn', role: 'support', passwordHash: 'x' } });
  const op = await prisma.courseOperator.create({ data: { name: 'Audit Search', email: `${TAG}@test.local`, password: 'x' } });
  const course = await prisma.course.create({ data: {
    name: `${TAG} Pinecrest Links`, slug: `${TAG}-1`, operatorId: op.id, address: '1 Test Dr', city: 'T', state: 'NJ', zipCode: '07000', holes: 18,
    liveStatus: 'live', active: true, timezone: 'America/New_York', cancellationHours: 24,
  } });
  const log = (o: Record<string, unknown>) => prisma.adminAuditLog.create({ data: { adminId: owner.id, actorName: 'Owner Olive', action: 'course_update', ...o } as never });
  const old = new Date('2025-03-01T15:00:00Z');
  const e = {
    reason: await log({ reason: 'zebrafish reason', createdAt: old }),
    actor: await log({ adminId: sup.id, actorName: 'Support Quinn', action: 'note_add', createdAt: new Date('2026-11-18T04:30:00Z') }),   // Nov 17 ET
    course: await log({ courseId: course.id, createdAt: new Date('2026-11-18T05:30:00Z') }),                                             // Nov 18 ET
    field: await log({ before: { greenFeeCents: 5000 }, after: { greenFeeCents: 6100, marker: 'kumquat' }, createdAt: new Date('2026-11-19T04:30:00Z') }), // Nov 18 ET, late
    pct: await log({ reason: 'cut 50% off', createdAt: new Date('2026-11-19T05:30:00Z') }),                                               // Nov 19 ET
    under: await log({ detail: 'a_b', createdAt: new Date('2026-11-20T12:00:00Z') }),
    plain: await log({ detail: 'axb 50 off', createdAt: new Date('2026-11-21T12:00:00Z') }),
    view: await log({ action: 'golfer_view', detail: 'Pat Lee', createdAt: new Date('2026-11-22T12:00:00Z') }),
  };
  const mine = new Set(Object.values(e).map(r => r.id));
  const find = async (f: Parameters<typeof auditPageIds>[0], take = 500) => (await auditPageIds(f, take)).filter(id => mine.has(id));

  ok('search by reason', JSON.stringify(await find({ q: 'ZEBRAFISH' })) === JSON.stringify([e.reason.id]));
  ok('search by person (the name at the time)', (await find({ q: 'quinn' })).includes(e.actor.id));
  ok('search by course name', JSON.stringify(await find({ q: 'pinecrest' })) === JSON.stringify([e.course.id]));
  ok('search by a changed field name', JSON.stringify(await find({ q: 'greenFee' })) === JSON.stringify([e.field.id]));
  ok('search by a changed field value', JSON.stringify(await find({ q: 'kumquat' })) === JSON.stringify([e.field.id]));
  ok('search by action', (await find({ q: 'note_add' })).includes(e.actor.id));
  ok('search by the words the page shows', (await find({ q: 'viewed golfer' })).includes(e.view.id));
  ok('% is literal: "50%" finds only the 50% entry', JSON.stringify(await find({ q: '50%' })) === JSON.stringify([e.pct.id]), await find({ q: '50%' }));
  ok('_ is literal: "a_b" does not match "axb"', JSON.stringify(await find({ q: 'a_b' })) === JSON.stringify([e.under.id]), await find({ q: 'a_b' }));
  ok('a backslash is literal and matches nothing here', (await find({ q: '\\' })).length === 0);
  ok('newest first', JSON.stringify(await find({})) === JSON.stringify([e.view, e.plain, e.under, e.pct, e.field, e.course, e.actor, e.reason].map(r => r.id)));

  // All dates: 60 newer entries push the 2025 one well past the first page of 50; the search still finds it.
  for (let i = 0; i < 60; i++) await log({ detail: `filler ${i}`, createdAt: new Date(Date.UTC(2026, 10, 25, 12, i)) });
  const firstPage = await auditPageIds({ adminId: owner.id }, 51);
  ok('the 2025 entry is not on the newest page', !firstPage.includes(e.reason.id));
  ok('…but the search finds it across all dates', JSON.stringify(await auditPageIds({ q: 'zebrafish', adminId: owner.id }, 51)) === JSON.stringify([e.reason.id]));

  // Dates: Nov 18 Eastern is 05:00Z Nov 18 to 05:00Z Nov 19.
  const nov18 = await find({ from: auditBound('2026-11-18', 'from') as Date, until: auditBound('2026-11-18', 'until') as Date });
  ok('From/Until one day keeps exactly that Eastern day', JSON.stringify(nov18) === JSON.stringify([e.field.id, e.course.id]), nov18);
  ok('From alone keeps that day onward', !(await find({ from: auditBound('2026-11-19', 'from') as Date })).some(id => [e.field.id, e.course.id, e.actor.id, e.reason.id].includes(id)));
  ok('Until alone keeps up to the end of that day', JSON.stringify(await find({ until: auditBound('2026-11-17', 'until') as Date })) === JSON.stringify([e.actor.id, e.reason.id]));
  ok('search and dates together', JSON.stringify(await find({ q: 'olive', from: auditBound('2026-11-18', 'from') as Date, until: auditBound('2026-11-18', 'until') as Date })) === JSON.stringify([e.field.id, e.course.id]));
  ok('person filter still narrows', JSON.stringify(await find({ adminId: sup.id })) === JSON.stringify([e.actor.id]));
  ok('course filter still narrows', JSON.stringify(await find({ courseId: course.id })) === JSON.stringify([e.course.id]));
  // The database session's time zone must not move the bounds (createdAt has no zone; Neon runs GMT, but not always).
  const inZone = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SET LOCAL TIME ZONE 'America/New_York'`;
    const w = auditWhere({ adminId: owner.id, from: auditBound('2026-11-18', 'from') as Date, until: auditBound('2026-11-18', 'until') as Date });
    return (await tx.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT a."id" FROM "AdminAuditLog" a LEFT JOIN "AdminUser" u ON u."id" = a."adminId" LEFT JOIN "Course" c ON c."id" = a."courseId" ${w} ORDER BY a."createdAt" DESC`)).map(r => r.id);
  });
  ok('the date bounds are the same under a non-UTC session time zone', JSON.stringify(inZone) === JSON.stringify([e.field.id, e.course.id]), inZone);
  const slash = await log({ reason: 'path C:\\temp', createdAt: new Date('2026-11-23T12:00:00Z') });
  mine.add(slash.id);
  ok('a backslash is matched literally', JSON.stringify(await find({ q: 'C:\\temp' })) === JSON.stringify([slash.id]), await find({ q: 'C:\\temp' }));
  ok('paging cursor still pages', JSON.stringify(await find({ before: e.pct.createdAt, from: auditBound('2026-11-18', 'from') as Date })) === JSON.stringify([e.field.id, e.course.id]));
}

cleanup().then(main).then(cleanup)
  .catch(async err => { console.error(err); failed++; await cleanup().catch(() => {}); })
  .finally(async () => { await prisma.$disconnect(); console.log(failed ? `\n${failed} FAILED` : '\nALL PASS'); process.exit(failed ? 1 : 0); });
