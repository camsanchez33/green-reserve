// ANALYTICS-6 part 2 (Cam 2026-12-17, approved mockup lanes/dashboard/analytics-mockup.html; issue #781): the key
// numbers and the detail tables on the Tee sheet, Bookings, Golfers, No-shows and Pro shop tabs. Each tab reads the same
// way: a row of key numbers with their change on the period before, then "Details", sections that open and close, each
// a table of this period, the period before and the change (and, where a row has one, the change in dollars).
//
// This file is the pure part (no database). It turns reports that are already worked out into rows: lib/analytics
// (computeAnalytics, for these dates and the period before: the two the Analytics route already runs), lib/analytics-page
// (noShowReport) and lib/shop-report (shopReport). Part 1's rules are used as they are, from lib/analytics-overview:
// the period before and the first-tee rule (an earlier period counts only when it lies wholly on or after the first
// tee date), the change (the difference of the two numbers as shown), the colour rule (toneOf), which rows are left
// out (shapeRows: no number on either side), and what a login is sent (money rows only with money.payments, cost and
// margin only for the owner; left out here, on the server). A table with no rows is left out whole.
//
// Every figure already on a tab keeps its definition. What is new here, and how each is worked out:
//
//   time of day        The tee sheet's fill (spots booked ÷ spots offered) and its unsold spots, added up over four
//                      parts of the day by the tee time's hour: Early, before 9 AM · Morning, 9 AM to noon · Midday,
//                      noon to 3 PM · Late, 3 PM on. The same two definitions as "by hour", only summed.
//   busiest, quietest  The fullest and the emptiest hour of the week this period (as the tab has always named them),
//                      each set against how full that same weekday and hour was in the period before.
//   unsold value       What unsold spots were priced at (open spots × that tee time's green fee, tee times already
//                      gone), by day of the week and by part of the day. "Change in unsold value" is this period's
//                      less the period before's. Value, never revenue. Money.
//   by day, a day      Two periods of the same length can hold a different number of one weekday (four Mondays and
//                      five). So by day of the week, unsold spots and unsold value are averages per day: the
//                      weekday's total ÷ the number of different dates of that weekday that had a tee time already
//                      gone (lib/analytics unfilled.daysByDow); spots to one decimal, value to the dollar. The
//                      change in unsold value is the change in that average. Filled and earned per spot offered
//                      are already ratios. Parts of the day are not averaged: both periods hold the same number
//                      of days, so their totals compare as they are.
//   earned per spot    (Cam 2026-12-17) lib/analytics' existing "earned per spot" (W2-8), not a new rule: the course
//                      share collected (green fee, cart and range balls on paid rounds, less refunds) on tee times
//                      already gone ÷ every spot offered in them, sold or not. For the whole period, a day of the
//                      week or a part of the day it is that same sum over those tee times. Money.
//   below posted       (Cam 2026-12-17) Rounds paid below the posted price: in lib/analytics' existing rate-against-
//                      posted comparison (paid rounds on tee times with a posted price), the players whose green fees
//                      came to less than the posted price × those players, as a share of every player in that
//                      comparison (a percent; its change is in points). The count sits beside each rate. Money.
//   shop per round     (Cam 2026-12-17) Shop sales per round: the ledger's shop revenue for the dates (the Pro shop
//                      tab's "Shop revenue") ÷ rounds played in them (the page's "Rounds played": checked-in players
//                      on paid rounds, by tee date). Not lib/analytics' shopPerRoundCents, which is only the shop
//                      items added to rounds ÷ rounds played and is left as it is. Money.
//   rounds per golfer  Member use. For each membership rate: the players booked at that rate ÷ the golfers who booked
//                      at it, to one decimal. It is the rate used on the booking, not membership held, and a member's
//                      guests on their booking count as its players (the "Members and public" table's own two numbers).
//   spend tiers        Where the round money comes from. Every identified golfer who paid something for a round in
//                      the dates (green fee, cart and range balls on paid rounds, less refunds: the figure behind
//                      the old "by spend" list), ranked by it and cut into the top 10% (rounded up), the next 40%
//                      and everyone else; each tier's share of all that those golfers paid. A golfer who only
//                      booked ahead and has paid nothing is in no tier. No figure with fewer than 10 paying golfers. It is round money by tee date from lib/analytics, shown
//                      as a share only, never as dollars beside the ledger's revenue. Money.
//   groups short       Groups checked in with fewer players than booked ÷ all groups checked in.
//   repeat no-shows    Golfers marked a no-show twice or more in the dates, the no-shows they made, and those as a
//                      share of every no-show in the dates. Counts only; no golfer is named.
//   who cancelled      Cancelled bookings by who cancelled (the golfer, staff, not recorded), and bookings the course
//                      called off for weather or a closure, which are not cancellations.
//   closures           Days with a closure (different dates with a blackout) and the bookings called off.
//   best sellers       The five items that sold most this period (by sales; by how many sold for a login without
//                      money.payments), each with how many sold in the period before.
//   losses and         On the No-shows tab a loss is written with a minus and a recovery with a plus, as ANALYTICS-5
//   recoveries         always wrote them ("Lost to no-shows −$4,180", "Fees recovered +$1,120"). A loss is held as a
//                      negative number, so its change is still the difference of the two numbers as shown (a loss
//                      that grew by $390 reads −$390) and the colour rule is unchanged: a smaller loss is better.
//   shop dollars       (Cam 2026-12-18) A login without money.payments sees no dollar sales on the Pro shop tab: By
//                      category counts items sold, and Best sellers has no Sales column. This replaces the SHOP-4
//                      exception that showed line sales to every login with analytics.view.
//
// Not built, each waiting on Cam's definition (ANALYTICS-6): golfers not placed, members not played in 30 days.
import type { Analytics } from './analytics';
import type { NoShowReport } from './analytics-page';
import type { ShopReport } from './shop-report';
import { shapeRows, valueText, onlineSharePct, ledgerValue, avgTransactionCents, marginPctOf, type Good, type Unit } from './analytics-overview';

export type Who = { money: boolean; cost: boolean };
/** The period before, then the period picked. */
export type Two = [before: number | null, now: number | null];
/** Whether each of those two periods counts (lib/analytics-overview periodHasData). */
export type Counts = [before: boolean, now: boolean];

export type RawDetailRow = {
  key: string; label: string; unit: Unit; good: Good; values: Two;
  /** Money: only for logins with money.payments. */
  money?: boolean;
  /** Cost and margin: the owner only. */
  owner?: boolean;
  /** Words after a key number: "3.4 days". */
  suffix?: string;
  /** One line under a key number. */
  note?: string;
  /** A recovery: a value above 0 is written with a plus ("+$1,120"). */
  plus?: boolean;
  /** A second, money measure of the same row; the table shows its change. Money: money.payments only. */
  dollars?: { good: Good; values: Two };
  /** This period's other columns, already written; one per `extras` of the table. */
  extra?: (string | null)[];
};
export type RawTable = {
  key: string;
  /** The first column's heading, the measure's, and the period-before column's. */
  first: string; measure: string; beforeHead?: string;
  dollarsHead?: string;
  extras?: { head: string; money?: boolean; owner?: boolean }[];
  /** The whole table is money. */
  money?: boolean;
  /** Left out when every row is 0 or missing on both sides: nothing happened, so there is nothing to show. */
  zeroIsNone?: boolean;
  rows: RawDetailRow[];
  /** The section's one-line answer, from the rows this login is sent. */
  answer?: (rows: DetailRow[]) => string;
};

export type DetailRow = {
  key: string; label: string; unit: Unit; good: Good; now: number | null; before: number | null;
  suffix?: string; note?: string; plus?: boolean;
  dollars?: { good: Good; now: number | null; before: number | null };
  extra?: string[];
};
export type DetailTable = { key: string; first: string; measure: string; beforeHead: string; dollarsHead: string | null; extras: string[]; answer: string; rows: DetailRow[] };
export type TabDetail = { keys: DetailRow[]; tables: Record<string, DetailTable> };

// ── What a login is sent ─────────────────────────────────────────────────────
/** Rows by part 1's rules (shapeRows): money and owner rows left out, a period that does not count blanked, a row with no number left out. */
export function shapeDetailRows(rows: RawDetailRow[], counts: Counts, who: Who, extraKeep?: boolean[]): DetailRow[] {
  const byKey = new Map(rows.map(r => [r.key, r]));
  return shapeRows(rows.map(r => ({ key: r.key, label: r.label, unit: r.unit, good: r.good, money: r.money, owner: r.owner, values: r.values, noTrend: true })), counts, who).map(x => {
    const r = byKey.get(x.key)!;
    const out: DetailRow = { key: x.key, label: x.label, unit: x.unit, good: x.good, now: x.now, before: x.before };
    if (r.suffix) out.suffix = r.suffix;
    if (r.note) out.note = r.note;
    if (r.plus) out.plus = true;
    if (r.dollars && who.money) out.dollars = { good: r.dollars.good, now: counts[1] ? r.dollars.values[1] : null, before: counts[0] ? r.dollars.values[0] : null };
    if (extraKeep) out.extra = extraKeep.map((keep, i) => (keep ? r.extra?.[i] ?? '—' : null)).filter((v): v is string => v != null);
    return out;
  });
}

/** One table as this login is sent it, or null when it has nothing to show. */
export function shapeTable(t: RawTable, counts: Counts, who: Who): DetailTable | null {
  if (t.money && !who.money) return null;
  const keep = (t.extras ?? []).map(e => (who.money || !e.money) && (who.cost || !e.owner));
  const rows = shapeDetailRows(t.rows, counts, who, keep);
  if (!rows.length) return null;
  if (t.zeroIsNone && rows.every(r => !r.now && !r.before)) return null;
  const dollars = !!t.dollarsHead && rows.some(r => r.dollars && r.dollars.now != null && r.dollars.before != null);
  return {
    key: t.key, first: t.first, measure: t.measure, beforeHead: t.beforeHead ?? 'Period before', dollarsHead: dollars ? t.dollarsHead! : null,
    extras: (t.extras ?? []).filter((_, i) => keep[i]).map(e => e.head), answer: t.answer ? t.answer(rows) : '',
    rows: dollars ? rows : rows.map(({ dollars: _d, ...r }) => r),
  };
}

type RawTab = { keys: RawDetailRow[]; tables: RawTable[] };
function shapeTab(raw: RawTab, counts: Counts, who: Who): TabDetail {
  const tables: Record<string, DetailTable> = {};
  for (const t of raw.tables) { const s = shapeTable(t, counts, who); if (s) tables[t.key] = s; }
  return { keys: shapeDetailRows(raw.keys, counts, who), tables };
}

// ── Small things ─────────────────────────────────────────────────────────────
const n = (v: number) => v.toLocaleString('en-US');
const many = (v: number, one: string, more: string) => `${n(v)} ${v === 1 ? one : more}`;
const round1 = (v: number) => Math.round(v * 10) / 10;
const ratio = (a: number, b: number) => (b > 0 ? round1(a / b) : null);
const sharePct = (a: number, b: number) => (b > 0 ? round1((a / b) * 100) : null);
const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
const hourLong = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
const DAYS: [short: string, long: string][] = [['Mon', 'Monday'], ['Tue', 'Tuesday'], ['Wed', 'Wednesday'], ['Thu', 'Thursday'], ['Fri', 'Friday'], ['Sat', 'Saturday'], ['Sun', 'Sunday']];

// ── Tee sheet ────────────────────────────────────────────────────────────────
type Heat = { hours: number[]; rows: { dow: string; cells: (number | null)[] }[] };
/** The fullest and the emptiest hour of the week, from the heatmap (hours with tee times only). */
export function extremesOf(h: Heat) {
  const cells: { dow: string; hour: number; v: number }[] = [];
  for (const r of h.rows) r.cells.forEach((c, i) => { if (c != null) cells.push({ dow: r.dow, hour: h.hours[i], v: c }); });
  if (cells.length < 2) return null;
  const s = [...cells].sort((a, b) => b.v - a.v);
  // Nothing to tell apart (nothing booked, or every hour the same): say nothing rather than "Busiest, 0% full".
  if (s[0].v <= s[s.length - 1].v) return null;
  return { busiest: s[0], quietest: s[s.length - 1] };
}
const cellOf = (h: Heat, dow: string, hour: number) => { const i = h.hours.indexOf(hour); return i < 0 ? null : h.rows.find(r => r.dow === dow)?.cells[i] ?? null; };

/** The four parts of the day, by the tee time's hour: from `from` up to, not including, `to`. */
export const BANDS = [
  { key: 'early', label: 'Early, before 9 AM', short: 'Early', from: 0, to: 9 },
  { key: 'morning', label: 'Morning, 9 AM to noon', short: 'Morning', from: 9, to: 12 },
  { key: 'midday', label: 'Midday, noon to 3 PM', short: 'Midday', from: 12, to: 15 },
  { key: 'late', label: 'Late, 3 PM on', short: 'Late', from: 15, to: 24 },
] as const;
type Band = { from: number; to: number };
const inBand = (b: Band) => (x: { hour: number }) => x.hour >= b.from && x.hour < b.to;
/** A part of the day's fill: spots booked ÷ spots offered over its hours, to one decimal; null when none were offered. */
export function bandFill(byHour: { hour: number; sale: number; booked: number }[], b: Band): number | null {
  const hs = byHour.filter(inBand(b));
  return sharePct(sum(hs, x => x.booked), sum(hs, x => x.sale));
}
/** A part of the day's unsold spots and what they were priced at. */
export function bandUnsold(byHour: { hour: number; open: number; lostCents: number }[], b: Band) {
  const hs = byHour.filter(inBand(b));
  return { open: sum(hs, x => x.open), lostCents: sum(hs, x => x.lostCents) };
}
/** Earned per spot offered over some tee times: cents collected ÷ spots offered, to the cent; null when none were offered. */
export function earnedPerSpot(parts: { spots: number; cents: number }[]): number | null {
  const spots = sum(parts, p => p.spots);
  return spots > 0 ? Math.round(sum(parts, p => p.cents) / spots) : null;
}

type Fill = { key: string; label: string; short: string; fill: Two; open: number | null; lost: Two; earned: number | null };
/** `aDay`: the unsold spots and value are averages per day (by day of the week), not totals. */
const fillTable = (key: string, first: string, items: Fill[], aDay = false): RawTable => ({
  key, first, measure: 'Filled', dollarsHead: aDay ? 'Change in unsold value a day' : 'Change in unsold value',
  extras: [{ head: aDay ? 'Unsold spots a day' : 'Unsold spots' }, { head: aDay ? 'Unsold value a day' : 'Unsold value', money: true }, { head: 'Earned per spot offered', money: true }],
  rows: items.map(x => ({ key: x.key, label: x.label, unit: 'pct' as const, good: 'up' as const, values: x.fill, dollars: { good: 'down' as const, values: x.lost },
    extra: [x.open == null ? null : aDay ? valueText('dec1', x.open) : n(x.open), x.lost[1] == null ? null : valueText('cents', x.lost[1]), x.earned == null ? null : valueText('cents2', x.earned)] })),
  answer: rows => {
    const have = rows.filter(r => r.now != null).sort((a, b) => b.now! - a.now!);
    if (have.length < 2 || have[0].now === have[have.length - 1].now) return '';
    const short = (r: DetailRow) => items.find(x => x.key === r.key)!.short;
    return `Best ${short(have[0])}, ${valueText('pct', have[0].now)} full. Weakest ${short(have[have.length - 1])}, ${valueText('pct', have[have.length - 1].now)}.`;
  },
});

function sheet(cur: Analytics, bef: Analytics | null): RawTab {
  const t = (f: (a: Analytics) => number | null): Two => [bef ? f(bef) : null, f(cur)];
  const x = extremesOf(cur.utilization.heatmap);
  // A day or a part of the day with no tee times has no fill, and so no unsold value either (never $0).
  const lostIf = (fill: number | null, cents: number) => (fill == null ? null : cents);
  const days: Fill[] = DAYS.map(([dow, long]) => {
    const fill = (a: Analytics) => a.utilization.byDow.find(r => r.dow === dow)?.fillPct ?? null;
    // Per day (the rule is at the top of this file): the weekday's total over its dates with a tee time already gone.
    const perDay = (a: Analytics, total: number) => { const days = a.unfilled.daysByDow.find(r => r.dow === dow)?.days ?? 0; return days > 0 ? total / days : 0; };
    const lost = (a: Analytics) => lostIf(fill(a), Math.round(perDay(a, a.unfilled.worstDays.find(r => r.dow === dow)?.lostCents ?? 0)));
    return { key: dow, label: long, short: long, fill: t(fill), open: fill(cur) == null ? null : round1(perDay(cur, cur.unfilled.worstDays.find(r => r.dow === dow)?.open ?? 0)), lost: t(lost),
      earned: earnedPerSpot(cur.utilization.earnedBy.dow.filter(r => r.dow === dow)) };
  });
  const times: Fill[] = BANDS.map(b => {
    const fill = (a: Analytics) => bandFill(a.utilization.byHour, b);
    return { key: b.key, label: b.label, short: b.short, fill: t(fill), open: fill(cur) == null ? null : bandUnsold(cur.unfilled.byHour, b).open, lost: t(a => lostIf(fill(a), bandUnsold(a.unfilled.byHour, b).lostCents)),
      earned: earnedPerSpot(cur.utilization.earnedBy.hour.filter(inBand(b))) };
  });
  const closed = (a: Analytics) => new Set(a.utilization.closedDays.map(c => c.date)).size;
  return {
    keys: [
      { key: 'unsold', label: 'Unsold player spots', unit: 'count', good: 'down', values: t(a => a.unfilled.openSpots) },
      { key: 'unsold_value', label: 'Value of unsold spots', unit: 'cents', good: 'down', money: true, values: t(a => a.unfilled.lostCents) },
      { key: 'earned', label: 'Earned per spot offered', unit: 'cents2', good: 'up', money: true, values: t(a => a.utilization.earnedPerSpotCents) },
      { key: 'sold_out', label: 'Tee times sold out', unit: 'count', good: 'up', values: t(a => a.utilization.soldOutTimes) },
    ],
    tables: [
      { key: 'hours', first: 'Hour', measure: 'Filled',
        rows: x ? ([['busiest', 'Busiest', x.busiest], ['quietest', 'Quietest', x.quietest]] as const).map(([key, word, c]) => ({
          key, label: `${word}, ${c.dow} ${hourLong(c.hour)}`, unit: 'pct' as const, good: 'up' as const, values: [bef ? cellOf(bef.utilization.heatmap, c.dow, c.hour) : null, c.v] as Two })) : [],
        answer: () => (x ? `Busiest ${x.busiest.dow} ${hourLong(x.busiest.hour)}, ${valueText('pct', x.busiest.v)} full. Quietest ${x.quietest.dow} ${hourLong(x.quietest.hour)}, ${valueText('pct', x.quietest.v)}.` : '') },
      fillTable('days', 'Day', days, true),
      fillTable('times', 'Time of day', times),
      { key: 'placed', first: 'Demand you could not seat', measure: 'This period', zeroIsNone: true,
        rows: [
          { key: 'sold_out', label: 'Tee times sold out', unit: 'count', good: 'up', values: t(a => a.utilization.soldOutTimes) },
          { key: 'asked', label: 'Asked to hear of an opening', unit: 'count', good: 'none', values: t(a => a.utilization.alerts.count) },
          { key: 'players', label: 'Players in those requests', unit: 'count', good: 'none', values: t(a => a.utilization.alerts.players) },
          { key: 'told', label: 'Told of an opening', unit: 'count', good: 'none', values: t(a => a.utilization.alerts.notified) },
        ],
        answer: rows => { const so = rows.find(r => r.key === 'sold_out')?.now ?? 0, asked = rows.find(r => r.key === 'asked')?.now ?? 0; return `${many(so, 'tee time', 'tee times')} sold out. ${n(asked)} asked to hear of an opening.`; } },
      { key: 'closed', first: 'Closures', measure: 'This period', zeroIsNone: true,
        rows: [
          { key: 'days', label: 'Days with a closure', unit: 'count', good: 'none', values: t(closed) },
          { key: 'called_off', label: 'Bookings called off', unit: 'count', good: 'none', values: t(a => a.cancellations.calledOff.bookings) },
          { key: 'weather', label: 'For weather', unit: 'count', good: 'none', values: t(a => a.cancellations.calledOff.weather) },
          { key: 'closure', label: 'For a closure', unit: 'count', good: 'none', values: t(a => a.cancellations.calledOff.closure) },
          { key: 'players', label: 'Players called off', unit: 'count', good: 'none', values: t(a => a.cancellations.calledOff.players) },
        ],
        answer: rows => `${many(rows.find(r => r.key === 'days')?.now ?? 0, 'day', 'days')} with a closure, ${many(rows.find(r => r.key === 'called_off')?.now ?? 0, 'booking', 'bookings')} called off.` },
    ],
  };
}

// ── Bookings ─────────────────────────────────────────────────────────────────
function book(cur: Analytics, bef: Analytics | null): RawTab {
  const t = (f: (a: Analytics) => number | null): Two => [bef ? f(bef) : null, f(cur)];
  const ofBookings = (f: (a: Analytics) => number) => (a: Analytics) => sharePct(f(a), a.behavior.bookings);
  const lead: [string, string, (a: Analytics) => number][] = [
    ['same', 'Same day', a => a.behavior.lead.sameDay], ['d1', '1–2 days', a => a.behavior.lead.d1to2],
    ['d3', '3–7 days', a => a.behavior.lead.d3to7], ['d8', '8+ days', a => a.behavior.lead.d8to14 + a.behavior.lead.d15plus],
  ];
  const how: [string, string, Good][] = [['online', 'Online', 'up'], ['phone', 'By phone', 'none'], ['walk_in', 'Walked in', 'none']];
  const made = (a: Analytics) => sum(how, h => a.behavior.channel[h[0]] ?? 0);
  // Rate against posted, by rate: every rate that had a paid round in either period. A rate with none this period is $0 below posted.
  const rate = (a: Analytics | null, name: string) => a?.revenue.rates.rows.find(r => r.rate === name) ?? null;
  const below = (a: Analytics | null, name: string) => { const r = rate(a, name); return a ? (r ? r.postedCents - r.paidCents : 0) : null; };
  const rates = [...new Set([...cur.revenue.rates.rows, ...(bef?.revenue.rates.rows ?? [])].map(r => r.rate))];
  return {
    keys: [
      { key: 'online', label: 'Booked online', unit: 'pct', good: 'up', values: t(a => onlineSharePct(a.behavior.channel)) },
      { key: 'lead', label: 'Avg. days booked ahead', unit: 'dec1', good: 'none', suffix: ' days', values: t(a => a.behavior.avgLeadDays) },
      { key: 'group', label: 'Avg. group size', unit: 'dec1', good: 'up', suffix: ' players', values: t(a => a.behavior.avgGroupSize) },
      { key: 'standard', label: 'Standard spots sold', unit: 'pct', good: 'up', values: t(a => a.behavior.spotsSold.standardPct) },
      { key: 'twilight', label: 'Twilight spots sold', unit: 'pct', good: 'up', values: t(a => a.behavior.spotsSold.twilightPct) },
      { key: 'below', label: 'Rounds paid below posted', unit: 'pct', good: 'down', money: true, values: t(a => a.revenue.rates.belowPostedPct) },
    ],
    tables: [
      { key: 'lead', first: 'How far ahead', measure: 'Share of bookings', extras: [{ head: 'Bookings' }],
        rows: cur.behavior.bookings || bef?.behavior.bookings ? lead.map(([key, label, f]) => ({ key, label, unit: 'pct' as const, good: 'none' as const, values: t(ofBookings(f)), extra: [n(f(cur))] })) : [] },
      { key: 'channel', first: 'How they booked', measure: 'Bookings', zeroIsNone: true, extras: [{ head: 'Share' }],
        rows: how.map(([key, label, good]) => ({ key, label, unit: 'count' as const, good, values: t(a => a.behavior.channel[key] ?? 0), extra: [valueText('pct', sharePct(cur.behavior.channel[key] ?? 0, made(cur)))] })),
        answer: rows => { const all = sum(rows, r => r.now ?? 0), on = rows.find(r => r.key === 'online')?.now ?? 0; return all > 0 ? `${valueText('pct', (on / all) * 100)} of bookings were made online.` : ''; } },
      { key: 'posted', first: 'Rate', measure: 'Below posted', money: true, extras: [{ head: 'Players' }, { head: 'Paid below posted' }, { head: 'Paid, of posted' }],
        rows: rates.length ? [
          ...rates.map(name => ({ key: `rate:${name}`, label: name, unit: 'cents' as const, good: 'none' as const, values: [below(bef, name), below(cur, name)] as Two,
            extra: [rate(cur, name) ? n(rate(cur, name)!.players) : null, rate(cur, name) ? n(rate(cur, name)!.belowPostedRounds) : null, valueText('pct', rate(cur, name)?.ofPostedPct ?? null)] })),
          { key: 'all', label: 'All rates', unit: 'cents' as const, good: 'none' as const, values: t(a => a.revenue.rates.belowPostedCents),
            extra: [n(sum(cur.revenue.rates.rows, r => r.players)), n(cur.revenue.rates.belowPostedRounds), valueText('pct', cur.revenue.rates.ofPostedPct)] },
        ] : [],
        answer: rows => { const all = rows.find(r => r.key === 'all'); return all?.now != null ? `${valueText('cents', all.now)} below posted prices${cur.revenue.rates.ofPostedPct != null ? `, ${valueText('pct', cur.revenue.rates.ofPostedPct)} of posted paid` : ''}.` : ''; } },
      { key: 'beyond', first: 'Extras', measure: 'This period', zeroIsNone: true,
        rows: [
          { key: 'cart_rounds', label: 'Paid rounds with a cart', unit: 'count', good: 'up', values: t(a => a.revenue.beyond.cartRounds) },
          { key: 'cart_share', label: 'Share of paid rounds with a cart', unit: 'pct', good: 'up', values: t(a => a.revenue.beyond.cartPct) },
          { key: 'shop_on_rounds', label: 'Shop items added to rounds', unit: 'cents', good: 'up', money: true, values: t(a => a.revenue.beyond.shopOnRoundsCents) },
        ],
        answer: rows => { const s = rows.find(r => r.key === 'cart_share'); return s?.now != null ? `Carts on ${valueText('pct', s.now)} of paid rounds.` : ''; } },
    ],
  };
}

// ── Golfers ──────────────────────────────────────────────────────────────────
export type SpendTier = { key: 'top10' | 'next40' | 'rest'; golfers: number; sharePct: number | null };
/** Fewer golfers than this and a "top 10%" is one person or none: no tiers. */
export const SPEND_TIER_MIN = 10;
/**
 * Pure: the spend tiers (the rule is at the top of this file). `spends` is what each identified golfer with a booking
 * in the dates paid for rounds in them, in cents, any order; a golfer who paid nothing is in no tier. Null with fewer
 * than SPEND_TIER_MIN paying golfers.
 */
export function spendTiersOf(spends: number[]): SpendTier[] | null {
  const s = spends.filter(c => c > 0).sort((a, b) => b - a);
  const total = sum(s, c => c);
  if (s.length < SPEND_TIER_MIN || total <= 0) return null;
  const a = Math.ceil(s.length * 0.1), b = Math.ceil(s.length * 0.5);
  const tier = (key: SpendTier['key'], part: number[]): SpendTier => ({ key, golfers: part.length, sharePct: sharePct(sum(part, c => c), total) });
  return [tier('top10', s.slice(0, a)), tier('next40', s.slice(a, b)), tier('rest', s.slice(b))];
}
const TIER_LABEL: Record<SpendTier['key'], string> = { top10: 'Top 10% by what they paid', next40: 'Next 40%', rest: 'Everyone else' };

function golfers(cur: Analytics, bef: Analytics | null, beforeCounts: boolean, beforeBefore: boolean): RawTab {
  const t = (f: (a: Analytics) => number | null): Two => [bef ? f(bef) : null, f(cur)];
  const g = cur.customers;
  const members = [...new Set([...g.byMembership, ...(bef?.customers.byMembership ?? [])].filter(m => m.kind !== 'public').map(m => m.name))];
  const use = (a: Analytics | null, name: string) => { const m = a?.customers.byMembership.find(x => x.name === name && x.kind !== 'public'); return m ? ratio(m.rounds, m.golfers) : null; };
  const tier = (a: Analytics | null, key: SpendTier['key']) => a?.customers.spendTiers?.find(x => x.key === key) ?? null;
  // Residents are recorded from RES-1's start: a period that begins before it has no count to set beside this one.
  const res = (a: Analytics | null, f: (r: Analytics['customers']['residents']['rows'][number]) => number) => (a && a.range.from >= a.customers.residents.since ? sum(a.customers.residents.rows, f) : null);
  const resNow = sum(g.residents.rows, r => r.resPlayers);
  return {
    keys: [
      { key: 'golfers', label: 'Golfers who played', unit: 'count', good: 'up', values: t(a => a.customers.identified) },
      { key: 'first', label: 'First-timers', unit: 'count', good: 'up', note: 'Played here for the first time in this period.', values: t(a => a.customers.newCustomers) },
      { key: 'returning', label: 'Returning golfers', unit: 'count', good: 'up', note: 'Had played here before this period.', values: t(a => a.customers.returning) },
      // Measured against the period before its own, so that one has to count too (part 1's needsBefore).
      { key: 'again', label: 'Played again from the period before', unit: 'pct', good: 'up', values: [bef && beforeBefore ? bef.customers.retentionPct : null, beforeCounts ? g.retentionPct : null] },
      { key: 'gap', label: 'Days between rounds', unit: 'count', good: 'down', values: t(a => a.customers.avgDaysBetweenVisits) },
      // The At risk group as of the last day picked (SEG-1). A snapshot, as on Overview: it leaves out anyone with a round
      // booked after that day as things stand today, so a past period would always read low. This period only.
      { key: 'quiet', label: 'At risk, gone quiet', unit: 'count', good: 'down', values: [null, g.segments.counts.at_risk] },
    ],
    tables: [
      { key: 'coming', first: 'Golfers', measure: 'This period', extras: [{ head: 'Share of golfers' }],
        rows: g.identified || bef?.customers.identified ? [
          { key: 'returning', label: 'Returning', unit: 'count' as const, good: 'up' as const, values: t(a => a.customers.returning), extra: [valueText('pct', sharePct(g.returning, g.identified))] },
          { key: 'first', label: 'First-timers', unit: 'count' as const, good: 'up' as const, values: t(a => a.customers.newCustomers), extra: [valueText('pct', sharePct(g.newCustomers, g.identified))] },
        ] : [],
        answer: () => (g.identified ? `${valueText('pct', sharePct(g.returning, g.identified))} returning.` : '') },
      // Golfers and rounds by membership are the table above it on the tab; this one is only what is new.
      { key: 'use', first: 'Membership', measure: 'Rounds per golfer',
        rows: members.map(name => ({ key: `m:${name}`, label: name, unit: 'dec1' as const, good: 'none' as const, values: [use(bef, name), use(cur, name)] as Two })) },
      { key: 'tiers', first: 'Paying golfers', measure: 'Share of round revenue', money: true, extras: [{ head: 'Golfers' }],
        rows: g.spendTiers ? g.spendTiers.map(x => ({ key: x.key, label: TIER_LABEL[x.key], unit: 'pct' as const, good: 'none' as const, values: [tier(bef, x.key)?.sharePct ?? null, x.sharePct] as Two, extra: [n(x.golfers)] })) : [],
        answer: rows => { const top = rows.find(r => r.key === 'top10'); return top?.now != null ? `The top 10% of paying golfers paid ${valueText('pct', top.now)} of round revenue.` : ''; } },
      { key: 'residents', first: 'Players', measure: 'This period',
        rows: resNow > 0 ? [
          { key: 'res', label: 'Resident players', unit: 'count' as const, good: 'none' as const, values: [res(bef, r => r.resPlayers), resNow] as Two },
          { key: 'other', label: 'Everyone else', unit: 'count' as const, good: 'none' as const, values: [res(bef, r => r.otherPlayers), sum(g.residents.rows, r => r.otherPlayers)] as Two },
        ] : [],
        answer: rows => `${many(rows.find(r => r.key === 'res')?.now ?? 0, 'resident player', 'resident players')}.` },
    ],
  };
}

// ── No-shows (the part the Analytics report holds) ───────────────────────────
function noShowMain(cur: Analytics, bef: Analytics | null): RawTab {
  const t = (f: (a: Analytics) => number | null): Two => [bef ? f(bef) : null, f(cur)];
  const from = (a: Analytics) => sum(a.noShows.repeat, r => r.count);
  return {
    keys: [
      // The same rate as the no-shows report's (one set of bookings): shown only if that report can't be read.
      { key: 'rate', label: 'No-show rate', unit: 'pct1', good: 'down', values: t(a => a.noShows.ratePct) },
      { key: 'short', label: 'Groups arriving short', unit: 'count', good: 'down', values: t(a => a.noShows.shortShows.groups) },
    ],
    tables: [
      { key: 'short', first: 'Groups', measure: 'This period', zeroIsNone: true,
        rows: [
          { key: 'groups', label: 'Groups that arrived short', unit: 'count', good: 'down', values: t(a => a.noShows.shortShows.groups) },
          { key: 'missing', label: 'Players missing', unit: 'count', good: 'down', values: t(a => a.noShows.shortShows.missingPlayers) },
          { key: 'share', label: 'Of all groups checked in', unit: 'pct1', good: 'down', values: t(a => sharePct(a.noShows.shortShows.groups, a.noShows.shortShows.ofCheckedIn)) },
        ],
        answer: rows => `${many(rows.find(r => r.key === 'groups')?.now ?? 0, 'group', 'groups')}, ${many(rows.find(r => r.key === 'missing')?.now ?? 0, 'player', 'players')} missing.` },
      { key: 'repeat', first: 'Golfers', measure: 'This period', zeroIsNone: true,
        rows: [
          { key: 'golfers', label: 'Golfers with 2 or more no-shows', unit: 'count', good: 'down', values: t(a => a.noShows.repeat.length) },
          { key: 'from', label: 'No-shows from them', unit: 'count', good: 'down', values: t(from) },
          { key: 'share', label: 'Share of all no-shows', unit: 'pct', good: 'down', values: t(a => sharePct(from(a), a.noShows.count)) },
        ],
        answer: rows => { const g = rows.find(r => r.key === 'golfers')?.now ?? 0, s = rows.find(r => r.key === 'share')?.now; return `${many(g, 'golfer', 'golfers')} made ${s == null ? 'none' : valueText('pct', s)} of all no-shows.`; } },
      { key: 'who', first: 'Cancelled by', measure: 'Bookings', zeroIsNone: true,
        rows: [
          { key: 'golfer', label: 'The golfer', unit: 'count' as const, good: 'none' as const, values: t(a => a.cancellations.byCustomer) },
          { key: 'staff', label: 'Your staff', unit: 'count' as const, good: 'none' as const, values: t(a => a.cancellations.byStaff) },
          { key: 'unknown', label: 'Not recorded', unit: 'count' as const, good: 'none' as const, values: t(a => a.cancellations.actorUnknown) },
          { key: 'called_off', label: 'Called off by the course', unit: 'count' as const, good: 'none' as const, values: t(a => a.cancellations.calledOff.bookings) },
        ].filter(r => r.key !== 'unknown' || r.values[0] || r.values[1]) },
    ],
  };
}

/**
 * The four tabs the Analytics report feeds, for this login. `cur` and `bef` are computeAnalytics for the dates picked
 * and the period before (null when it was not asked for), unredacted: what a login may see is decided here.
 * `counts`: whether the period before and the period picked count. `beforeBefore`: whether the period before the
 * period before counts ("played again" in the period before is measured against it).
 */
export function tabDetails(cur: Analytics, bef: Analytics | null, o: { counts: Counts; beforeBefore: boolean; who: Who }) {
  return {
    sheet: shapeTab(sheet(cur, bef), o.counts, o.who),
    book: shapeTab(book(cur, bef), o.counts, o.who),
    golfers: shapeTab(golfers(cur, bef, o.counts[0], o.beforeBefore), o.counts, o.who),
    noshow: shapeTab(noShowMain(cur, bef), o.counts, o.who),
  };
}
export type TabDetails = ReturnType<typeof tabDetails>;

// ── No-shows (the no-shows report) ───────────────────────────────────────────
type NS = Pick<NoShowReport, 'totals' | 'byHow' | 'byWhen' | 'refill' | 'lateCancels'>;
/** Every way of booking in plain words, in the order the table lists them. */
export const HOW_LABEL: Record<string, string> = {
  online_card_fee: 'Online, card saved, no-show fee', online_card_no_fee: 'Online, card saved, no fee', online_no_card: 'Online, no card',
  counter_card: 'By phone or at the counter, card saved', counter_no_card: 'By phone or at the counter, no card',
};
export const WHEN_LABEL: Record<string, string> = { weekend_am: 'Weekend mornings', weekend_pm: 'Weekend afternoons', weekday_am: 'Weekday mornings', weekday_pm: 'Weekday afternoons' };
export const REFILL_LABEL: Record<string, string> = { '7d_plus': '7+ days', '2_7d': '2–7 days', '24_48h': '24–48 hours', under_24h: 'Under 24 hours' };

export function noShowDetail(cur: NS, bef: NS | null, counts: Counts, who: Who): TabDetail {
  const t = (f: (r: NS) => number | null): Two => [bef ? f(bef) : null, f(cur)];
  const how = (r: NS | null, key: string) => r?.byHow.find(x => x.key === key) ?? null;
  const when = (r: NS | null, key: string) => r?.byWhen.find(x => x.key === key) ?? null;
  const bucket = (r: NS | null, key: string) => r?.refill.buckets.find(x => x.key === key) ?? null;
  const hows = Object.keys(HOW_LABEL).filter(k => how(cur, k) || how(bef, k));
  const whens = Object.keys(WHEN_LABEL).filter(k => when(cur, k) || when(bef, k));
  const buckets = Object.keys(REFILL_LABEL).filter(k => (bucket(cur, k)?.cancelledSpots ?? 0) > 0 || (bucket(bef, k)?.cancelledSpots ?? 0) > 0);
  // A loss is held as a negative number and written with a minus; a recovery above 0 is written with a plus.
  const neg = (v: number | null | undefined) => (v == null ? null : v === 0 ? 0 : -v);
  const lostText = (v: number | null | undefined) => (v == null ? null : valueText('cents', neg(v)));
  const gotText = (v: number | null | undefined) => (v == null ? null : (v > 0 ? '+' : '') + valueText('cents', v));
  const L = cur.lateCancels;
  return shapeTab({
    keys: [
      { key: 'rate', label: 'No-show rate', unit: 'pct1', good: 'down', values: t(r => r.totals.ratePct) },
      // Value: what the missed rounds were priced at. Never revenue.
      { key: 'lost', label: 'Lost to no-shows', unit: 'cents', good: 'up', money: true, values: t(r => neg(r.totals.lostValueCents)) },
      { key: 'fees', label: 'Fees recovered', unit: 'cents', good: 'up', money: true, plus: true, values: t(r => ledgerValue(r.totals.recoveredCents)) },
      { key: 'late', label: 'Lost to late cancels', unit: 'cents', good: 'up', money: true, values: t(r => neg(r.totals.lateCancelLostValueCents)) },
      { key: 'net', label: 'Net', unit: 'cents', good: 'up', money: true, plus: true, note: 'After fees and rebooking.', values: t(r => r.totals.netCents) },
    ],
    tables: [
      { key: 'how', first: 'How they booked', measure: 'No-show rate', dollarsHead: 'Change in value lost',
        extras: [{ head: 'Bookings' }, { head: 'No-shows' }, { head: 'Value lost', money: true }, { head: 'Recovered', money: true }, { head: 'Net', money: true }],
        rows: hows.length ? [
          ...hows.map(k => { const x = how(cur, k); return { key: k, label: HOW_LABEL[k], unit: 'pct1' as const, good: 'down' as const, values: [how(bef, k)?.ratePct ?? null, x?.ratePct ?? null] as Two,
            dollars: { good: 'up' as const, values: [bef ? neg(how(bef, k)?.lostValueCents ?? 0) : null, neg(x?.lostValueCents ?? 0)] as Two },
            extra: [x ? n(x.bookings) : null, x ? n(x.noShows) : null, lostText(x?.lostValueCents), gotText(x?.recoveredCents), gotText(x?.netCents)] }; }),
          { key: 'all', label: 'All bookings', unit: 'pct1' as const, good: 'down' as const, values: t(r => r.totals.ratePct), dollars: { good: 'up' as const, values: t(r => neg(r.totals.lostValueCents)) },
            extra: [n(cur.totals.bookings), n(cur.totals.noShows), lostText(cur.totals.lostValueCents), gotText(cur.totals.recoveredCents), gotText(cur.totals.recoveredCents - cur.totals.lostValueCents)] },
        ] : [],
        answer: rows => { const have = rows.filter(r => r.key !== 'all' && r.now != null).sort((a, b) => b.now! - a.now!);
          return have.length > 1 && have[0].now! > have[have.length - 1].now! ? `Highest: ${have[0].label.toLowerCase()}, ${valueText('pct1', have[0].now)}. Lowest: ${have[have.length - 1].label.toLowerCase()}, ${valueText('pct1', have[have.length - 1].now)}.` : ''; } },
      { key: 'when', first: 'When', measure: 'No-show rate', extras: [{ head: 'Bookings' }, { head: 'No-shows' }],
        rows: whens.map(k => { const x = when(cur, k); return { key: k, label: WHEN_LABEL[k], unit: 'pct1' as const, good: 'down' as const, values: [when(bef, k)?.ratePct ?? null, x?.ratePct ?? null] as Two, extra: [x ? n(x.bookings) : null, x ? n(x.noShows) : null] }; }),
        answer: rows => { const have = rows.filter(r => r.now != null).sort((a, b) => b.now! - a.now!); return have.length && have[0].now! > 0 ? `Highest on ${have[0].label.toLowerCase()}, ${valueText('pct1', have[0].now)}.` : ''; } },
      { key: 'refill', first: 'How far ahead', measure: 'Spots filled again', extras: [{ head: 'Spots cancelled' }, { head: 'Filled again' }],
        rows: buckets.map(k => { const x = bucket(cur, k); return { key: k, label: REFILL_LABEL[k], unit: 'pct' as const, good: 'up' as const, values: [bucket(bef, k)?.pct ?? null, x?.pct ?? null] as Two, extra: [x ? n(x.cancelledSpots) : null, x ? n(x.refilledSpots) : null] }; }),
        answer: () => { const c = sum(cur.refill.buckets, b => b.cancelledSpots), f = sum(cur.refill.buckets, b => b.refilledSpots); return c ? `${many(c, 'spot', 'spots')} cancelled, ${n(f)} filled again.` : ''; } },
      { key: 'late', first: 'Money', measure: 'This period', money: true, extras: [{ head: 'Player spots' }],
        rows: L.spots > 0 || (bef?.lateCancels.spots ?? 0) > 0 ? [
          { key: 'lost', label: 'Cancelled late, value lost', unit: 'cents' as const, good: 'up' as const, values: t(r => neg(r.lateCancels.lostValueCents)), extra: [n(L.spots)] },
          { key: 'refilled', label: 'Filled again by another golfer', unit: 'cents' as const, good: 'up' as const, plus: true, values: t(r => r.lateCancels.refilledCents), extra: [n(L.refilledSpots)] },
          { key: 'fees', label: 'Late-cancel fees', unit: 'cents' as const, good: 'up' as const, plus: true, values: t(r => r.lateCancels.feesCents), extra: [null] },
          { key: 'net', label: 'Net', unit: 'cents' as const, good: 'up' as const, plus: true, values: t(r => r.lateCancels.netCents), extra: [null] },
        ] : [] },
    ],
  }, counts, who);
}

// ── Pro shop ─────────────────────────────────────────────────────────────────
/** Shop sales per round (the rule is at the top of this file): the ledger's shop revenue ÷ rounds played, to the cent. No value without shop money or rounds. */
export function shopSalesPerRoundCents(shopCents: number | null | undefined, roundsPlayed: number | null | undefined): number | null {
  const c = ledgerValue(shopCents);
  return c != null && roundsPlayed ? Math.round(c / roundsPlayed) : null;
}
/** The Pro shop tab's "Shop sales per round" key number, from the shop money this login was sent and the page's rounds played. */
export function shopPerRoundRow(shopCents: Two, roundsPlayed: Two): DetailRow | null {
  const now = shopSalesPerRoundCents(shopCents[1], roundsPlayed[1]), before = shopSalesPerRoundCents(shopCents[0], roundsPlayed[0]);
  return now == null && before == null ? null : { key: 'per_round', label: 'Shop sales per round', unit: 'cents2', good: 'up', now, before };
}

type SR = Pick<ShopReport, 'items' | 'categories' | 'totals' | 'cost'>;
export const BEST_SELLERS = 5;
/** `ledgerCents`: the ledger's shop money for the period before and the period picked (null when not read). */
export function shopDetail(cur: SR, bef: SR | null, ledgerCents: Two, counts: Counts, who: Who): TabDetail {
  const t = (f: (r: SR) => number | null | undefined): Two => [bef ? f(bef) ?? null : null, f(cur) ?? null];
  const all = sum(cur.categories, c => c.salesCents);
  const was = new Map((bef?.categories ?? []).map(c => [c.category, c.salesCents]));
  const gone = (bef?.categories ?? []).filter(c => c.salesCents > 0 && !cur.categories.some(x => x.category === c.category));
  const qtyBefore = new Map((bef?.items ?? []).map(i => [i.key, i.qty]));
  const margin = (m: number | null | undefined, sales: number) => (cur.cost && m != null && sales ? valueText('pct', (m / sales) * 100) : null);
  // Without money.payments nothing here is ordered by dollars either: by how many sold, equal quantities by name.
  const byQty = [...cur.categories].sort((a, b) => b.qty - a.qty || a.category.localeCompare(b.category)), allQty = sum(cur.categories, c => c.qty);
  const qtyWas = new Map((bef?.categories ?? []).map(c => [c.category, c.qty]));
  const best = (who.money ? cur.items : [...cur.items].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name))).slice(0, BEST_SELLERS);
  return shapeTab({
    keys: [
      { key: 'transactions', label: 'Transactions', unit: 'count', good: 'up', values: t(r => r.totals.transactions) },
      { key: 'items', label: 'Items sold', unit: 'count', good: 'up', values: t(r => r.totals.qty) },
      { key: 'revenue', label: 'Shop revenue', unit: 'cents', good: 'up', money: true, values: [ledgerValue(ledgerCents[0]), ledgerValue(ledgerCents[1])] },
      { key: 'margin', label: 'Margin', unit: 'pct', good: 'up', money: true, owner: true, values: t(r => marginPctOf(r.totals)) },
      { key: 'avg', label: 'Average transaction', unit: 'cents2', good: 'up', money: true, values: [bef ? avgTransactionCents(ledgerCents[0], bef.totals.transactions) : null, avgTransactionCents(ledgerCents[1], cur.totals.transactions)] },
    ],
    tables: [
      // Cam 2026-12-18: dollar sales only with money.payments (this replaces SHOP-4's exception for line sales). With
      // it, By category is sales; without it, items sold. Cost and margin stay the owner's.
      who.money ? { key: 'category', first: 'Category', measure: 'Sales', extras: [{ head: 'Items sold' }, { head: 'Share of sales' }, { head: 'Margin', owner: true }],
        rows: [
          ...cur.categories.map(c => ({ key: `c:${c.category}`, label: c.category, unit: 'cents' as const, good: 'up' as const, values: [bef ? was.get(c.category) ?? 0 : null, c.salesCents] as Two,
            extra: [n(c.qty), valueText('pct', sharePct(c.salesCents, all)), margin(c.marginCents, c.salesCents)] })),
          ...gone.map(c => ({ key: `c:${c.category}`, label: c.category, unit: 'cents' as const, good: 'up' as const, values: [c.salesCents, 0] as Two, extra: ['0', valueText('pct', all ? 0 : null), null] })),
        ],
        answer: () => (cur.categories.length && all > 0 ? `${cur.categories[0].category}, ${valueText('pct', sharePct(cur.categories[0].salesCents, all))} of sales.` : '') }
      : { key: 'category', first: 'Category', measure: 'Items sold', extras: [{ head: 'Share of items' }],
        rows: [
          ...byQty.map(c => ({ key: `c:${c.category}`, label: c.category, unit: 'count' as const, good: 'up' as const, values: [bef ? qtyWas.get(c.category) ?? 0 : null, c.qty] as Two, extra: [valueText('pct', sharePct(c.qty, allQty))] })),
          ...(bef?.categories ?? []).filter(c => c.qty > 0 && !cur.categories.some(x => x.category === c.category)).map(c => ({ key: `c:${c.category}`, label: c.category, unit: 'count' as const, good: 'up' as const, values: [c.qty, 0] as Two, extra: [valueText('pct', allQty ? 0 : null)] })),
        ],
        answer: () => (byQty.length && allQty > 0 ? `${byQty[0].category}, ${valueText('pct', sharePct(byQty[0].qty, allQty))} of items sold.` : '') },
      { key: 'rounds', first: 'Shop sales', measure: 'This period', money: true, zeroIsNone: true,
        rows: [
          { key: 'walk_up', label: 'Sold at the counter, no round', unit: 'cents', good: 'up', values: t(r => r.totals.walkUpCents) },
          { key: 'on_rounds', label: 'Added to rounds', unit: 'cents', good: 'up', values: t(r => r.totals.onRoundsCents) },
          { key: 'discounts', label: 'Discounts given', unit: 'cents', good: 'none', values: t(r => r.totals.discountsCents) },
        ],
        answer: rows => { const w = rows.find(r => r.key === 'walk_up')?.now, o = rows.find(r => r.key === 'on_rounds')?.now; return w != null && o != null ? `${valueText('cents', w)} at the counter, ${valueText('cents', o)} added to rounds.` : ''; } },
      { key: 'best', first: 'Item', measure: 'Sold', extras: [{ head: 'Sales', money: true }, { head: 'Margin', owner: true }],
        rows: best.map(i => ({ key: `i:${i.key}`, label: i.name, unit: 'count' as const, good: 'up' as const, values: [bef ? qtyBefore.get(i.key) ?? 0 : null, i.qty] as Two, extra: [valueText('cents', i.salesCents), margin(i.marginCents, i.salesCents)] })),
        answer: () => (best.length ? `${best.slice(0, 3).map(i => i.name).join(', ')}.` : '') },
    ],
  }, counts, who);
}
