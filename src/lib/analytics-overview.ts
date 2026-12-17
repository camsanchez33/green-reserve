// ANALYTICS-6 (Cam 2026-12-17, approved mockup lanes/dashboard/analytics-mockup.html; issue #780): the Overview tab of
// /dashboard/analytics. One block per area, each row a number for this period, the equal-length period before, the
// change and a trend over the last six periods. This file is the pure part (no database): the periods, the change,
// the colour rule, when a trend may be drawn, which rows and blocks are left out, and what a login without
// money.payments is sent. The numbers themselves come from lib/analytics-overview-data, which only reads figures
// that already have a definition (lib/analytics, lib/analytics-page, lib/shop-report).
//
// Colour (one rule for the number, its change and its trend line): each row knows whether up or down is good for
// the course. Better than the period before is green; worse by under 10% of the period-before value is amber; worse
// by 10% or more is red; unchanged, nothing to compare with, or a number with no good direction is plain.

export type Range = { from: string; to: string };
/** How a value is written: a count, a whole %, a % to one decimal, a number to one decimal, dollars, dollars and cents. */
export type Unit = 'count' | 'pct' | 'pct1' | 'dec1' | 'cents' | 'cents2';
export type Good = 'up' | 'down' | 'none';
export type Tone = 'better' | 'little' | 'worse' | 'plain';
export type BlockKey = 'sheet' | 'book' | 'golfers' | 'noshow' | 'shop' | 'next';

export const TREND_PERIODS = 6;
export const TREND_MIN = 3;
/** Worse by this share of the period-before value, or more, is red; under it is amber. */
export const WORSE_SHARE = 0.1;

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
};
export type RawBlock = { key: BlockKey; title: string; open: Exclude<BlockKey, 'next'>; rows: RawRow[] };

export type OverviewRow = { key: string; label: string; unit: Unit; good: Good; now: number | null; before: number | null; trend: (number | null)[] | null };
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

/** A period counts only if the course had a tee time by its last day: never a period before the first tee time. */
export const periodHasData = (p: Range, firstTeeDate: string | null) => !!firstTeeDate && p.to >= firstTeeDate;

const DECIMALS: Record<Unit, number> = { count: 0, pct: 0, pct1: 1, dec1: 1, cents: -2, cents2: 0 };
/** A value at the precision it is written at, so the change is the difference of the two numbers shown. */
export function shown(unit: Unit, v: number): number {
  const dec = DECIMALS[unit];
  const r = dec < 0 ? Math.round(v / 10 ** -dec) * 10 ** -dec : Math.round(v * 10 ** dec) / 10 ** dec;
  return r === 0 ? 0 : r; // never −0
}

/** The change against the period before, in the row's own unit; null when either side is missing. */
export function changeOf(unit: Unit, now: number | null, before: number | null): number | null {
  if (now == null || before == null) return null;
  const f = 10 ** Math.max(0, DECIMALS[unit]);
  const d = Math.round((shown(unit, now) - shown(unit, before)) * f) / f;
  return d === 0 ? 0 : d;
}

/** The colour rule. */
export function toneOf(row: Pick<OverviewRow, 'unit' | 'good' | 'now' | 'before'>): Tone {
  const d = changeOf(row.unit, row.now, row.before);
  if (d == null || d === 0 || row.good === 'none') return 'plain';
  if (row.good === 'up' ? d > 0 : d < 0) return 'better';
  return Math.abs(d) < WORSE_SHARE * Math.abs(shown(row.unit, row.before!)) ? 'little' : 'worse';
}

/** The trend to draw: the six values with periods that don't count blanked, or null when fewer than three have data. */
export function trendOf(values: (number | null)[], counts: boolean[]): (number | null)[] | null {
  const t = values.map((v, i) => (counts[i] ? v : null));
  return t.filter(v => v != null).length >= TREND_MIN ? t : null;
}

/**
 * What the route sends. `counts[i]` says whether period i has data (periodHasData). Money rows only with
 * `money` (money.payments), cost and margin rows only with `cost` (the owner) — left out whole, never blanked.
 * A row with no number for this period and none for the period before is left out; a block with no rows is left out.
 */
export function shapeOverview(raw: RawBlock[], counts: boolean[], who: { money: boolean; cost: boolean }): OverviewBlock[] {
  const last = counts.length - 1;
  return raw.map(b => ({
    key: b.key, title: b.title, open: b.open,
    rows: b.rows.filter(r => (who.money || !r.money) && (who.cost || !r.owner)).map(r => {
      const now = counts[last] ? r.values[last] ?? null : null;
      const before = last > 0 && counts[last - 1] ? r.values[last - 1] ?? null : null;
      return { key: r.key, label: r.label, unit: r.unit, good: r.good, now, before, trend: r.noTrend ? null : trendOf(r.values, counts) };
    }).filter(r => r.now != null || r.before != null),
  })).filter(b => b.rows.length > 0);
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

/** The change with its sign: "+4 pts", "−112", "+$1.31", "0". */
export function changeText(unit: Unit, d: number | null): string {
  if (d == null) return '—';
  const sign = d > 0 ? '+' : d < 0 ? '−' : '';
  if (unit === 'pct' || unit === 'pct1') return `${sign}${unit === 'pct' ? n0(d) : n1(d)} ${Math.abs(d) === 1 ? 'pt' : 'pts'}`;
  return sign + mag(unit, d);
}

/** The Overview's rows for the CSV download: money in dollars, everything else as it is counted. */
export function overviewCsv(blocks: OverviewBlock[]): (string | number | null)[][] {
  const out = (unit: Unit, v: number | null) => (v == null ? null : unit === 'cents' || unit === 'cents2' ? shown(unit, v) / 100 : shown(unit, v));
  return [['Area', 'Number', 'This period', 'Period before', 'Change'], ...blocks.flatMap(b => b.rows.map(r => {
    const d = changeOf(r.unit, r.now, r.before);
    return [b.title, r.label, out(r.unit, r.now), out(r.unit, r.before), d == null ? null : r.unit === 'cents' || r.unit === 'cents2' ? d / 100 : d];
  }))];
}
