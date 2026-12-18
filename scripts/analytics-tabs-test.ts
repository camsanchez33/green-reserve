// ANALYTICS-6 part 2 (Cam 2026-12-17; issue #781): the key numbers and detail tables on the Tee sheet, Bookings,
// Golfers, No-shows and Pro shop tabs. Pins the pure parts (lib/analytics-tabs): each new figure's rule, part 1's
// rules reused as they are (which periods count, rows and tables left out, the change, the colour), what a login
// without money.payments or a staff login is sent; and source guards on the routes and the page.
// Run: npx tsx scripts/analytics-tabs-test.ts
import { readFileSync } from 'fs';
import type { Analytics } from '../src/lib/analytics';
import { BANDS, bandFill, bandUnsold, earnedPerSpot, extremesOf, spendTiersOf, shapeTable, tabDetails, noShowDetail, shopDetail, shopSalesPerRoundCents, shopPerRoundRow, type RawTable } from '../src/lib/analytics-tabs';
import { whenOf, noShowOf, noShowWithoutMoney, type NsBooking } from '../src/lib/analytics-page';
import { changeOf, toneOf } from '../src/lib/analytics-overview';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const read = (f: string) => readFileSync(f, 'utf8');
const OWNER = { money: true, cost: true }, STAFF_MONEY = { money: true, cost: false }, NO_MONEY = { money: false, cost: false };

// ── Time of day ──────────────────────────────────────────────────────────────
const byHour = [6, 8, 9, 11, 12, 14, 15, 18].map(hour => ({ hour, sale: 10, booked: hour < 9 ? 8 : hour < 12 ? 5 : hour < 15 ? 3 : 1 }));
ok('four parts of the day, by the tee time’s hour: before 9, 9 to noon, noon to 3, 3 on', BANDS.map(b => `${b.key}:${b.from}-${b.to}`).join() === 'early:0-9,morning:9-12,midday:12-15,late:15-24');
ok('a part’s fill is spots booked ÷ spots offered over its hours', BANDS.map(b => bandFill(byHour, b)).join() === '80,50,30,10', BANDS.map(b => bandFill(byHour, b)));
ok('…8 AM is early and 9 AM is morning; noon is midday and 3 PM is late', bandFill([{ hour: 8, sale: 4, booked: 4 }, { hour: 9, sale: 4, booked: 0 }], BANDS[0]) === 100 && bandFill([{ hour: 12, sale: 4, booked: 4 }, { hour: 15, sale: 4, booked: 0 }], BANDS[2]) === 100);
ok('…no tee times in a part is no fill, never 0%', bandFill(byHour.filter(h => h.hour < 9), BANDS[3]) === null);
ok('a part’s unsold spots and their value are summed over the same hours', JSON.stringify(bandUnsold([{ hour: 7, open: 3, lostCents: 15000 }, { hour: 8, open: 1, lostCents: 5000 }, { hour: 9, open: 9, lostCents: 1 }], BANDS[0])) === '{"open":4,"lostCents":20000}');
ok('earned per spot offered: cents collected ÷ spots offered, summed first; none offered is no value', earnedPerSpot([{ spots: 4, cents: 20000 }, { spots: 4, cents: 0 }]) === 2500 && earnedPerSpot([]) === null && earnedPerSpot([{ spots: 0, cents: 0 }]) === null);

// ── Busiest and quietest ─────────────────────────────────────────────────────
{ const heat = { hours: [7, 8], rows: [{ dow: 'Sat', cells: [98, 60] }, { dow: 'Tue', cells: [null, 29] }] };
  const x = extremesOf(heat);
  ok('busiest and quietest hour of the week', x?.busiest.dow === 'Sat' && x.busiest.hour === 7 && x.quietest.dow === 'Tue' && x.quietest.hour === 8, x);
  ok('…nothing to tell apart says nothing', extremesOf({ hours: [7, 8], rows: [{ dow: 'Sat', cells: [0, 0] }] }) === null && extremesOf({ hours: [7], rows: [{ dow: 'Sat', cells: [50] }] }) === null); }

// ── Spend tiers ──────────────────────────────────────────────────────────────
{ const spends = [...Array(2).fill(40000), ...Array(8).fill(10000), ...Array(10).fill(4000)]; // 20 golfers, $2,000 in all
  const t = spendTiersOf([...spends].reverse());
  ok('top 10%, next 40%, everyone else, by what each golfer paid', t?.map(x => `${x.key}:${x.golfers}:${x.sharePct}`).join() === 'top10:2:40,next40:8:40,rest:10:20', t);
  ok('…the top 10% is rounded up', spendTiersOf(Array(11).fill(100))?.map(x => x.golfers).join() === '2,4,5');
  ok('…no tiers with fewer than 10 golfers, or with nothing paid', spendTiersOf(Array(9).fill(100)) === null && spendTiersOf(Array(20).fill(0)) === null);
  ok('…a golfer who booked and paid nothing is in no tier, and does not count towards the 10', spendTiersOf([...Array(10).fill(100), ...Array(30).fill(0)])?.map(x => x.golfers).join() === '1,4,5' && spendTiersOf([...Array(9).fill(100), ...Array(30).fill(0)]) === null); }

// ── A table as a login is sent it ────────────────────────────────────────────
const T: RawTable = {
  key: 't', first: 'Day', measure: 'Filled', dollarsHead: 'Change in unsold value', extras: [{ head: 'Unsold spots' }, { head: 'Unsold value', money: true }, { head: 'Margin', owner: true }],
  rows: [
    { key: 'a', label: 'Monday', unit: 'pct', good: 'up', values: [55.4, 52.4], dollars: { good: 'down', values: [100000, 130000] }, extra: ['12', '$1,300', '40%'] },
    { key: 'b', label: 'Tuesday', unit: 'pct', good: 'up', values: [null, null], extra: ['—', '—', '—'] },
    { key: 'c', label: 'Lost', unit: 'cents', good: 'down', money: true, values: [1000, 2000] },
    { key: 'd', label: 'Margin', unit: 'pct', good: 'up', money: true, owner: true, values: [40, 41] },
  ],
  answer: rows => `${rows.length} rows`,
};
{ const o = shapeTable(T, [true, true], OWNER)!, s = shapeTable(T, [true, true], STAFF_MONEY)!, nm = shapeTable(T, [true, true], NO_MONEY)!;
  ok('the owner is sent every row and column', o.rows.map(r => r.key).join() === 'a,c,d' && o.extras.join() === 'Unsold spots,Unsold value,Margin' && o.dollarsHead === 'Change in unsold value' && o.answer === '3 rows', o);
  ok('a row with no number on either side is left out', !o.rows.some(r => r.key === 'b'));
  ok('staff with money.payments: no cost or margin row or column', s.rows.map(r => r.key).join() === 'a,c' && s.extras.join() === 'Unsold spots,Unsold value' && s.rows[0].extra?.join() === '12,$1,300');
  ok('without money.payments: no money row, no money column, no change in dollars', nm.rows.map(r => r.key).join() === 'a' && nm.extras.join() === 'Unsold spots' && nm.dollarsHead === null && nm.rows[0].dollars === undefined && nm.rows[0].extra?.join() === '12' && !JSON.stringify(nm).includes('$'), nm);
  ok('the one-line answer is written from the rows this login is sent', nm.answer === '1 rows');
  ok('a table that is all money is not sent without money.payments', shapeTable({ ...T, money: true }, [true, true], NO_MONEY) === null && shapeTable({ ...T, money: true }, [true, true], OWNER) !== null);
  const young = shapeTable(T, [false, true], OWNER)!;
  ok('a period before that does not count (the course is younger than the dates): no period before, no change, no change in dollars', young.rows.every(r => r.before === null) && young.dollarsHead === null && changeOf('pct', young.rows[0].now, young.rows[0].before) === null && toneOf(young.rows[0]) === 'plain', young);
  ok('a table with no rows is left out, never shown empty', shapeTable({ ...T, rows: [T.rows[1]] }, [true, true], OWNER) === null && shapeTable(T, [false, false], OWNER) === null);
  const zero: RawTable = { key: 'z', first: '', measure: 'This period', zeroIsNone: true, rows: [{ key: 'x', label: 'X', unit: 'count', good: 'none', values: [0, 0] }] };
  ok('nothing happened in either period: the section is left out', shapeTable(zero, [true, true], OWNER) === null && shapeTable({ ...zero, rows: [{ ...zero.rows[0], values: [0, 2] }] }, [true, true], OWNER) !== null);
  ok('the change is the difference of the two numbers as shown, coloured by part 1’s rule', changeOf('pct', o.rows[0].now, o.rows[0].before) === -3 && toneOf(o.rows[0]) === 'little' && toneOf({ unit: 'cents', ...o.rows[0].dollars! }) === 'worse'); }

// ── The four tabs the Analytics report feeds ─────────────────────────────────
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function fake(o: { range: { from: string; to: string }; k: number; tiers?: boolean }): Analytics {
  const k = o.k;
  return {
    range: o.range,
    utilization: {
      soldOutTimes: 90 + k, closedDays: [{ date: '2026-11-20', reason: 'Frost' }, { date: '2026-11-20', reason: 'Frost, back nine' }],
      alerts: { count: 3, players: 7, notified: 1 },
      byDow: DOW.map((dow, i) => ({ dow, sale: 100, booked: 40 + i + k, fillPct: dow === 'Wed' ? null : 40 + i + k })),
      byHour: [7, 10, 13, 16].map(hour => ({ hour, sale: 100, booked: 60 - hour + k, fillPct: 60 - hour + k })),
      heatmap: { hours: [7, 16], rows: [{ dow: 'Sat', cells: [90 + k, 50] }, { dow: 'Tue', cells: [40, 20 + k] }] },
      earnedPerSpotCents: 2600 + k, earnedBy: { dow: DOW.map(dow => ({ dow, spots: 100, cents: 250000 })), hour: [7, 10, 13, 16].map(hour => ({ hour, spots: 100, cents: 300000 - hour * 1000 })) },
    },
    unfilled: { openSpots: 1300 + k, lostCents: 6000000 + k * 1000, daysByDow: DOW.map(dow => ({ dow, days: dow === 'Mon' ? 4 + k / 2 : 4 })), worstDays: [{ dow: 'Tue', slots: 9, open: 59, lostCents: 300000 + k * 100 }, { dow: 'Mon', slots: 9, open: 40 + k * 5, lostCents: 200000 + k * 25000 }], byHour: [7, 10, 13, 16].map(hour => ({ hour, slots: 5, open: hour, lostCents: hour * 5000 })) },
    cancellations: { byCustomer: 10 + k, byStaff: 2, actorUnknown: 0, calledOff: { bookings: 4, weather: 3, closure: 1, players: 13 } },
    behavior: { bookings: 100, players: 290, avgGroupSize: 2.9, avgLeadDays: 3.4, lead: { sameDay: 20, d1to2: 30, d3to7: 40, d8to14: 6, d15plus: 4 }, channel: { online: 72 + k, phone: 10, walk_in: 18 - k }, spotsSold: { twilightPct: 38, standardPct: 71 } },
    revenue: {
      roundsPlayed: 2000,
      beyond: { cartRounds: 68, rounds: 100, cartPct: 68, shopOnRoundsCents: 53100 },
      rates: { rows: [{ rate: 'Standard', kind: 'standard', players: 160, paidCents: 800000, postedCents: 800000, ofPostedPct: 100, belowPostedRounds: 0 }, { rate: 'Gold', kind: 'member', players: 30, paidCents: 100000, postedCents: 150000 + k * 100, ofPostedPct: 66.7, belowPostedRounds: 30 + k }], paidCents: 900000, postedCents: 950000 + k * 100, belowPostedCents: 50000 + k * 100, ofPostedPct: 94.7, belowPostedRounds: 30 + k, belowPostedPct: Math.round(((30 + k) / 190) * 1000) / 10 },
    },
    customers: {
      identified: 700 + k, newCustomers: 200, returning: 500 + k, returningPct: 71, retentionPct: 58 + k, avgDaysBetweenVisits: 16, unidentifiedBookings: 0,
      segments: { counts: { regular: 148, new: 212, at_risk: 38, inactive: 96, occasional: 336 } },
      byMembership: [{ name: 'Gold', kind: 'membership', golfers: 40, rounds: 280 + k * 10, sharePct: 12 }, { name: 'Public', kind: 'public', golfers: 600, rounds: 2000, sharePct: 88 }],
      residents: { since: '2026-10-19', rows: [{ date: o.range.from, resPlayers: 12, otherPlayers: 30, resCents: 1, otherCents: 2 }] },
      spendTiers: o.tiers === false ? null : [{ key: 'top10', golfers: 70, sharePct: 34 + k }, { key: 'next40', golfers: 280, sharePct: 47 }, { key: 'rest', golfers: 350, sharePct: 19 - k }],
    },
    noShows: { count: 20, ratePct: 2.8, shortShows: { groups: 6 + k, missingPlayers: 8, ofCheckedIn: 100 }, repeat: [{ name: 'A Golfer', count: 3 }, { name: 'B Golfer', count: 2 }] },
  } as unknown as Analytics;
}
const cur = fake({ range: { from: '2026-11-17', to: '2026-12-16' }, k: 2 }), bef = fake({ range: { from: '2026-10-18', to: '2026-11-16' }, k: 0 });
const all = { counts: [true, true] as [boolean, boolean], beforeBefore: true };
const own = tabDetails(cur, bef, { ...all, who: OWNER }), plain = tabDetails(cur, bef, { ...all, who: NO_MONEY });
const key = (t: { keys: { key: string; now: number | null; before: number | null }[] }, k: string) => t.keys.find(r => r.key === k);

ok('Tee sheet key numbers: unsold spots, their value, earned per spot offered, sold out', own.sheet.keys.map(r => r.key).join() === 'unsold,unsold_value,earned,sold_out' && key(own.sheet, 'earned')?.now === 2602 && key(own.sheet, 'earned')?.before === 2600, own.sheet.keys);
ok('…without money.payments the two money numbers are not sent', plain.sheet.keys.map(r => r.key).join() === 'unsold,sold_out');
ok('Tee sheet sections: hours, days, times, demand, closures', Object.keys(own.sheet.tables).join() === 'hours,days,times,placed,closed', Object.keys(own.sheet.tables));
{ const h = own.sheet.tables.hours;
  ok('busiest and quietest are set against the same weekday and hour in the period before', h.rows[0].label === 'Busiest, Sat 7 AM' && h.rows[0].now === 92 && h.rows[0].before === 90 && h.rows[1].label === 'Quietest, Tue 4 PM' && h.rows[1].now === 22 && h.rows[1].before === 20 && h.answer === 'Busiest Sat 7 AM, 92% full. Quietest Tue 4 PM, 22%.', h);
  const d = own.sheet.tables.days, tue = d.rows.find(r => r.key === 'Tue')!, mon = d.rows.find(r => r.key === 'Mon')!;
  ok('by day of the week: Monday first, a day with no tee times left out', d.rows.map(r => r.key).join() === 'Mon,Tue,Thu,Fri,Sat,Sun' && d.rows[0].label === 'Monday', d.rows.map(r => r.key));
  ok('…fill against the period before, and the change in unsold value in dollars', tue.now === 44 && tue.before === 42 && tue.dollars?.now === 75050 && tue.dollars?.before === 75000 && d.dollarsHead === 'Change in unsold value a day' && d.extras.join() === 'Unsold spots a day,Unsold value a day,Earned per spot offered' && tue.extra?.join('|') === '14.8|$751|$25.00', tue);
  // Four Mondays in the period before ($2,000 unsold, 40 spots) and five in this one ($2,500, 50 spots): the same Monday, not a worse one.
  ok('…by day is per day: five Mondays against four with the same unsold value a day is no change, never +$500', mon.dollars?.now === 50000 && mon.dollars?.before === 50000 && changeOf('cents', mon.dollars!.now, mon.dollars!.before) === 0 && mon.extra?.[0] === '10.0' && mon.extra?.[1] === '$500', mon);
  ok('…by time of day stays in totals (both periods hold the same number of days)', own.sheet.tables.times.dollarsHead === 'Change in unsold value' && own.sheet.tables.times.extras[0] === 'Unsold spots');
  ok('…a weekday with no date gone has no average, never a division by zero', (t => t.tables.days.rows.find(r => r.key === 'Tue')?.dollars?.now === 0)(tabDetails({ ...cur, unfilled: { ...cur.unfilled, daysByDow: [] } } as Analytics, bef, { ...all, who: OWNER }).sheet));
  ok('…without money.payments: fill and unsold spots only', plain.sheet.tables.days.dollarsHead === null && plain.sheet.tables.days.extras.join() === 'Unsold spots a day' && !JSON.stringify(plain.sheet).includes('$'), plain.sheet.tables.days);
  ok('by time of day: the four parts, each with its own sums', own.sheet.tables.times.rows.map(r => r.key).join() === 'early,morning,midday,late' && own.sheet.tables.times.rows[0].now === 55 && own.sheet.tables.times.rows[0].extra?.join('|') === '7|$350|$29.30', own.sheet.tables.times.rows);
  ok('days with a closure are different dates, not blackout rows', own.sheet.tables.closed.rows.find(r => r.key === 'days')?.now === 1 && own.sheet.tables.closed.answer === '1 day with a closure, 4 bookings called off.'); }

ok('Bookings key numbers, rounds paid below posted last and money only: a share of the rounds compared, in percent', own.book.keys.map(r => r.key).join() === 'online,lead,group,standard,twilight,below' && key(own.book, 'online')?.now === 74 && key(own.book, 'below')?.now === 16.8 && key(own.book, 'below')?.before === 15.8 && own.book.keys.find(r => r.key === 'below')?.unit === 'pct' && changeOf('pct', 16.8, 15.8) === 1 && plain.book.keys.map(r => r.key).join() === 'online,lead,group,standard,twilight', own.book.keys);
ok('Bookings sections; paid against posted only with money.payments', Object.keys(own.book.tables).join() === 'lead,channel,posted,beyond' && Object.keys(plain.book.tables).join() === 'lead,channel,beyond' && !JSON.stringify(plain.book).includes('$'));
ok('…below posted is posted less paid, by rate and in all', own.book.tables.posted.rows.map(r => `${r.label}:${r.now}:${r.before}`).join() === 'Standard:0:0,Gold:50200:50000,All rates:50200:50000', own.book.tables.posted.rows);
ok('…with how many rounds were paid below posted beside each rate', own.book.tables.posted.extras.join() === 'Players,Paid below posted,Paid, of posted' && own.book.tables.posted.rows.map(r => r.extra?.[1]).join() === '0,32,32', own.book.tables.posted.rows.map(r => r.extra));
ok('…shop items added to rounds is a money row', own.book.tables.beyond.rows.some(r => r.key === 'shop_on_rounds') && !plain.book.tables.beyond.rows.some(r => r.key === 'shop_on_rounds'));

ok('Golfers key numbers', own.golfers.keys.map(r => r.key).join() === 'golfers,first,returning,again,gap,quiet');
ok('…at risk is a snapshot: this period only, no period before, so no change', key(own.golfers, 'quiet')?.now === 38 && key(own.golfers, 'quiet')?.before === null);
ok('…"played again" needs its own earlier period on both sides', key(own.golfers, 'again')?.now === 60 && key(own.golfers, 'again')?.before === 58 && key(tabDetails(cur, bef, { counts: [true, true], beforeBefore: false, who: OWNER }).golfers, 'again')?.before === null && key(tabDetails(cur, bef, { counts: [false, true], beforeBefore: false, who: OWNER }).golfers, 'again') === undefined);
ok('member use: players booked at the rate ÷ golfers who booked at it; public is not a membership', own.golfers.tables.use.rows.map(r => `${r.label}:${r.now}:${r.before}`).join() === 'Gold:7.5:7' && own.golfers.tables.use.extras.length === 0, own.golfers.tables.use);
ok('where the revenue comes from: money.payments only, a share and a count of golfers, never a name', own.golfers.tables.tiers.rows.map(r => `${r.label}:${r.now}:${r.before}`).join() === 'Top 10% by what they paid:36:34,Next 40%:47:47,Everyone else:17:19' && plain.golfers.tables.tiers === undefined && !/Golfer"/.test(JSON.stringify(own.golfers)));
ok('…too few golfers: the section is left out', tabDetails(fake({ range: cur.range, k: 2, tiers: false }), bef, { ...all, who: OWNER }).golfers.tables.tiers === undefined);
ok('residents: a period that begins before resident rates were recorded has no period before', own.golfers.tables.residents.rows[0].now === 12 && own.golfers.tables.residents.rows[0].before === null && tabDetails(cur, fake({ range: { from: '2026-10-19', to: '2026-11-16' }, k: 0 }), { ...all, who: OWNER }).golfers.tables.residents.rows[0].before === 12);
ok('SEG-1: no golfer’s name, email, phone or record key is in any tab’s rows', !/A Golfer|B Golfer|"(email|phone|name)":|@/.test(JSON.stringify(own)));

ok('No-shows from the Analytics report: groups arriving short, repeat no-shows, who cancelled', Object.keys(own.noshow.tables).join() === 'short,repeat,who' && key(own.noshow, 'short')?.now === 8);
ok('…repeat no-shows are three counts', own.noshow.tables.repeat.rows.map(r => `${r.key}:${r.now}`).join() === 'golfers:2,from:5,share:25' && own.noshow.tables.repeat.answer === '2 golfers made 25% of all no-shows.');
ok('…"Not recorded" only when some cancel has no one on it', own.noshow.tables.who.rows.map(r => r.key).join() === 'golfer,staff,called_off');

ok('no period before asked for: every row has this period only', tabDetails(cur, null, { ...all, who: OWNER }).sheet.keys.every(r => r.before === null) && tabDetails(cur, null, { ...all, who: OWNER }).sheet.tables.days.dollarsHead === null);
ok('the period before does not count (first-tee rule): no period before anywhere', [own, tabDetails(cur, bef, { counts: [false, true], beforeBefore: false, who: OWNER })][1].book.keys.every(r => r.before === null));
ok('the period picked does not count: nothing is sent', (t => t.sheet.keys.length === 0 && Object.keys(t.sheet.tables).length === 0 && t.golfers.keys.length === 0)(tabDetails(cur, bef, { counts: [false, false], beforeBefore: false, who: OWNER })));

// ── No-shows by day and time ─────────────────────────────────────────────────
ok('weekend is Saturday and Sunday; morning is before noon', whenOf('2026-12-12', '11:59') === 'weekend_am' && whenOf('2026-12-13', '12:00') === 'weekend_pm' && whenOf('2026-12-14', '07:00') === 'weekday_am' && whenOf('2026-12-11', '15:30') === 'weekday_pm');
{ const at = Date.parse('2026-12-01T15:00:00Z'), now = Date.parse('2026-12-10T00:00:00Z');
  const b = (id: string, when: NsBooking['when'], noShow: boolean, o: Partial<NsBooking> = {}): NsBooking => ({ id, teeTimeId: `t${id}`, teeAt: at, status: 'confirmed', players: 2, source: 'online', checkedInAt: null, createdAt: new Date(at - 86400000), cancelledAt: null, splitFromId: null,
    noShowAt: noShow ? new Date(at) : null, cardSaved: false, feeOnNoShow: false, valueCents: 10000, calledOff: false, paid: false, windowHours: 24, when, ...o });
  const r = noShowOf({ from: '2026-12-01', to: '2026-12-07' }, [b('1', 'weekday_pm', true), b('2', 'weekday_pm', false), b('3', 'weekend_am', false), b('4', 'weekday_pm', true, { status: 'cancelled', cancelledAt: new Date(at - 3600000) }), b('5', undefined, true)], now, 24, new Map([['1', 2500]]), new Map());
  ok('no-shows by day and time: the same rate, split; a cancelled booking is in neither side', JSON.stringify(r.byWhen) === '[{"key":"weekend_am","bookings":1,"noShows":0,"ratePct":0},{"key":"weekday_pm","bookings":2,"noShows":1,"ratePct":50}]', r.byWhen);
  ok('…it is counts only, so a login without money.payments gets it whole', JSON.stringify(noShowWithoutMoney(r).byWhen) === JSON.stringify(r.byWhen));
  const d = noShowDetail(r, null, [false, true], OWNER), nm = noShowDetail(r, r, [true, true], NO_MONEY);
  ok('No-shows key numbers: rate, lost, fees recovered, lost to late cancels, net', d.keys.map(x => x.key).join() === 'rate,lost,fees,late,net' && d.keys.find(x => x.key === 'fees')?.now === 2500, d.keys);
  { const lost = d.keys.find(x => x.key === 'lost')!, both = noShowDetail({ ...r, totals: { ...r.totals, lostValueCents: 418000 } }, { ...r, totals: { ...r.totals, lostValueCents: 379000 } }, [true, true], OWNER).keys.find(x => x.key === 'lost')!;
    ok('…a loss is a negative number (written with a minus), a recovery carries a plus', lost.now === -r.totals.lostValueCents && lost.now! < 0 && !lost.plus && d.keys.find(x => x.key === 'fees')?.plus === true && d.keys.find(x => x.key === 'net')?.plus === true, d.keys);
    ok('…a loss that grew reads as a minus and worse; the change is still the two numbers as shown', both.now === -418000 && both.before === -379000 && changeOf('cents', both.now, both.before) === -39000 && toneOf(both) === 'worse' && toneOf({ ...both, now: -300000 }) === 'better', both);
    const how = noShowDetail(r, r, [true, true], OWNER).tables.how.rows.find(x => x.key === 'all')!;
    ok('…by how they booked: value lost with a minus, recovered with a plus', how.extra?.[2].startsWith('−$') === true && how.extra?.[3] === '+$25' && how.dollars!.now! < 0 && how.dollars!.good === 'up', how); }
  ok('…without money.payments: the rate only; tables keep counts and rates, never a dollar', nm.keys.map(x => x.key).join() === 'rate' && nm.tables.late === undefined && nm.tables.how.extras.join() === 'Bookings,No-shows' && nm.tables.how.dollarsHead === null && !JSON.stringify(nm).includes('$'), nm);
  ok('…fees recovered with no ledger money is no value, never $0', noShowDetail({ ...r, totals: { ...r.totals, recoveredCents: 0 } }, null, [false, true], OWNER).keys.find(x => x.key === 'fees') === undefined);
  ok('…by how they booked has an "All bookings" row and the change in value lost', d.tables.how.rows.map(x => x.key).join() === 'online_no_card,all' && noShowDetail(r, r, [true, true], OWNER).tables.how.dollarsHead === 'Change in value lost');
  ok('…late cancels only when there were any', d.tables.late.rows.map(x => x.key).join() === 'lost,refilled,fees,net' && noShowDetail({ ...r, lateCancels: { ...r.lateCancels, spots: 0 } }, null, [false, true], OWNER).tables.late === undefined); }

// ── Pro shop ─────────────────────────────────────────────────────────────────
{ const rep = (q: number, cost: boolean) => ({ cost,
    items: [{ key: 'i1', name: 'Hot dog', category: 'Food', qty: 40 * q, salesCents: 18000 * q, ...(cost ? { costCents: 6000 * q, marginCents: 12000 * q } : {}) }, { key: 'i2', name: 'Glove', category: 'Gloves', qty: 5, salesCents: 10000, ...(cost ? { costCents: null, marginCents: null } : {}) }],
    categories: [{ category: 'Food', qty: 40 * q, salesCents: 18000 * q, ...(cost ? { marginCents: 12000 * q } : {}) }, { category: 'Gloves', qty: 5, salesCents: 10000, ...(cost ? { marginCents: null } : {}) }],
    totals: { qty: 40 * q + 5, salesCents: 18000 * q + 10000, walkUpCents: 18000 * q, onRoundsCents: 10000, discountsCents: 0, transactions: 20 * q, ...(cost ? { costedSalesCents: 18000 * q, marginCents: 12000 * q } : {}) } });
  const o = shopDetail(rep(2, true), rep(1, true), [30000, 51220], [true, true], OWNER), s = shopDetail(rep(2, false), rep(1, false), [30000, 51220], [true, true], STAFF_MONEY), nm = shopDetail(rep(2, false), rep(1, false), [null, null], [true, true], NO_MONEY);
  ok('Pro shop key numbers for the owner', o.keys.map(x => `${x.key}:${x.now}:${x.before}`).join() === 'transactions:40:20,items:85:45,revenue:51220:30000,margin:66.66666666666666:66.66666666666666,avg:1280:1500', o.keys);
  ok('…margin is the owner’s; money rows need money.payments', s.keys.map(x => x.key).join() === 'transactions,items,revenue,avg' && nm.keys.map(x => x.key).join() === 'transactions,items');
  ok('by category: sales against the period before; margin column the owner’s', o.tables.category.rows.map(x => `${x.label}:${x.now}:${x.before}`).join() === 'Food:36000:18000,Gloves:10000:10000' && o.tables.category.extras.join() === 'Items sold,Share of sales,Margin' && s.tables.category.extras.join() === 'Items sold,Share of sales');
  ok('…a category that sold only in the period before is a row at $0', shopDetail({ ...rep(2, false), categories: [rep(2, false).categories[0]] }, rep(1, false), [30000, 51220], [true, true], STAFF_MONEY).tables.category.rows.map(x => `${x.label}:${x.now}:${x.before}`).join() === 'Food:36000:18000,Gloves:0:10000');
  // Cam 2026-12-18: no dollar sales on the Pro shop tab without money.payments (replaces the SHOP-4 exception).
  ok('without money.payments: By category counts items sold, with no dollar column', nm.tables.category.measure === 'Items sold' && nm.tables.category.rows.map(x => `${x.label}:${x.unit}:${x.now}:${x.before}`).join() === 'Food:count:80:40,Gloves:count:5:5' && nm.tables.category.extras.join() === 'Share of items' && nm.tables.category.answer === 'Food, 94% of items sold.', nm.tables.category);
  ok('…a category that sold only in the period before is a row at 0 items', shopDetail({ ...rep(2, false), categories: [rep(2, false).categories[0]] }, rep(1, false), [null, null], [true, true], NO_MONEY).tables.category.rows.map(x => `${x.label}:${x.now}:${x.before}`).join() === 'Food:80:40,Gloves:0:5');
  ok('…Best sellers has no Sales column, and is ordered by how many sold', nm.tables.best.extras.length === 0 && nm.tables.best.rows.map(x => x.label).join() === 'Hot dog,Glove' && s.tables.best.extras.join() === 'Sales' && shopDetail({ ...rep(1, false), items: [{ key: 'a', name: 'Driver', category: 'Clubs', qty: 1, salesCents: 50000 }, { key: 'b', name: 'Tee', category: 'Tees', qty: 9, salesCents: 900 }] }, null, [null, null], [false, true], NO_MONEY).tables.best.rows.map(x => x.label).join() === 'Tee,Driver');
  ok('…equal quantities go by name, never left in dollar order', (t => t.tables.best.rows.map(x => x.label).join() === 'Apple,Zebra' && t.tables.category.rows.map(x => x.label).join() === 'Alpha,Zulu')(shopDetail({ ...rep(1, false), items: [{ key: 'z', name: 'Zebra', category: 'Zulu', qty: 3, salesCents: 90000 }, { key: 'a', name: 'Apple', category: 'Alpha', qty: 3, salesCents: 300 }], categories: [{ category: 'Zulu', qty: 3, salesCents: 90000 }, { category: 'Alpha', qty: 3, salesCents: 300 }] }, null, [null, null], [false, true], NO_MONEY)));
  ok('…no dollar figure anywhere in what that login is sent', !JSON.stringify(nm).includes('$') && !/sales|revenue|margin/i.test(JSON.stringify(nm).replace(/of items sold/g, '')), JSON.stringify(nm).match(/.{0,40}(\$|sales|revenue|margin).{0,40}/i)?.[0]);
  ok('shop sales against rounds (counter, on rounds, discounts): money.payments only', o.tables.rounds.rows.map(x => x.key).join() === 'walk_up,on_rounds,discounts' && nm.tables.rounds === undefined);
  ok('best sellers: how many sold, against the period before', o.tables.best.rows.map(x => `${x.label}:${x.now}:${x.before}`).join() === 'Hot dog:80:40,Glove:5:5' && o.tables.best.answer === 'Hot dog, Glove.');
  ok('the period before does not count: no period before on any shop row', shopDetail(rep(2, true), null, [null, 51220], [false, true], OWNER).keys.every(x => x.before === null)); }
ok('shop sales per round: the ledger’s shop revenue ÷ rounds played, to the cent', shopSalesPerRoundCents(1598000, 2410) === 663 && shopSalesPerRoundCents(0, 2410) === null && shopSalesPerRoundCents(1598000, 0) === null && shopSalesPerRoundCents(null, 5) === null);
ok('…the tab’s row, and no row with no shop money sent', JSON.stringify(shopPerRoundRow([1506000, 1598000], [2425, 2410])) === '{"key":"per_round","label":"Shop sales per round","unit":"cents2","good":"up","now":663,"before":621}' && shopPerRoundRow([null, null], [2425, 2410]) === null && shopPerRoundRow([null, 1598000], [2425, 2410])?.before === null);

// ── Source guards ────────────────────────────────────────────────────────────
const lib = read('src/lib/analytics-tabs.ts'), details = read('src/components/dashboard/analytics/details.tsx'), tabs = read('src/components/dashboard/analytics/Tabs.tsx'), shop = read('src/components/dashboard/analytics/ShopTab.tsx');
const main = read('src/app/api/operator/analytics/route.ts'), ns = read('src/app/api/operator/analytics/no-shows/route.ts'), sh = read('src/app/api/operator/analytics/shop/route.ts'), pj = read('src/app/api/operator/analytics/projections/route.ts');
ok('part 1’s helpers are reused, not written again', lib.includes("import { shapeRows, valueText, onlineSharePct, ledgerValue, avgTransactionCents, marginPctOf, type Good, type Unit } from './analytics-overview';") && details.includes("import { changeOf, changeText, toneOf, valueText } from '@/lib/analytics-overview';") && details.includes("import { TONE, SAID, NUM, HEAD, ColourKey } from './OverviewTab';") && !/function (toneOf|changeOf|periodHasData|periodsOf)\b/.test(lib + details));
ok('the pure lib reads no database', !/from '\.\/prisma'|prisma\./.test(lib));
ok('/analytics: no further report for the tabs — the two it already ran, and the first tee date', (main.match(/computeAnalytics\(/g) || []).length === 2 && main.includes('const tabs = tabDetails(current, before, {') && main.includes('counts: [periodHasData(prev, firstTee, false), periodHasData(range, firstTee, true)],') && main.includes("prisma.teeTime.findFirst({ where: { courseId: session.courseId }, orderBy: { date: 'asc' }, select: { date: true } })"));
ok('/analytics/no-shows: the period before is read once, and only when it counts', (ns.match(/noShowReport\(/g) || []).length === 2 && ns.includes('counts[0] ? noShowReport(session.courseId, prev) : Promise.resolve(null)'));
ok('/analytics/shop: the dates picked always count (the shop sells with or without a tee sheet)', sh.includes('const counts: [boolean, boolean] = [periodHasData(prev, began, false), true];'));
ok('/analytics/shop: without money.payments every dollar field of the report is stripped on the server', sh.includes('...(money ? report : shopWithoutMoney(report))') && shop.includes("...(money ? ['Sales'] : [])") && read('src/app/dashboard/analytics/page.tsx').includes('shopCsv(shop.current, seesMoney)'));
ok('/analytics: repeat no-shows leave as counts only, never names', main.includes('repeat: current.noShows.repeat.map(r => ({ count: r.count }))') && main.includes('const body = { ...current, customers, noShows, headline: head, compare, ledger };'));
for (const [name, src, k] of [['/analytics', main, 'analytics'], ['/analytics/no-shows', ns, 'analytics-no-shows'], ['/analytics/shop', sh, 'analytics-shop'], ['/analytics/projections', pj, 'analytics-projections']] as const)
  ok(`${name}: capped per login at 600 calls an hour, after the permission check`, src.includes('const ANALYTICS_CALLS_PER_HOUR = 600;') && src.includes('rateLimit(`' + k + ':${session.courseId}:${session.actorId}`, ANALYTICS_CALLS_PER_HOUR, 3600)') && src.indexOf('rateLimit(`') > src.indexOf("requirePermission(session, 'analytics.view')") && src.includes('{ status: 429 }'));
ok('/analytics/shop: the report for the period before is the one already run; its ledger money only for money logins when it counts', (sh.match(/shopReport\(/g) || []).length === 2 && sh.includes('money && counts[0] ? shopLedgerCents(session.courseId, prev) : Promise.resolve(null)') && sh.includes('shopDetail(r, counts[0] ? before : null,'));
ok('/analytics/projections: the Overview block’s own rows and rule', pj.includes('rows: nextThirtyRows(r).map(') && pj.includes('nextThirtyCounts(r, first?.date ?? null)'));
for (const [name, src] of [['/analytics', main], ['/analytics/no-shows', ns], ['/analytics/shop', sh], ['/analytics/projections', pj]] as const)
  ok(`${name}: analytics.view, the session's course only`, src.includes("requirePermission(session, 'analytics.view')") && !/courseId: (?!session\.courseId)/.test(src) && (src.match(/session\.courseId/g) || []).length >= 2);
ok('each tab reads key numbers, then Details', ['TeeSheetTab', 'BookingsTab', 'GolfersTab', 'NoShowsTab'].every(f => new RegExp(`export function ${f}[\\s\\S]*?<TabView keys=\\{[^}]+\\} `).test(tabs)) && shop.includes('<TabView keys={[...T.keys, perRound]} ') && /<KeyNumbers rows=\{keys\} \/>\s*<Details sections=\{sections\} colourKey=\{changes\} \/>/.test(details));
ok('a tab with no key number and no section says so in one line, never a blank panel', details.includes('{nothing ? (!loading && !!empty && <Note>{empty}</Note>) : lead}') && tabs.includes("const nothing = 'No tee times in these dates.'") && tabs.includes("empty={R.error ? '' : NO_BOOKINGS}") && shop.includes("const nothing = 'Nothing sold in these dates.'"));
ok('No-shows says it is loading while its own route loads', tabs.includes('loading={R.loading}') && details.includes('{loading && <Note>Loading…</Note>}'));
ok('the heatmap shows whenever the dates have tee times, with or without the busiest and quietest table', tabs.includes("h.hours.length > 0 && { key: 'hours'") && tabs.includes('{hours && <CompareTable t={hours} label="Busiest and quietest hours" />}'));
ok('a closed section stays in the page, hidden: the button keeps its panel and a picked golfer group stays picked', details.includes("className={open ? 'flex flex-col gap-5 pt-1.5 pb-6 min-w-0' : 'hidden'}") && !details.includes('{open && <div id='));
ok('the colour key is Overview’s own, once under Details', (details.match(/<ColourKey \/>/g) || []).length === 1 && read('src/components/dashboard/analytics/OverviewTab.tsx').includes('export function ColourKey()'));
{ const parts = read('src/components/dashboard/analytics/parts.tsx');
  ok('a table strip that scrolls sideways is named and can be reached by keyboard, and only while it overflows', parts.includes('role="group" aria-label={`${label}, table`} tabIndex={over ? 0 : undefined}') && parts.includes('setOver(el.scrollWidth > el.clientWidth + 1)') && details.includes('<ScrollStrip label={label}>') && parts.includes('<ScrollStrip label={label}><div role="table" aria-label={label}>')); }
ok('the heatmap is at every width', !tabs.includes('max-md:hidden'));
ok('Bookings and Golfers leave a section out when it has nothing, and say so once', tabs.includes("d.behavior.bookings > 0 && { key: 'how'") && tabs.includes("g.segments.rows.length > 0 && { key: 'groups'") && tabs.includes("g.returning + g.newCustomers > 0 && { key: 'coming'") && tabs.includes("top.length > 0 && { key: 'most'") && tabs.includes('lead={d.behavior.bookings > 0 ? null : <Note>{NO_BOOKINGS}</Note>}') && tabs.includes('lead={sections.some(Boolean) ? null : <Note>{NO_GOLFERS}</Note>}'));
ok('Next 30 days is left out when no day has anything booked or expected; Stock on hand when there are no units', tabs.includes('if (!p.table && !anyDay) return null;') && shop.includes("S && S.units > 0 && { key: 'stock'"));
ok('the colour key shows only when a table on the tab has a Change column', details.includes('{colourKey && <div className="pt-3"><ColourKey /></div>}') && (tabs.match(/ changes=\{/g) || []).length === 4 && shop.includes(' changes={Object.keys(T.tables).length > 0}'));
ok('/analytics/shop without money.payments: items and categories leave by how many sold, not in dollar order', sh.includes('const report = money ? { ...r, categories } : { ...r, items: byQty(r.items, i => i.name), categories: byQty(categories, c => c.category) };') && sh.includes('b.qty - a.qty || name(a).localeCompare(name(b))'));
ok('/analytics/shop: the period before counts from the shop’s first sale or the first tee date, whichever is earlier', sh.includes('const began = await shopBeganDate(session.courseId, course?.timezone, firstTee);') && read('src/lib/analytics-page.ts').includes('return firstTeeDate && firstSale ? (firstSale < firstTeeDate ? firstSale : firstTeeDate) : firstTeeDate ?? firstSale;') && read('src/lib/analytics-overview-data.ts').includes('periodCounts(periods, await shopBeganDate(courseId, course.timezone, firstTee)).map((c, i) => (i === last ? counts[last] : c))'));
ok('sections open and close, all open to begin with, with Open all', details.includes('useState<Set<string>>(() => new Set())') && details.includes("{allOpen ? 'Close all' : 'Open all'}") && details.includes("{open ? 'Close' : 'Open'}") && details.includes('aria-expanded={open}') && details.includes('aria-controls={`${id}-${s.key}`}'));
ok('a section with nothing to show is left out', details.includes('sections.filter((s): s is SectionSpec => !!s && s.body != null && s.body !== false);') && details.includes('if (!list.length) return null;'));
ok('colour on the change only: the number stays in ink', details.includes("<td className={NUM + ' font-semibold text-ink'}>{shownValue(r, r.now)}</td>") && details.includes('tabular-nums text-ink">{shownValue(r, r.now)}'));
ok('the verdict is in words for screen readers, inside a placed ancestor', (details.match(/<span className="sr-only">\{SAID\[/g) || []).length === 3 && details.includes('className="relative grid grid-cols-2') && read('src/components/dashboard/analytics/parts.tsx').includes('<div ref={ref} className="relative overflow-x-auto" '));
ok('real tables: a row header and column headers', details.includes('<th scope="row"') && (details.match(/<th scope="col"/g) || []).length >= 5 && details.includes('<table className='));
ok('tap targets: the section bar and Open all', details.includes('min-h-[52px]') && details.includes("const LINK = 'min-h-[44px] min-w-[44px]"));
ok('no "Helping" or "Hurting" anywhere', !/helping|hurting/i.test(lib + details + tabs + shop));
ok('not built, waiting on Cam: golfers not placed, members not played in 30 days', lib.includes('Not built, each waiting on Cam’s definition') || lib.includes("Not built, each waiting on Cam's definition (ANALYTICS-6): golfers not placed, members not played in 30 days."));
ok('the look: no rounded-xl or larger, font-black, tracking-widest or gradients', !/rounded-(xl|2xl|3xl)|font-black|tracking-widest|gradient/.test(details));

console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
