// Revenue page (Cam 2026-11-15): the pure parts of lib/revenue-extras — today against the
// 30-day average by time of day, Food & beverage, how it was paid, and the per-payment
// Stripe difference. Pure. Run: npx tsx scripts/revenue-extras-test.ts
import { allOf, splitOf, splitBy, lineOf, isFnb, fnbPart, howPaidOf, diffItems, segmentsOf, localDayMinute, holdsOf, holdKept, keptAt, type Side, type HoldBooking } from '../src/lib/revenue-extras';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };

// ── The line ──
const today = '2026-11-15';
const moves = [
  { day: today, minute: 400, cents: 5000 }, { day: today, minute: 700, cents: 3000 },
  { day: '2026-11-14', minute: 380, cents: 3000 }, { day: '2026-11-13', minute: 380, cents: 6000 },
  { day: '2026-11-13', minute: 900, cents: 9000 },
  { day: '2026-10-01', minute: 380, cents: 99_999 }, // before the window: never counted
];
const L = lineOf(moves, today, 30, 610);
const at = (m: number) => L.points.find(p => p.minute === m)!;
ok('points every 30 minutes from 6 AM to 8 PM', L.points.length === 29 && L.points[0].minute === 360 && L.points[28].minute === 1200);
ok('today is cumulative so far', at(390).todayCents === 0 && at(420).todayCents === 5000 && at(600).todayCents === 5000, L.points.slice(0, 10));
ok('today is null after the clock', at(630).todayCents === null && at(1200).todayCents === null);
ok('today now counts up to the current minute', L.todayNowCents === 5000);
ok('average is cumulative, over the days covered', at(390).avgCents === 300 && at(900).avgCents === 600, [at(390), at(900)]);
ok('average now', L.avgNowCents === 300);
ok('a payment outside the window is never counted', at(1200).avgCents === 600);
const L3 = lineOf(moves, today, 3, 610);
ok('a course live 3 days averages over 3, not 30', L3.days === 3 && L3.points.find(p => p.minute === 390)!.avgCents === 3000, L3.points[1]);
const L0 = lineOf(moves, today, 0, 610);
ok('first day: no average, today still drawn', L0.avgNowCents === 0 && L0.todayNowCents === 5000);

// ── Course-local day and minute (one cached formatter) ──
const dm = localDayMinute('America/New_York', new Date('2026-11-01T06:30:00Z'));
ok('fall-back day: 1:30 AM EST is minute 90 of Nov 1', dm.day === '2026-11-01' && dm.minute === 90, dm);
const dm2 = localDayMinute('America/New_York', new Date('2026-11-15T04:59:00Z'));
ok('just before local midnight is the day before, minute 1439', dm2.day === '2026-11-14' && dm2.minute === 1439, dm2);

// ── Segments ──
const sg = segmentsOf({ collectedCents: 10000, cartCents: 2000, lateFeesKeptCents: 1000, walkUpCents: 5000, shopOnRoundsCents: 1000, eventCents: 3000 }, 2500);
ok('tee is rounds kept less carts plus late fees', sg.teeCents === 9000);
ok('shop is walk-up and items on rounds less F&B', sg.shopCents === 3500 && sg.fnbCents === 2500);
ok('the total is the segments’ sum, not collectedCents', sg.totalCents === 9000 + 2000 + 3500 + 3000 + 2500);

// ── Food & beverage ──
ok('food tax category is F&B', isFnb('food', ''));
ok('soft drinks, water, snacks, candy are F&B', ['soda', 'water', 'snack', 'candy'].every(t => isFnb(t, 'Misc')));
ok('a "Drinks" shop category is F&B even taxed as general', isFnb('general', 'Drinks'));
ok('"Halfway house" and "F&B" categories are F&B', isFnb('general', 'Halfway house') && isFnb('general', 'F&B'));
ok('balls and apparel are not', !isFnb('general', 'Balls') && !isFnb('clothing', 'Apparel'));
ok('a missing item (deleted) is not F&B', !isFnb(null, null));
ok('F&B part follows the lines’ gross share', fnbPart(900, [{ cents: 600, fnb: true }, { cents: 300, fnb: false }]) === 600);
ok('a sale refunded down scales the F&B part', fnbPart(450, [{ cents: 600, fnb: true }, { cents: 300, fnb: false }]) === 300);
ok('nothing kept → no F&B', fnbPart(0, [{ cents: 600, fnb: true }]) === 0);
ok('no lines → no F&B', fnbPart(500, []) === 0);

// ── How it was paid ──
const hp = howPaidOf([
  { method: 'card', direction: 'in', amountCents: 5150, platformFeeCents: 150 },
  { method: 'card', direction: 'in', amountCents: 2000, platformFeeCents: 0 },
  { method: 'card', direction: 'out', amountCents: 2000, platformFeeCents: 0 },
  { method: 'card_present', direction: 'in', amountCents: 2000, platformFeeCents: 0 },
  { method: 'cash', direction: 'in', amountCents: 1000, platformFeeCents: 0 },
  { method: 'other', direction: 'in', amountCents: 500, platformFeeCents: 0 },
]);
ok('online is card not at a reader, less GreenReserve’s fee and less what went back', hp.onlineCents === 5000);
ok('reader, cash and other each their own', hp.readerCents === 2000 && hp.cashCents === 1000 && hp.otherCents === 500);
ok('the total adds up', hp.totalCents === 8500);

// ── Every segment by payment day ──
{
  const r = (day: string, minute: number, method: string, amountCents: number, direction = 'in', platformFeeCents = 0, split: Record<string, number> = { teeCents: amountCents - platformFeeCents }) => ({ day, minute, method, direction, amountCents, platformFeeCents, split });
  const A = allOf([
    r('2026-11-09', 8 * 60 + 5, 'card', 5150, 'in', 150, { teeCents: 4000, cartCents: 1000 }), r('2026-11-09', 9 * 60, 'cash', 1000, 'in', 0, { fnbCents: 1000 }),
    r('2026-11-10', 14 * 60, 'card_present', 2000, 'in', 0, { shopCents: 2000 }), r('2026-11-10', 15 * 60, 'card', 500, 'out', 0, {}),
    r('2026-11-15', 7 * 60, 'cash', 700, 'in', 0, { duesCents: 700 }), r('2026-11-01', 7 * 60, 'cash', 99_999),
  ], { from: '2026-11-09', to: '2026-11-15' }, '2026-11-15', 4200);
  ok('Revenue is money in, the course’s part; refunds their own line; net after', A.grossCents === 5000 + 1000 + 2000 + 700 && A.refundsCents === 500 && A.netCents === A.grossCents - 500, A);
  const segSum = Object.values(A.segments).reduce((x, y) => x + y, 0), paidSum = Object.values(A.paid).reduce((x, y) => x + y, 0);
  ok('what was sold and how it was paid both add up to Revenue', segSum === A.grossCents && paidSum === A.grossCents, [A.segments, A.paid]);
  ok('…by segment, dues included', A.segments.teeCents === 4000 && A.segments.cartCents === 1000 && A.segments.fnbCents === 1000 && A.segments.shopCents === 2000 && A.segments.duesCents === 700);
  ok('a week by day, money in, oldest first', A.bucket === 'day' && A.series.length === 7 && A.series[0].cents === 6000 && A.series[1].cents === 2000, A.series);
  ok('by weekday leaves today out', A.byDow[0].days === 0 && A.byDow[0].cents === 0 && A.byDow[1].days === 1 && A.byDow[1].cents === 6000, A.byDow);
  ok('by hour of payment, money in', JSON.stringify(A.byHour) === JSON.stringify([{ hour: 7, cents: 700 }, { hour: 8, cents: 5000 }, { hour: 9, cents: 1000 }, { hour: 14, cents: 2000 }]), A.byHour);
  ok('the period before is passed through', A.beforeGrossCents === 4200);
  const F = allOf([r('2026-11-16', 600, 'cash', 100)], { from: '2026-11-09', to: '2026-11-22' }, '2026-11-15', 0);
  ok('days still to come never dilute a weekday average', F.byDow.every(x => x.days <= 1) && F.byDow[1].days === 1 && F.byDow[1].cents === 0, F.byDow);
  const W = allOf([], { from: '2026-08-01', to: '2026-11-15' }, '2026-11-15', 0);
  ok('a long range is by Monday-start week', W.bucket === 'week' && W.series[0].key === '2026-07-27' && W.series.every(x => dowOf(x.key) === 1), W.series.slice(0, 2));

  // What one row was for.
  const bk = { greenFeeTotal: 8000, cartFeeTotal: 2000, rangeBallsTotal: 0, shopTaxCents: 60, shopItems: [{ unitPriceCents: 500, quantity: 2, taxCategory: 'general', shopItem: { category: 'Drinks' } }, { unitPriceCents: 1000, quantity: 1, taxCategory: 'general', shopItem: { category: 'Balls' } }] };
  const sp = splitOf({ what: 'round', direction: 'in', amountCents: 12360, platformFeeCents: 300, bookingId: 'b', saleId: null }, bk, undefined);
  ok('a round splits by its booking: tee, cart, F&B and shop with their tax', sp.teeCents === 8000 && sp.cartCents === 2000 && sp.fnbCents === 1030 && sp.shopCents === 1030, sp);
  const part = splitOf({ what: 'round', direction: 'in', amountCents: 5000, platformFeeCents: 0, bookingId: 'b', saleId: null }, bk, undefined);
  ok('a part payment splits in proportion and adds up exactly', Object.values(part).reduce((x, y) => x + (y ?? 0), 0) === 5000, part);
  const sl = splitOf({ what: 'shop', direction: 'in', amountCents: 3240, platformFeeCents: 0, bookingId: null, saleId: 's' }, undefined, { taxCents: 240, lines: [
    { unitPriceCents: 1000, quantity: 1, returnedQty: 0, bookingId: null, shopItem: { category: 'Food', taxCategory: 'food' } },
    { unitPriceCents: 2000, quantity: 1, returnedQty: 0, bookingId: null, shopItem: { category: 'Balls', taxCategory: 'general' } }] });
  ok('a register sale splits by its lines, tax with them', sl.fnbCents === 1080 && sl.shopCents === 2160, sl);
  // The real register shape (final review): a $50 round and a $5 hot dog on one sale are two ledger rows — the round
  // (split by its booking) and the items only ($5.33 with tax). The shop row never carries the round's money.
  const regSale = { taxCents: 33, lines: [{ unitPriceCents: 5000, quantity: 1, returnedQty: 0, bookingId: 'b', shopItem: null }, { unitPriceCents: 500, quantity: 1, returnedQty: 0, bookingId: null, shopItem: { category: 'Grill', taxCategory: 'food' } }] };
  const regShop = splitOf({ what: 'shop', direction: 'in', amountCents: 533, platformFeeCents: 0, bookingId: null, saleId: 's' }, undefined, regSale);
  ok('a register sale with a round: the items row is all F&B, no tee', regShop.fnbCents === 533 && !regShop.teeCents, regShop);
  const regRound = splitOf({ what: 'round', direction: 'in', amountCents: 5000, platformFeeCents: 0, bookingId: 'b', saleId: 's' }, { greenFeeTotal: 5000, cartFeeTotal: 0, rangeBallsTotal: 0, shopTaxCents: 0, shopItems: [] }, undefined);
  ok('…and the round row is tee', regRound.teeCents === 5000, regRound);
  // RANGE-1: buckets are their own Range line — on a round (rangeBallsTotal) and at the register (an item with rangeBalls).
  const rr = splitOf({ what: 'round', direction: 'in', amountCents: 6600, platformFeeCents: 0, bookingId: 'b', saleId: null }, { greenFeeTotal: 5000, cartFeeTotal: 0, rangeBallsTotal: 1600, shopTaxCents: 0, shopItems: [] }, undefined);
  ok('a round with buckets: green fee is tee, buckets are Range', rr.teeCents === 5000 && rr.rangeCents === 1600, rr);
  const rs = splitOf({ what: 'shop', direction: 'in', amountCents: 2160, platformFeeCents: 0, bookingId: null, saleId: 's' }, undefined, { taxCents: 160, lines: [
    { unitPriceCents: 800, quantity: 1, returnedQty: 0, bookingId: null, shopItem: { category: 'Range', taxCategory: 'general', rangeBalls: 35 } },
    { unitPriceCents: 1200, quantity: 1, returnedQty: 0, bookingId: null, shopItem: { category: 'Balls', taxCategory: 'general', rangeBalls: null } }] });
  ok('…a register sale: the bucket and its tax are Range, the rest shop', rs.rangeCents === 864 && rs.shopCents === 1296 && !rs.fnbCents, rs);
  const RA = allOf([
    { day: '2026-11-10', minute: 600, method: 'card', direction: 'in', amountCents: 6600, platformFeeCents: 0, split: rr, what: 'round' },
    { day: '2026-11-10', minute: 610, method: 'cash', direction: 'in', amountCents: 2160, platformFeeCents: 0, split: rs, what: 'shop' },
  ], { from: '2026-11-10', to: '2026-11-10' }, '2026-11-15', 0);
  ok('…Range is both; the round\'s part is apart, so reports keep it with tee times (and the register\'s with the shop)', RA.segments.rangeCents === 1600 + 864 && RA.rangeOnRoundsCents === 1600, RA);
  const ret = splitOf({ what: 'shop', direction: 'in', amountCents: 5500, platformFeeCents: 0, bookingId: null, saleId: 's' }, undefined, { taxCents: 0, lines: [
    { unitPriceCents: 5000, quantity: 1, returnedQty: 1, bookingId: null, shopItem: { category: 'Apparel', taxCategory: 'clothing' } },
    { unitPriceCents: 500, quantity: 1, returnedQty: 0, bookingId: null, shopItem: { category: 'Grill', taxCategory: 'food' } }] });
  ok('a returned line still counts in the original payment (the return is its own row out)', ret.shopCents === 5000 && ret.fnbCents === 500, ret);
  ok('late-cancel fee is tee; dues, events their own; money out splits nothing', splitOf({ what: 'late_fee', direction: 'in', amountCents: 1000, platformFeeCents: 0, bookingId: null, saleId: null }, undefined, undefined).teeCents === 1000
    && splitOf({ what: 'dues', direction: 'in', amountCents: 9000, platformFeeCents: 90, bookingId: null, saleId: null }, undefined, undefined).duesCents === 8910
    && splitOf({ what: 'event', direction: 'in', amountCents: 9000, platformFeeCents: 0, bookingId: null, saleId: null }, undefined, undefined).eventCents === 9000
    && Object.keys(splitOf({ what: 'round', direction: 'out', amountCents: 9000, platformFeeCents: 0, bookingId: null, saleId: null }, undefined, undefined)).length === 0);
  ok('splitBy hands the rounding remainder to the largest share', JSON.stringify(splitBy(100, { a: 1, b: 1, c: 1 })) === JSON.stringify({ a: 34, b: 33, c: 33 }));
}
function dowOf(d: string) { return new Date(d + 'T12:00:00Z').getUTCDay(); }

// ── Stripe difference, per payment ──
const day = '2026-11-04';
const s = (key: string, d: string, cents: number, kind: Side['kind'] = 'charge', paymentIntent: string | null = null): Side => ({ key, day: d, at: `${d}T15:00:00Z`, cents, kind, paymentIntent });
const ours = [s('pi_same', day, 5000), s('pi_amt', day, 4000), s('pi_ours_only', day, 3000), s('pi_late', day, 2000), s('re_ours', day, -1000, 'refund')];
const theirs = [s('pi_same', day, 5000), s('pi_amt', day, 3500), s('pi_late', '2026-11-05', 2000), s('re_ours', day, -1000, 'refund'),
  s('re_dash', day, -2500, 'refund', 'pi_old'), s('re_unknown', day, -700, 'refund', 'pi_never'), s('pi_theirs_only', day, 1200),
  s('pi_other_day_only', '2026-11-03', 999)];
const items = diffItems(day, ours, theirs, new Set(['pi_old']));
const kind = (k: string) => items.find(i => i.key === k)?.kind;
ok('a payment that matches is not listed', !kind('pi_same') && !kind('re_ours'));
ok('a different amount', kind('pi_amt') === 'amount_differs');
ok('ours only', kind('pi_ours_only') === 'not_in_stripe');
ok('across midnight reads as other day', kind('pi_late') === 'other_day');
ok('a Stripe refund on a payment we have: refunded in Stripe', kind('re_dash') === 'refund_in_stripe');
ok('a Stripe refund on a payment we never had: not here', kind('re_unknown') === 'not_here');
ok('a Stripe charge we never had: not here', kind('pi_theirs_only') === 'not_here');
ok('something only on another day is not this day’s', !kind('pi_other_day_only'));
ok('six lines, nothing else', items.length === 6, items.map(i => i.key));
const adjItems = diffItems(day, [], [s('txn_1', day, -700, 'adjustment')], new Set());
ok('a Stripe adjustment is its own kind', adjItems.length === 1 && adjItems[0].kind === 'stripe_adjustment');
const split = diffItems(day, [s('pi_x', day, 3000)], [s('pi_x', day, 1000), s('pi_x', day, 2000)], new Set());
ok('two Stripe movements on one payment add up before comparing', split.length === 0, split);

// ── HOLDS-NOT-REVENUE (Cam 2026-12-08, "Not revenue until kept") ──
{
  const T = (iso: string) => new Date(iso);
  const B = (id: string, o: Partial<HoldBooking> = {}): HoldBooking => ({ id, status: 'confirmed', paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: `pi_${id}`, cancellationFeeTotal: 1000, noShowAt: null, cancelledAt: null, ...o });
  const hm = (bookingId: string | null, direction: string, at: string, amountCents = 1000, stripeId: string | null = null) => ({ at: T(at), direction, method: 'card', amountCents, platformFeeCents: 0, bookingId, stripeId });
  const dec8 = (at: Date) => at >= T('2026-12-08T05:00:00Z') && at < T('2026-12-09T05:00:00Z');
  ok('can be kept: a late cancel or a no-show with the hold\'s charge; not a live or checked-in booking, nor one without the charge',
    holdKept(B('a', { status: 'cancelled', cancelledAt: T('2026-12-08T12:00:00Z') })) && holdKept(B('b', { noShowAt: T('2026-12-08T12:00:00Z') }))
    && !holdKept(B('c')) && !holdKept(B('d', { status: 'completed', paymentStatus: 'paid' })) && !holdKept(B('e', { status: 'cancelled', cancellationFeeChargeId: '' })));
  ok('kept when: the cancel on a cancelled booking (NS-DEF: a marked booking then cancelled is a cancellation), else the no-show mark',
    keptAt(B('x', { status: 'cancelled', cancelledAt: T('2026-12-09T01:00:00Z'), noShowAt: T('2026-12-08T20:00:00Z') }))?.toISOString() === '2026-12-09T01:00:00.000Z'
    && keptAt(B('y', { noShowAt: T('2026-12-08T20:00:00Z') }))?.toISOString() === '2026-12-08T20:00:00.000Z');
  // Second final review: marked a no-show, then cancelled with the fee waived (the hold given back at the cancel).
  const nsWaived = holdsOf([hm('nw', 'in', '2026-12-08T14:00:00Z'), hm('nw', 'out', '2026-12-09T01:00:00Z')],
    new Map([['nw', B('nw', { status: 'cancelled', paymentStatus: 'refunded', noShowAt: T('2026-12-08T20:00:00Z'), cancelledAt: T('2026-12-09T01:00:01Z') })]]), at => at >= T('2026-12-08T05:00:00Z') && at < T('2026-12-10T05:00:00Z'));
  ok('marked a no-show, then cancelled with the fee waived: never kept, no revenue and no refund rows', nsWaived.kept.length === 0 && nsWaived.held.keptCents === 0 && nsWaived.held.givenBackCents === 1000, nsWaived);
  // Build's case: $10 charged today (Dec 8) for tomorrow's booking, still live.
  const live = holdsOf([hm('h', 'in', '2026-12-08T14:00:00Z')], new Map([['h', B('h')]]), dec8);
  ok('a hold charged today and still held: no revenue row; held $10', live.kept.length === 0 && JSON.stringify(live.held) === '{"takenCents":1000,"heldCents":1000,"givenBackCents":0,"keptCents":0}', live);
  // Tomorrow it is given back at check-in.
  const back = holdsOf([hm('h', 'in', '2026-12-08T14:00:00Z'), hm('h', 'out', '2026-12-09T15:00:00Z')], new Map([['h', B('h', { status: 'completed', paymentStatus: 'paid' })]]), dec8);
  ok('…given back at check-in: still no revenue; Dec 8 shows it held and given back', back.kept.length === 0 && back.held.givenBackCents === 1000 && back.held.heldCents === 0, back);
  // Kept on a no-show the next day.
  const ns = B('n', { noShowAt: T('2026-12-09T14:00:00Z') });
  const dec9 = (at: Date) => at >= T('2026-12-09T05:00:00Z') && at < T('2026-12-10T05:00:00Z');
  const keptDec9 = holdsOf([hm('n', 'in', '2026-12-08T14:00:00Z')], new Map([['n', ns]]), dec9);
  ok('…kept on a no-show the next day: a revenue row that day, at the mark', keptDec9.kept.length === 1 && keptDec9.kept[0].amountCents === 1000 && keptDec9.kept[0].at.toISOString() === '2026-12-09T14:00:00.000Z' && keptDec9.held.takenCents === 0, keptDec9);
  const keptDec8 = holdsOf([hm('n', 'in', '2026-12-08T14:00:00Z')], new Map([['n', ns]]), dec8);
  ok('…and the day it was charged says it was kept, not held, with no revenue row', keptDec8.kept.length === 0 && keptDec8.held.keptCents === 1000 && keptDec8.held.heldCents === 0, keptDec8);
  const half = holdsOf([hm('s', 'in', '2026-12-08T14:00:00Z', 2000), hm('s', 'out', '2026-12-09T09:00:00Z', 1000)], new Map([['s', B('s', { noShowAt: T('2026-12-09T14:00:00Z') })]]), dec9);
  ok('…a group whose half was given back (split) keeps only the rest', half.kept.length === 1 && half.kept[0].amountCents === 1000, half);
  const loose = holdsOf([hm(null, 'in', '2026-12-08T14:00:00Z')], new Map(), dec8);
  ok('a hold row with no booking is only ever held', loose.kept.length === 0 && loose.held.heldCents === 1000);
  // Final review 2026-12-08, finding 2: a hold given back BEFORE it was kept (waived on a weather cancel: the refund
  // is written before the cancel) was never kept; one kept and given back LATER (Refund fee, a Stripe refund — the
  // booking now says 'refunded') stays revenue the day it was kept and is a refund the day it went back.
  const dec10 = (at: Date) => at >= T('2026-12-10T05:00:00Z') && at < T('2026-12-11T05:00:00Z');
  const waived = holdsOf([hm('w', 'in', '2026-12-08T14:00:00Z'), hm('w', 'out', '2026-12-09T15:00:00Z')], new Map([['w', B('w', { status: 'cancelled', paymentStatus: 'refunded', cancelledAt: T('2026-12-09T15:00:01Z') })]]), dec9);
  ok('a hold given back on the cancel (waived) is never kept: no revenue row, no refund row', waived.kept.length === 0, waived);
  const lateRows = [hm('l', 'in', '2026-12-08T14:00:00Z'), hm('l', 'out', '2026-12-10T16:00:00Z')];
  const lateB = new Map([['l', B('l', { status: 'cancelled', paymentStatus: 'refunded', cancelledAt: T('2026-12-08T20:00:00Z') })]]);
  const lD8 = holdsOf(lateRows, lateB, dec8), lD10 = holdsOf(lateRows, lateB, dec10);
  ok('kept on Dec 8, refunded Dec 10: Dec 8 keeps its $10 of revenue', lD8.kept.length === 1 && lD8.kept[0].direction === 'in' && lD8.kept[0].amountCents === 1000 && lD8.held.keptCents === 1000 && lD8.held.givenBackCents === 0, lD8);
  ok('…and Dec 10 has a $10 refund row', lD10.kept.length === 1 && lD10.kept[0].direction === 'out' && lD10.kept[0].amountCents === 1000 && lD10.kept[0].at.toISOString() === '2026-12-10T16:00:00.000Z', lD10);
  const lAll = allOf(holdsOf(lateRows, lateB, at => at >= T('2026-12-08T05:00:00Z') && at < T('2026-12-11T05:00:00Z')).kept.map(r => ({ ...r, day: r.at.toISOString().slice(0, 10), minute: 600, split: splitOf(r, undefined, undefined) })), { from: '2026-12-08', to: '2026-12-10' }, '2026-12-11', 0);
  ok('…over both days: $10 in, $10 refunded', lAll.grossCents === 1000 && lAll.refundsCents === 1000 && lAll.netCents === 0, lAll);
  // Finding 1: a late-arrival split (PARTIAL-1). $40 hold on a 4-ball (pi_g, the in row on the booker's booking p);
  // 2 check in ($20 back under p), the 2 late arrivals (c, split off with the same charge and a $20 share) no-show.
  const P = (o: Partial<HoldBooking> = {}) => B('p', { cancellationFeeChargeId: 'pi_g', cancellationFeeTotal: 2000, ...o });
  const C = (o: Partial<HoldBooking> = {}) => B('c', { cancellationFeeChargeId: 'pi_g', cancellationFeeTotal: 2000, ...o });
  const gIn = hm('p', 'in', '2026-12-08T14:00:00Z', 4000, 'pi_g');
  const noShowSplit = holdsOf([gIn, hm('p', 'out', '2026-12-09T15:00:00Z', 2000)], new Map([['p', P({ status: 'completed', paymentStatus: 'paid' })], ['c', C({ noShowAt: T('2026-12-09T18:00:00Z') })]]), at => at >= T('2026-12-08T05:00:00Z') && at < T('2026-12-10T05:00:00Z'));
  ok('split hold, late arrivals no-show: $20 kept (their share), $20 given back, nothing still held', noShowSplit.kept.length === 1 && noShowSplit.kept[0].amountCents === 2000 && noShowSplit.kept[0].bookingId === 'c'
    && JSON.stringify(noShowSplit.held) === '{"takenCents":4000,"heldCents":0,"givenBackCents":2000,"keptCents":2000}', noShowSplit);
  // The mirror: the late arrivals check in too ($20 back under c): nothing kept, nothing held.
  const allIn = holdsOf([gIn, hm('p', 'out', '2026-12-09T15:00:00Z', 2000), hm('c', 'out', '2026-12-09T16:00:00Z', 2000)], new Map([['p', P({ status: 'completed', paymentStatus: 'paid' })], ['c', C({ status: 'completed', paymentStatus: 'paid' })]]), dec8);
  ok('split hold, everyone checks in: nothing kept, $40 given back, nothing still held', allIn.kept.length === 0 && JSON.stringify(allIn.held) === '{"takenCents":4000,"heldCents":0,"givenBackCents":4000,"keptCents":0}', allIn);
  // The booker's part no-shows, the late arrivals check in: the booker's $20 kept.
  const pNo = holdsOf([gIn, hm('c', 'out', '2026-12-09T16:00:00Z', 2000)], new Map([['p', P({ noShowAt: T('2026-12-09T18:00:00Z') })], ['c', C({ status: 'completed', paymentStatus: 'paid' })]]), dec9);
  ok('split hold, the booker\'s part no-shows: its own $20 kept on the day marked', pNo.kept.length === 1 && pNo.kept[0].amountCents === 2000 && pNo.kept[0].bookingId === 'p', pNo);
  // Second final review: the late arrivals' kept $20 refunded later in Stripe, mirrored under the booker's booking.
  const mirror = holdsOf([gIn, hm('p', 'out', '2026-12-09T15:00:00Z', 2000), hm('p', 'out', '2026-12-10T16:00:00Z', 2000)],
    new Map([['p', P({ status: 'completed', paymentStatus: 'paid' })], ['c', C({ noShowAt: T('2026-12-09T18:00:00Z') })]]), at => at >= T('2026-12-08T05:00:00Z') && at < T('2026-12-11T05:00:00Z'));
  ok('split hold, the kept $20 refunded in Stripe under the booker: $20 in on the kept day, $20 out on the refund day, nothing held',
    mirror.kept.length === 2 && mirror.kept.some(r => r.direction === 'in' && r.amountCents === 2000 && r.at.toISOString() === '2026-12-09T18:00:00.000Z')
    && mirror.kept.some(r => r.direction === 'out' && r.amountCents === 2000 && r.at.toISOString() === '2026-12-10T16:00:00.000Z')
    && JSON.stringify(mirror.held) === '{"takenCents":4000,"heldCents":0,"givenBackCents":2000,"keptCents":2000}', mirror);
  // Third final review, probe 1: $40 hold; 10:00 pay-separately split, $10 back on the booker (share now $30); 11:00
  // late-arrival split, booker $20 / child $10 on the same charge; 11:30 the booker checks in, $20 back; 20:00 the
  // child no-shows. Stripe has $10 left and the course kept it.
  const day9 = (h: string) => T(`2026-12-09T${h}:00Z`);
  const wide = (at: Date) => at >= T('2026-12-08T05:00:00Z') && at < T('2026-12-11T05:00:00Z');
  const pr1 = holdsOf([hm('p1', 'in', '2026-12-08T14:00:00Z', 4000, 'pi_g1'), hm('p1', 'out', '2026-12-09T10:00:00Z', 1000), hm('p1', 'out', '2026-12-09T11:30:00Z', 2000)],
    new Map([['p1', B('p1', { cancellationFeeChargeId: 'pi_g1', cancellationFeeTotal: 2000, status: 'completed', paymentStatus: 'paid' })], ['k1', B('k1', { cancellationFeeChargeId: 'pi_g1', cancellationFeeTotal: 1000, noShowAt: day9('20:00') })]]), wide);
  ok('probe 1: pay-separately then late-arrival split, the child no-shows: $10 kept, nothing held', pr1.kept.length === 1 && pr1.kept[0].amountCents === 1000 && pr1.kept[0].direction === 'in'
    && JSON.stringify(pr1.held) === '{"takenCents":4000,"heldCents":0,"givenBackCents":3000,"keptCents":1000}', pr1);
  // Probe 2: $60 hold, booker $20 back at check-in, late-arrival parts a and b $20 each; $40 refunded in Stripe on the
  // booker at 15:00; both no-show at 20:00: nothing was left on the charge, so nothing was kept.
  const pr2 = holdsOf([hm('p2', 'in', '2026-12-08T14:00:00Z', 6000, 'pi_g2'), hm('p2', 'out', '2026-12-09T10:00:00Z', 2000), hm('p2', 'out', '2026-12-09T15:00:00Z', 4000)],
    new Map([['p2', B('p2', { cancellationFeeChargeId: 'pi_g2', cancellationFeeTotal: 2000, status: 'completed', paymentStatus: 'paid' })],
      ['a2', B('a2', { cancellationFeeChargeId: 'pi_g2', cancellationFeeTotal: 2000, noShowAt: day9('20:00') })], ['b2', B('b2', { cancellationFeeChargeId: 'pi_g2', cancellationFeeTotal: 2000, noShowAt: day9('20:00') })]]), wide);
  ok('probe 2: the Stripe refund took the rest before the no-shows: nothing kept, $60 given back', pr2.kept.length === 0 && JSON.stringify(pr2.held) === '{"takenCents":6000,"heldCents":0,"givenBackCents":6000,"keptCents":0}', pr2);
  // Fourth final review: marked a no-show at 11:05, the cutoff cron charges the hold at 12:00 (it doesn't check noShowAt).
  const lateCharge = holdsOf([hm('lc', 'in', '2026-12-09T12:00:00Z')], new Map([['lc', B('lc', { noShowAt: day9('11:05') })]]), wide);
  ok('no-show marked, hold charged after: $10 kept at the charge, nothing held', lateCharge.kept.length === 1 && lateCharge.kept[0].direction === 'in' && lateCharge.kept[0].amountCents === 1000
    && lateCharge.kept[0].at.toISOString() === '2026-12-09T12:00:00.000Z' && JSON.stringify(lateCharge.held) === '{"takenCents":1000,"heldCents":0,"givenBackCents":0,"keptCents":1000}', lateCharge);
  // Kept on a late cancel, a dispute lost (out), then won (Stripe reinstates it: in).
  const disp = holdsOf([hm('dp', 'in', '2026-12-08T14:00:00Z'), hm('dp', 'out', '2026-12-09T15:00:00Z', 1000, 'du_dp:withdrawn'), hm('dp', 'in', '2026-12-10T15:00:00Z', 1000, 'du_dp:reinstated')],
    new Map([['dp', B('dp', { status: 'cancelled', cancelledAt: T('2026-12-08T20:00:00Z') })]]), wide);
  const dIn = disp.kept.filter(r => r.direction === 'in').reduce((n, r) => n + r.amountCents, 0), dOut = disp.kept.filter(r => r.direction === 'out').reduce((n, r) => n + r.amountCents, 0);
  ok('kept, dispute lost, then won: +$10, −$10 at the loss, +$10 at the reinstatement — net $10 kept, nothing held', disp.kept.length === 3 && dIn - dOut === 1000
    && disp.kept[1].direction === 'out' && disp.kept[2].direction === 'in' && disp.kept[2].at.toISOString() === '2026-12-10T15:00:00.000Z'
    && JSON.stringify(disp.held) === '{"takenCents":1000,"heldCents":0,"givenBackCents":0,"keptCents":1000}', disp);
  // The held line with a dispute won back (follow-up to the final review 2026-12-08): the reinstatement (the webhook's
  // in row keyed "<dispute>:reinstated") is money returning, never a new hold taken.
  // (a) Dispute lost before the cancel, then won: $10 taken, $10 kept (at the reinstatement, as before), nothing given back.
  const daRows = [hm('da', 'in', '2026-12-08T14:00:00Z', 1000, 'pi_da'), hm('da', 'out', '2026-12-09T10:00:00Z', 1000, 'du_a:withdrawn'), hm('da', 'in', '2026-12-10T15:00:00Z', 1000, 'du_a:reinstated')];
  const daB = new Map([['da', B('da', { cancellationFeeChargeId: 'pi_da', status: 'cancelled', cancelledAt: day9('12:00') })]]);
  const da = holdsOf(daRows, daB, wide), da8 = holdsOf(daRows, daB, dec8);
  ok('(a) dispute lost before the cancel, then won: taken $10 (not $20), kept $10, nothing given back or held', JSON.stringify(da.held) === '{"takenCents":1000,"heldCents":0,"givenBackCents":0,"keptCents":1000}', da);
  ok('(a) …the day it was charged alone says the same', JSON.stringify(da8.held) === '{"takenCents":1000,"heldCents":0,"givenBackCents":0,"keptCents":1000}', da8);
  // A live hold, dispute lost and won before the round: still $10 held, nothing given back.
  const dl = holdsOf([hm('dl', 'in', '2026-12-08T14:00:00Z', 1000, 'pi_dl'), hm('dl', 'out', '2026-12-09T10:00:00Z', 1000, 'du_l:withdrawn'), hm('dl', 'in', '2026-12-09T15:00:00Z', 1000, 'du_l:reinstated')],
    new Map([['dl', B('dl', { cancellationFeeChargeId: 'pi_dl' })]]), wide);
  ok('a live hold, dispute lost then won: taken $10, still held $10, no revenue', dl.kept.length === 0 && JSON.stringify(dl.held) === '{"takenCents":1000,"heldCents":1000,"givenBackCents":0,"keptCents":0}', dl);
  // (b) $60 split three ways ($20 each, booker pb); ab no-shows at 11:00; a dispute over the whole $60 lost at 13:00 (under
  // the booker), won Dec 10 10:00; pb and bb have not checked in yet: taken $60 (not $100), $20 kept, $40 still held.
  const gb = (id: string, o: Partial<HoldBooking> = {}) => B(id, { cancellationFeeChargeId: 'pi_gb', cancellationFeeTotal: 2000, ...o });
  const dbRows = [hm('pb', 'in', '2026-12-08T14:00:00Z', 6000, 'pi_gb'), hm('pb', 'out', '2026-12-09T13:00:00Z', 6000, 'du_b:withdrawn'), hm('pb', 'in', '2026-12-10T10:00:00Z', 6000, 'du_b:reinstated')];
  const dbB = new Map([['pb', gb('pb')], ['ab', gb('ab', { noShowAt: day9('11:00') })], ['bb', gb('bb')]]);
  const dbx = holdsOf(dbRows, dbB, wide);
  ok('(b) dispute over a whole split charge before the others check in: taken $60 (not $100), $20 kept, $40 still held (not $20)',
    JSON.stringify(dbx.held) === '{"takenCents":6000,"heldCents":4000,"givenBackCents":0,"keptCents":2000}', dbx);
  // …then pb and bb check in Dec 10 (their $20 each back): $40 given back, nothing held.
  const dbDone = holdsOf([...dbRows, hm('pb', 'out', '2026-12-10T15:00:00Z', 2000, 're_pb'), hm('bb', 'out', '2026-12-10T16:00:00Z', 2000, 're_bb')],
    new Map([['pb', gb('pb', { status: 'completed', paymentStatus: 'paid' })], ['ab', gb('ab', { noShowAt: day9('11:00') })], ['bb', gb('bb', { status: 'completed', paymentStatus: 'paid' })]]), wide);
  ok('(b) …and once the others check in: $40 given back, $20 kept, nothing held', JSON.stringify(dbDone.held) === '{"takenCents":6000,"heldCents":0,"givenBackCents":4000,"keptCents":2000}', dbDone);
  // Revenue is unchanged by this fix: every case's kept rows (revenue in / refund out, amount, when, whose) are
  // exactly what they were before it (pinned from the code before the held-line change).
  const sig = (x: { kept: { direction: string; amountCents: number; at: Date; bookingId: string | null }[] }) => x.kept.map(k => `${k.direction === 'in' ? '+' : '-'}${k.amountCents}@${k.at.toISOString().slice(5, 16)}:${k.bookingId}`).join(' ');
  const revenueCases: Record<string, { kept: { direction: string; amountCents: number; at: Date; bookingId: string | null }[] }> = { nsWaived, live, back, keptDec9, keptDec8, half, loose, waived, lD8, lD10, noShowSplit, allIn, pNo, mirror, pr1, pr2, lateCharge, disp, da, da8, dl, dbx, dbDone };
  const REVENUE_BEFORE: Record<string, string> = {'nsWaived': '', 'live': '', 'back': '', 'keptDec9': '+1000@12-09T14:00:n', 'keptDec8': '', 'half': '+1000@12-09T14:00:s', 'loose': '', 'waived': '', 'lD8': '+1000@12-08T20:00:l', 'lD10': '-1000@12-10T16:00:l', 'noShowSplit': '+2000@12-09T18:00:c', 'allIn': '', 'pNo': '+2000@12-09T18:00:p', 'mirror': '+2000@12-09T18:00:c -2000@12-10T16:00:c', 'pr1': '+1000@12-09T20:00:k1', 'pr2': '', 'lateCharge': '+1000@12-09T12:00:lc', 'disp': '+1000@12-08T20:00:dp -1000@12-09T15:00:dp +1000@12-10T15:00:dp', 'da': '+1000@12-10T15:00:da', 'da8': '', 'dl': '', 'dbx': '+2000@12-09T11:00:ab -2000@12-09T13:00:ab +2000@12-10T10:00:ab', 'dbDone': '+2000@12-09T11:00:ab -2000@12-09T13:00:ab +2000@12-10T10:00:ab'};
  for (const [name, x] of Object.entries(revenueCases)) ok(`Revenue unchanged: ${name}`, sig(x) === REVENUE_BEFORE[name], { now: sig(x), before: REVENUE_BEFORE[name] });
  // allOf: the $140 round + the $10 hold, and a hold given back — neither is revenue or a refund.
  const r = (what: string, direction: string, amountCents: number, split: Record<string, number> = {}) => ({ day: '2026-12-08', minute: 600, method: 'card', direction, amountCents, platformFeeCents: 0, split, what });
  const H = allOf([r('round', 'in', 14000, { teeCents: 14000 }), r('hold', 'in', 1000, { teeCents: 1000 }), r('hold', 'out', 1000)], { from: '2026-12-08', to: '2026-12-08' }, '2026-12-08', 0, live.held);
  ok('allOf: Revenue $140, no refund, held $10 passed through', H.grossCents === 14000 && H.refundsCents === 0 && H.segments.teeCents === 14000 && H.paid.onlineCents === 14000 && H.held.heldCents === 1000, H);
  ok('splitOf: a hold not kept is nothing; a kept hold is tee', Object.keys(splitOf({ what: 'hold', direction: 'in', amountCents: 1000, platformFeeCents: 0, bookingId: 'h', saleId: null }, undefined, undefined)).length === 0
    && splitOf({ what: 'hold_kept', direction: 'in', amountCents: 1000, platformFeeCents: 0, bookingId: 'h', saleId: null }, undefined, undefined).teeCents === 1000);
  ok('howPaidOf leaves hold rows out', howPaidOf([{ what: 'round', method: 'card', direction: 'in', amountCents: 14000, platformFeeCents: 0 }, { what: 'hold', method: 'card', direction: 'in', amountCents: 1000, platformFeeCents: 0 }, { what: 'hold', method: 'card', direction: 'out', amountCents: 1000, platformFeeCents: 0 }]).totalCents === 14000);
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
