// RANGE-TAX (Cam 2026-12-11, "Tax and fee at both"; supersedes RANGE-1's "online buckets ride the round, no tax, no
// fee"): a range bucket bought with a tee time carries sales tax and GreenReserve's 1% fee where the course has them
// on, exactly like the same bucket at the register. Against a real database, Stripe Tax stubbed:
//   - roundTaxLines: a round's tax is on its shop items AND its buckets, each bucket at its item's own tax category
//     (the register's rule); a booking from before the list is one 'general' line; $0 buckets are left out;
//   - ensureShopTax quotes a round that has only buckets, the round's charge includes it, an unchanged round is not
//     quoted again, a checkout bucket change re-quotes;
//   - roundShopFeeCents: 1% of items + buckets when the course signed for the fee, 0 otherwise; checkout changes
//     re-total it; the online booking route charges it and quotes the tax;
//   - #749: the bucket fee has no switch of its own: at a real course, the booking page's fee flag and a round's fee
//     are off until the course accepts a published, in-effect Operator Agreement version naming the fee, then on;
//     with it on, the manage page gets the fee apart from the tax (shown under SHOP_FEE_LABEL), a round staff
//     entered by phone carries it too (Cam 2026-12-13, "Everything should be charged that fee but cash"), and the
//     counter (cash) zeroes it;
//   - RANGE-FEE-ON (#749 security review): a bucket carries the fee only when it was sold with the fee on (its line
//     stamped `feeOn`): a booking made while the fee was off keeps no fee on its buckets after the course turns it on,
//     while a shop item or a bucket staff add then does; a swap at the same total re-totals the fee; the booking route
//     refuses (409) a fee that differs from the one the page showed, and end to end a no-card booking through the real
//     route books with the fee it showed (lines stamped, shopFeeCents stored) and books nothing on a wrong or missing one;
//   - revenue: the tax on a round's buckets is Range money, not pro shop.
// Run: npx tsx scripts/range-tax-db-test.ts   (needs DATABASE_URL — a local Postgres, never prod)
import { readFileSync } from 'fs';
import { NextRequest } from 'next/server';
// POST /api/bookings reads the member cookie (next/headers): none here.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers');
nextHeaders.cookies = async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} });
nextHeaders.headers = async () => new Headers({ 'user-agent': 'range-tax-test' });
// The booking route sends its confirmation emails: with no Resend key they fail (caught, logged) and nothing goes out.
delete process.env.RESEND_API_KEY;
import { prisma } from '../src/lib/prisma';
import { stripe } from '../src/lib/stripe';
import { roundChargeCents, roundShopFeeCents, retotal, addItemToBooking } from '../src/lib/shop';
import { courseBuckets, onlineBuckets, snapshotOf } from '../src/lib/range-buckets';
import { shopFeeOn } from '../src/lib/shop-fee';
import { POST as bookingPOST } from '../src/app/api/bookings/route';
import { ensureShopTax, roundTaxLines } from '../src/lib/round-shop-tax';
import { setCheckoutExtras } from '../src/lib/checkout-extras';
import { splitOf } from '../src/lib/revenue-extras';
import { registerRounds } from '../src/lib/register';
import { settleAtCounter } from '../src/lib/counter-pay';
import { shopServiceFeeCents, SHOP_FEE_FIRST_VERSION } from '../src/lib/booking-fees';
import { loadPublicCourse } from '../src/lib/public-course';
import { loadDocument } from '../src/lib/agreements';
import { GET as manageGET } from '../src/app/api/manage/[bookingId]/route';
import { todayIn, addDaysStr } from '../src/lib/course-time';

const TAG = 'rangetaxdb';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };

// Stripe Tax stub: 6.625% on every line, records the lines.
type Line = { amount: number; quantity: number; reference: string; tax_code: string };
let createCalls = 0;
let lastLines: Line[] = [];
const tax = stripe.tax as unknown as Record<string, Record<string, unknown>>;
tax.calculations.create = async (p: { line_items: Line[] }) => {
  createCalls++;
  lastLines = p.line_items;
  const t = p.line_items.reduce((s, l) => s + Math.round(l.amount * 0.06625), 0);
  return { id: `taxcalc_rt_${createCalls}`, tax_amount_exclusive: t, expires_at: Math.floor(Date.now() / 1000) + 90 * 86400 };
};

let publishedHere = false; // the fee version row this test made (never one it didn't)
async function cleanup() {
  if (publishedHere) { await prisma.agreementVersion.deleteMany({ where: { document: 'operator_agreement', version: SHOP_FEE_FIRST_VERSION } }); publishedHere = false; }
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.bookingEvent.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.bookingShopItem.deleteMany({ where: { booking: { courseId: { in: ids } } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.shopItem.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.rateLimit.deleteMany({ where: { OR: [{ key: { startsWith: 'booking:203.0.113.' } }, { key: { startsWith: `booking-email:${TAG}` } }] } });
}

(async () => {
  // ── Source guards: the paths that sell buckets use the one rule ──
  const book = readFileSync('src/app/api/bookings/route.ts', 'utf8');
  const extras = readFileSync('src/lib/checkout-extras.ts', 'utf8');
  const client = readFileSync('src/app/book/BookClient.tsx', 'utf8');
  ok('online booking: the fee on its buckets is roundShopFeeCents over the lines stamped feeOn, stored on the booking', /roundShopFeeCents\(teeTimeFull\.courseId, \{ shopTotalCents: 0, feeBucketCents: feeLinesCents\(buckets\.lines\), feeOn \}\)/.test(book) && /shopFeeCents: rangeFeeCents/.test(book));
  ok('online booking (RANGE-FEE-ON): its lines are stamped with shopFeeOn at the sale, read once for the stamp and the fee', /const feeOn = asksBuckets && await shopFeeOn\(teeTimeFull\.courseId\);/.test(book) && /onlineBuckets\(teeTimeFull\.course, [^;]*, feeOn\);/.test(book) && (book.match(/shopFeeOn\(/g) ?? []).length === 1);
  ok('online booking (RANGE-FEE-ON): the page sends the fee it showed', /rangeFeeCents: latest\.current\.rangeFeeCents/.test(client));
  ok('online booking: the buckets’ tax is quoted once the booking exists (ensureShopTax)', /await ensureShopTax\(claimed\.id\)/.test(book));
  ok('checkout: a bucket change re-totals the fee (retotal), a same-total swap too', /if \(!bucketsSame \|\| rangeBallsTotal !== b\.rangeBallsTotal\) await retotal\(tx, b\.courseId, b\.id\)/.test(extras));
  ok('checkout (RANGE-FEE-ON): a bucket added is stamped with shopFeeOn now', /const feeOn = b\.course\.hasDrivingRange && await shopFeeOn\(b\.courseId, tx\)/.test(extras) && /b\.course\.rangeBallsFree, feeOn\)/.test(extras));
  ok('booking page: the fee and the tax line show with the buckets', /SHOP_FEE_LABEL/.test(client) && /RANGE_TAX_LABEL/.test(client) && /rangeBallsTotal \+ rangeFee \+ accessTotal/.test(client));
  const managePage = readFileSync('src/app/manage/[bookingId]/page.tsx', 'utf8');
  ok('manage page (#749 review): the fee shows under SHOP_FEE_LABEL, and the range-balls tax line holds only the tax',
    /<span>\{SHOP_FEE_LABEL\}<\/span><span className="shrink-0">\{dollars\(shopFeeCents\)\}/.test(managePage)
    && /RANGE_TAX_LABEL\}<\/span><span>\{dollars\(shopTaxCents\)\}/.test(managePage)
    && !/'Sales tax on range balls'/.test(managePage) && !/shopChargeLabel/.test(managePage));
  // RANGE-FEE-ON (#749 review): staff-entered rounds paid by card carry the 1%, so once the shop fee is in effect
  // /terms §2 may say only that they carry no booking fee; before it, the sentence stays as it was.
  const termsPage = readFileSync('src/app/terms/page.tsx', 'utf8');
  const staffSentences = termsPage.match(/Bookings the course enters for\s+you by phone or at the counter carry no [^.]*\./g) ?? [];
  ok('/terms (#749 review): the staff-entered sentence follows shopFee (on: "no booking fee"; off: unchanged)',
    /\{shopFee\s*\?\s*'Bookings the course enters for you by phone or at the counter carry no booking fee\.'\s*:\s*'Bookings the course enters for you by phone or at the counter carry no GreenReserve fee\.'\s*\}/.test(termsPage)
    && staffSentences.length === 2, staffSentences);

  // ── roundShopFeeCents: on only for a course that signed for it (stubbed agreement rows); #749: no switch of its own ──
  const signedDb = {
    agreementAcceptance: { findMany: async () => [{ version: SHOP_FEE_FIRST_VERSION, textHash: 'h' }] },
    agreementVersion: { findMany: async () => [{ version: SHOP_FEE_FIRST_VERSION, textHash: 'h' }] },
  } as unknown as Parameters<typeof roundShopFeeCents>[2];
  const unsignedDb = { agreementAcceptance: { findMany: async () => [] }, agreementVersion: { findMany: async () => [] } } as unknown as Parameters<typeof roundShopFeeCents>[2];
  ok('on: a course that signed for the fee pays 1% of its buckets ($24.00 → $0.24)', (await roundShopFeeCents('c', { shopTotalCents: 0, feeBucketCents: 2400 }, signedDb)) === 24);
  ok('on: one fee on items and buckets together ($54.00 + $24.00 → $0.78)', (await roundShopFeeCents('c', { shopTotalCents: 5400, feeBucketCents: 2400 }, signedDb)) === shopServiceFeeCents(7800));
  ok('off: a course that hasn’t signed for the fee pays none on buckets or items', (await roundShopFeeCents('c', { shopTotalCents: 5400, feeBucketCents: 2400 }, unsignedDb)) === 0);
  ok('no buckets, no items: 0', (await roundShopFeeCents('c', { shopTotalCents: 0, feeBucketCents: 0 }, signedDb)) === 0);
  ok('a pre-read flag decides it without reading again (on with an unsigned db, off with a signed one)', (await roundShopFeeCents('c', { shopTotalCents: 0, feeBucketCents: 2400, feeOn: true }, unsignedDb)) === 24 && (await roundShopFeeCents('c', { shopTotalCents: 0, feeBucketCents: 2400, feeOn: false }, signedDb)) === 0);
  ok('the booking page’s fee flag follows the course’s signed agreement only (no separate switch)', /const rangeFeeOn = sellsBuckets && await shopFeeOn\(dbCourse\.id\);/.test(readFileSync('src/lib/public-course.ts', 'utf8')));

  await cleanup();
  const op = await prisma.courseOperator.create({ data: { name: 'x', email: `${TAG}@t.local`, password: 'x' } });
  const c = await prisma.course.create({ data: { name: 'Range Tax', slug: `${TAG}-a`, operatorId: op.id, address: '1 Main', city: 'Paramus', state: 'NJ', zipCode: '07652', holes: 18, par: 72, timezone: 'UTC', stripeAccountId: 'acct_rt', stripeAccountActive: true, shopTaxOn: true, hasDrivingRange: true, sellRangeOnline: true, rangeBallsFree: false } });
  const small = await prisma.shopItem.create({ data: { courseId: c.id, name: 'Small', category: 'Range', rangeBalls: 40, priceCents: 800, taxCategory: 'general' } });
  const big = await prisma.shopItem.create({ data: { courseId: c.id, name: 'Jumbo', category: 'Range', rangeBalls: 120, priceCents: 1600, taxCategory: 'services' } });
  let n = 0;
  const round = async (data: Record<string, unknown>) => {
    const tt = await prisma.teeTime.create({ data: { courseId: c.id, date: '2031-06-01', time: `08:${String(n++).padStart(2, '0')}`, holes: 18, playersBooked: 2, greenFeeCents: 5000, cartFeeCents: 0 } });
    return prisma.booking.create({ data: { teeTimeId: tt.id, courseId: c.id, golferName: 'Ann', golferEmail: `${TAG}@g.local`, players: 2, greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 300, status: 'confirmed', paymentStatus: 'no_payment_method', source: 'online', totalAmount: 10300, ...data } as never });
  };

  // ── roundTaxLines ──
  {
    const b = await round({ rangeBallsTotal: 3200, totalAmount: 13500, rangeBuckets: [{ itemId: small.id, name: 'Small', balls: 40, unitCents: 800, qty: 2, taxed: true }, { itemId: big.id, name: 'Jumbo', balls: 120, unitCents: 1600, qty: 1, taxed: true }] });
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id }, include: { shopItems: true } });
    const lines = await roundTaxLines(prisma, row);
    ok('tax lines: one per bucket, at the price booked, each at its item’s tax category (the register’s rule)',
      lines.length === 2 && lines.some(l => l.id === `range:${small.id}` && l.unitPriceCents === 800 && l.quantity === 2 && l.taxCategory === 'general')
      && lines.some(l => l.id === `range:${big.id}` && l.unitPriceCents === 1600 && l.quantity === 1 && l.taxCategory === 'services'), lines);
    const before = createCalls;
    const t = await ensureShopTax(b.id);
    ok('a round with only buckets is quoted: 6.625% of $16.00 + 6.625% of $16.00 = $2.12', t.ok && t.shopTaxCents === 106 + 106 && createCalls === before + 1, t);
    ok('…the quote was asked for the bucket lines', lastLines.length === 2 && lastLines.every(l => l.reference.startsWith('range:')), lastLines);
    const r2 = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    ok('the round’s charge includes the buckets’ tax', roundChargeCents(r2) === 13500 + 212, roundChargeCents(r2));
    await ensureShopTax(b.id);
    ok('unchanged buckets: no second quote', createCalls === before + 1);

    // Checkout: one Small comes off → re-totalled and re-quoted.
    const ch = await setCheckoutExtras(c.id, b.id, { buckets: { [small.id]: 1, [big.id]: 1 } }, { type: 'staff', id: op.id } as never);
    ok('checkout: a bucket comes off', ch.ok && ch.ok && ch.rangeBallsTotal === 2400, ch);
    const t2 = await ensureShopTax(b.id);
    ok('…and the tax follows ($0.53 + $1.06)', t2.ok && t2.shopTaxCents === 53 + 106 && createCalls === before + 2, t2);
    const r3 = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    ok('…the fee re-totalled with the rule (this course hasn’t signed for the fee: 0)', r3.shopFeeCents === 0, r3.shopFeeCents);
  }
  {
    const b = await round({ rangeBallsTotal: 1500, totalAmount: 11800, rangeBallsSize: 'small:1' });
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id }, include: { shopItems: true } });
    const lines = await roundTaxLines(prisma, row);
    ok('a booking from before the list ("as booked"): never taxed', lines.length === 0, lines);
  }
  {
    // A booking made before RANGE-TAX (lines without `taxed`): its golfer was told the price without tax — never re-priced.
    await prisma.course.update({ where: { id: c.id }, data: { shopTaxOn: true } });
    const b = await round({ rangeBallsTotal: 1600, totalAmount: 11900, rangeBuckets: [{ itemId: big.id, name: 'Jumbo', balls: 120, unitCents: 1600, qty: 1 }] });
    const before = createCalls;
    const t = await ensureShopTax(b.id);
    ok('a booking from before RANGE-TAX: no tax on its buckets, Stripe not asked', t.ok && t.shopTaxCents === 0 && createCalls === before, t);
    // Staff add a bucket at checkout now: only the new one is taxed; the one booked before keeps its price.
    const ch = await setCheckoutExtras(c.id, b.id, { buckets: { [small.id]: 1 } }, { type: 'staff', id: op.id } as never);
    const t2 = await ensureShopTax(b.id);
    ok('…a bucket added at checkout now is taxed, the old one is not ($0.53)', ch.ok && t2.ok && t2.shopTaxCents === 53 && lastLines.length === 1 && lastLines[0].reference === `range:${small.id}`, { ch, t2, lastLines });
  }
  {
    const b = await round({ rangeBallsTotal: 0, totalAmount: 10300, rangeBuckets: [{ itemId: small.id, name: 'Small', balls: 40, unitCents: 0, qty: 1 }] });
    const before = createCalls;
    const t = await ensureShopTax(b.id);
    ok('a $0 bucket (balls included) is not taxed and asks Stripe nothing', t.ok && t.shopTaxCents === 0 && createCalls === before, t);
  }
  {
    // The register shows what the counter then takes: an unquoted round is quoted before its amount is shown.
    const b = await round({ rangeBallsTotal: 1600, totalAmount: 11900, rangeBuckets: [{ itemId: big.id, name: 'Jumbo', balls: 120, unitCents: 1600, qty: 1, taxed: true }] });
    const reg = await registerRounds(c.id, '2031-06-01', '00:00');
    const shown = reg.owing.find(o => o.bookingId === b.id);
    const settled = await settleAtCounter(c.id, b.id, { actor: { type: 'staff', id: op.id } as never, actorName: 'Test' });
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    ok('register: the amount shown includes the buckets’ tax, and is what the counter takes and records', !!shown && shown.dueCents === 11600 + 106 && settled.ok && settled.amountCents === shown.dueCents && row.shopTaxCents === 106 && row.shopFeeCents === 0, { shown, settled, tax: row.shopTaxCents });
  }
  {
    await prisma.course.update({ where: { id: c.id }, data: { shopTaxOn: false } });
    const b = await round({ rangeBallsTotal: 800, totalAmount: 11100, rangeBuckets: [{ itemId: small.id, name: 'Small', balls: 40, unitCents: 800, qty: 1, taxed: true }] });
    const t = await ensureShopTax(b.id);
    ok('a course with sales tax off: no tax on buckets', t.ok && t.shopTaxCents === 0, t);
  }

  // ── #749: off, then on, at a real course: the booking page's fee flag and a round's fee on its buckets ──
  {
    const v = SHOP_FEE_FIRST_VERSION, doc = loadDocument('operator_agreement', v);
    if (await prisma.agreementVersion.findUnique({ where: { document_version: { document: 'operator_agreement', version: v } } })) {
      throw new Error(`Operator Agreement ${v} is already published in this database — run this test on a throwaway local database.`);
    }
    ok('the fee version covers range-ball buckets bought with a round', /range-ball buckets bought with it/.test(doc.markdown));
    await prisma.course.update({ where: { id: c.id }, data: { active: true, liveStatus: 'live' } });
    // Sold the way POST /api/bookings sells them: onlineBuckets over the course's list, stamped with shopFeeOn now.
    const sell = async (want: { id: string; qty: number }[], extra: Record<string, unknown> = {}) => {
      const course = await prisma.course.findUniqueOrThrow({ where: { id: c.id } });
      const r = onlineBuckets(course, { rangeBuckets: want }, await courseBuckets(prisma, c.id), await shopFeeOn(c.id));
      if (!r.ok) throw new Error(r.error);
      const b = await round({ rangeBallsTotal: r.total, totalAmount: 10300 + r.total, rangeBuckets: snapshotOf(r.lines), ...extra });
      await prisma.$transaction(tx => retotal(tx, c.id, b.id));
      return b;
    };
    const b = await sell([{ id: small.id, qty: 1 }, { id: big.id, qty: 1 }]);
    const swap = await sell([{ id: big.id, qty: 1 }]);
    const off = await loadPublicCourse(c.slug);
    ok('off: not signed — the booking page adds no fee to its buckets', !!off && off.range_buckets.length > 0 && off.range_fee_on === false, off?.range_fee_on);

    // The booking route against the fee the page showed (rangeFeeCents). The course asks for a card (a late fee), so a
    // request that passes the fee check stops at "add a card" — nothing is booked or charged here.
    const postTime = await prisma.teeTime.create({ data: { courseId: c.id, date: addDaysStr(todayIn('UTC'), 2), time: '10:00', holes: 18, greenFeeCents: 5000, cartFeeCents: 0 } });
    const post = async (shown: number | undefined) => {
      await prisma.course.update({ where: { id: c.id }, data: { lateCancellationFeeCents: 1000 } });
      const res = await bookingPOST(new NextRequest('http://localhost/api/bookings', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.50' },
        body: JSON.stringify({ teeTimeId: postTime.id, players: 2, golferName: 'Pat Golfer', golferEmail: `${TAG}-post@g.local`, termsAccepted: true,
          rangeBuckets: [{ id: small.id, qty: 1, unitCents: 800 }, { id: big.id, qty: 1, unitCents: 1600 }], ...(shown === undefined ? {} : { rangeFeeCents: shown }) }) }));
      await prisma.course.update({ where: { id: c.id }, data: { lateCancellationFeeCents: 0 } });
      return { status: res.status, body: await res.json() as { error?: string; code?: string } };
    };
    const passed = (r: { status: number; body: { error?: string } }) => r.status === 400 && /add a card/.test(r.body.error ?? '');
    const offWrong = await post(24);
    ok('booking route, off: a page that showed a fee the booking wouldn’t carry is refused (409 range)', offWrong.status === 409 && offWrong.body.code === 'range', offWrong);
    const offNone = await post(undefined), offZero = await post(0);
    ok('booking route, off: no fee shown (none sent, or 0) passes the fee check', passed(offNone) && passed(offZero), { offNone, offZero });
    const bRow = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    ok('off: not signed — the round’s buckets carry no fee, and its lines are not stamped feeOn',
      bRow.shopFeeCents === 0 && Array.isArray(bRow.rangeBuckets) && (bRow.rangeBuckets as { taxed?: boolean; feeOn?: boolean }[]).every(l => l.taxed && l.feeOn === undefined), bRow.rangeBuckets);
    await prisma.agreementAcceptance.create({ data: { courseId: c.id, document: 'operator_agreement', version: v, textHash: doc.hash, signerName: 'Pat', signerTitle: 'GM', signerEmail: `${TAG}@t.local`, authorityAttested: true } });
    ok('off: signed, but the version is not published', (await loadPublicCourse(c.slug))?.range_fee_on === false);
    await prisma.agreementVersion.create({ data: { document: 'operator_agreement', version: v, textHash: doc.hash, effectiveAt: new Date(Date.now() - 60_000) } });
    publishedHere = true;
    const on = await loadPublicCourse(c.slug);
    ok('on: signed and published — the booking page adds the fee to its buckets', on?.range_fee_on === true, on?.range_fee_on);
    const onNone = await post(undefined), onZero = await post(0), onLow = await post(23);
    ok('booking route, on: a page that showed no fee (none sent, or 0) or a different one is refused (409 range), nothing booked',
      [onNone, onZero, onLow].every(r => r.status === 409 && r.body.code === 'range') && (await prisma.booking.count({ where: { teeTimeId: postTime.id } })) === 0, { onNone, onZero, onLow });
    const onRight = await post(24);
    ok('booking route, on: the fee the page showed ($0.24) passes the fee check', passed(onRight), onRight);
    const onBad = await post('24' as unknown as number);
    ok('booking route: a shown fee that isn’t whole cents is refused (400)', onBad.status === 400 && onBad.body.code === 'range', onBad);

    // End to end (#749 review): a no-card booking (the course asks for no card) through the real POST /api/bookings
    // with the fee on. The right fee books, its lines stamped and the fee stored; a wrong or missing one books nothing.
    let e2eN = 0;
    const book = async (shown: number | undefined) => {
      const tt = await prisma.teeTime.create({ data: { courseId: c.id, date: addDaysStr(todayIn('UTC'), 3), time: `11:${String(e2eN).padStart(2, '0')}`, holes: 18, greenFeeCents: 5000, cartFeeCents: 0 } });
      const res = await bookingPOST(new NextRequest('http://localhost/api/bookings', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.51' },
        body: JSON.stringify({ teeTimeId: tt.id, players: 2, golferName: 'Pat Golfer', golferEmail: `${TAG}-e2e${e2eN++}@g.local`, termsAccepted: true, cartSelected: false,
          rangeBuckets: [{ id: small.id, qty: 1, unitCents: 800 }, { id: big.id, qty: 1, unitCents: 1600 }], ...(shown === undefined ? {} : { rangeFeeCents: shown }) }) }));
      return { tt, status: res.status, body: await res.json() as { bookingId?: string; rangeFeeTotal?: number; error?: string; code?: string } };
    };
    const e2eWrong = await book(23), e2eMissing = await book(undefined);
    const refusedMsg = 'The total for your range balls changed. Refresh the page to see it.';
    ok('booking route end to end, on: a wrong or missing fee is refused (409 range, "the total … changed") and books nothing',
      [e2eWrong, e2eMissing].every(r => r.status === 409 && r.body.code === 'range' && r.body.error === refusedMsg)
      && (await prisma.booking.count({ where: { teeTimeId: { in: [e2eWrong.tt.id, e2eMissing.tt.id] } } })) === 0, { e2eWrong, e2eMissing });
    const e2eRight = await book(24);
    const e2eRow = e2eRight.body.bookingId ? await prisma.booking.findUnique({ where: { id: e2eRight.body.bookingId } }) : null;
    ok('booking route end to end, on: the fee the page showed ($0.24) books with no card, its lines stamped taxed + feeOn, shopFeeCents 24',
      e2eRight.status === 200 && !!e2eRow && e2eRow.teeTimeId === e2eRight.tt.id && !e2eRow.stripePaymentMethodId
      && e2eRow.shopFeeCents === 24 && e2eRow.rangeBallsTotal === 2400 && e2eRight.body.rangeFeeTotal === 0.24
      && Array.isArray(e2eRow.rangeBuckets) && (e2eRow.rangeBuckets as { taxed?: boolean; feeOn?: boolean }[]).length === 2
      && (e2eRow.rangeBuckets as { taxed?: boolean; feeOn?: boolean }[]).every(l => l.taxed === true && l.feeOn === true),
      { status: e2eRight.status, body: e2eRight.body, fee: e2eRow?.shopFeeCents, pay: e2eRow?.paymentStatus, lines: e2eRow?.rangeBuckets });

    // RANGE-FEE-ON (#749 security review): the booking made while the fee was off never picks it up on its buckets
    // (the golfer wasn't shown it); what staff add now — a shop item, a new bucket — carries it.
    await prisma.$transaction(tx => retotal(tx, c.id, b.id));
    ok('on: a booking made with the fee off — its buckets still carry no fee', (await prisma.booking.findUniqueOrThrow({ where: { id: b.id } })).shopFeeCents === 0);
    const glove = await prisma.shopItem.create({ data: { courseId: c.id, name: 'Glove', category: 'Gear', priceCents: 2000, taxCategory: 'general' } });
    const added = await addItemToBooking(c.id, b.id, glove.id, 1, 'Test');
    ok('on: …staff add a $20.00 item: the item carries 1% ($0.20), the old buckets still none', added.ok && added.shopFeeCents === 20, added);
    const mid = await prisma.shopItem.create({ data: { courseId: c.id, name: 'Medium', category: 'Range', rangeBalls: 80, priceCents: 1200, taxCategory: 'general' } });
    const addB = await setCheckoutExtras(c.id, b.id, { buckets: { [mid.id]: 1 } }, { type: 'staff', id: op.id } as never);
    const bAfter = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    ok('on: …staff add a $12.00 bucket at checkout: it is stamped and carries 1%, the old ones none ($20.00 + $12.00 → $0.32)',
      addB.ok && bAfter.shopFeeCents === shopServiceFeeCents(2000 + 1200)
      && (bAfter.rangeBuckets as { itemId: string; feeOn?: boolean }[]).filter(l => l.feeOn).map(l => l.itemId).join() === mid.id, { addB, fee: bAfter.shopFeeCents, lines: bAfter.rangeBuckets });
    // Item 3: a swap at the same total (the fee-off Jumbo for two Smalls sold now) re-totals the fee.
    const swapped = await setCheckoutExtras(c.id, swap.id, { buckets: { [big.id]: 0, [small.id]: 2 } }, { type: 'staff', id: op.id } as never);
    const swRow = await prisma.booking.findUniqueOrThrow({ where: { id: swap.id } });
    ok('on: a swap at the same total ($16.00 fee-off Jumbo → 2 × $8.00 Small now) re-totals the fee ($0.16)',
      swapped.ok && swapped.rangeBallsTotal === 1600 && swRow.rangeBallsTotal === 1600 && swRow.shopFeeCents === 16, { swapped, fee: swRow.shopFeeCents });

    // A booking made with the fee on: its buckets are stamped and carry 1% ($24.00 → $0.24).
    const b2 = await sell([{ id: small.id, qty: 1 }, { id: big.id, qty: 1 }]);
    ok('on: a booking made with the fee on — its buckets carry 1% ($24.00 → $0.24)', (await prisma.booking.findUniqueOrThrow({ where: { id: b2.id } })).shopFeeCents === 24);

    // The manage page's payload: the fee on its own, apart from the tax ($0.53 + $1.06), never folded into a tax line.
    await prisma.course.update({ where: { id: c.id }, data: { shopTaxOn: true } }); // the block above turned it off
    await prisma.booking.update({ where: { id: b2.id }, data: { checkInToken: `${TAG}-tok-749` } });
    const quoted = await ensureShopTax(b2.id);
    const ip = '203.0.113.49';
    const res = await manageGET(new NextRequest(`http://localhost/api/manage/${b2.id}?token=${TAG}-tok-749`, { headers: { 'x-forwarded-for': ip } }), { params: Promise.resolve({ bookingId: b2.id }) });
    const m = await res.json();
    await prisma.rateLimit.deleteMany({ where: { key: `manage:get:${ip}` } });
    ok('on: the manage payload sends the fee ($0.24) and the tax ($1.59) separately; the shop line is their sum',
      res.ok && quoted.ok && m.shopFeeCents === 24 && m.shopTaxCents === 159 && m.shopItemsCents === 0 && m.shopChargeCents === 24 + 159, m);

    // Cam 2026-12-13: "Everything should be charged that fee but cash" — a round staff entered by phone (no $1.50)
    // carries the 1% on its buckets when paid by card, like an online one.
    const phone = await round({ source: 'phone', accessFeeTotal: 0, rangeBallsTotal: 800, totalAmount: 10800, rangeBuckets: [{ itemId: small.id, name: 'Small', balls: 40, unitCents: 800, qty: 1, taxed: true, feeOn: true }] });
    await prisma.$transaction(tx => retotal(tx, c.id, phone.id));
    ok('on: a round staff entered by phone carries no $1.50 but its buckets carry 1% ($8.00 → $0.08)', (await prisma.booking.findUniqueOrThrow({ where: { id: phone.id } })).shopFeeCents === 8);

    // The counter at a course with the fee on: the card reader's amount carries the fee, cash at the counter doesn't,
    // and settling there zeroes it on the round.
    const reg = await registerRounds(c.id, '2031-06-01', '00:00');
    const shown = reg.owing.find(o => o.bookingId === b2.id);
    const settled = await settleAtCounter(c.id, b2.id, { actor: { type: 'staff', id: op.id } as never, actorName: 'Test' });
    const paid = await prisma.booking.findUniqueOrThrow({ where: { id: b2.id } });
    ok('on: the card reader’s amount includes the fee, the counter’s cash amount does not',
      !!shown && shown.cardCents === 12700 + 24 + 159 && shown.dueCents === 12700 - 300 + 159, shown);
    ok('on: paid at the counter, the round’s fee is zeroed and the counter took no fee',
      settled.ok && settled.amountCents === 12700 - 300 + 159 && paid.shopFeeCents === 0 && paid.paymentStatus === 'paid_offline', { settled, fee: paid.shopFeeCents });
    await prisma.agreementVersion.deleteMany({ where: { document: 'operator_agreement', version: v } });
    publishedHere = false;
  }

  // ── Revenue: the tax on a round's buckets is Range money ──
  {
    const sp = splitOf({ what: 'round', direction: 'in', amountCents: 10000 + 2400 + 159, platformFeeCents: 0, bookingId: 'b', saleId: null },
      { greenFeeTotal: 10000, cartFeeTotal: 0, rangeBallsTotal: 2400, rangeBuckets: [{ itemId: 'i', name: 'Big', balls: 100, unitCents: 2400, qty: 1, taxed: true }], shopTaxCents: 159, shopItems: [] }, undefined);
    ok('revenue: a round’s bucket tax goes with Range, not the pro shop', sp.rangeCents === 2400 + 159 && (sp.shopCents ?? 0) === 0, sp);
    const old = splitOf({ what: 'round', direction: 'in', amountCents: 10000 + 2400 + 5000 + 331, platformFeeCents: 0, bookingId: 'b', saleId: null },
      { greenFeeTotal: 10000, cartFeeTotal: 0, rangeBallsTotal: 2400, rangeBuckets: [{ itemId: 'i', name: 'Big', balls: 100, unitCents: 2400, qty: 1 }], shopTaxCents: 331, shopItems: [{ unitPriceCents: 5000, quantity: 1, taxCategory: 'general', shopItem: { category: 'Balls', rangeBalls: null } }] }, undefined);
    ok('revenue: a round from before RANGE-TAX splits as it always did (its tax is all the items’)', old.rangeCents === 2400 && old.shopCents === 5000 + 331, old);
  }

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); await prisma.$disconnect(); process.exit(1); });
