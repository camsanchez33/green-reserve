// ANALYTICS-6 (Cam 2026-12-17, approved mockup lanes/dashboard/analytics-mockup.html; issue #780): the Overview tab of
// /dashboard/analytics. One block per area, each row a number for this period, the equal-length period before, the
// change and a trend over the last six periods. This file is the pure part (no database): the periods, the change,
// the colour rule, when a trend may be drawn, which rows and blocks are left out, and what a login without
// money.payments is sent. The numbers themselves come from lib/analytics-overview-data, which only reads figures
// that already have a definition (lib/analytics, lib/analytics-page, lib/shop-report).
//
// Colour (one rule for the number, its change and its trend line): each row knows whether up or down is good for
// the course. Better than the period before is green; worse by under 10% of the period-before value is amber; worse
// by 10% or more is red; unchanged, nothing to compare with, or a number with no good direction is plain. So is a
// move of under 1% of the period-before value, either way: the key calls it "No real change".
//
// The change (Cam 2026-12-17): the difference of the two numbers as shown — this period rounded to the row's precision
// less the period before rounded the same way — so 52% against 55% reads −3 pts and every row adds up. (The headline
// tiles above the tabs keep their own maths.)

export type Range = { from: string; to: string };
/** How a value is written: a count, a whole %, a % to one decimal, a number to one decimal, dollars, dollars and cents. */
export type Unit = 'count' | 'pct' | 'pct1' | 'dec1' | 'cents' | 'cents2';
export type Good = 'up' | 'down' | 'none';
export type Tone = 'better' | 'little' | 'worse' | 'plain';
export type BlockKey = 'sheet' | 'book' | 'golfers' | 'noshow' | 'shop' | 'next';

export const TREND_PERIODS = 6;
export const TREND_MIN = 3;
/** Worse by a tenth of the period-before value, or more, is red; under it is amber. */
export const WORSE_ONE_IN = 10;
/** A move of under a hundredth of the period-before value is no real change: plain. */
export const REAL_ONE_IN = 100;
/** Dates picked longer than this get this period and the period before only: no trend (six such periods is years of reads). */
export const TREND_MAX_DAYS = 92;

/** A row as the data layer builds it: one value per period, oldest first; the last is the period picked. */
export type RawRow = {
  key: string; label: string; unit: Unit; good: Good;
  /** Money: only for logins with money.payments. */
  money?: boolean;
  /** Cost and margin: the owner only, the Pro shop tab's rule. */
  owner?: boolean;
  values: (number | null)[];
  /** A figure with no history (a snapshot of today, or the days ahead): never a trend. */
  noTrend?: boolean;
  /** A recovery: a value above 0 is written with a plus ("+$1,120"), as the No-shows tab writes it. */
  plus?: boolean;
};
export type RawBlock = { key: BlockKey; title: string; open: Exclude<BlockKey, 'next'>; rows: RawRow[] };

export type OverviewRow = { key: string; label: string; unit: Unit; good: Good; now: number | null; before: number | null; trend: (number | null)[] | null; plus?: boolean };
export type OverviewBlock = { key: BlockKey; title: string; open: Exclude<BlockKey, 'next'>; rows: OverviewRow[] };
export type OverviewReview = { month: string; label: string; summary: string };
export type Overview = { range: Range; before: Range; blocks: OverviewBlock[]; review: OverviewReview | null };

const DAY = 86400000;
const at = (d: string) => Date.parse(`${d}T12:00:00Z`);
const add = (d: string, n: number) => new Date(at(d) + n * DAY).toISOString().slice(0, 10);

/** The period picked and the equal-length periods before it, oldest first. */
export function periodsOf(range: Range, n = TREND_PERIODS): Range[] {
  const len = Math.round((at(range.to) - at(range.from)) / DAY) + 1;
  return Array.from({ length: n }, (_, i) => { const back = (n - 1 - i) * len; return { from: add(range.from, -back), to: add(range.to, -back) }; });
}

/**
 * Whether a period counts. The period picked shows whenever the course had a tee time by its last day. An earlier
 * period is compared with, and drawn in the trend, only when it lies entirely on or after the first tee date: a
 * period the course was open for only part of is not a fair "before".
 */
export const periodHasData = (p: Range, firstTeeDate: string | null, picked: boolean) => !!firstTeeDate && (picked ? p.to : p.from) >= firstTeeDate;

/** Which of the periods (oldest first, the last one picked) count. Long dates: this period and the one before only. */
export function periodCounts(periods: Range[], firstTeeDate: string | null): boolean[] {
  const last = periods.length - 1;
  const days = Math.round((at(periods[last].to) - at(periods[last].from)) / DAY) + 1;
  return periods.map((p, i) => (days > TREND_MAX_DAYS && i < last - 1 ? false : periodHasData(p, firstTeeDate, i === last)));
}

const DECIMALS: Record<Unit, number> = { count: 0, pct: 0, pct1: 1, dec1: 1, cents: -2, cents2: 0 };
/** A value in whole display units: tenths for a one-decimal number, dollars for dollars, cents for dollars and cents. */
const units = (unit: Unit, v: number) => (DECIMALS[unit] < 0 ? v / 10 ** -DECIMALS[unit] : v * 10 ** DECIMALS[unit]);
const fromUnits = (unit: Unit, u: number) => (DECIMALS[unit] < 0 ? u * 10 ** -DECIMALS[unit] : u / 10 ** DECIMALS[unit]);
/** The change in whole display units (3.0% to 3.3% is 3), so the colour rule compares whole numbers: each side rounded as it is shown, then subtracted. */
function changeUnits(unit: Unit, now: number, before: number): number {
  const d = Math.round(units(unit, now)) - Math.round(units(unit, before));
  return d === 0 ? 0 : d; // never −0
}

/** A value at the precision it is written at. */
export function shown(unit: Unit, v: number): number {
  const dec = DECIMALS[unit];
  const r = dec < 0 ? Math.round(v / 10 ** -dec) * 10 ** -dec : Math.round(v * 10 ** dec) / 10 ** dec;
  return r === 0 ? 0 : r; // never −0
}

/** The change against the period before: the difference of the two numbers as shown; null when either side is missing. */
export function changeOf(unit: Unit, now: number | null, before: number | null): number | null {
  if (now == null || before == null) return null;
  return fromUnits(unit, changeUnits(unit, now, before));
}

/** The colour rule. */
export function toneOf(row: Pick<OverviewRow, 'unit' | 'good' | 'now' | 'before'>): Tone {
  if (row.now == null || row.before == null || row.good === 'none') return 'plain';
  const d = changeUnits(row.unit, row.now, row.before);
  const was = Math.abs(Math.round(units(row.unit, row.before)));
  // Shows as 0, or under 1% of the period before: no real change.
  if (d === 0 || Math.abs(d) * REAL_ONE_IN < was) return 'plain';
  if (row.good === 'up' ? d > 0 : d < 0) return 'better';
  return Math.abs(d) * WORSE_ONE_IN >= was ? 'worse' : 'little';
}

/**
 * Whether the period before each period counts by the first-tee rule alone (it lies wholly on or after the first tee
 * date). For a figure that is itself measured against the period before its own — never the cost rule that skips
 * reading old periods on long dates.
 */
export function beforeCountsOf(periods: Range[], firstTeeDate: string | null): boolean[] {
  return periods.map(p => periodHasData(periodsOf(p, 2)[0], firstTeeDate, false));
}

/** The trend to draw: the six values with periods that don't count blanked, or null when fewer than three have data. */
export function trendOf(values: (number | null)[], counts: boolean[]): (number | null)[] | null {
  const t = values.map((v, i) => (counts[i] ? v : null));
  return t.filter(v => v != null).length >= TREND_MIN ? t : null;
}

/**
 * What the route sends. `counts[i]` says whether period i counts (periodCounts). Money rows only with
 * `money` (money.payments), cost and margin rows only with `cost` (the owner) — left out whole, never blanked.
 * A row with no number for this period and none for the period before is left out; a block with no rows is left out.
 */
export function shapeOverview(raw: RawBlock[], counts: boolean[], who: { money: boolean; cost: boolean }): OverviewBlock[] {
  return raw.map(b => ({ key: b.key, title: b.title, open: b.open, rows: shapeRows(b.rows, counts, who) })).filter(b => b.rows.length > 0);
}

/** One block's rows by the rules above. The five tabs' key numbers and detail tables (lib/analytics-tabs, #781) are cut by this same function. */
export function shapeRows(rows: RawRow[], counts: boolean[], who: { money: boolean; cost: boolean }): OverviewRow[] {
  const last = counts.length - 1;
  return rows.filter(r => (who.money || !r.money) && (who.cost || !r.owner)).map(r => {
    const now = counts[last] ? r.values[last] ?? null : null;
    const before = last > 0 && counts[last - 1] ? r.values[last - 1] ?? null : null;
    return { key: r.key, label: r.label, unit: r.unit, good: r.good, now, before, trend: r.noTrend ? null : trendOf(r.values, counts), ...(r.plus ? { plus: true } : {}) };
  }).filter(r => r.now != null || r.before != null);
}

// ── Figures the Overview and the tabs both show, worked out once ─────────────
/** Booked online, as a share of bookings made online, at the counter (walked in) and by phone: the Bookings tab's own split. */
export function onlineSharePct(channel: Record<string, number>): number | null {
  const online = channel.online ?? 0, all = online + (channel.walk_in ?? 0) + (channel.phone ?? 0);
  return all > 0 ? (online / all) * 100 : null;
}
/** The ledger's money, or no value when none moved: a period with no ledger money is never $0. */
export const ledgerValue = (cents: number | null | undefined): number | null => (cents ? cents : null);
/** Average transaction: shop revenue over transactions, rounded the way the Pro shop tab writes it (dollars to two places). */
export function avgTransactionCents(shopCents: number | null | undefined, transactions: number | null | undefined): number | null {
  const c = ledgerValue(shopCents);
  return c != null && transactions ? Math.round(Number((c / transactions / 100).toFixed(2)) * 100) : null;
}
/** Margin as a share of the sales that have a cost entered. */
export function marginPctOf(t: { costedSalesCents?: number; marginCents?: number } | null | undefined): number | null {
  return t?.costedSalesCents && t.marginCents != null ? (t.marginCents / t.costedSalesCents) * 100 : null;
}

// ── Words ─────────────────────────────────────────────────────────────────────
const n0 = (v: number) => Math.abs(v).toLocaleString('en-US');
const n1 = (v: number) => Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n2 = (v: number) => Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const mag = (unit: Unit, v: number) => unit === 'count' ? n0(v) : unit === 'pct' ? `${n0(v)}%` : unit === 'pct1' ? `${n1(v)}%` : unit === 'dec1' ? n1(v)
  : unit === 'cents' ? `$${n0(v / 100)}` : `$${n2(v / 100)}`;

/** A value as the table shows it; a missing one is a dash, never 0. */
export function valueText(unit: Unit, v: number | null): string {
  if (v == null) return '—';
  const s = shown(unit, v);
  return (s < 0 ? '−' : '') + mag(unit, s);
}

/** The change with its sign: "+4 pts", "−112", "+$1.31". Unchanged is a bare "0". */
export function changeText(unit: Unit, d: number | null): string {
  if (d == null) return '—';
  if (d === 0) return '0';
  const sign = d > 0 ? '+' : d < 0 ? '−' : '';
  if (unit === 'pct' || unit === 'pct1') return `${sign}${unit === 'pct' ? n0(d) : n1(d)} ${Math.abs(d) === 1 ? 'pt' : 'pts'}`;
  return sign + mag(unit, d);
}

/** The Overview's rows for the CSV download: money in dollars, everything else as it is counted. The Next 30 days
 *  rows say what their two columns are: expected, against the last 30 days. */
export function overviewCsv(blocks: OverviewBlock[]): (string | number | null)[][] {
  const out = (unit: Unit, v: number | null) => (v == null ? null : unit === 'cents' || unit === 'cents2' ? shown(unit, v) / 100 : shown(unit, v));
  return [['Area', 'Number', 'This period', 'Period before', 'Change'], ...blocks.flatMap(b => b.rows.map(r => {
    const d = changeOf(r.unit, r.now, r.before);
    return [b.key === 'next' ? `${b.title} (Expected / Last 30 days)` : b.title, r.label, out(r.unit, r.now), out(r.unit, r.before), d == null ? null : r.unit === 'cents' || r.unit === 'cents2' ? d / 100 : d];
  }))];
}
