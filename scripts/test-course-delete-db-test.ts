// #772 TEST-DELETE — deleting a test course for good, against a database.
// A course not marked as a test is refused; a wrong name is refused; a filled test course
// (sample data: bookings, members, shop sales, an event) goes with every row that pointed at
// it, its sole-course login, and its linked inquiry unlinked and archived; another course of
// the same login keeps that login; every other course is untouched.
// Needs a database. Run: npx tsx scripts/test-course-delete-db-test.ts
import { prisma } from '../src/lib/prisma';
import { deleteTestCourse, COURSE_ID_TABLES, COURSE_ID_KEPT } from '../src/lib/data-reset';
import { fillTestCourse } from '../src/lib/sample-data';

const TAG = 'tcdeltest';
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  if (!ok) failed++;
};

async function seedCourse(n: string, isTest: boolean, operatorId?: string) {
  const opId = operatorId ?? (await prisma.courseOperator.create({ data: { name: `Op ${n}`, email: `${TAG}-${n}@test.local`, password: 'x' } })).id;
  const course = await prisma.course.create({ data: {
    name: `Delete ${n}`, slug: `${TAG}-${n}`, operatorId: opId, address: '1 Test Dr', city: 'T', state: 'CA', zipCode: '90210', holes: 18,
    liveStatus: 'live', active: true, timezone: 'America/New_York', cancellationHours: 24, isTest,
  } });
  await prisma.teeTimeSchedule.create({ data: { courseId: course.id, daysOfWeek: [], startTime: '07:00', endTime: '16:00', intervalMinutes: 10, holes: 18, greenFeeWeekdayCents: 4500, greenFeeWeekendCents: 5500, cartFeeCents: 2000 } });
  return { course, operatorId: opId };
}

// Every table with a courseId column; the audit record and security incidents are kept on purpose.
async function rowsPointingAt(courseId: string): Promise<Record<string, number>> {
  const tables = await prisma.$queryRaw<{ t: string }[]>`
    SELECT c.relname AS t FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
    WHERE a.attname = 'courseId' AND c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace`;
  const out: Record<string, number> = {};
  for (const { t } of tables) {
    if ((COURSE_ID_KEPT as readonly string[]).includes(t) && t !== 'CourseEventPayment' && t !== 'ShopSaleRefund') continue;
    // Table names come from the catalogue above, never from a request.
    const r = await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*)::bigint AS n FROM "${t}" WHERE "courseId" = $1`, courseId);
    const n = Number(r[0]?.n ?? 0);
    if (n) out[t] = n;
  }
  return out;
}

async function main() {
  // A table that points at a course by a plain courseId column must be cleared or kept on purpose.
  const plain = await prisma.$queryRaw<{ t: string }[]>`
    SELECT c.relname AS t FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
    WHERE a.attname = 'courseId' AND c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
      AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'f' AND a.attnum = ANY(k.conkey))`;
  const listed = new Set<string>([...COURSE_ID_TABLES, ...COURSE_ID_KEPT]);
  const missing = plain.map(x => x.t).filter(t => !listed.has(t));
  check('every table with a plain courseId column is in COURSE_ID_TABLES or COURSE_ID_KEPT', missing.length === 0, missing);
  const real = await seedCourse('real', false);
  const test = await seedCourse('test', true);
  const sibling = await seedCourse('sibling', true);
  const shared = await seedCourse('shared', true, sibling.operatorId);
  const inquiry = await prisma.courseInquiry.create({ data: {
    contactName: 'C', contactTitle: 'GM', email: `${TAG}@test.local`, phone: '5550000000', courseName: `${TAG} inquiry`,
    address: '1', city: 'T', state: 'CA', zipCode: '90210', courseType: 'public', lookingFor: [], builtCourseId: test.course.id, status: 'live',
  } });

  const stop = await prisma.smsConsent.create({ data: { phone: '+15550001111', action: 'opt_out', method: 'sms_reply', wording: 'v1', courseId: test.course.id, scope: 'all' } });
  const filled = await fillTestCourse(test.course.id);
  check('the test course is filled with sample data first', filled.ok, filled);
  const before = await rowsPointingAt(test.course.id);
  check('…so there is plenty pointing at it', Object.keys(before).length >= 8, before);
  const realBefore = await rowsPointingAt(real.course.id);

  const r1 = await deleteTestCourse(real.course.id, real.course.name, TAG);
  check('a course not marked as a test is refused', !r1.ok && r1.status === 400 && !!(await prisma.course.findUnique({ where: { id: real.course.id } })));
  const r2 = await deleteTestCourse(test.course.id, 'Wrong name', TAG);
  check('a wrong name is refused', !r2.ok && r2.status === 400 && !!(await prisma.course.findUnique({ where: { id: test.course.id } })));

  const r3 = await deleteTestCourse(test.course.id, ` ${test.course.name} `, TAG);
  check('the filled test course is deleted', r3.ok && !(await prisma.course.findUnique({ where: { id: test.course.id } })), r3);
  check('…with every row that pointed at it', Object.keys(await rowsPointingAt(test.course.id)).length === 0, await rowsPointingAt(test.course.id));
  check('…its sole-course login goes too', r3.ok && r3.operatorDeleted && !(await prisma.courseOperator.findUnique({ where: { id: test.operatorId } })));
  const inq = await prisma.courseInquiry.findUnique({ where: { id: inquiry.id } });
  check('…its inquiry is kept, unlinked and archived', !!inq && inq.builtCourseId === null && inq.status === 'archived', inq);
  check('…and keeps its text consent record, a STOP included', !!(await prisma.smsConsent.findUnique({ where: { id: stop.id } })));
  const seq = await prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM pg_class WHERE relkind = 'S' AND relname = ${'bookref_' + test.course.id}`;
  check('…and its booking-number sequence is dropped', Number(seq[0]?.n ?? 0) === 0);

  const r4 = await deleteTestCourse(sibling.course.id, sibling.course.name, TAG);
  check('a test course whose login runs another course is deleted, and the login stays', r4.ok && !r4.operatorDeleted && !!(await prisma.courseOperator.findUnique({ where: { id: sibling.operatorId } }))
    && !!(await prisma.course.findUnique({ where: { id: shared.course.id } })), r4);
  check('the real course is untouched', JSON.stringify(await rowsPointingAt(real.course.id)) === JSON.stringify(realBefore));
}

async function cleanup() {
  await prisma.smsConsent.deleteMany({ where: { phone: '+15550001111' } });
  await prisma.courseInquiry.deleteMany({ where: { courseName: { startsWith: TAG } } });
  const courses = await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true, name: true } });
  for (const c of courses) {
    await prisma.course.update({ where: { id: c.id }, data: { isTest: true } });
    await deleteTestCourse(c.id, c.name, TAG);
  }
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

cleanup().then(main).then(cleanup)
  .catch(async e => { console.error(e); failed++; await cleanup().catch(() => {}); })
  .finally(async () => { await prisma.$disconnect(); console.log(failed ? `\n${failed} FAILED` : '\nALL PASS'); process.exit(failed ? 1 : 0); });
