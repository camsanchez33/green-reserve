// HOLDS-NOT-REVENUE (Cam 2026-12-08, "Not revenue until kept"; "Don't mention it"): Build's finding on the live test
// course, reproduced. A $140 round (the course's part of $141.50) played today and a $10 cutoff hold charged today for
// tomorrow's booking: Revenue, Today so far, How it was paid, Analytics' tile and Caddie's get_money all say $140, with
// the $10 on its own held line; the Ledger (money that moved) still has $150. Tomorrow the hold is given back at
// check-in: still not revenue, and no refund. A hold kept on a no-show or a late cancel counts the day it was kept.
// get_money never carries GreenReserve's fee.
// Final review 2026-12-08: a late-arrival split hold is read as one charge (both outcomes); a hold kept and refunded
// later stays revenue the day kept and is a refund the day it went back; admin Business "No-show & late fees" is run
// as a route with held, given-back, kept, split and test-course holds.
// Needs a database. Run: npx tsx scripts/holds-revenue-db-test.ts
/* eslint-disable @typescript-eslint/no-require-imports */
import { readFileSync } from 'fs';
import { NextRequest } from 'next/server';
// next/headers only works inside a real request: the admin route reads this jar instead.
const jar = new Map<string, string>();
const nextHeaders = require('next/headers');
nextHeaders.cookies = async () => ({ get: (n: string) => (jar.has(n) ? { name: n, value: jar.get(n) } : undefined), getAll: () => [...jar].map(([name, value]) => ({ name, value })), has: (n: string) => jar.has(n), set: () => {}, delete: () => {} });
nextHeaders.headers = async () => new Headers({ 'user-agent': 'test-browser' });
import { prisma } from '../src/lib/prisma';
import { recordMove } from '../src/lib/money-ledger';
import { allSegments, todayVsAverage, howPaid } from '../src/lib/revenue-extras';
import { ledgerHeadline } from '../src/lib/analytics-page';
import { ledgerDays, dayStart } from '../src/lib/ledger-view';
import { runReadTool } from '../src/lib/birdie/tools';
import { todayIn, addDaysStr } from '../src/lib/course-time';
import { signAdminToken } from '../src/lib/admin-session';
import { GET as businessGET } from '../src/app/api/admin/business/route';

const TAG = 'holdsrevdbtest';
let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)?.slice(0, 800)}`); if (!c) failed++; };
const tz = 'America/New_York';

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
}

(async () => {
  await cleanup();
  // Past days, so get_money (which reads up to the real today) covers them.
  const D = addDaysStr(todayIn(tz), -10), D1 = addDaysStr(D, 1), D0 = addDaysStr(D, -1);
  const at = (d: string, hour: number) => new Date(dayStart(tz, d).getTime() + hour * 3_600_000);
  const op = await prisma.courseOperator.create({ data: { name: 'x', email: `${TAG}@t.local`, password: 'x' } });
  // Admin Business's figure covers every real course: read it before anything here moved, and compare the change.
  const admin = await prisma.adminUser.create({ data: { email: `${TAG}-admin@test.local`, name: 'Holds Admin', passwordHash: 'x', role: 'manager' } });
  jar.set('admin_session', await signAdminToken({ adminId: admin.id, email: admin.email, name: admin.name, role: 'manager', mfa: true, sv: 0 } as never));
  const biz = async () => {
    const res = await businessGET(new NextRequest('http://localhost/api/admin/business?period=m3'));
    const body = await res.json();
    if (res.status !== 200) throw new Error(`business ${res.status} ${JSON.stringify(body)}`);
    return body.value.noShowLateFeesCents as number;
  };
  const biz0 = await biz();
  const mk = (n: string) => prisma.course.create({ data: { name: `Holds ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '9', holes: 18, timezone: tz, cancellationHours: 24 } });
  let ttN = 0;
  const tt = (courseId: string, date: string) => prisma.teeTime.create({ data: { courseId, date, time: `${String(6 + (ttN % 12)).padStart(2, '0')}:${String(ttN++ % 60).padStart(2, '0')}`, holes: 18, greenFeeCents: 7000, cartFeeCents: 0, playersAvailable: 4 } });
  const bk = async (courseId: string, date: string, o: Record<string, unknown>) => prisma.booking.create({ data: {
    teeTimeId: (await tt(courseId, date)).id, courseId, golferName: 'G', golferEmail: `${TAG}+${Math.random()}@noemail.greenreserve.app`, players: 2,
    greenFeeTotal: 14000, cartFeeTotal: 0, accessFeeTotal: 300, totalAmount: 14300, lateFeeTimingAtBooking: 'hold_at_cutoff', cancellationFeeTotal: 1000, ...o,
  } });
  // As cutoff-hold.ts leaves a booking whose hold it charged.
  const holdOn = (id: string) => ({ paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: `pi_${TAG}_${id}`, cancellationFeeChargedAt: at(D, 9) });
  const one = (d: string) => ({ from: d, to: d });

  // ── Day D: the $140 round played today, the $10 hold for tomorrow ──
  const c = await mk('a');
  const round = await bk(c.id, D, { status: 'completed', paymentStatus: 'paid', checkedInAt: at(D, 10), paidAt: at(D, 10) });
  await recordMove({ courseId: c.id, what: 'round', direction: 'in', method: 'card', account: 'course', amountCents: 14150, platformFeeCents: 150, stripeId: `pi_${TAG}_round`, bookingId: round.id, actor: 'staff', at: at(D, 10) });
  const tomorrow = await bk(c.id, D1, { status: 'confirmed', ...holdOn('t') });
  await recordMove({ courseId: c.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1000, stripeId: `pi_${TAG}_t`, bookingId: tomorrow.id, actor: 'cron', at: at(D, 9) });

  const dNow = at(D, 18);
  const a = await allSegments(c.id, tz, one(D), one(D0), dNow);
  ok('Revenue today: $140, the hold left out', a.grossCents === 14000 && a.segments.teeCents === 14000, a);
  ok('…no refunds; How it was paid $140 by card', a.refundsCents === 0 && a.paid.onlineCents === 14000 && a.paid.readerCents + a.paid.cashCents + a.paid.otherCents === 0, a.paid);
  ok('…held $10 on its own line', JSON.stringify(a.held) === '{"takenCents":1000,"heldCents":1000,"givenBackCents":0,"keptCents":0}', a.held);
  const line = await todayVsAverage(c.id, tz, dNow);
  ok('Today so far: $140, held $10', line.todayNowCents === 14000 && line.held?.heldCents === 1000, { now: line.todayNowCents, held: line.held });
  ok('How it was paid (howPaid): $140', (await howPaid(c.id, tz, one(D))).totalCents === 14000);
  const head = await ledgerHeadline(c.id, one(D), dNow);
  ok('Analytics\' Revenue tile (and Home\'s Money strip) the same $140', head?.grossCents === 14000 && head.refundsCents === 0, head);
  const ld = await ledgerDays(c.id, D, D);
  const ledgerIn = ld!.days.reduce((x, d) => x + d.cardInCents + d.cashInCents + d.otherInCents, 0);
  ok('the Ledger is money that moved: $151.50 in (the hold and GreenReserve\'s part with it), unchanged', ledgerIn === 15150, ledgerIn);

  // Caddie's get_revenue_summary and the old assistant both read get_money.
  const owner = { courseId: c.id, timezone: tz, can: () => true };
  const gm = await runReadTool('get_money', { from: D, to: D }, owner);
  const m = JSON.parse(gm.content);
  ok('get_money: money in $140, nothing given back, held $10', !gm.isError && m.moneyIn === 140 && m.givenBack === 0 && m.held?.stillHeld === 10 && m.held?.holdsCharged === 10, m);
  ok('…no GreenReserve fee figure and no word about the fee', !('greenReserveFees' in m) && !/greenreserve/i.test(gm.content), gm.content.slice(0, 400));

  // ── Day D+1: checked in, the hold given back with the round paid ──
  await prisma.booking.update({ where: { id: tomorrow.id }, data: { status: 'completed', paymentStatus: 'paid', checkedInAt: at(D1, 10), paidAt: at(D1, 10) } });
  await recordMove({ courseId: c.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 1000, stripeId: `re_${TAG}_t`, bookingId: tomorrow.id, actor: 'staff', note: 'hold given back at check-in', at: at(D1, 10) });
  await recordMove({ courseId: c.id, what: 'round', direction: 'in', method: 'card', account: 'course', amountCents: 14300, platformFeeCents: 300, stripeId: `pi_${TAG}_t_round`, bookingId: tomorrow.id, actor: 'staff', at: at(D1, 10) });
  const b = await allSegments(c.id, tz, one(D1), one(D), at(D1, 18));
  ok('tomorrow: the round is revenue, the hold given back is no refund', b.grossCents === 14000 && b.refundsCents === 0 && b.netCents === 14000, b);
  ok('…the day before (for "vs the period before") is still $140', b.beforeGrossCents === 14000, b.beforeGrossCents);
  ok('…and nothing held tomorrow (it was charged the day before)', b.held.takenCents === 0, b.held);
  const a2 = await allSegments(c.id, tz, one(D), one(D0), at(D1, 18));
  ok('looking back at day D: still $140, the $10 now "held and given back"', a2.grossCents === 14000 && a2.refundsCents === 0 && a2.held.givenBackCents === 1000 && a2.held.heldCents === 0, a2.held);
  ok('Today so far on D+1: $140', (await todayVsAverage(c.id, tz, at(D1, 18))).todayNowCents === 14000);
  const both = await allSegments(c.id, tz, { from: D, to: D1 }, { from: addDaysStr(D, -2), to: D0 }, at(D1, 18));
  ok('both days together: $280, no refunds', both.grossCents === 28000 && both.refundsCents === 0, both);
  const gm2 = JSON.parse((await runReadTool('get_money', { from: D, to: D1 }, owner)).content);
  ok('get_money over both days: $280 in, nothing given back, $10 held and given back', gm2.moneyIn === 280 && gm2.givenBack === 0 && gm2.held.givenBackAtCheckIn === 10 && gm2.held.stillHeld === 0, gm2);

  // ── Kept holds count as revenue the day they were kept ──
  const k = await mk('b');
  // A no-show: the hold charged the day before (D0), the group marked a no-show on D.
  const ns = await bk(k.id, D, { status: 'confirmed', ...holdOn('ns'), cancellationFeeChargedAt: at(D0, 9), noShowAt: at(D, 20) });
  await recordMove({ courseId: k.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1000, stripeId: `pi_${TAG}_ns`, bookingId: ns.id, actor: 'cron', at: at(D0, 9) });
  const kD = await allSegments(k.id, tz, one(D), one(D0), at(D1, 12));
  ok('no-show: the kept hold is revenue on the day it was kept, as Tee times', kD.grossCents === 1000 && kD.segments.teeCents === 1000 && kD.held.takenCents === 0, kD);
  const kD0 = await allSegments(k.id, tz, one(D0), one(addDaysStr(D0, -1)), at(D1, 12));
  ok('…not on the day it was charged, which says it was kept', kD0.grossCents === 0 && kD0.held.keptCents === 1000 && kD0.held.heldCents === 0, kD0.held);
  ok('…and Today so far on the day kept has it, at the mark', (await todayVsAverage(k.id, tz, at(D, 21))).todayNowCents === 1000 && (await todayVsAverage(k.id, tz, at(D, 19))).todayNowCents === 0);
  // "Undo no-show" before midnight: held again, not revenue.
  await prisma.booking.update({ where: { id: ns.id }, data: { noShowAt: null } });
  ok('undo no-show: no longer kept, so no longer revenue', (await allSegments(k.id, tz, one(D), one(D0), at(D1, 12))).grossCents === 0);
  await prisma.booking.update({ where: { id: ns.id }, data: { noShowAt: at(D, 20) } });
  // A late cancel on D+1: the hold charged by the cron that morning, cancelled that afternoon.
  const late = await bk(k.id, addDaysStr(D1, 1), { status: 'cancelled', ...holdOn('late'), cancellationFeeChargedAt: at(D1, 9), cancelledAt: at(D1, 15) });
  await recordMove({ courseId: k.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1000, stripeId: `pi_${TAG}_late`, bookingId: late.id, actor: 'cron', at: at(D1, 9) });
  const kD1 = await allSegments(k.id, tz, one(D1), one(D), at(D1, 18));
  ok('late cancel: kept, revenue that day; How it was paid has it', kD1.grossCents === 1000 && kD1.paid.onlineCents === 1000 && kD1.held.keptCents === 1000, kD1);
  // The course calls a round off (weather): the hold is given back, the booking says refunded. Never revenue or a refund.
  const off = await bk(k.id, D1, { status: 'cancelled', paymentStatus: 'refunded', cancellationFeeChargeId: `pi_${TAG}_off`, cancellationFeeChargedAt: at(D1, 8), cancelledAt: at(D1, 11) });
  await recordMove({ courseId: k.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1000, stripeId: `pi_${TAG}_off`, bookingId: off.id, actor: 'cron', at: at(D1, 8) });
  await recordMove({ courseId: k.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 1000, stripeId: `re_${TAG}_off`, bookingId: off.id, actor: 'staff', at: at(D1, 11) });
  const kD1b = await allSegments(k.id, tz, one(D1), one(D), at(D1, 18));
  ok('a called-off round: its hold is neither revenue nor a refund', kD1b.grossCents === 1000 && kD1b.refundsCents === 0 && kD1b.held.givenBackCents === 1000, kD1b);
  // Another course's rows are never read.
  ok('another course sees none of it', (await allSegments(c.id, tz, one(D1), one(D), at(D1, 18))).held.keptCents === 0);

  // ── Final review 2026-12-08, finding 1: a late-arrival split (PARTIAL-1) ──
  // $40 hold on a 4-ball charged on D (one in row, on the booker's booking, under the charge pi_g). On D+1 two check in
  // ($20 back on the booker's id); the two late arrivals were split off with the same charge and a $20 share.
  const splitCase = async (n: string, arrivalsShow: boolean) => {
    const s = await mk(n);
    const charge = `pi_${TAG}_${n}_g`;
    const hold = { paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: charge, cancellationFeeChargedAt: at(D, 9) };
    const p = await bk(s.id, D1, { status: 'completed', paymentStatus: 'paid', checkedInAt: at(D1, 10), cancellationFeeChargeId: charge, cancellationFeeChargedAt: at(D, 9), cancellationFeeTotal: 2000, players: 2 });
    const kid = await prisma.booking.create({ data: { teeTimeId: p.teeTimeId, courseId: s.id, splitFromId: p.id, golferName: 'G · late', golferEmail: `${TAG}+${n}k@noemail.greenreserve.app`, players: 2,
      greenFeeTotal: 14000, cartFeeTotal: 0, accessFeeTotal: 300, totalAmount: 14300, lateFeeTimingAtBooking: 'hold_at_cutoff', cancellationFeeTotal: 2000,
      ...hold, ...(arrivalsShow ? { status: 'completed', paymentStatus: 'paid', checkedInAt: at(D1, 11) } : { status: 'confirmed', noShowAt: at(D1, 20) }) } });
    await recordMove({ courseId: s.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 4000, stripeId: charge, bookingId: p.id, actor: 'cron', at: at(D, 9) });
    await recordMove({ courseId: s.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 2000, stripeId: `re_${TAG}_${n}_p`, bookingId: p.id, actor: 'staff', note: 'hold given back at check-in', at: at(D1, 10) });
    if (arrivalsShow) await recordMove({ courseId: s.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 2000, stripeId: `re_${TAG}_${n}_k`, bookingId: kid.id, actor: 'staff', note: 'hold given back at check-in', at: at(D1, 11) });
    return s;
  };
  const sNo = await splitCase('sn', false);
  const snD = await allSegments(sNo.id, tz, one(D), one(D0), at(D1, 22));
  ok('split hold, late arrivals no-show: the day charged says $20 kept, $20 given back, nothing still held', JSON.stringify(snD.held) === '{"takenCents":4000,"heldCents":0,"givenBackCents":2000,"keptCents":2000}' && snD.grossCents === 0, snD.held);
  const snD1 = await allSegments(sNo.id, tz, one(D1), one(D), at(D1, 22));
  ok('…their $20 share is revenue on the day they were marked, no refund', snD1.grossCents === 2000 && snD1.segments.teeCents === 2000 && snD1.refundsCents === 0, snD1);
  const gmSn = JSON.parse((await runReadTool('get_money', { from: D, to: D1 }, { courseId: sNo.id, timezone: tz, can: () => true })).content);
  ok('…get_money: $20 in, nothing still held', gmSn.moneyIn === 20 && gmSn.held.stillHeld === 0 && gmSn.held.kept === 20 && gmSn.held.givenBackAtCheckIn === 20, gmSn);
  const sIn = await splitCase('si', true);
  const siD = await allSegments(sIn.id, tz, { from: D, to: D1 }, { from: addDaysStr(D, -2), to: D0 }, at(D1, 22));
  ok('split hold, everyone checks in: nothing kept, $40 given back, nothing still held, no revenue and no refund', JSON.stringify(siD.held) === '{"takenCents":4000,"heldCents":0,"givenBackCents":4000,"keptCents":0}' && siD.grossCents === 0 && siD.refundsCents === 0, siD.held);
  const gmSi = JSON.parse((await runReadTool('get_money', { from: D, to: D1 }, { courseId: sIn.id, timezone: tz, can: () => true })).content);
  ok('…get_money: nothing still held', gmSi.held.stillHeld === 0 && gmSi.moneyIn === 0, gmSi);

  // ── Second final review: the late arrivals' kept $20 refunded in Stripe on D+2, mirrored under the booker's id ──
  const sMir = await splitCase('sm', false);
  const smP = await prisma.booking.findFirst({ where: { courseId: sMir.id, splitFromId: null }, select: { id: true } });
  await recordMove({ courseId: sMir.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 2000, stripeId: `re_${TAG}_sm_stripe`, bookingId: smP!.id, actor: 'stripe', note: 'refunded in Stripe', at: at(addDaysStr(D1, 1), 11) });
  const smD1 = await allSegments(sMir.id, tz, one(D1), one(D), at(addDaysStr(D1, 1), 18));
  const smD2 = await allSegments(sMir.id, tz, one(addDaysStr(D1, 1)), one(D1), at(addDaysStr(D1, 1), 18));
  const smD = await allSegments(sMir.id, tz, one(D), one(D0), at(addDaysStr(D1, 1), 18));
  ok('split hold kept by the late arrivals, then refunded in Stripe: $20 revenue the day kept', smD1.grossCents === 2000 && smD1.refundsCents === 0, smD1);
  ok('…a $20 refund on the refund day', smD2.grossCents === 0 && smD2.refundsCents === 2000, smD2);
  ok('…and the day charged: $20 kept, $20 given back, nothing held', JSON.stringify(smD.held) === '{"takenCents":4000,"heldCents":0,"givenBackCents":2000,"keptCents":2000}', smD.held);

  // ── Third final review, probe 1: $40 hold; pay-separately split gives $10 back on the booker (share now $30), then a
  // late-arrival split (booker $20 / child $10, same charge); the booker checks in ($20 back); the child no-shows. ──
  const p1c = await mk('p1');
  const g1 = `pi_${TAG}_p1_g`;
  const p1 = await bk(p1c.id, D1, { status: 'completed', paymentStatus: 'paid', checkedInAt: at(D1, 11.5), cancellationFeeChargeId: g1, cancellationFeeChargedAt: at(D, 9), cancellationFeeTotal: 2000 });
  await bk(p1c.id, D1, { status: 'confirmed', splitFromId: p1.id, paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: g1, cancellationFeeChargedAt: at(D, 9), cancellationFeeTotal: 1000, noShowAt: at(D1, 20) });
  await recordMove({ courseId: p1c.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 4000, stripeId: g1, bookingId: p1.id, actor: 'cron', at: at(D, 9) });
  await recordMove({ courseId: p1c.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 1000, stripeId: `re_${TAG}_p1_split`, bookingId: p1.id, actor: 'staff', note: 'hold share given back — players split off to pay on their own', at: at(D1, 10) });
  await recordMove({ courseId: p1c.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 2000, stripeId: `re_${TAG}_p1_ci`, bookingId: p1.id, actor: 'staff', note: 'hold given back at check-in', at: at(D1, 11.5) });
  const p1D1 = await allSegments(p1c.id, tz, one(D1), one(D), at(D1, 23));
  const p1D = await allSegments(p1c.id, tz, one(D), one(D0), at(D1, 23));
  ok('probe 1: the child\'s no-show keeps the $10 left on the charge', p1D1.grossCents === 1000 && p1D1.refundsCents === 0, p1D1);
  ok('…and the day charged: $10 kept, $30 given back, nothing held', JSON.stringify(p1D.held) === '{"takenCents":4000,"heldCents":0,"givenBackCents":3000,"keptCents":1000}', p1D.held);

  // ── Probe 2: $60 hold, booker $20 back at check-in, late-arrival parts a and b $20 each, $40 refunded in Stripe on the
  // booker at 15:00, both no-show at 20:00: nothing left on the charge, nothing kept. ──
  const p2c = await mk('p2');
  const g2 = `pi_${TAG}_p2_g`;
  const p2 = await bk(p2c.id, D1, { status: 'completed', paymentStatus: 'paid', checkedInAt: at(D1, 10), cancellationFeeChargeId: g2, cancellationFeeChargedAt: at(D, 9), cancellationFeeTotal: 2000 });
  for (const k of ['a', 'b']) await bk(p2c.id, D1, { status: 'confirmed', splitFromId: p2.id, golferName: `G ${k}`, paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: g2, cancellationFeeChargedAt: at(D, 9), cancellationFeeTotal: 2000, noShowAt: at(D1, 20) });
  await recordMove({ courseId: p2c.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 6000, stripeId: g2, bookingId: p2.id, actor: 'cron', at: at(D, 9) });
  await recordMove({ courseId: p2c.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 2000, stripeId: `re_${TAG}_p2_ci`, bookingId: p2.id, actor: 'staff', note: 'hold given back at check-in', at: at(D1, 10) });
  await recordMove({ courseId: p2c.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 4000, stripeId: `re_${TAG}_p2_stripe`, bookingId: p2.id, actor: 'stripe', note: 'refunded in Stripe', at: at(D1, 15) });
  const p2D1 = await allSegments(p2c.id, tz, one(D1), one(D), at(D1, 23));
  const p2D = await allSegments(p2c.id, tz, one(D), one(D0), at(D1, 23));
  ok('probe 2: nothing left on the charge when they no-showed: no revenue, no refund', p2D1.grossCents === 0 && p2D1.refundsCents === 0, p2D1);
  ok('…and the day charged: $60 given back, nothing kept or held', JSON.stringify(p2D.held) === '{"takenCents":6000,"heldCents":0,"givenBackCents":6000,"keptCents":0}', p2D.held);

  // ── Fourth final review: marked a no-show on D+1 at 11:05, the cutoff cron charges the hold at 12:00 ──
  const lcc = await mk('lc');
  const lcB = await bk(lcc.id, D1, { status: 'confirmed', ...holdOn('lcl'), cancellationFeeChargedAt: at(D1, 12), noShowAt: at(D1, 11 + 5 / 60) });
  await recordMove({ courseId: lcc.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1000, stripeId: `pi_${TAG}_lcl`, bookingId: lcB.id, actor: 'cron', at: at(D1, 12) });
  const lcD1 = await allSegments(lcc.id, tz, one(D1), one(D), at(D1, 23));
  ok('no-show marked, hold charged after it: $10 revenue on the charge\'s day, nothing held', lcD1.grossCents === 1000 && JSON.stringify(lcD1.held) === '{"takenCents":1000,"heldCents":0,"givenBackCents":0,"keptCents":1000}', lcD1);

  // ── Kept on a late cancel on D+1, a dispute lost on D+2 (out), won on D+3 (reinstated: in) ──
  const dpc = await mk('dp');
  const dpB = await bk(dpc.id, addDaysStr(D1, 1), { status: 'cancelled', ...holdOn('dpl'), cancellationFeeChargedAt: at(D1, 9), cancelledAt: at(D1, 15) });
  await recordMove({ courseId: dpc.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1000, stripeId: `pi_${TAG}_dpl`, bookingId: dpB.id, actor: 'cron', at: at(D1, 9) });
  await recordMove({ courseId: dpc.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 1000, stripeId: `du_${TAG}_dp:withdrawn`, bookingId: dpB.id, actor: 'stripe', note: 'disputed: fraudulent', at: at(addDaysStr(D1, 1), 10) });
  await recordMove({ courseId: dpc.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1000, stripeId: `du_${TAG}_dp:reinstated`, bookingId: dpB.id, actor: 'stripe', note: 'dispute won — money back', at: at(addDaysStr(D1, 2), 10) });
  const dpAll = await allSegments(dpc.id, tz, { from: D1, to: addDaysStr(D1, 2) }, { from: addDaysStr(D, -2), to: D }, at(addDaysStr(D1, 2), 18));
  const dpLoss = await allSegments(dpc.id, tz, one(addDaysStr(D1, 1)), one(D1), at(addDaysStr(D1, 2), 18));
  const dpWin = await allSegments(dpc.id, tz, one(addDaysStr(D1, 2)), one(addDaysStr(D1, 1)), at(addDaysStr(D1, 2), 18));
  ok('kept, dispute lost, then won: −$10 on the loss day, +$10 on the reinstatement day', dpLoss.refundsCents === 1000 && dpLoss.grossCents === 0 && dpWin.grossCents === 1000 && dpWin.refundsCents === 0, { dpLoss, dpWin });
  ok('…net $10 kept over the three days, nothing held', dpAll.netCents === 1000 && JSON.stringify(dpAll.held) === '{"takenCents":1000,"heldCents":0,"givenBackCents":0,"keptCents":1000}', dpAll.held);

  // ── The held line with a dispute won back (follow-up to the final review 2026-12-08): the reinstatement (the
  // webhook's mirrorMove row keyed "<dispute>:reinstated") is money returning, never a new hold taken. Revenue as before.
  // (a) $10 hold charged D+1 09:00, a dispute lost at 12:00, the late cancel at 15:00 (nothing left to keep), won D+2.
  const D2 = addDaysStr(D1, 1);
  const dac = await mk('da');
  const daB = await bk(dac.id, D2, { status: 'cancelled', ...holdOn('dal'), cancellationFeeChargedAt: at(D1, 9), cancelledAt: at(D1, 15) });
  await recordMove({ courseId: dac.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1000, stripeId: `pi_${TAG}_dal`, bookingId: daB.id, actor: 'cron', at: at(D1, 9) });
  await recordMove({ courseId: dac.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 1000, stripeId: `du_${TAG}_da:withdrawn`, bookingId: daB.id, actor: 'stripe', note: 'disputed: fraudulent', at: at(D1, 12) });
  await recordMove({ courseId: dac.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1000, stripeId: `du_${TAG}_da:reinstated`, bookingId: daB.id, actor: 'stripe', note: 'dispute won — money back', at: at(D2, 10) });
  const daD1 = await allSegments(dac.id, tz, one(D1), one(D), at(D2, 18));
  const daD2 = await allSegments(dac.id, tz, one(D2), one(D1), at(D2, 18));
  ok('(a) dispute lost before the cancel, then won: the day charged says $10 taken (not $20), $10 kept, nothing given back or held', JSON.stringify(daD1.held) === '{"takenCents":1000,"heldCents":0,"givenBackCents":0,"keptCents":1000}', daD1.held);
  ok('(a) …Revenue as before: nothing on D+1 (nothing left at the cancel), $10 on the reinstatement day, no refund', daD1.grossCents === 0 && daD1.refundsCents === 0 && daD2.grossCents === 1000 && daD2.refundsCents === 0, { daD1, daD2 });
  const daAll = await allSegments(dac.id, tz, { from: D1, to: D2 }, { from: D0, to: D }, at(D2, 18));
  ok('(a) …the reinstatement day takes no hold, and both days together: $10 taken, $10 kept, nothing given back (not "$10 held and given back")', daD2.held.takenCents === 0
    && JSON.stringify(daAll.held) === '{"takenCents":1000,"heldCents":0,"givenBackCents":0,"keptCents":1000}' && daAll.grossCents === 1000 && daAll.refundsCents === 0, daAll.held);
  // (b) $60 hold charged D on the booker pb, split three ways ($20 each); ab no-shows D+1 11:00; a dispute over the whole
  // $60 lost D+1 13:00 (under the booker), won D+2 10:00; pb and bb have not checked in.
  const dbc = await mk('db');
  const gB = `pi_${TAG}_db_g`;
  const pb = await bk(dbc.id, D2, { status: 'confirmed', paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: gB, cancellationFeeChargedAt: at(D, 9), cancellationFeeTotal: 2000 });
  await bk(dbc.id, D1, { status: 'confirmed', splitFromId: pb.id, golferName: 'G ab', paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: gB, cancellationFeeChargedAt: at(D, 9), cancellationFeeTotal: 2000, noShowAt: at(D1, 11) });
  await bk(dbc.id, D2, { status: 'confirmed', splitFromId: pb.id, golferName: 'G bb', paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: gB, cancellationFeeChargedAt: at(D, 9), cancellationFeeTotal: 2000 });
  await recordMove({ courseId: dbc.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 6000, stripeId: gB, bookingId: pb.id, actor: 'cron', at: at(D, 9) });
  await recordMove({ courseId: dbc.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 6000, stripeId: `du_${TAG}_db:withdrawn`, bookingId: pb.id, actor: 'stripe', note: 'disputed: fraudulent', at: at(D1, 13) });
  await recordMove({ courseId: dbc.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 6000, stripeId: `du_${TAG}_db:reinstated`, bookingId: pb.id, actor: 'stripe', note: 'dispute won — money back', at: at(D2, 10) });
  const dbD = await allSegments(dbc.id, tz, one(D), one(D0), at(D2, 18));
  ok('(b) dispute over a whole split charge before the others check in: $60 taken (not $100), $20 kept, $40 still held (not $20)', JSON.stringify(dbD.held) === '{"takenCents":6000,"heldCents":4000,"givenBackCents":0,"keptCents":2000}' && dbD.grossCents === 0, dbD.held);
  const dbD1 = await allSegments(dbc.id, tz, one(D1), one(D), at(D2, 18));
  const dbD2 = await allSegments(dbc.id, tz, one(D2), one(D1), at(D2, 18));
  ok('(b) …Revenue as before: +$20 and −$20 on D+1, +$20 on D+2', dbD1.grossCents === 2000 && dbD1.refundsCents === 2000 && dbD2.grossCents === 2000 && dbD2.refundsCents === 0, { dbD1, dbD2 });
  const dbAll = await allSegments(dbc.id, tz, { from: D, to: D2 }, { from: addDaysStr(D, -3), to: D0 }, at(D2, 18));
  ok('(b) …the reinstatement day takes no hold, and D..D+2 together: $60 taken (not $100), $40 still held (not $20), $20 kept', dbD2.held.takenCents === 0
    && JSON.stringify(dbAll.held) === '{"takenCents":6000,"heldCents":4000,"givenBackCents":0,"keptCents":2000}' && dbAll.grossCents === 4000 && dbAll.refundsCents === 2000, dbAll.held);
  const gmDb = JSON.parse((await runReadTool('get_money', { from: D, to: D2 }, { courseId: dbc.id, timezone: tz, can: () => true })).content);
  ok('(b) …get_money: $40 still held, $20 kept, nothing given back at check-in', gmDb.held.stillHeld === 40 && gmDb.held.kept === 20 && gmDb.held.givenBackAtCheckIn === 0 && gmDb.held.holdsCharged === 60, gmDb);

  // ── Second final review: marked a no-show on D+1, then cancelled with the fee waived (hold given back at the cancel) ──
  const nw = await mk('nw');
  const nwB = await bk(nw.id, D1, { status: 'cancelled', ...holdOn('nw'), paymentStatus: 'refunded', noShowAt: at(D1, 20), cancelledAt: at(D1, 21) });
  await recordMove({ courseId: nw.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1000, stripeId: `pi_${TAG}_nw`, bookingId: nwB.id, actor: 'cron', at: at(D, 9) });
  await recordMove({ courseId: nw.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 1000, stripeId: `re_${TAG}_nw`, bookingId: nwB.id, actor: 'staff', note: 'fee waived on cancel', at: new Date(at(D1, 21).getTime() - 1000) });
  const nwD1 = await allSegments(nw.id, tz, one(D1), one(D), at(D1, 23));
  ok('marked a no-show then cancelled with the fee waived: no revenue, no refund (a cancellation, NS-DEF)', nwD1.grossCents === 0 && nwD1.refundsCents === 0, nwD1);

  // ── Finding 2: a hold kept on a late cancel on D+1, then refunded on D+3 (staff "Refund fee": the booking now says
  // 'refunded', a hold row out). D+1 keeps its $10 of revenue; D+3 has a $10 refund. ──
  const D3 = addDaysStr(D, 3);
  const r = await mk('r');
  const lc = await bk(r.id, addDaysStr(D1, 1), { status: 'cancelled', ...holdOn('rlc'), cancellationFeeChargedAt: at(D1, 9), cancelledAt: at(D1, 15) });
  await recordMove({ courseId: r.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1000, stripeId: `pi_${TAG}_rlc`, bookingId: lc.id, actor: 'cron', at: at(D1, 9) });
  const beforeRefund = await allSegments(r.id, tz, one(D1), one(D), at(D1, 18));
  ok('late cancel on D+1: $10 revenue', beforeRefund.grossCents === 1000, beforeRefund);
  await prisma.booking.update({ where: { id: lc.id }, data: { paymentStatus: 'refunded', cancellationFeeApplies: false } });
  await recordMove({ courseId: r.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 1000, stripeId: `re_${TAG}_rlc`, bookingId: lc.id, actor: 'staff', note: 'changed my mind', at: at(D3, 11) });
  const rD1 = await allSegments(r.id, tz, one(D1), one(D), at(D3, 18));
  ok('refunded on D+3: D+1 still has its $10 revenue (kept before it went back)', rD1.grossCents === 1000 && rD1.refundsCents === 0 && rD1.held.keptCents === 1000, rD1);
  const rD3 = await allSegments(r.id, tz, one(D3), one(addDaysStr(D3, -1)), at(D3, 18));
  ok('…and D+3 shows a $10 refund', rD3.grossCents === 0 && rD3.refundsCents === 1000 && rD3.netCents === -1000, rD3);
  ok('…How it was paid on D+3 is −$10 (the refund, by card)', (await howPaid(r.id, tz, one(D3))).onlineCents === -1000);
  const gmR = JSON.parse((await runReadTool('get_money', { from: D1, to: D3 }, { courseId: r.id, timezone: tz, can: () => true })).content);
  ok('…get_money over D+1..D+3: $10 in, $10 given back', gmR.moneyIn === 10 && gmR.givenBack === 10 && gmR.net === 0, gmR);

  // ── Finding 4: admin Business "No-show & late fees for courses", the route itself ──
  // Its figure over the last 3 months, read before and after a course with a held, a given-back, a kept and a
  // split hold; the change is only the kept money. A test course's kept hold never counts.
  // The courses above already carry kept holds: course b ($10 no-show, $10 late cancel), sn ($20), r ($10 then −$10).
  const bizAll = await biz();
  ok('admin Business (the route): kept holds only — b $20, the split no-show $20, probe 1 $10, the late-charged no-show $10, the won dispute $10 − $10 + $10, the dispute lost before the cancel and won $10, the disputed split $20 − $20 + $20, r $10 − $10, the Stripe-refunded split $20 − $20; held, given back, split check-ins and probe 2 $0', bizAll - biz0 === 10000, { biz0, bizAll });
  const z = await mk('z');
  const zHeld = await bk(z.id, D1, { status: 'confirmed', ...holdOn('zh') });
  await recordMove({ courseId: z.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1000, stripeId: `pi_${TAG}_zh`, bookingId: zHeld.id, actor: 'cron', at: at(D, 9) });
  const zBack = await bk(z.id, D1, { status: 'completed', paymentStatus: 'paid', checkedInAt: at(D1, 10), cancellationFeeChargeId: `pi_${TAG}_zb` });
  await recordMove({ courseId: z.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1000, stripeId: `pi_${TAG}_zb`, bookingId: zBack.id, actor: 'cron', at: at(D, 9) });
  await recordMove({ courseId: z.id, what: 'hold', direction: 'out', method: 'card', account: 'course', amountCents: 1000, stripeId: `re_${TAG}_zb`, bookingId: zBack.id, actor: 'staff', at: at(D1, 10) });
  ok('…a held hold and one given back add nothing', (await biz()) === bizAll);
  const zKept = await bk(z.id, D1, { status: 'confirmed', ...holdOn('zk'), noShowAt: at(D1, 20) });
  await recordMove({ courseId: z.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 1500, stripeId: `pi_${TAG}_zk`, bookingId: zKept.id, actor: 'cron', at: at(D, 9) });
  ok('…a kept hold adds its $15', (await biz()) === bizAll + 1500);
  const zt = await prisma.course.create({ data: { name: 'Holds test course', slug: `${TAG}-zt`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '9', holes: 18, timezone: tz, cancellationHours: 24, isTest: true } });
  const ztKept = await bk(zt.id, D1, { status: 'confirmed', ...holdOn('ztk'), noShowAt: at(D1, 20) });
  await recordMove({ courseId: zt.id, what: 'hold', direction: 'in', method: 'card', account: 'course', amountCents: 5000, stripeId: `pi_${TAG}_ztk`, bookingId: ztKept.id, actor: 'cron', at: at(D, 9) });
  ok('…a test course\'s kept hold never counts', (await biz()) === bizAll + 1500);

  // ── Wiring ──
  const tools = readFileSync('src/lib/birdie/tools.ts', 'utf8');
  const code = tools.slice(tools.indexOf('async function getAnalytics'), tools.indexOf('async function getPayouts')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  ok('get_money and get_analytics say nothing about GreenReserve\'s fee (code, comments aside)', !/greenReserveFees|GreenReserve fees|GreenReserve's fee/.test(code));
  const bizSrc = readFileSync('src/app/api/admin/business/route.ts', 'utf8');
  ok('admin "No-show & late fees" reads holds by the Revenue rule only (holdsIn), never in SQL', bizSrc.includes('holdsIn({ realCourses: true }, cur.start, now)') && !/m\."what" IN \([^)]*'hold'/.test(bizSrc));

  await cleanup();
  await prisma.$disconnect();
  if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
  console.log('\nall passed');
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
