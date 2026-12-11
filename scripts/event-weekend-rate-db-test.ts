// Event setup's "Use your weekend green fee with a cart": lib/event-weekend-rate and the setup's pick.
import { prisma } from '../src/lib/prisma';
import { eventWeekendRates } from '../src/lib/event-weekend-rate';
import { pickWeekendRate } from '../src/components/dashboard/events/EventSetup';

const TAG = 'ewr-test';
let failed = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) failed++; };

async function cleanup() {
  const courses = await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } });
  const courseId = { in: courses.map(c => c.id) };
  await prisma.teeTimeSchedule.deleteMany({ where: { courseId } });
  await prisma.courseProduct.deleteMany({ where: { courseId } });
  await prisma.course.deleteMany({ where: { slug: { startsWith: TAG } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

async function main() {
  await cleanup();
  const mk = async (n: number, cartPricing: string) => {
    const op = await prisma.courseOperator.create({ data: { name: 'A', email: `${TAG}${n}@test.local`, password: 'x' } });
    return prisma.course.create({ data: { name: `WR ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '1', city: 'T', state: 'NJ', zipCode: '07000', holes: 18, timezone: 'UTC', cartPricing } });
  };
  const sched = (courseId: string, extra: Record<string, unknown>) => prisma.teeTimeSchedule.create({ data: { courseId, daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTime: '07:00', endTime: '17:00', holes: 18, greenFeeWeekdayCents: 5000, greenFeeWeekendCents: 6500, ...extra } as never });

  // Per player: weekend green fee + weekend cart.
  const a = await mk(1, 'per_player');
  await sched(a.id, { cartFeeCents: 1200, cartFeeWeekendCents: 1400 });
  const ra = await eventWeekendRates(a.id);
  ok('per-player cart: weekend green fee plus the weekend cart', ra.length === 1 && ra[0].cents === 7900 && ra[0].productId === null);
  ok('a course with one price list: any event gets it', pickWeekendRate(ra, { holes: 9 })?.cents === 7900);

  // Per cart: a player's share of the cart (two riders, rounded up).
  const b = await mk(2, 'per_cart');
  await sched(b.id, { cartFeeCents: 3001 });
  const rb = await eventWeekendRates(b.id);
  ok('per-cart: half the cart, rounded up (no weekend price = the weekday one)', rb.length === 1 && rb[0].cents === 6500 + 1501);

  // Rounds: the event's own round, else its holes.
  const c = await mk(3, 'per_player');
  const p9 = await prisma.courseProduct.create({ data: { courseId: c.id, label: '9 holes', holes: 9 } as never });
  const p18 = await prisma.courseProduct.create({ data: { courseId: c.id, label: '18 holes', holes: 18 } as never });
  await sched(c.id, { productId: p9.id, greenFeeWeekendCents: 3000, cartFeeCents: 800 });
  await sched(c.id, { productId: p18.id, startTime: '07:30', greenFeeWeekendCents: 6000, cartFeeCents: 1500 });
  const rc = await eventWeekendRates(c.id);
  ok('one rate per round', rc.length === 2);
  ok('the event\'s own round wins', pickWeekendRate(rc, { productId: p9.id, holes: 18 })?.cents === 3800);
  ok('else the round with its holes', pickWeekendRate(rc, { holes: 18 })?.cents === 7500 && pickWeekendRate(rc, { holes: 9 })?.cents === 3800);

  // No schedule: no button.
  const d = await mk(4, 'per_player');
  ok('no price list: nothing offered', (await eventWeekendRates(d.id)).length === 0 && pickWeekendRate([], { holes: 18 }) === null);

  // Another course's prices never show.
  const raAgain = await eventWeekendRates(a.id);
  ok('only this course\'s prices (read again after another course priced its rounds)', raAgain.length === 1 && raAgain[0].cents === 7900);

  await cleanup();
  console.log(failed ? `event-weekend-rate: ${failed} FAILED` : 'event-weekend-rate: all passed');
  process.exit(failed ? 1 : 0);
}
main().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
