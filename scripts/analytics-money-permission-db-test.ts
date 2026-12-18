// Audit 2026-11-29 against a real database, through the real route handlers: a login with analytics.view but not
// money.payments gets no money field from GET /api/operator/analytics (nor /shop, /no-shows, /projections), and
// what it does get is exactly the money login's reply with the money taken out. A login with money.payments gets the
// same reply as the owner. Run: npx tsx scripts/analytics-money-permission-db-test.ts
// (needs DATABASE_URL — a local Postgres, never prod)
import { NextRequest } from 'next/server';

let jar: Record<string, string> = {};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers');
nextHeaders.cookies = async () => ({ get: (n: string) => (jar[n] ? { name: n, value: jar[n] } : undefined), getAll: () => [], has: (n: string) => n in jar, set: () => {} });
nextHeaders.headers = async () => new Headers({ 'user-agent': 'test-browser' });
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextServer = require('next/server');
nextServer.after = (task: unknown) => { void Promise.resolve(typeof task === 'function' ? (task as () => unknown)() : task).catch(() => {}); };

import { prisma } from '../src/lib/prisma';
import { signStaffToken, signToken } from '../src/lib/auth';
import { recordMove } from '../src/lib/money-ledger';
import { todayIn, addDaysStr } from '../src/lib/course-time';
import { teeTimeInstant } from '../src/lib/booking-events';
import { analyticsWithoutMoney, stockWithoutMoney, isAnalyticsMoneyKey } from '../src/lib/analytics-page';
import { GET as analyticsGet } from '../src/app/api/operator/analytics/route';
import { GET as shopGet } from '../src/app/api/operator/analytics/shop/route';
import { GET as noShowsGet } from '../src/app/api/operator/analytics/no-shows/route';
import { GET as projectionsGet } from '../src/app/api/operator/analytics/projections/route';
import { GET as overviewGet } from '../src/app/api/operator/analytics/overview/route';

const TAG = 'anmoneypermdbtest';
let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)?.slice(0, 600)}`); if (!c) failed++; };
const moneyPaths = (o: unknown, at = ''): string[] => Array.isArray(o) ? o.flatMap((x, i) => moneyPaths(x, `${at}[${i}]`))
  : !o || typeof o !== 'object' ? [] : Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => [...(isAnalyticsMoneyKey(k) ? [`${at}.${k}`] : []), ...moneyPaths(v, `${at}.${k}`)]);
const tz = 'UTC';

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.bookingEvent.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.shopSale.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.shopItem.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'analytics' }, OR: ids.map(id => ({ key: { contains: id } })) } });
  await prisma.courseStaff.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

(async () => {
  if (/neon\.tech|greenreserve\.app/.test(process.env.DATABASE_URL ?? '')) { console.error('Refusing: DATABASE_URL looks like prod.'); process.exit(1); }
  process.env.RESEND_API_KEY = '';
  await cleanup();
  const today = todayIn(tz);
  const d = (n: number) => addDaysStr(today, -n);
  const op = await prisma.courseOperator.create({ data: { name: 'Owner', email: `${TAG}+op@t.local`, password: 'x', emailVerified: true } });
  const course = await prisma.course.create({ data: { name: 'Money Perm GC', slug: `${TAG}-c`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '9', holes: 18, timezone: tz, cancellationHours: 24 } });
  const tt = (date: string, time = '08:00') => prisma.teeTime.create({ data: { courseId: course.id, date, time, holes: 18, greenFeeCents: 5000, cartFeeCents: 2000, playersAvailable: 4 } });
  const bk = (teeTimeId: string, o: Record<string, unknown>) => prisma.booking.create({ data: {
    teeTimeId, courseId: course.id, golferName: 'Pat Golfer', golferEmail: `${TAG}+pat@t.local`, golferPhone: '+12025550101', players: 2,
    greenFeeTotal: 10000, cartFeeTotal: 4000, accessFeeTotal: 300, totalAmount: 14300, status: 'confirmed', ...o,
  } });
  // A paid round, a counter round not yet paid, a no-show, a golfer's late cancel, an open tee time; ledger money.
  const t1 = await tt(d(5)), t2 = await tt(d(4)), t3 = await tt(d(3)), t4 = await tt(d(2)); await tt(d(1));
  const paid = await bk(t1.id, { status: 'completed', paymentStatus: 'paid', checkedInAt: teeTimeInstant(tz, d(5), '08:00')! });
  await recordMove({ courseId: course.id, what: 'round', direction: 'in', method: 'card', account: 'course', amountCents: 14300, platformFeeCents: 300, stripeId: `pi_${TAG}_1`, bookingId: paid.id, at: teeTimeInstant(tz, d(5), '07:50')! });
  await bk(t2.id, { status: 'completed', paymentStatus: 'pending', source: 'walk_in', checkedInAt: teeTimeInstant(tz, d(4), '08:00')!, golferEmail: `${TAG}+lee@t.local`, golferName: 'Lee' });
  await bk(t3.id, { paymentStatus: 'pending', noShowAt: teeTimeInstant(tz, d(3), '09:00')!, golferEmail: `${TAG}+sam@t.local`, golferName: 'Sam' });
  await bk(t4.id, { status: 'cancelled', paymentStatus: 'pending', cancelledAt: teeTimeInstant(tz, d(2), '06:00')!, golferEmail: `${TAG}+kim@t.local`, golferName: 'Kim' });
  await prisma.shopItem.create({ data: { courseId: course.id, name: 'Rain jacket', category: 'Apparel', priceCents: 8000, costCents: 4000, stockCount: 3, createdAt: new Date(Date.now() - 200 * 86400000) } });
  // A walk-up shop sale in the dates (Cam 2026-12-18: its dollars are for money.payments only): two sleeves at $15, $1 off.
  await prisma.shopSale.create({ data: { courseId: course.id, status: 'paid_cash', totalCents: 2900, discountCents: 100, paidAt: teeTimeInstant(tz, d(2), '10:00')!, lines: { create: [{ name: 'Sleeve of balls', unitPriceCents: 1500, quantity: 2 }] } } });

  const staff = async (n: string, permissions: string[]) => {
    const s = await prisma.courseStaff.create({ data: { courseId: course.id, name: n, email: `${TAG}+${n}@t.local`, password: 'x', active: true, permissions, permissionsSetAt: new Date() } });
    return signStaffToken({ staffId: s.id, courseId: course.id, email: s.email, sv: 0 });
  };
  // Contact for both, so the only difference between them is money.
  const noMoney = await staff('nomoney', ['analytics.view', 'sheet.golfer_contact']);
  const withMoney = await staff('withmoney', ['analytics.view', 'sheet.golfer_contact', 'money.payments']);
  const owner = await signToken({ operatorId: op.id, email: op.email, sv: 0 });

  const q = `from=${d(10)}&to=${today}&compare=1`;
  const call = async (token: string, h: (r: NextRequest) => Promise<Response>, path: string) => {
    jar = { gr_operator: token };
    const r = await h(new NextRequest(`http://localhost${path}`));
    return { status: r.status, body: await r.json() };
  };
  const get = (token: string) => call(token, analyticsGet, `/api/operator/analytics?${q}`);
  const [o, m, n] = [await get(owner), await get(withMoney), await get(noMoney)];
  ok('all three are allowed (analytics.view)', o.status === 200 && m.status === 200 && n.status === 200, [o.status, m.status, n.status, n.body]);
  ok('the owner\'s reply carries money (collected, not paid, GreenReserve fees, ledger, no-show and cancel dollars, spend)',
    o.body.revenue.collectedCents > 0 && o.body.revenue.notPaidCents > 0 && o.body.revenue.greenReserveFeesCents > 0 && o.body.ledger?.grossCents > 0
    && o.body.noShows.impactCents > 0 && o.body.cancellations.lostCents > 0 && o.body.customers.topByRounds.some((r: { spendCents: number }) => r.spendCents > 0), o.body.revenue);
  ok('with money.payments: the same reply as the owner, byte for byte', JSON.stringify(m.body) === JSON.stringify(o.body));
  ok('without money.payments: no money field at any depth', moneyPaths(n.body).length === 0, moneyPaths(n.body).slice(0, 20));
  // The tabs' key numbers and tables (#781) are built for the login on the server, so they are held apart below.
  const { tabs: nTabs, ...nRest } = n.body; const { tabs: mTabs, ...mRest } = m.body;
  ok('…and exactly the money login\'s reply with the money taken out (nothing else changed)', JSON.stringify(nRest) === JSON.stringify(analyticsWithoutMoney(mRest)));
  type TabRow = { key: string; unit: string; dollars: string | null };
  type Tab = { keys: TabRow[]; tables: Record<string, { rows: TabRow[]; dollarsHead: string | null } | null> };
  const tabRows = (t: Record<string, Tab>) => Object.values(t).flatMap(x => [...x.keys, ...Object.values(x.tables).flatMap(y => y?.rows ?? [])]);
  const moneyUnit = (r: TabRow) => r.unit === 'cents' || r.unit === 'cents2';
  ok('tabs: the money login gets money key numbers, the money tables and dollars',
    tabRows(mTabs).some(moneyUnit) && !!mTabs.book.tables.posted && JSON.stringify(mTabs).includes('$'), Object.keys(mTabs.book.tables));
  ok('tabs without money.payments: no money row, no money table, no dollar figure anywhere',
    tabRows(nTabs).length > 0 && !tabRows(nTabs).some(r => moneyUnit(r) || r.dollars != null) && !nTabs.book.tables.posted && !nTabs.golfers.tables.tiers
    && Object.values(nTabs as Record<string, Tab>).every(x => Object.values(x.tables).every(y => !y || y.dollarsHead == null))
    && !JSON.stringify(nTabs).includes('$') && !/earned|below|posted price|revenue/i.test(JSON.stringify(nTabs)), JSON.stringify(nTabs).match(/.{0,60}(\$|earned|below|posted price|revenue).{0,40}/i)?.[0]);
  ok('repeat no-shows leave the route as counts only, for every login', [o, m, n].every(x => Array.isArray(x.body.noShows.repeat) && x.body.noShows.repeat.every((r: object) => Object.keys(r).join() === 'count')));
  ok('tabs: no golfer name in any login\'s rows', !/Pat Golfer|\b(Lee|Sam|Kim)\b|@/.test(JSON.stringify([o.body.tabs, mTabs, nTabs])), JSON.stringify([o.body.tabs, mTabs, nTabs]).match(/.{0,40}(Pat Golfer|\b(Lee|Sam|Kim)\b|@).{0,40}/)?.[0]);
  ok('…the counts the page shows stay (bookings, rounds played, fill, no-shows, cancellations, golfers)',
    n.body.headline.bookings === o.body.headline.bookings && n.body.revenue.roundsPlayed === o.body.revenue.roundsPlayed && n.body.utilization.fillPct === o.body.utilization.fillPct
    && n.body.noShows.count === 1 && n.body.cancellations.count === 1 && n.body.customers.topByRounds.length === o.body.customers.topByRounds.length && n.body.unfilled.openSpots === o.body.unfilled.openSpots, n.body.headline);
  ok('…and the compare period has no money either', n.body.compare && moneyPaths(n.body.compare).length === 0 && n.body.compare.headline.bookings === o.body.compare.headline.bookings);

  // Pro shop: stock value only with money.payments; the rest as before.
  const shopQ = `/api/operator/analytics/shop?from=${d(10)}&to=${today}`;
  const [sm, sn] = [await call(withMoney, shopGet, shopQ), await call(noMoney, shopGet, shopQ)];
  ok('shop: the money login sees stock value and ledger shop money', sm.status === 200 && sm.body.stock.retailValueCents === 24000 && sm.body.stock.notSelling[0]?.retailValueCents === 24000 && 'ledgerSalesCents' in sm.body, sm.body.stock);
  ok('shop without money: no stock value, no ledger shop money', sn.status === 200 && moneyPaths(sn.body.stock).length === 0 && !('ledgerSalesCents' in sn.body) && sn.body.stock.units === 3 && sn.body.stock.notSelling[0]?.name === 'Rain jacket', sn.body.stock);
  const { stock: _a, ledgerSalesCents: _b, ledgerBeforeCents: _b2, keys: smKeys, tables: smTables, ...smRest } = sm.body; const { stock: _c, keys: snKeys, tables: snTables, ...snRest } = sn.body;
  // Cam 2026-12-18 (replaces the SHOP-4 exception): a login with analytics.view only gets no dollar figure from the shop route.
  ok('shop: the money login sees dollar sales by item, by category and in the totals', sm.body.items[0]?.salesCents === 3000 && sm.body.categories[0]?.salesCents === 3000 && sm.body.totals.salesCents === 3000 && sm.body.totals.walkUpCents === 3000 && sm.body.totals.discountsCents === 100 && smTables.category.measure === 'Sales' && smTables.best.extras.includes('Sales'), sm.body.totals);
  ok('shop without money.payments: no dollar field at any depth of the reply, and no dollar figure in its key numbers or tables',
    moneyPaths(sn.body).length === 0 && !JSON.stringify(sn.body).includes('$') && !/[:\[,](3000|2900)[,\]}]/.test(JSON.stringify(sn.body)) && !/"(sales|revenue|margin)/i.test(JSON.stringify(sn.body)), [moneyPaths(sn.body), JSON.stringify(sn.body).match(/.{0,50}(\$|[:\[,](3000|2900)[,\]}]).{0,30}/)?.[0]]);
  ok('…what sold and how many stay: the item, its category, the counts, By category as items sold, Best sellers with no Sales column',
    sn.body.items[0]?.name === 'Sleeve of balls' && sn.body.items[0].qty === 2 && sn.body.categories[0]?.qty === 2 && sn.body.totals.qty === 2 && sn.body.totals.transactions === 1
    && snTables.category.measure === 'Items sold' && snTables.category.rows[0].now === 2 && snTables.best.rows[0].now === 2 && !snTables.best.extras.includes('Sales'), [sn.body.totals, snTables]);
  ok('…and it is exactly the money login\'s report with the dollars taken out', JSON.stringify({ ...snRest }) === JSON.stringify(analyticsWithoutMoney(smRest)) && JSON.stringify(sn.body.stock) === JSON.stringify(stockWithoutMoney(sm.body.stock)));

  ok('shop without money: no ledger money for the period before, no money key number, no sales-against-rounds table, no dollars',
    !('ledgerBeforeCents' in sn.body) && !snKeys.some((k: TabRow) => moneyUnit(k)) && !snTables.rounds && !JSON.stringify([snKeys, snTables]).includes('$') && Array.isArray(smKeys), [snKeys, Object.keys(snTables)]);
  // No-shows and projections: already redacted; held here so they stay that way.
  const nsQ = `/api/operator/analytics/no-shows?from=${d(10)}&to=${today}`;
  const [nm, nn] = [await call(withMoney, noShowsGet, nsQ), await call(noMoney, noShowsGet, nsQ)];
  ok('no-shows: money for the money login, none without', moneyPaths(nm.body).length > 0 && moneyPaths(nn.body).length === 0 && nn.body.totals.noShows === nm.body.totals.noShows, moneyPaths(nn.body));
  const [pm, pn] = [await call(withMoney, () => projectionsGet(), '/api/operator/analytics/projections'), await call(noMoney, () => projectionsGet(), '/api/operator/analytics/projections')];
  ok('projections: no revenue estimate without money', pm.status === 200 && pn.status === 200 && moneyPaths(pn.body).length === 0 && 'revenueCents' in pm.body.next, moneyPaths(pn.body));

  // ANALYTICS-6 (#780): Overview. Money rows are left out whole for a login without money.payments; each row's
  // this-period number is the one its own tab reads for the same dates.
  type Row = { key: string; label: string; unit: string; now: number | null; before: number | null; trend: unknown };
  type Ov = { blocks: { key: string; rows: Row[] }[] };
  const ovQ = `/api/operator/analytics/overview?from=${d(10)}&to=${today}`;
  const [oo, om, on] = [await call(owner, overviewGet, ovQ), await call(withMoney, overviewGet, ovQ), await call(noMoney, overviewGet, ovQ)];
  const rowsOf = (b: Ov) => b.blocks.flatMap(x => x.rows.map(r => ({ ...r, id: `${x.key}.${r.key}` })));
  // Rounds paid below the posted price is a count, and still a money row (Cam 2026-12-17).
  const isMoney = (r: Row & { id?: string }) => r.unit === 'cents' || r.unit === 'cents2' || r.id === 'book.below';
  const row = (b: Ov, id: string) => rowsOf(b).find(r => r.id === id);
  ok('overview: all three are allowed', oo.status === 200 && om.status === 200 && on.status === 200, [oo.status, om.status, on.status]);
  ok('overview: the money login gets money rows (unsold value, lost to no-shows, lost to late cancels, stock not selling)',
    ['sheet.unsold_value', 'noshow.lost', 'noshow.late', 'shop.stale'].every(id => !!row(om.body, id)) && row(om.body, 'shop.stale')?.now === 24000, rowsOf(om.body).map(r => r.id));
  ok('overview without money.payments: no money row in the reply', rowsOf(on.body).length > 0 && !rowsOf(on.body).some(isMoney) && !/value|lost to|revenue|fees|stock|margin|average transaction/i.test(JSON.stringify(on.body.blocks)), rowsOf(on.body).filter(isMoney));
  ok('…and every other row is the money login\'s, unchanged', JSON.stringify(rowsOf(on.body)) === JSON.stringify(rowsOf(om.body).filter(r => !isMoney(r))));
  ok('overview: the three rows Cam defined go to the money login and not to a login without money.payments',
    !!row(om.body, 'sheet.earned') && !!row(om.body, 'book.below') && !['sheet.earned', 'book.below', 'shop.per_round'].some(id => row(on.body, id)), rowsOf(om.body).map(r => r.id));
  ok('overview: earned per spot and rounds below posted are the Tee sheet and Bookings figures',
    row(oo.body, 'sheet.earned')?.now === o.body.utilization.earnedPerSpotCents && row(oo.body, 'book.below')?.now === o.body.revenue.rates.belowPostedPct, [row(oo.body, 'sheet.earned'), row(oo.body, 'book.below')]);
  ok('overview: margin only for the owner', !row(om.body, 'shop.margin') && !row(on.body, 'shop.margin'));
  ok('overview: each number is its own tab\'s for the same dates',
    row(oo.body, 'sheet.fill')?.now === o.body.utilization.fillPct && row(oo.body, 'sheet.unsold')?.now === o.body.unfilled.openSpots && row(oo.body, 'sheet.unsold_value')?.now === o.body.unfilled.lostCents
    && row(oo.body, 'book.bookings')?.now === o.body.headline.bookings && row(oo.body, 'golfers.golfers')?.now === o.body.customers.identified && row(oo.body, 'golfers.quiet')?.now === o.body.customers.segments.counts.at_risk
    && row(oo.body, 'noshow.rate')?.now === nm.body.totals.ratePct && row(oo.body, 'noshow.lost')?.now === -nm.body.totals.lostValueCents && nm.body.totals.lostValueCents > 0 && row(oo.body, 'noshow.late')?.now === (nm.body.totals.lateCancelLostValueCents ? -nm.body.totals.lateCancelLostValueCents : 0),
    rowsOf(oo.body).map(r => [r.id, r.now]));
  ok('overview: a course a few days old has no period before and no trend lines on any row, Next 30 days included (its last 30 days start before the first tee time)',
    rowsOf(oo.body).some(r => r.id.startsWith('next.')) && rowsOf(oo.body).every(r => r.before === null && r.trend === null), rowsOf(oo.body).filter(r => r.before !== null || r.trend !== null));
  ok('overview: no golfer name in the reply', !/Pat Golfer|Lee|Sam|Kim/.test(JSON.stringify(oo.body)));

  ok('overview and the No-shows tab write a loss the same way: the same negative number', row(oo.body, 'noshow.lost')?.now === nm.body.keys.find((k: { key: string }) => k.key === 'lost')?.now && row(oo.body, 'noshow.lost')!.now! < 0, [row(oo.body, 'noshow.lost'), nm.body.keys]);

  // The per-login cap (600 calls an hour), as it behaves: this login's counter is set to the cap, so its next call is
  // the 601st and is refused, while another login at the same course is still answered.
  const capped = await prisma.courseStaff.findFirstOrThrow({ where: { email: `${TAG}+nomoney@t.local` }, select: { id: true } });
  const capKey = (await prisma.rateLimit.findMany({ where: { key: { startsWith: 'analytics-projections:' }, AND: [{ key: { contains: course.id } }, { key: { contains: capped.id } }] }, select: { key: true } }))[0]?.key;
  ok('the projections cap is counted per login (its counter names this course and this login)', !!capKey, capKey);
  if (capKey) {
    await prisma.rateLimit.update({ where: { key: capKey }, data: { count: 600, windowStart: new Date() } });
    const over = await call(noMoney, () => projectionsGet(), '/api/operator/analytics/projections');
    const other = await call(withMoney, () => projectionsGet(), '/api/operator/analytics/projections');
    ok('the 601st call in the hour is refused with 429 and a plain sentence, and sends no numbers', over.status === 429 && /Too many refreshes/.test(over.body.error) && Object.keys(over.body).join() === 'error', over);
    ok('…another login at the same course is still answered', other.status === 200 && !!other.body.next, other.status);
    await prisma.rateLimit.update({ where: { key: capKey }, data: { count: 599 } });
    ok('…and the 600th call is still answered', (await call(noMoney, () => projectionsGet(), '/api/operator/analytics/projections')).status === 200);
  }

  // A login without analytics.view is still refused.
  const none = await staff('none', ['sheet.view']);
  ok('a login without analytics.view gets 403', (await get(none)).status === 403 && (await call(none, overviewGet, ovQ)).status === 403);

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} failed` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
