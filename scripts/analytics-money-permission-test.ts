// Audit 2026-11-29: GET /api/operator/analytics sent revenue and other money to a login with analytics.view but not
// money.payments (the Analytics page hid it; the response still carried it). CLAUDE.md: the client only hides. Now
// every money field is left out at every depth for such a login, the sibling Analytics routes too, and a login with
// money.payments gets the body exactly as before. No database. Run: npx tsx scripts/analytics-money-permission-test.ts
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { analyticsWithoutMoney, stockWithoutMoney, isAnalyticsMoneyKey, ANALYTICS_MONEY_KEYS, type WithoutMoney } from '../src/lib/analytics-page';
import type { Analytics } from '../src/lib/analytics';
import { can } from '../src/lib/session';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)?.slice(0, 600)}`); if (!c) failed++; };
const read = (f: string) => readFileSync(f, 'utf8');
/** Every money key anywhere in a value, with its path. */
const moneyPaths = (o: unknown, at = ''): string[] => Array.isArray(o) ? o.flatMap((x, i) => moneyPaths(x, `${at}[${i}]`))
  : !o || typeof o !== 'object' ? [] : Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => [...(isAnalyticsMoneyKey(k) ? [`${at}.${k}`] : []), ...moneyPaths(v, `${at}.${k}`)]);

// ── Type level: the money keys are gone from the type, so a page or test reading one won't compile ──
type NoMoney = WithoutMoney<Analytics>;
type Absent<T, K extends PropertyKey> = K extends keyof T ? false : true;
type Present<T, K extends PropertyKey> = K extends keyof T ? true : false;
/** Compiles only when T is true: `npx tsc --noEmit` fails if a money key comes back into the type. */
const yes = <T extends true>(): boolean => true;
const typeChecks: [string, boolean][] = [
  ['revenue.collectedCents', yes<Absent<NoMoney['revenue'], 'collectedCents'>>()],
  ['revenue.greenReserveFeesCents', yes<Absent<NoMoney['revenue'], 'greenReserveFeesCents'>>()],
  ['revenue.notPaidCents', yes<Absent<NoMoney['revenue'], 'notPaidCents'>>()],
  ['revenue.gapPct', yes<Absent<NoMoney['revenue'], 'gapPct'>>()],
  ['noShows.impactCents', yes<Absent<NoMoney['noShows'], 'impactCents'>>()],
  ['cancellations.lateFeesKeptCents', yes<Absent<NoMoney['cancellations'], 'lateFeesKeptCents'>>()],
  ['customers.topBySpend', yes<Absent<NoMoney['customers'], 'topBySpend'>>()],
  ['customers.topByRounds[].spendCents', yes<Absent<NoMoney['customers']['topByRounds'][number], 'spendCents'>>()],
  ['utilization.earnedPerSpot', yes<Absent<NoMoney['utilization'], 'earnedPerSpot'>>()],
  ['…and a count stays: revenue.notPaidBookings', yes<Present<NoMoney['revenue'], 'notPaidBookings'>>()],
];
for (const [k, v] of typeChecks) ok(`type: ${k}`, v);

// ── The body, shaped like the route's, with every money field the audit named (and the assistant's list, c955367b) ──
const series = [{ key: '2031-05-01', expectedCents: 9000, collectedCents: 8000, gapCents: 1000, gapPct: 11.1, rounds: 4, perRoundCents: 2000, fillPct: 50, bookings: 2 }];
const head = { collectedCents: 8000, expectedCents: 9000, fillPct: 50, lostCents: 15200, noShowPct: 10, cancelPct: 5, customers: 3, returningPct: 33, bookings: 2, avgLeadDays: 2, roundsPlayed: 4, perRoundCents: 2000 };
const body = {
  range: { from: '2031-05-01', to: '2031-05-01' }, courseName: 'X', today: '2031-05-02', eventLogStart: '2026-01-01', graceMinutes: 30,
  revenue: {
    expectedCents: 9000, collectedCents: 8000, gapCents: 1000, gapPct: 11.1, cardCents: 5000, counterCents: 3000, accountCents: 0, outstandingCents: 700, outstandingBookings: 1, upcomingCents: 400,
    noShowUnpaidCents: 100, noShowUnpaidBookings: 1, notPaidCents: 600, notPaidBookings: 2, noShowToChargeCents: 200, noShowToChargeBookings: 1, refundedBookings: 0,
    beyond: { cartRounds: 1, rounds: 4, cartPct: 25, shopOnRoundsCents: 300, shopPerRoundCents: 75, walkUpSales: 2, walkUpCents: 900, eventPayments: 1, eventCents: 2000 },
    rates: { rows: [{ rate: 'Standard', kind: 'standard', players: 4, paidCents: 8000, postedCents: 9000, ofPostedPct: 88.9 }], paidCents: 8000, postedCents: 9000, belowPostedCents: 1000, ofPostedPct: 88.9 },
    byDow: [{ dow: 'Mon', collectedCents: 8000 }], byHour: [{ hour: 8, collectedCents: 8000 }],
    greenCents: 7000, cartCents: 1000, roundRefundsCents: 0, lateFeesKeptCents: 500, holdsHeldCents: 0, greenReserveFeesCents: 600,
    pipeline: { upcomingBookings: 3, cardOnFile: { bookings: 2, cents: 4000, noCardRequired: 0 }, awaitingCheckIn: { bookings: 1, cents: 2000 }, holdsHeldBookings: 0 },
    roundsPlayed: 4, perRoundCents: 2000, perAvailableTeeTimeCents: 1000, bucket: 'day', series,
  },
  utilization: { spotsForSale: 8, spotsBooked: 4, fillPct: 50, earnedPerSpot: { hours: [8], rows: [{ dow: 'Mon', cells: [1000] }] }, heatmap: { hours: [8], rows: [{ dow: 'Mon', cells: [50] }] }, pace: [{ date: '2031-05-03', offered: 8, booked: 2, usual: 3, weeks: 4 }] },
  unfilled: { slots: 1, openSpots: 4, lostCents: 15200, rows: [{ date: 'd', time: 't', open: 4, lostCents: 15200 }], worstHours: [{ hour: 8, slots: 1, open: 4, lostCents: 15200 }], worstDays: [{ dow: 'Mon', slots: 1, open: 4, lostCents: 15200 }] },
  noShows: { count: 1, ratePct: 10, impactCents: 5000, rows: [{ date: 'd', time: 't', name: 'Pat', players: 2, valueCents: 5000, marked: true }], repeat: [{ name: 'Pat', count: 2 }] },
  cancellations: { count: 1, ratePct: 5, lostCents: 4500, lateFeesKeptCents: 500, rebooked: 0, rebookedPct: 0, rows: [{ date: 'd', time: 't', name: 'Lee', players: 1, valueCents: 5000, cancelledAt: null, by: null }] },
  customers: {
    identified: 3, newCustomers: 1, returning: 2, segments: { asOf: 'd', counts: { regular: 1 }, rows: [{ key: 'k', name: 'Pat', segment: 'regular', rounds: 3, email: '', phone: '' }] },
    residents: { since: 'd', rows: [{ date: 'd', resPlayers: 2, otherPlayers: 2, resCents: 3000, otherCents: 5000 }] },
    topByRounds: [{ name: 'Pat', rounds: 3, players: 6, spendCents: 12000, lastPlayed: 'd', membership: null }],
    topBySpend: [{ name: 'Pat', rounds: 3, players: 6, spendCents: 12000, lastPlayed: 'd', membership: null }],
  },
  behavior: { bookings: 2, players: 4 },
  headline: head,
  compare: { range: { from: '2031-04-30', to: '2031-04-30' }, headline: { ...head, collectedCents: 7000 }, series },
  ledger: { range: {}, grossCents: 9000, refundsCents: 0, netCents: 9000, series: [{ key: 'd', cents: 9000 }], paid: { onlineCents: 1, readerCents: 0, cashCents: 0, otherCents: 0 }, before: { range: {}, grossCents: 1, series: [] } },
};
const before = JSON.stringify(body);
const nb = analyticsWithoutMoney(body);
ok('the input body is not changed (the money login\'s body is the same object, untouched)', JSON.stringify(body) === before);
ok('without money: no money key at any depth', moneyPaths(nb).length === 0 && moneyPaths(body).length > 30, moneyPaths(nb));
for (const f of ['collectedCents', 'expectedCents', 'notPaidCents', 'greenReserveFeesCents', 'outstandingCents', 'impactCents', 'lateFeesKeptCents', 'spendCents', 'valueCents', 'resCents', 'perRoundCents', 'lostCents', 'grossCents'])
  ok(`…${f} is in the full body and nowhere in the redacted one`, moneyPaths(body).some(p => p.endsWith(`.${f}`)) && !JSON.stringify(nb).includes(`"${f}"`));
ok('…no ledger, no by-spend list, no earned-per-spot, no gap or of-posted ratios, no pipeline cents', !('ledger' in nb) && !('topBySpend' in nb.customers) && !('earnedPerSpot' in nb.utilization) && !JSON.stringify(nb).includes('"gapPct"') && !JSON.stringify(nb).includes('"ofPostedPct"') && !JSON.stringify(nb).includes('"cents"'));
// What the page reads for a login without money stays exactly as it was.
const same = (l: string, a: unknown, b: unknown) => ok(`…stays: ${l}`, JSON.stringify(a) === JSON.stringify(b), [a, b]);
same('headline counts and rates', { ...nb.headline }, { fillPct: 50, noShowPct: 10, cancelPct: 5, customers: 3, returningPct: 33, bookings: 2, avgLeadDays: 2, roundsPlayed: 4 });
same('compare headline (bookings, rounds, fill)', [nb.compare.headline.bookings, nb.compare.headline.roundsPlayed, nb.compare.headline.fillPct], [2, 4, 50]);
same('revenue series without money (key, rounds, fill, bookings)', nb.revenue.series, [{ key: '2031-05-01', rounds: 4, fillPct: 50, bookings: 2 }]);
same('compare series likewise', nb.compare.series, nb.revenue.series);
same('bucket, rounds played, cart or walking', [nb.revenue.bucket, nb.revenue.roundsPlayed, nb.revenue.beyond.cartRounds, nb.revenue.beyond.rounds], ['day', 4, 1, 4]);
same('counts of groups not paid / to charge', [nb.revenue.notPaidBookings, nb.revenue.noShowToChargeBookings, nb.revenue.pipeline.cardOnFile.bookings], [2, 1, 2]);
same('utilization and pace', [nb.utilization.fillPct, nb.utilization.heatmap, nb.utilization.pace], [50, body.utilization.heatmap, body.utilization.pace]);
same('unsold spots, open count', [nb.unfilled.openSpots, nb.unfilled.rows[0].open], [4, 4]);
same('no-show rows (date, time, name, players, marked)', nb.noShows.rows, [{ date: 'd', time: 't', name: 'Pat', players: 2, marked: true }]);
same('cancellation counts', [nb.cancellations.count, nb.cancellations.ratePct, nb.cancellations.rebookedPct], [1, 5, 0]);
same('top golfers by bookings, no spend', nb.customers.topByRounds, [{ name: 'Pat', rounds: 3, players: 6, lastPlayed: 'd', membership: null }]);
same('residents players', nb.customers.residents.rows, [{ date: 'd', resPlayers: 2, otherPlayers: 2 }]);
same('segments and behaviour', [nb.customers.segments, nb.behavior], [body.customers.segments, body.behavior]);
ok('no compare stays no compare', analyticsWithoutMoney({ ...body, compare: null }).compare === null);
const stock = { units: 13, retailValueCents: 29000, costValueCents: 12000, uncountedItems: 0, staleDays: 60, notSellingRetailCents: 8000, notSellingCostCents: 4000, notSelling: [{ id: 'i', name: 'Rain jacket', inStock: 1, retailValueCents: 8000, costValueCents: 4000, lastSoldAt: null }] };
const sb = stockWithoutMoney(stock);
ok('stock without money: units and items, never their value', moneyPaths(sb).length === 0 && sb.units === 13 && sb.notSelling[0].inStock === 1 && sb.notSelling[0].name === 'Rain jacket' && sb.staleDays === 60, sb);

// ── Every money-sounding key computeAnalytics returns is one the redactor drops ──
const lib = read('src/lib/analytics.ts');
const ret = lib.slice(lib.indexOf('  return {\n    range, courseName'), lib.indexOf('export type Analytics ='));
const keys = [...new Set([...ret.matchAll(/\b([A-Za-z]*(?:[Cc]ents|[Ss]pend|[Ff]ee|[Rr]evenue|[Ee]arned)[A-Za-z]*)\s*:/g)].map(m => m[1]))];
ok('computeAnalytics: found the money-sounding keys it returns', keys.length > 25, keys);
// Not money: `revenue` is the block (its money keys are each caught), byFeePolicy/withFee/withoutFee are no-show counts
// split by whether the booking carried a fee. A new money-sounding key fails here until it is dropped or listed.
const NOT_MONEY = ['revenue', 'byFeePolicy', 'withFee', 'withoutFee'];
ok('…each one is a money key the redactor drops, or a known non-money key', keys.every(k => isAnalyticsMoneyKey(k) || NOT_MONEY.includes(k)), keys.filter(k => !isAnalyticsMoneyKey(k) && !NOT_MONEY.includes(k)));
ok('the key list is the one documented', JSON.stringify([...ANALYTICS_MONEY_KEYS]) === JSON.stringify(['cents', 'ledger', 'gapPct', 'ofPostedPct', 'earnedPerSpot', 'topBySpend', 'spendTiers', 'earnedBy', 'belowPostedRounds', 'belowPostedPct']));

// ── The gate: the same key as the Revenue route and the page ──
const staff = { isStaff: true, permissions: ['analytics.view'] as never[] }, owner = { isStaff: false, permissions: [] as never[] };
ok('a staff login with analytics.view alone has no money.payments; the owner has it', !can(staff, 'money.payments') && can(owner, 'money.payments'));
ok('the Revenue route gates with money.payments', read('src/app/api/operator/money/sales/route.ts').includes("requirePermission(session, 'money.payments')"));
ok('the Analytics page shows money with money.payments', read('src/app/dashboard/analytics/page.tsx').includes("const seesMoney = access.can('money.payments');"));

// ── Routes ──
const main = read('src/app/api/operator/analytics/route.ts');
ok('/analytics: analytics.view, then money.payments decides', main.includes("requirePermission(session, 'analytics.view')") && main.includes("const money = can(session, 'money.payments');"));
ok('/analytics: with money the body as before, without it analyticsWithoutMoney', main.includes('const body = { ...current, customers, noShows, headline: head, compare, ledger };') && main.includes('const out = money ? body : analyticsWithoutMoney(body);') && main.includes('return NextResponse.json({ ...out, tabs }, '));
// #781: the tabs' key numbers and detail tables ride beside the body, built from the unredacted reports and cut by
// lib/analytics-tabs with the same gate (pinned in scripts/analytics-tabs-test.ts).
ok('/analytics: the tabs block is cut by money.payments and the owner', main.includes('const tabs = tabDetails(current, before, {') && main.includes('who: { money, cost: !session.isStaff },'));
const shop = read('src/app/api/operator/analytics/shop/route.ts');
ok('/analytics/shop: stock value and ledger shop money only with money.payments', shop.includes("const money = can(session, 'money.payments');") && shop.includes('stock: money ? stock : stockWithoutMoney(stock)') && shop.includes('...(money ? { ledgerSalesCents } : {})') && shop.includes('...(money && ledgerBeforeCents != null ? { ledgerBeforeCents } : {})') && shop.includes('money && counts[0] ? shopLedgerCents(session.courseId, prev) : Promise.resolve(null)'));
ok('/analytics/no-shows: noShowWithoutMoney without money.payments', read('src/app/api/operator/analytics/no-shows/route.ts').includes("can(session, 'money.payments') ? r : noShowWithoutMoney(r)") && read('src/app/api/operator/analytics/no-shows/route.ts').includes("noShowDetail(r, before, counts, { money: can(session, 'money.payments'), cost: !session.isStaff })"));
ok('/analytics/projections: projectionsWithoutMoney without money.payments', read('src/app/api/operator/analytics/projections/route.ts').includes("can(session, 'money.payments') ? r : projectionsWithoutMoney(r)"));
for (const f of ['src/app/api/operator/monthly-reviews/route.ts', 'src/app/api/operator/monthly-reviews/[month]/pdf/route.ts'])
  ok(`${f}: By area's money rows blank without money.payments`, /!can\(session, 'money\.payments'\)|!money/.test(read(f)) && read(f).includes("a.unit === 'cents' ? { ...a, thisMonth: null, lastMonth: null }"));
// ANALYTICS-6: Overview's money rows and margin are left out by shapeOverview (pinned in scripts/analytics-overview-test.ts).
{ const ov = read('src/app/api/operator/analytics/overview/route.ts');
  ok('/analytics/overview: analytics.view, then money.payments and the owner decide what is sent', ov.includes("requirePermission(session, 'analytics.view')") && ov.includes("overviewData(session.courseId, range, { money: can(session, 'money.payments'), cost: !session.isStaff })") && read('src/lib/analytics-overview-data.ts').includes('const blocks = [...shapeOverview(raw, counts, who), ...shapeOverview(shopRaw, shopCounts, who)];')); }
// #782: the written Summary. Its rows are rebuilt for the login with the same two gates (money.payments, the owner),
// and its text is checked against those rows, so a login without money.payments is neither sent nor shown a dollar.
{ const sm = read('src/app/api/operator/analytics/summary/route.ts'), lib = read('src/lib/analytics-summary-data.ts');
  ok('/analytics/summary: analytics.view, then rows cut by money.payments and owner; the check is told whether the login sees money',
    sm.includes("requirePermission(session, 'analytics.view')") && sm.includes("who: { money: can(session, 'money.payments'), cost: !session.isStaff }")
    && lib.includes('draftIssues(draft.paragraphs, facts, o.who.money)') && lib.includes('draftIssues(stored, facts, o.who.money)') && lib.includes('who.money ? shopLedgerCents(courseId, range)')); }
// A new route under analytics/ must be audited here before it ships.
const walk = (d: string): string[] => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : n === 'route.ts' ? [p] : []; });
const routes = walk('src/app/api/operator/analytics').sort();
ok('every Analytics route is one audited here', JSON.stringify(routes) === JSON.stringify(['src/app/api/operator/analytics/no-shows/route.ts', 'src/app/api/operator/analytics/overview/route.ts', 'src/app/api/operator/analytics/projections/route.ts', 'src/app/api/operator/analytics/route.ts', 'src/app/api/operator/analytics/shop/route.ts', 'src/app/api/operator/analytics/summary/route.ts']), routes);

// ── The page: the residents download has no green-fee columns without money (they'd read NaN) ──
const tabs = read('src/components/dashboard/analytics/Tabs.tsx');
ok('residents CSV: green fees only with money.payments', /function Residents[\s\S]*?const money = useDashboardAccess\(\)\.can\('money\.payments'\);[\s\S]*?\.\.\.\(money \? \['Resident green fees', 'Other green fees'\] : \[\]\)[\s\S]*?\.\.\.\(money \? \[r\.resCents \/ 100, r\.otherCents \/ 100\] : \[\]\)/.test(tabs));
{ const L = read('src/lib/analytics-tabs.ts');
  ok('the value of unsold spots and no-show money are money rows, left out on the server', L.includes("{ key: 'unsold_value', label: 'Value of unsold spots', unit: 'cents', good: 'down', money: true,") && L.includes("{ key: 'lost', label: 'Lost to no-shows', unit: 'cents', good: 'up', money: true, values: t(r => neg(r.totals.lostValueCents)) }") && !/lostCents|lostValueCents|recoveredCents/.test(tabs)); }

console.log(failed ? `\n${failed} failed` : '\nALL PASS');
process.exit(failed ? 1 : 0);
