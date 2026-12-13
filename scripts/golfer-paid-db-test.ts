// GOLFER-PAID (lanes/build.md "Golfers"): the admin golfer record's "Paid in total" comes from the ledger, counted the
// way each course's Revenue counts it: cash rounds included, the course's part (valueOf), refunds off, holds only when
// kept (holdsOf), voided register sales out, test courses never, guest bookings under the same email included
// (exactly, not as a LIKE). One grouped SQL query for the non-hold money.
// Needs a database. Run: npx tsx scripts/golfer-paid-db-test.ts
import { readFileSync } from 'fs';
import { prisma } from '../src/lib/prisma';
import { golferPaidCents } from '../src/lib/golfer-paid';

const TAG = 'golferpaidtest';
let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.shopSale.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.golferAccount.deleteMany({ where: { email: { startsWith: TAG } } });
}

async function main() {
  // ── the route and the lib ──
  const route = readFileSync('src/app/api/admin/golfers/route.ts', 'utf8');
  ok('the record\'s Paid in total comes from golferPaidCents', /lifetimeCollected: \(await golferPaidCents\(\{ accountId: identity\.id, email: identity\.email \}\)\) \/ 100/.test(route));
  ok('…and no longer from booking columns', !/lifetimeCollected: bookings\.filter/.test(route));
  const lib = readFileSync('src/lib/golfer-paid.ts', 'utf8');
  ok('the lib reuses Revenue\'s valueOf and holdsOf (no second definition)', /import \{ HOLD_BOOKING_SELECT, holdsOf, valueOf, type HoldBooking \} from '\.\/revenue-extras'/.test(lib));
  ok('the ledger money is one grouped query', /GROUP BY m\."direction"/.test(lib) && !/\$queryRawUnsafe|Prisma\.raw\(/.test(lib));
  ok('test courses are left out', /c\."isTest" = false/.test(lib));

  const op = await prisma.courseOperator.create({ data: { name: 'Paid Test', email: `${TAG}@test.local`, password: 'x' } });
  const mk = (n: number, isTest = false) => prisma.course.create({ data: {
    name: `${TAG} ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '1 Test Dr', city: 'T', state: 'NJ', zipCode: '07000', holes: 18,
    liveStatus: 'live', active: true, timezone: 'America/New_York', cancellationHours: 24, isTest,
  } });
  const course = await mk(1), other = await mk(2), test = await mk(3, true);
  const email = `${TAG}+pat@t.local`;
  const g = await prisma.golferAccount.create({ data: { email, password: 'x', firstName: 'Pat', lastName: 'G' } });
  let slot = 0;
  const bk = async (courseId: string, o: Record<string, unknown>) => {
    const t = await prisma.teeTime.create({ data: { courseId, date: '2026-11-20', time: `08:${String(slot++).padStart(2, '0')}`, holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 4, playersBooked: 0, status: 'available' } });
    return prisma.booking.create({ data: {
      teeTimeId: t.id, courseId, golferName: 'Pat G', golferEmail: email, players: 1,
      greenFeeTotal: 5000, cartFeeTotal: 0, accessFeeTotal: 150, totalAmount: 5150, status: 'completed', ...o,
    } });
  };
  let n = 0;
  const move = (courseId: string, what: string, direction: 'in' | 'out', method: string, amountCents: number, platformFeeCents: number, o: Record<string, unknown> = {}) =>
    prisma.moneyMove.create({ data: { courseId, what, direction, method, account: 'course', amountCents, platformFeeCents, stripeId: method === 'cash' ? null : `${TAG}-${n++}`, ...o } });
  const paid = () => golferPaidCents({ accountId: g.id, email });

  ok('nothing paid yet is $0', (await paid()) === 0);

  // A card round: $51.50, GreenReserve's $1.50 → the course's part $50.
  const card = await bk(course.id, { golferAccountId: g.id, paymentStatus: 'paid' });
  await move(course.id, 'round', 'in', 'card', 5150, 150, { bookingId: card.id });
  ok('a card round counts the course\'s part', (await paid()) === 5000, await paid());

  // A cash round at the counter: the case the old figure left out.
  const cash = await bk(other.id, { golferAccountId: g.id, paymentStatus: 'pending' });
  await move(other.id, 'round', 'in', 'cash', 4000, 0, { bookingId: cash.id });
  ok('a cash round counts', (await paid()) === 9000, await paid());

  // A part refund on the card round ($10 back, $0.30 of it GreenReserve's).
  await move(course.id, 'round', 'out', 'card', 1000, 30, { bookingId: card.id });
  ok('a refund comes off (the course\'s part)', (await paid()) === 9000 - 970, await paid());

  // Defensive (older data): a register sale with a round on it, voided. Today voidSale refuses a sale that paid green
  // fees (shop-sales.ts), but if one exists its money is left out, as Revenue leaves it out (REGISTER-FIX). Rows as
  // production writes them: the round in row with the sale's id and the booking's, the void's 'shop' out row with the
  // sale's id only. Only the void filter keeps this at 8030.
  const sale = await prisma.shopSale.create({ data: { courseId: other.id, status: 'void', totalCents: 600 } });
  const voided = await bk(other.id, { golferAccountId: g.id, paymentStatus: 'pending' });
  await move(other.id, 'round', 'in', 'cash', 600, 0, { bookingId: voided.id, saleId: sale.id });
  await move(other.id, 'shop', 'out', 'cash', 600, 0, { saleId: sale.id });
  ok('a voided sale is not money paid', (await paid()) === 8030, await paid());

  // A hold that is still held (the round not played yet): not paid until kept.
  const held = await bk(course.id, { golferAccountId: g.id, status: 'confirmed', paymentStatus: 'pending', cancellationFeeChargeId: `${TAG}-hold-1`, cancellationFeeTotal: 2000 });
  await move(course.id, 'hold', 'in', 'card', 2000, 0, { bookingId: held.id, stripeId: `${TAG}-hold-1`, at: new Date('2026-11-17T15:00:00Z') });
  ok('a hold still held does not count', (await paid()) === 8030, await paid());
  // The golfer cancels late: the course keeps it.
  await prisma.booking.update({ where: { id: held.id }, data: { status: 'cancelled', cancelledAt: new Date('2026-11-19T15:00:00Z') } });
  ok('a kept hold counts, as Revenue counts it', (await paid()) === 10030, await paid());

  // A guest booking under the same email (booked before signing up) is on the record; one under a LIKE-alike is not.
  const guest = await bk(course.id, { golferAccountId: null, golferEmail: email.toUpperCase(), paymentStatus: 'pending' });
  await move(course.id, 'round', 'in', 'cash', 3000, 0, { bookingId: guest.id });
  const alike = await bk(course.id, { golferAccountId: null, golferEmail: email.replace('+', '_'), paymentStatus: 'pending' });
  await move(course.id, 'round', 'in', 'cash', 99900, 0, { bookingId: alike.id });
  ok('a guest booking under the same email counts (any case)', (await paid()) === 13030, await paid());
  ok('…and the guest record alone sees only its own', (await golferPaidCents({ accountId: null, email })) === 3000, await golferPaidCents({ accountId: null, email }));

  // A test course never counts.
  const tb = await bk(test.id, { golferAccountId: g.id, paymentStatus: 'paid' });
  await move(test.id, 'round', 'in', 'cash', 7000, 0, { bookingId: tb.id });
  ok('a test course\'s round does not count', (await paid()) === 13030, await paid());

  // Another golfer's money never counts.
  const someone = await bk(course.id, { golferAccountId: null, golferEmail: `${TAG}+sam@t.local`, paymentStatus: 'pending' });
  await move(course.id, 'round', 'in', 'cash', 5555, 0, { bookingId: someone.id });
  ok('another golfer\'s money does not count', (await paid()) === 13030, await paid());

  // A split hold (PARTIAL-1): one $20 charge on the booker's booking, a $10 share each. The golfer's part is given
  // back at check-in; another golfer's part cancels late and is kept. Only the other golfer's record shows it.
  const sam = `${TAG}+sam@t.local`;
  const charge = `${TAG}-split-hold`;
  const booker = await bk(course.id, { golferAccountId: g.id, paymentStatus: 'paid', cancellationFeeChargeId: charge, cancellationFeeTotal: 1000 });
  const part = await bk(course.id, { golferAccountId: null, golferEmail: sam, status: 'cancelled', cancelledAt: new Date('2026-11-19T15:00:00Z'), paymentStatus: 'pending', cancellationFeeChargeId: charge, cancellationFeeTotal: 1000 });
  await move(course.id, 'hold', 'in', 'card', 2000, 0, { bookingId: booker.id, stripeId: charge, at: new Date('2026-11-18T15:00:00Z') });
  await move(course.id, 'hold', 'out', 'card', 1000, 0, { bookingId: booker.id, at: new Date('2026-11-20T13:00:00Z') });
  ok('a split hold given back on this golfer\'s part adds nothing here', (await paid()) === 13030, await paid());
  const samPaid = await golferPaidCents({ accountId: null, email: sam });
  ok('…and the part another golfer kept is on their record', samPaid === 5555 + 1000, samPaid);

  // Scale: 20,000 bookings with cash rounds for this golfer, summed in one query.
  const many = await prisma.teeTime.create({ data: { courseId: other.id, date: '2026-11-21', time: '09:00', holes: 18, greenFeeCents: 100, cartFeeCents: 0, playersAvailable: 4, playersBooked: 0, status: 'available' } });
  const N = 20_000;
  const ids = Array.from({ length: N }, (_, i) => `${TAG}-many-${i}`);
  for (let i = 0; i < N; i += 5000) {
    await prisma.booking.createMany({ data: ids.slice(i, i + 5000).map(id => ({ id, teeTimeId: many.id, courseId: other.id, golferAccountId: g.id, golferName: 'Pat G', golferEmail: email, players: 1, greenFeeTotal: 100, cartFeeTotal: 0, accessFeeTotal: 0, totalAmount: 100, status: 'completed', paymentStatus: 'pending' })) });
    await prisma.moneyMove.createMany({ data: ids.slice(i, i + 5000).map(id => ({ courseId: other.id, what: 'round', direction: 'in', method: 'cash', account: 'course', amountCents: 100, platformFeeCents: 0, bookingId: id })) });
  }
  // Planner statistics as production keeps them (autovacuum re-analyzes a table after a bulk change). Without this the
  // planner still believes these tables are as empty as the earlier tests left them, and for this one query, run at
  // once, picks a loop that compares every booking with every money move (400M row checks: 20 s on CI). That is a
  // property of the 20,000 rows having just been inserted, not of the query: with current statistics it takes
  // milliseconds, using the MoneyMove bookingId index.
  await prisma.$executeRaw`ANALYZE "Booking", "MoneyMove", "Course", "ShopSale"`;
  const t0 = Date.now();
  const big = await paid();
  ok(`${N.toLocaleString()} more cash rounds add up`, big === 13030 + N * 100, big);
  ok('…in well under a few seconds', Date.now() - t0 < 5000, Date.now() - t0);
}

cleanup().then(main).then(cleanup)
  .catch(async err => { console.error(err); failed++; await cleanup().catch(() => {}); })
  .finally(async () => { await prisma.$disconnect(); console.log(failed ? `\n${failed} FAILED` : '\nALL PASS'); process.exit(failed ? 1 : 0); });
