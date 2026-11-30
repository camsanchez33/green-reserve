// Perf (server requests): the tee sheet's day strip (/api/operator/sheet-money) and Home's money read
// computeDayMoney() — computeAnalytics' revenue core alone (lib/analytics revenueBasis: the same rows and the
// same code) instead of all of computeAnalytics. Money must not move: this pins every figure they read to
// computeAnalytics' own field of the same name, over fixtures that hit each rule (paid by card, at the counter,
// on account, refunded in full and in part, a dispute and a card-reader duplicate in the ledger, marked
// no-shows, cancellations, split parts, later today, tomorrow), in a course timezone away from UTC, at several
// "now"s and ranges — and that another course's rows never count.
// Needs a database. Run: DATABASE_URL=postgresql://… npx tsx scripts/day-money-db-test.ts
import { readFileSync } from 'fs';
import { prisma } from '../src/lib/prisma';
import { computeAnalytics, computeDayMoney, type Range } from '../src/lib/analytics';
import { recordMove } from '../src/lib/money-ledger';

const TAG = 'daymoneydbtest';
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  if (!ok) failed++;
};

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids }, splitFromId: { not: null } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

/** The figures the strip and Home read, from either function. */
const figures = (r: { collectedCents: number; outstandingBookings: number; notPaidCents: number; notPaidBookings: number; refundedBookings: number; beyond: { rounds: number } }) =>
  ({ collectedCents: r.collectedCents, paidGroups: r.beyond.rounds, notPaidCents: r.notPaidCents, notPaidBookings: r.notPaidBookings, lateGroups: r.outstandingBookings, refundedBookings: r.refundedBookings });

async function main() {
  await cleanup();
  const op = await prisma.courseOperator.create({ data: { name: 'x', email: `${TAG}@test.local`, password: 'x' } });
  const mkCourse = (n: number) => prisma.course.create({ data: { name: `Day Money ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '1', city: 'T', state: 'CA', zipCode: '9', holes: 18, timezone: 'America/Los_Angeles' } });
  const course = await mkCourse(1), other = await mkCourse(2);
  let n = 0, s = 0;
  const book = async (courseId: string, date: string, time: string, extra: Record<string, unknown> = {}) => {
    const t = await prisma.teeTime.create({ data: { courseId, date, time, holes: 18, greenFeeCents: 4500, cartFeeCents: 1500, playersAvailable: 4 } });
    return prisma.booking.create({ data: { teeTimeId: t.id, courseId, golferName: `G${n}`, golferEmail: `g${n++}@${TAG}.local`, players: 2,
      greenFeeTotal: 9000, cartFeeTotal: 3000, rangeBallsTotal: 0, accessFeeTotal: 300, totalAmount: 12300, status: 'confirmed', paymentStatus: 'card_on_file', ...extra } });
  };
  const move = (b: { id: string; courseId: string }, direction: 'in' | 'out', amountCents: number, platformFeeCents: number, extra: { actor?: string; stripeId?: string } = {}) =>
    recordMove({ courseId: b.courseId, what: 'round', direction, method: 'card', account: 'course', amountCents, platformFeeCents, bookingId: b.id, stripeId: extra.stripeId ?? `${TAG}-${++s}`, actor: extra.actor ?? 'staff', at: new Date('2031-05-13T20:00:00Z') });
  const checkedIn = { checkedInAt: new Date('2031-05-13T16:00:00Z') };

  for (const c of [course, other]) {
    const D = '2031-05-13', T = '2031-05-14', M = '2031-05-15';
    // Yesterday (course time): every rule.
    await book(c.id, D, '07:00'); // played, never paid → owed
    await book(c.id, D, '07:10', { noShowAt: new Date('2031-05-13T15:00:00Z'), stripePaymentMethodId: 'pm_x', stripeCustomerId: 'cus_x', noShowFeeTotal: 2500 }); // marked no-show
    await book(c.id, D, '07:20', { status: 'completed', paymentStatus: 'refunded', ...checkedIn }); // refunded in full
    const paid = await book(c.id, D, '07:30', { status: 'completed', paymentStatus: 'paid', roundPaymentIntentId: 'pi_a', ...checkedIn, checkedInPlayers: 1 });
    await move(paid, 'in', 12300, 300);
    const partRefund = await book(c.id, D, '07:40', { status: 'completed', paymentStatus: 'paid', roundPaymentIntentId: 'pi_b', ...checkedIn, shopTotalCents: 4000, shopTaxCents: 300 });
    await move(partRefund, 'in', 16600, 300);
    await move(partRefund, 'out', 5000, 150); // part refund: the course's part comes off
    await move(partRefund, 'out', 2000, 0, { actor: 'system' }); // a card-reader duplicate given back: never the round's
    await move(partRefund, 'out', 1000, 0, { stripeId: `dp_${TAG}_${c.id}` }); // dispute money: not a refund
    await book(c.id, D, '07:50', { status: 'completed', paymentStatus: 'paid_offline', ...checkedIn });
    await book(c.id, D, '08:00', { status: 'completed', paymentStatus: 'on_account', ...checkedIn });
    await book(c.id, D, '08:10', { status: 'cancelled', cancelledAt: new Date('2031-05-12T10:00:00Z'), paymentStatus: 'cancellation_fee_charged', cancellationFeeTotal: 2000 });
    const parent = await book(c.id, D, '08:20', { status: 'completed', paymentStatus: 'paid', ...checkedIn });
    await move(parent, 'in', 12300, 300);
    await book(c.id, D, '08:30', { splitFromId: parent.id, players: 1, greenFeeTotal: 4500, cartFeeTotal: 0 }); // a split part still owing
    await book(c.id, D, '08:40', { paymentStatus: 'cancellation_fee_charged', cancellationFeeTotal: 2000, cancellationFeeChargeId: 'pi_hold' }); // hold taken, round unpaid
    // Today (course time): earlier (passed), later, a marked no-show with a card, one paid ahead (Collect payment).
    await book(c.id, T, '06:30');
    await book(c.id, T, '15:00');
    await book(c.id, T, '06:40', { noShowAt: new Date('2031-05-14T14:00:00Z'), stripePaymentMethodId: 'pm_x', stripeCustomerId: 'cus_x', noShowFeeTotal: 3000 });
    const ahead = await book(c.id, T, '16:00', { paymentStatus: 'paid' });
    await move(ahead, 'in', 12300, 300);
    await book(c.id, T, '16:10', { paymentStatus: 'no_payment_method' });
    // Tomorrow: never owed yet.
    await book(c.id, M, '09:00');
    await book(c.id, M, '09:10', { paymentStatus: 'paid_offline' });
  }

  const nows = [new Date('2031-05-14T12:00:00Z'), new Date('2031-05-14T23:30:00Z'), new Date('2031-05-15T08:00:00Z'), new Date('2031-05-16T19:00:00Z')];
  const ranges: Range[] = [{ from: '2031-05-13', to: '2031-05-13' }, { from: '2031-05-14', to: '2031-05-14' }, { from: '2031-05-15', to: '2031-05-15' }, { from: '2031-05-13', to: '2031-05-15' }, { from: '2031-05-01', to: '2031-05-31' }];
  let compared = 0, nonZero = 0;
  for (const now of nows) for (const r of ranges) {
    const [full, slim] = await Promise.all([computeAnalytics(course.id, r, now), computeDayMoney(course.id, r, now)]);
    const a = figures(full.revenue), b = figures(slim.revenue);
    check(`${r.from}..${r.to} at ${now.toISOString()}: the strip's figures equal computeAnalytics'`, JSON.stringify(a) === JSON.stringify(b), { analytics: a, slim: b });
    // Every field computeDayMoney returns is computeAnalytics' field of the same name.
    const sameNames = Object.entries(slim.revenue).every(([k, v]) => JSON.stringify(v) === JSON.stringify(k === 'beyond' ? { rounds: full.revenue.beyond.rounds } : (full.revenue as Record<string, unknown>)[k]));
    check('…and every field it returns has computeAnalytics\' value', sameNames && JSON.stringify(slim.range) === JSON.stringify(full.range));
    compared++; if (Object.values(a).some(v => v !== 0)) nonZero++;
  }
  check('the fixtures exercise real money (most comparisons are not all zero)', nonZero >= compared - 4, { nonZero, compared });

  // Hand-checked, so equality above is not two copies of the same mistake (yesterday, seen the next morning):
  const y = await computeDayMoney(course.id, { from: '2031-05-13', to: '2031-05-13' }, nows[0]);
  // Paid: card 12000 + card 12000 less the course part of the refund (5000 − 150 = 4850, split pro rata with the
  // 4300 of shop: round 12000/16300 of it) + counter 12000 + on account 12000 + the split parent 12000.
  const back = 4850, shopPart = Math.min(4300, Math.round(back * 4300 / 16300)), roundBack = back - shopPart;
  check('yesterday: collected is every settled round, less only the refund\'s round part', y.revenue.collectedCents === 12000 + (12000 - roundBack) + 12000 + 12000 + 12000, { got: y.revenue.collectedCents, roundBack });
  check('yesterday: paid groups are the five settled bookings', y.revenue.beyond.rounds === 5, y.revenue);
  check('yesterday: not paid yet is the unpaid round, the split part and the round with only a hold (no no-show, no refunded round)', y.revenue.notPaidBookings === 3 && y.revenue.notPaidCents === 12000 + 4500 + 12000, y.revenue);
  check('yesterday: all three are past their time', y.revenue.outstandingBookings === 3, y.revenue);
  check('yesterday: one refunded in full', y.revenue.refundedBookings === 1, y.revenue);
  const t = await computeDayMoney(course.id, { from: '2031-05-14', to: '2031-05-14' }, nows[0]);
  check('today (05:00 course time): every unpaid live group today is not paid yet, none past its time yet', t.revenue.notPaidBookings === 3 && t.revenue.outstandingBookings === 0 && t.revenue.beyond.rounds === 1, t.revenue);
  const m = await computeDayMoney(course.id, { from: '2031-05-15', to: '2031-05-15' }, nows[0]);
  check('tomorrow: nothing owed, the counter-paid round counts as paid', m.revenue.notPaidBookings === 0 && m.revenue.beyond.rounds === 1, m.revenue);

  // Tenant isolation: the other course has the same rows; adding one there changes nothing here.
  const before = figures((await computeDayMoney(course.id, { from: '2031-05-13', to: '2031-05-13' }, nows[0])).revenue);
  await book(other.id, '2031-05-13', '09:00', { status: 'completed', paymentStatus: 'paid' });
  const after = figures((await computeDayMoney(course.id, { from: '2031-05-13', to: '2031-05-13' }, nows[0])).revenue);
  check('another course\'s rows never count', JSON.stringify(before) === JSON.stringify(after), { before, after });

  // The readers.
  const sheet = readFileSync('src/app/api/operator/sheet-money/route.ts', 'utf8');
  check('the sheet strip reads computeDayMoney for the session\'s course', sheet.includes('computeDayMoney(session.courseId, { from: date, to: date })') && !sheet.includes('computeAnalytics('));
  const home = readFileSync('src/lib/operator-home.ts', 'utf8');
  check('Home\'s money reads computeDayMoney for the same day', home.includes('computeDayMoney(courseId, { from: today, to: today }, now)'));
  const lib = readFileSync('src/lib/analytics.ts', 'utf8');
  check('computeAnalytics and computeDayMoney count from the one revenueBasis', (lib.match(/= revenueBasis\(L, now\)/g) || []).length === 2);
}

main().then(async () => { await cleanup(); await prisma.$disconnect(); if (failed) { console.error(`${failed} failed`); process.exit(1); } console.log('day-money: all passed'); })
  .catch(async e => { console.error(e); await cleanup().catch(() => {}); await prisma.$disconnect(); process.exit(1); });
