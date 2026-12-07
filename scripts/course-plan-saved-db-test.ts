// TIME-PRICE-ROUNDS (Cam 2026-12-07): the Schedule page's plan is kept beside the rows it compiled to
// (CourseSchedulePlan), so "same as before" and "not sold then" read back exactly as set, per set of days.
// Against a real database: the save writes both together, the page reads the plan back to the letter, a second
// save changes no tee time, a price changed on a row elsewhere keeps the modes, and rows changed elsewhere in a
// way the plan cannot follow fall back to reading the rows. Run: npx tsx scripts/course-plan-saved-db-test.ts (needs DATABASE_URL)
import { prisma } from '../src/lib/prisma';
import { saveCoursePlan, listSchedules as listWire, savedCoursePlan, updateSchedule, deleteSchedule, planRounds } from '../src/lib/schedule-service';
import { emptyCell, normalizePlan, readPlan, readPlanKept, compilePlan, type CoursePlan } from '../src/lib/course-plan';
import { todayIn, addDaysStr } from '../src/lib/course-time';
import { readFileSync } from 'fs';
const TAG = 'tprchk';
// The wire rows (dollars), as the Schedule page reads them.
type Wire = Parameters<typeof readPlan>[0][number] & { id: string; productLabel: string | null };
const listSchedules = async (courseId: string) => (await listWire(courseId)) as unknown as Wire[];
let failed = 0;
const ok = (l: string, c: boolean, i = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || !i ? '' : ' — ' + i}`); if (!c) failed++; };
async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTimeSchedule.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseProduct.deleteMany({ where: { courseId: { in: ids } } });
  // The kept plan goes with its course (ON DELETE CASCADE).
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}
(async () => {
  await cleanup();
  const op = await prisma.courseOperator.create({ data: { name: 'x', email: `${TAG}@t.local`, password: 'x' } });
  const c = await prisma.course.create({ data: { name: 'TPR', slug: `${TAG}-c`, operatorId: op.id, address: '1', city: 'X', state: 'CA', zipCode: '9', holes: 18, timezone: 'UTC' } });
  const other = await prisma.course.create({ data: { name: 'TPR other', slug: `${TAG}-o`, operatorId: op.id, address: '1', city: 'X', state: 'CA', zipCode: '9', holes: 18, timezone: 'UTC' } });
  const p18 = await prisma.courseProduct.create({ data: { courseId: c.id, label: '18 holes', holes: 18 } });
  const p9 = await prisma.courseProduct.create({ data: { courseId: c.id, label: 'Back 9', holes: 9, sortOrder: 1 } });
  const cell = (wd: number, mode?: 'same' | 'off') => ({ ...emptyCell(), weekday: wd, weekend: wd + 10, cart: 15, cartWeekend: 15, ...(mode ? { mode } : {}) });
  const day = (days: number[], nine: ('same' | 'off' | undefined)[], eighteen: ('same' | 'off' | undefined)[]) => ({ days, closed: false, first: '07:00', last: '17:00', interval: 10, firstName: null,
    changes: [{ at: '11:00', name: 'Lunch' }, { at: '13:00', name: null }, { at: '15:00', name: null }],
    prices: { [p18.id]: [65, 60, 55, 40].map((v, j) => cell(v, eighteen[j])), [p9.id]: [35, 33, 30, 25].map((v, j) => cell(v, nine[j])) } });
  // Weekdays: a lunch closure for the back 9 (18 keeps its morning price through it), back 9 not sold at twilight.
  // Weekends: back 9 sold all day at its morning price, 18 not sold at lunch.
  const plan: CoursePlan = {
    rounds: [{ key: p18.id, on: true, from: null, to: null }, { key: p9.id, on: true, from: null, to: null }],
    usual: day([], [undefined, 'off', undefined, 'off'], [undefined, 'same', undefined, undefined]),
    different: [day([6, 0], [undefined, 'same', 'same', 'same'], [undefined, 'off', undefined, 'same'])],
  };
  const rounds = await planRounds(c.id);
  const sent = normalizePlan(plan);
  const wire = (await saveCoursePlan(c.id, sent)) as unknown as Wire[];
  const kept = await savedCoursePlan(c.id);
  ok('the save keeps the plan beside the rows', !!kept && (await prisma.courseSchedulePlan.count({ where: { courseId: c.id } })) === 1);
  ok('another course has no kept plan', (await savedCoursePlan(other.id)) === null);
  ok('no $0 row and no row for a period that is not sold', wire.every(r => r.greenFeeWeekday > 0) && !wire.some(r => r.productId === p9.id && r.daysOfWeek.length === 5 && (r.startTime === '11:00' || r.startTime === '15:00')), JSON.stringify(wire.map(r => [r.productLabel, r.daysOfWeek.length, r.startTime, r.endTime, r.greenFeeWeekday])));
  const back = readPlan(wire, rounds, kept);
  ok('read back from the database, the plan is the plan that was saved, to the letter', JSON.stringify(back) === JSON.stringify(sent), JSON.stringify(back));
  ok('…every mode in both sets of days, and the lunch column', back.usual.changes.length === 3 && back.usual.changes[0].name === 'Lunch' && back.usual.prices[p9.id].map(x => x.mode ?? 'own').join() === 'own,off,own,off'
    && back.usual.prices[p18.id].map(x => x.mode ?? 'own').join() === 'own,same,own,own' && back.different[0].prices[p9.id].map(x => x.mode ?? 'own').join() === 'own,same,same,same' && back.different[0].prices[p18.id].map(x => x.mode ?? 'own').join() === 'own,off,own,same');
  ok('…and no round was given an end time by a "not sold" in one set of days', back.rounds.every(r => r.from === null && r.to === null));

  // Reload and save: not one tee time lost, added or repriced.
  const today = todayIn('UTC');
  const dates = Array.from({ length: 7 }, (_, i) => addDaysStr(today, i + 1));
  const sheet = async () => (await prisma.teeTime.findMany({ where: { courseId: c.id, date: { in: dates } }, orderBy: [{ date: 'asc' }, { time: 'asc' }, { productId: 'asc' }] }))
    .map(t => `${t.date} ${t.time} ${t.productId} ${t.greenFeeCents} ${t.cartFeeCents} ${t.walkingAllowed}`);
  const before = await sheet();
  const wire2 = (await saveCoursePlan(c.id, normalizePlan(back))) as unknown as Wire[];
  const after = await sheet();
  ok('reload and save: the same tee times at the same prices', before.length > 500 && JSON.stringify(before) === JSON.stringify(after), `${before.length} then ${after.length}`);
  const flat = (rs: Pick<Wire, 'productId' | 'daysOfWeek' | 'startTime' | 'endTime' | 'tierName' | 'greenFeeWeekday' | 'greenFeeWeekend' | 'cartFee'>[]) => rs.map(r => [r.productId, r.daysOfWeek.join(''), r.startTime, r.endTime, r.tierName, r.greenFeeWeekday, r.greenFeeWeekend, r.cartFee].join('|')).sort();
  ok('…and the same rows', JSON.stringify(flat(wire2)) === JSON.stringify(flat(wire)));
  const wd = dates.find(d => { const n = new Date(d + 'T12:00:00Z').getUTCDay(); return n >= 1 && n <= 5; })!, sat = dates.find(d => new Date(d + 'T12:00:00Z').getUTCDay() === 6)!;
  const at = (date: string, productId: string, time: string) => prisma.teeTime.findFirst({ where: { courseId: c.id, date, productId, time } });
  ok('weekday: back 9 is not sold at lunch or twilight, and is back at 1:00 at its own price', !(await at(wd, p9.id, '11:00')) && !(await at(wd, p9.id, '12:50')) && (await at(wd, p9.id, '13:00'))?.greenFeeCents === 3000 && !(await at(wd, p9.id, '15:00')) && !!(await at(wd, p9.id, '14:50')));
  ok('weekday: 18 holes keeps its morning price through lunch', (await at(wd, p18.id, '12:00'))?.greenFeeCents === 6500 && (await at(wd, p18.id, '13:00'))?.greenFeeCents === 5500);
  ok('Saturday: back 9 sold all day at its morning price; 18 not sold at lunch', (await at(sat, p9.id, '16:00'))?.greenFeeCents === 4500 && (await at(sat, p9.id, '12:00'))?.greenFeeCents === 4500 && !(await at(sat, p18.id, '12:00')) && (await at(sat, p18.id, '16:00'))?.greenFeeCents === 6500);

  // A price changed on one row elsewhere (the admin row editor, the assistant's schedule card).
  const row = wire2.find(r => r.productId === p9.id && r.daysOfWeek.length === 5 && r.startTime === '13:00')!;
  await updateSchedule(row.id, { greenFeeWeekday: 28 }, { scopeCourseId: c.id });
  const priced = readPlan(await listSchedules(c.id), rounds, await savedCoursePlan(c.id));
  ok('a price changed on a row elsewhere: the page shows the new price and still every mode', priced.usual.prices[p9.id][2].weekday === 28 && priced.usual.prices[p9.id].map(x => x.mode ?? 'own').join() === 'own,off,own,off' && priced.usual.changes.length === 3 && priced.different[0].prices[p18.id][1].mode === 'off');
  const pricedRows = compilePlan(priced, rounds);
  ok('…and saving it again writes the rows that are there', JSON.stringify(flat(pricedRows)) === JSON.stringify(flat(await listSchedules(c.id))));

  // Tee times removed elsewhere: only that round on those days is read from its rows; the page says so.
  await deleteSchedule(row.id, { scopeCourseId: c.id });
  const rowsNow = await listSchedules(c.id);
  const part = readPlanKept(rowsNow, rounds, await savedCoursePlan(c.id));
  ok('a row removed elsewhere: that round is not sold then on those days, and the page says times were changed', part.setAside && part.plan.usual.prices[p9.id].map(x => x.mode ?? 'own').join() === 'own,off,off,off' && part.plan.usual.changes.length === 3);
  ok('…the weekend set and the other round read back exactly as kept', JSON.stringify(part.plan.different) === JSON.stringify(priced.different) && JSON.stringify(part.plan.usual.prices[p18.id]) === JSON.stringify(priced.usual.prices[p18.id]) && part.plan.different[0].prices[p18.id][1].mode === 'off');
  ok('…and saving it writes the rows that are there', JSON.stringify(flat(compilePlan(part.plan, rounds))) === JSON.stringify(flat(rowsNow)));

  // A plan that is refused keeps nothing.
  const keptBefore = JSON.stringify(await savedCoursePlan(c.id));
  let refused = false;
  try { await saveCoursePlan(c.id, { ...sent, usual: { ...sent.usual, first: '18:00' } }); } catch { refused = true; }
  ok('a refused plan changes neither the rows nor the kept plan', refused && JSON.stringify(await savedCoursePlan(c.id)) === keptBefore && (await listSchedules(c.id)).length === rowsNow.length);

  // The route and the page.
  const route = readFileSync('src/app/api/operator/schedule/route.ts', 'utf8');
  const page = readFileSync('src/components/dashboard/schedule/ScheduleEditor.tsx', 'utf8');
  const get = route.slice(route.indexOf('export async function GET'), route.indexOf('export async function POST'));
  ok('the kept plan is read behind the schedule.view gate, for the session\'s course only', get.indexOf("requirePermission(session, 'schedule.view')") > 0 && get.indexOf("requirePermission(session, 'schedule.view')") < get.indexOf('savedCoursePlan(session.courseId)'));
  ok('the page reads the plan with it and sends the plan as it is kept', page.includes("'/api/operator/schedule?plan=1'") && page.includes('readPlanKept(rows, rounds, keptPlan)') && page.includes('Some times were changed outside this page; check which times are sold and their prices before saving.') && page.includes('const sent = normalizePlan(plan);') && page.includes('coursePlan: sent'));

  await cleanup();
  ok('deleting the course takes its kept plan with it', (await prisma.courseSchedulePlan.count({ where: { courseId: c.id } })) === 0);
  await prisma.$disconnect();
  if (failed) { console.error(`${failed} failed`); process.exit(1); }
  console.log('course-plan-saved-db: all passed');
})().catch(async e => { console.error(e); await cleanup(); process.exit(1); });
