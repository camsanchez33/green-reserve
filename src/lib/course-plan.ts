// W2-6 Schedule simplification (Cam 2026-10-21: "keep what it can do, make it
// more efficient and simple"). A course thinks in three things, not schedules:
//
//   1. When we're open — first tee, last tee (it goes off AT that time, W2-3),
//      minutes apart. One set of hours for the usual week; any days can have
//      their own hours AND their own prices (Cam 2026-10-22), or be closed.
//   2. What golfers can book — each round on or off, sold all day or between
//      two times (back nine in the morning, front nine at twilight).
//   3. What it costs — ONE price table: a row per round, a column per price
//      change ("All day", then "+ Add a price change" from a time). Each cell
//      has weekday / weekend green fees, a weekday / weekend cart price,
//      whether golfers can walk (weekday / weekend — CART-1, Cam 2026-10-24:
//      "flexible based on the holes, time…"), and member / resident prices
//      when the course has them. Price-change names are automatic from the start
//      time (Morning / Midday / Afternoon / Twilight) and can be renamed.
//
// Stored, nothing changes: compilePlan() turns the plan into TeeTimeSchedule
// rows (one per day-set × round × price period, back to back), which
// tee-sheet-engine generates from exactly as before. readPlan() turns a
// course's rows back into a plan. Pure — no database; dollars on the wire.
import { checkSchedule, type ConflictProduct, type ConflictNine } from './schedule-conflict';

export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

export type PriceCell = {
  weekday: number; weekend: number;
  /** Cart price per rider, weekday and weekend. */
  cart: number; cartWeekend: number;
  /** Golfers may walk (else a cart is required and charged), weekday and weekend. */
  walk: boolean; walkWeekend: boolean;
  memberWeekday: number | null; memberWeekend: number | null;
  residentWeekday: number | null; residentWeekend: number | null;
  /** Revamp 3 dead end 20: senior and junior prices, picked at the counter. Absent on older pages = none. */
  seniorWeekday?: number | null; seniorWeekend?: number | null; juniorWeekday?: number | null; juniorWeekend?: number | null;
  /** TIME-PRICE-ROUNDS (Cam 2026-12-07): what this round does in a time-of-day column after the first.
   *  Absent = its own price for that time. 'same' = keeps the earlier column's price (follows edits to it).
   *  'off' = not sold in that period. The first column is always its own price. */
  mode?: 'same' | 'off';
};

/** A round golfers can book. key = its CourseProduct id, '' for a course with no named rounds.
 *  Walking is per price cell (CART-1), not per round. */
export type RoundSale = { key: string; on: boolean; from: string | null; to: string | null };

export type DayPlan = {
  /** Empty on the usual week: it covers every day no other plan claims. */
  days: number[];
  closed: boolean;
  first: string; last: string; interval: number;
  /** Price changes after the first tee, in time order. The first column starts at the first tee. */
  changes: { at: string; name: string | null }[];
  /** First column's own name, or null for the automatic one. */
  firstName: string | null;
  /** prices[roundKey][column] — one column per price period (changes.length + 1). */
  prices: Record<string, PriceCell[]>;
};

export type CoursePlan = { rounds: RoundSale[]; usual: DayPlan; different: DayPlan[] };

export type PlanRound = { key: string; label: string; holes: number };

/** A row as compilePlan makes it — the shape PUT /api/operator/schedule writes (dollars). */
export type CompiledRow = {
  productId: string | null; daysOfWeek: number[]; startTime: string; endTime: string;
  intervalMinutes: number; holes: number; tierName: string; walkingAllowed: boolean; walkingWeekend: boolean; active: true;
  greenFeeWeekday: number; greenFeeWeekend: number; cartFee: number; cartFeeWeekend: number;
  memberRateWeekday: number | null; memberRateWeekend: number | null;
  residentRateWeekday: number | null; residentRateWeekend: number | null;
  seniorRateWeekday: number | null; seniorRateWeekend: number | null; juniorRateWeekday: number | null; juniorRateWeekend: number | null;
};

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const isTime = (t: unknown): t is string => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

/** The automatic name of a price period from when it starts. */
export function autoName(at: string, only: boolean): string {
  if (only) return 'All day';
  const m = toMin(at);
  return m < 11 * 60 ? 'Morning' : m < 13 * 60 ? 'Midday' : m < 15 * 60 ? 'Afternoon' : 'Twilight';
}

/** Every column's name, automatic unless renamed. */
export function columnNames(d: DayPlan): string[] {
  const only = d.changes.length === 0;
  return [d.firstName?.trim() || autoName(d.first, only), ...d.changes.map(c => c.name?.trim() || autoName(c.at, false))];
}

/** The tee time on the day's grid at or after `t` (first tee + k × interval), so gaps never change mid-day. */
export function snap(d: Pick<DayPlan, 'first' | 'interval'>, t: string): string {
  const f = toMin(d.first), m = toMin(t);
  if (!(d.interval >= 1) || m <= f) return d.first;
  return toTime(f + Math.ceil((m - f) / d.interval) * d.interval);
}

/** The days a plan covers: an exception's own days; the usual week every day no exception claims. */
export function daysOf(plan: CoursePlan, d: DayPlan): number[] {
  if (d !== plan.usual) return [...new Set(d.days)].sort();
  const taken = new Set(plan.different.flatMap(x => x.days));
  return ALL_DAYS.filter(x => !taken.has(x));
}

export const emptyCell = (): PriceCell => ({ weekday: 0, weekend: 0, cart: 0, cartWeekend: 0, walk: true, walkWeekend: true, memberWeekday: null, memberWeekend: null, residentWeekday: null, residentWeekend: null });

/** A round's cells with every 'same' or 'off' column carrying the column before it, so the stored plan reads back
 *  exactly as saved (readPlan builds those cells the same way). The first column is always its own price. */
export function syncModes(cells: PriceCell[]): PriceCell[] {
  const out = [...cells];
  if (out[0]?.mode) { const { mode: _m, ...rest } = out[0]; out[0] = rest; }
  for (let j = 1; j < out.length; j++) if (out[j].mode) out[j] = { ...out[j - 1], mode: out[j].mode };
  return out;
}

/** A round's cell for column `col`, set to a mode (or back to its own price when `mode` is undefined). */
export function withMode(cell: PriceCell, mode: 'same' | 'off' | undefined): PriceCell {
  const { mode: _m, ...rest } = cell;
  return mode ? { ...rest, mode } : rest;
}

/** Null when the plan can be saved, else the sentence to show. */
export function checkPlan(plan: CoursePlan, rounds: PlanRound[]): string | null {
  const seen = new Set<number>();
  for (const d of plan.different) {
    if (!d.days.length) return 'Pick the days that are different, or remove that set of days.';
    if (!d.days.every(x => Number.isInteger(x) && x >= 0 && x <= 6)) return 'Those days aren’t days of the week.';
    for (const x of d.days) {
      if (seen.has(x)) return 'A day can only be in one set of different days.';
      seen.add(x);
    }
  }
  const sold = plan.rounds.filter(r => r.on && rounds.some(x => x.key === r.key));
  if (!sold.length) return 'Turn on at least one round golfers can book.';
  for (const r of sold) {
    if ((r.from && !isTime(r.from)) || (r.to && !isTime(r.to))) return 'Give each round a time it’s sold from and until.';
    if (r.from && r.to && r.from >= r.to) return `${rounds.find(x => x.key === r.key)?.label ?? 'A round'} has to start being sold before it stops.`;
  }
  for (const d of [plan.usual, ...plan.different]) {
    if (d.closed) continue;
    if (!isTime(d.first) || !isTime(d.last)) return 'Every set of hours needs a first and last tee time.';
    if (d.first >= d.last) return 'The last tee time has to be after the first.';
    if (!(Number.isInteger(d.interval) && d.interval >= 1 && d.interval <= 60)) return 'Tee times have to be a whole number of minutes apart, between 1 and 60.';
    let prev = d.first;
    for (const c of d.changes) {
      if (!isTime(c.at)) return 'Every price change needs a time.';
      if (c.at <= prev) return 'Each price change has to start after the one before it.';
      if (c.at > d.last) return 'A price change can’t start after the last tee time.';
      prev = c.at;
    }
    for (const r of sold) {
      const cells = d.prices[r.key];
      if (!cells || cells.length !== d.changes.length + 1) return 'Fill in a price for every round and price change.';
      if (cells.some(c => c.mode !== undefined && c.mode !== 'same' && c.mode !== 'off')) return 'Pick a price, the earlier price, or not sold for each round and time of day.';
      if (cells[0].mode !== undefined) return 'The first price of the day can’t copy an earlier one.';
      const okOpt = (v: number | null) => v == null || (typeof v === 'number' && v >= 0);
      if (cells.some(c => !(c.weekday >= 0) || !(c.weekend >= 0) || !(c.cart >= 0) || !((c.cartWeekend ?? c.cart) >= 0)
        || !okOpt(c.memberWeekday) || !okOpt(c.memberWeekend) || !okOpt(c.residentWeekday) || !okOpt(c.residentWeekend)
        || !okOpt(c.seniorWeekday ?? null) || !okOpt(c.seniorWeekend ?? null) || !okOpt(c.juniorWeekday ?? null) || !okOpt(c.juniorWeekend ?? null))) return 'Prices can’t be negative.';
    }
  }
  if (plan.usual.closed && daysOf(plan, plan.usual).length > 0 && plan.different.every(d => d.closed)) return 'Open at least one day.';
  return null;
}

/** The plan as the rows tee-sheet-engine generates from. Assumes checkPlan passed. */
export function compilePlan(plan: CoursePlan, rounds: PlanRound[]): CompiledRow[] {
  const rows: CompiledRow[] = [];
  for (const d of [plan.usual, ...plan.different]) {
    const days = daysOf(plan, d);
    if (d.closed || !days.length) continue;
    const names = columnNames(d);
    const starts = [d.first, ...d.changes.map(c => snap(d, c.at))];
    for (const r of plan.rounds) {
      const round = rounds.find(x => x.key === r.key);
      if (!r.on || !round) continue;
      const from = r.from ? snap(d, r.from) : d.first;
      const to = r.to && r.to < d.last ? r.to : d.last;
      // TIME-PRICE-ROUNDS: `src` is the last column with its own price; 'same' columns use it, 'off' columns sell nothing
      // (and a 'same' right after an 'off' stays off). `head` is the row a 'same' run extends, so a run is one row.
      let src: PriceCell | null = null;
      let head: CompiledRow | null = null;
      for (let i = 0; i < starts.length; i++) {
        const mode = i === 0 ? undefined : d.prices[r.key]?.[i]?.mode;
        if (mode === 'off') { src = null; head = null; continue; }
        if (mode === 'same' && !src) continue;
        const s = starts[i] > from ? starts[i] : from;
        const e = (starts[i + 1] ?? d.last) < to ? starts[i + 1] ?? d.last : to;
        if (s > e || (s === e && starts[i + 1] !== undefined && e === starts[i + 1])) { if (mode !== 'same') head = null; continue; } // nothing of this period is sold
        // A row's last tee goes off AT its end time, so before a period this round isn't sold in, it stops one gap earlier.
        const e2 = starts[i + 1] !== undefined && e === starts[i + 1] && d.prices[r.key]?.[i + 1]?.mode === 'off' ? toTime(toMin(e) - d.interval) : e;
        if (e2 < s) { if (mode !== 'same') head = null; continue; }
        if (mode === 'same' && head && head.endTime === s) { head.endTime = e2; continue; }
        const cell: PriceCell = mode === 'same' ? src! : d.prices[r.key]?.[i] ?? emptyCell();
        if (mode !== 'same') src = cell;
        rows.push(head = {
          productId: r.key || null, daysOfWeek: days, startTime: s, endTime: e2, intervalMinutes: d.interval,
          holes: round.holes, tierName: names[i], active: true,
          // A cell from an older page may lack the weekend values: they follow the weekday ones.
          walkingAllowed: cell.walk !== false, walkingWeekend: (cell.walkWeekend ?? cell.walk) !== false,
          greenFeeWeekday: cell.weekday, greenFeeWeekend: cell.weekend, cartFee: cell.cart, cartFeeWeekend: cell.cartWeekend ?? cell.cart,
          memberRateWeekday: cell.memberWeekday, memberRateWeekend: cell.memberWeekend,
          residentRateWeekday: cell.residentWeekday, residentRateWeekend: cell.residentWeekend,
          seniorRateWeekday: cell.seniorWeekday ?? null, seniorRateWeekend: cell.seniorWeekend ?? null,
          juniorRateWeekday: cell.juniorWeekday ?? null, juniorRateWeekend: cell.juniorWeekend ?? null,
        });
      }
    }
  }
  return rows;
}

type StoredRow = Omit<CompiledRow, 'active' | 'walkingWeekend' | 'cartFeeWeekend' | 'seniorRateWeekday' | 'seniorRateWeekend' | 'juniorRateWeekday' | 'juniorRateWeekend'> & { active: boolean; walkingWeekend?: boolean | null; cartFeeWeekend?: number | null;
  seniorRateWeekday?: number | null; seniorRateWeekend?: number | null; juniorRateWeekday?: number | null; juniorRateWeekend?: number | null };

const cellOf = (r: StoredRow): PriceCell => ({
  weekday: r.greenFeeWeekday, weekend: r.greenFeeWeekend, cart: r.cartFee, cartWeekend: r.cartFeeWeekend ?? r.cartFee,
  walk: r.walkingAllowed !== false, walkWeekend: (r.walkingWeekend ?? r.walkingAllowed) !== false,
  memberWeekday: r.memberRateWeekday, memberWeekend: r.memberRateWeekend,
  residentWeekday: r.residentRateWeekday, residentWeekend: r.residentRateWeekend,
  seniorWeekday: r.seniorRateWeekday ?? null, seniorWeekend: r.seniorRateWeekend ?? null,
  juniorWeekday: r.juniorRateWeekday ?? null, juniorWeekend: r.juniorRateWeekend ?? null,
});

/** A blank plan: the usual week 7:00–5:00 every 8 minutes, every round on all day. */
export function blankPlan(rounds: PlanRound[]): CoursePlan {
  const usual: DayPlan = { days: [], closed: false, first: '07:00', last: '17:00', interval: 8, changes: [], firstName: null, prices: {} };
  for (const r of rounds) usual.prices[r.key] = [{ ...emptyCell(), weekday: r.holes <= 9 ? 30 : 55, weekend: r.holes <= 9 ? 35 : 65, cart: r.holes <= 9 ? 12 : 20, cartWeekend: r.holes <= 9 ? 12 : 20 }];
  return { rounds: rounds.map(r => ({ key: r.key, on: true, from: null, to: null })), usual, different: [] };
}

/**
 * The course's stored rows read back as a plan (best effort: the page shows
 * what saving would change before anything is written). Rows are grouped by
 * their days; the set covering the most days is the usual week.
 */
export function readPlan(stored: StoredRow[], rounds: PlanRound[]): CoursePlan {
  const rows = stored.filter(r => r.active);
  if (!rows.length) return blankPlan(rounds);
  const keyOf = (r: StoredRow) => (r.productId ?? '');
  const byDays = new Map<string, StoredRow[]>();
  for (const r of rows) {
    const days = (r.daysOfWeek.length ? [...new Set(r.daysOfWeek)].sort() : ALL_DAYS).join(',');
    (byDays.get(days) ?? byDays.set(days, []).get(days)!).push(r);
  }
  // A day can sit in more than one stored set; the first set that claims it keeps it.
  const sets = [...byDays.entries()].sort((a, b) => b[0].split(',').length - a[0].split(',').length);
  const claimed = new Set<number>();
  const plans: DayPlan[] = [];
  const windows = new Map<string, { from: string; to: string }>();
  for (const [daysKey, list] of sets) {
    const days = daysKey.split(',').map(Number).filter(x => !claimed.has(x));
    if (!days.length) continue;
    days.forEach(x => claimed.add(x));
    const first = list.reduce((m, r) => r.startTime < m ? r.startTime : m, '23:59');
    const last = list.reduce((m, r) => r.endTime > m ? r.endTime : m, '00:00');
    const interval = list[0].intervalMinutes;
    // Price changes: every distinct start after the first tee where a row begins with a name.
    const starts = [...new Set(list.map(r => r.startTime))].sort();
    const roundStart = new Map<string, string>();
    for (const r of list) { const k = keyOf(r); if (!roundStart.has(k) || r.startTime < roundStart.get(k)!) roundStart.set(k, r.startTime); }
    const changeAts = starts.filter(s => s > first && [...list].some(r => r.startTime === s && roundStart.get(keyOf(r)) !== s));
    const cols = [first, ...changeAts];
    const colOf = (t: string) => { let i = 0; for (let j = 0; j < cols.length; j++) if (cols[j] <= t) i = j; return i; };
    const prices: Record<string, PriceCell[]> = {};
    const nameAt = new Map<number, string>();
    for (const r of list) {
      const k = keyOf(r);
      const i = colOf(r.startTime);
      prices[k] ??= cols.map(() => cellOf(r));
      for (let j = i; j < cols.length; j++) if (cols[j] < r.endTime || j === i) prices[k][j] = cellOf(r);
      if (r.tierName && r.tierName !== 'standard' && !nameAt.has(i)) nameAt.set(i, r.tierName);
      const kStart = list.filter(x => keyOf(x) === k).reduce((m, x) => x.startTime < m ? x.startTime : m, '23:59');
      const kEnd = list.filter(x => keyOf(x) === k).reduce((m, x) => x.endTime > m ? x.endTime : m, '00:00');
      if (!windows.has(k)) windows.set(k, { from: kStart, to: kEnd });
    }
    // TIME-PRICE-ROUNDS: inside a round's sold window, a column no row covers is 'off'; a column covered by a row that
    // began in an earlier column is 'same'. Columns outside the window keep the copied price, as before.
    for (const [k, cells] of Object.entries(prices)) {
      const mine = list.filter(x => keyOf(x) === k);
      const kStart = mine.reduce((m, x) => x.startTime < m ? x.startTime : m, '23:59');
      const kEnd = mine.reduce((m, x) => x.endTime > m ? x.endTime : m, '00:00');
      for (let j = 1; j < cols.length; j++) {
        if (cols[j] < kStart || cols[j] >= kEnd) continue;
        const cover = mine.find(x => x.startTime <= cols[j] && cols[j] < x.endTime);
        if (!cover) cells[j] = { ...cells[j - 1], mode: 'off' };
        else if (cover.startTime < cols[j]) cells[j] = { ...cells[j - 1], mode: 'same' };
      }
    }
    const d: DayPlan = { days, closed: false, first, last, interval, firstName: null, prices, changes: changeAts.map(at => ({ at, name: null })) };
    const auto = columnNames({ ...d, firstName: null, changes: d.changes.map(c => ({ ...c, name: null })) });
    d.firstName = nameAt.get(0) && nameAt.get(0) !== auto[0] ? nameAt.get(0)! : null;
    d.changes = d.changes.map((c, i) => ({ ...c, name: nameAt.get(i + 1) && nameAt.get(i + 1) !== auto[i + 1] ? nameAt.get(i + 1)! : null }));
    plans.push(d);
  }
  const [usualSrc, ...rest] = plans;
  const usual: DayPlan = { ...usualSrc, days: [] };
  // Days nobody's rows cover are closed.
  const open = new Set(plans.flatMap(p => p.days));
  const closedDays = ALL_DAYS.filter(x => !open.has(x));
  const different = [...rest];
  // A closed set keeps the usual hours and prices, so reopening a day sells it at them, never at $0.
  if (closedDays.length && usualSrc.days.length < 7) different.push({ ...JSON.parse(JSON.stringify(usual)), days: closedDays, closed: true });
  // Rounds: on when they have rows; sold window from their first to last row on the usual week.
  const roundSales: RoundSale[] = rounds.map(r => {
    const w = windows.get(r.key);
    if (!w) return { key: r.key, on: false, from: null, to: null };
    return { key: r.key, on: true, from: w.from > usual.first ? w.from : null, to: w.to < usual.last ? w.to : null };
  });
  // Every sold round needs a cell in every column of every plan.
  for (const d of [usual, ...different]) {
    for (const r of roundSales) {
      if (!r.on) continue;
      const cells = d.prices[r.key] ?? [];
      d.prices[r.key] = Array.from({ length: d.changes.length + 1 }, (_, i) => cells[i] ?? cells[cells.length - 1] ?? emptyCell());
    }
  }
  return { rounds: roundSales, usual, different };
}

/**
 * What lib/schedule-conflict says about the rows a plan makes, each against
 * the others: the refusal (one tee time sold twice) or notes the course may
 * accept. The same rule the schedule save always used (W2-6 slice 2).
 */
export function checkRows(rows: CompiledRow[], products: ConflictProduct[], nines: ConflictNine[]): { refusal: string | null; warnings: string[] } {
  const all = rows.map((r, i) => ({ ...r, id: String(i) }));
  const warnings: string[] = [];
  for (const r of all) {
    const c = checkSchedule(r, all, products, nines);
    if (c.refusal) return { refusal: c.refusal, warnings: [] };
    for (const w of c.warnings) if (!warnings.includes(w)) warnings.push(w);
  }
  return { refusal: null, warnings };
}

/** Change a round's sale; a round switched on gets a price in every column of every set of days. */
export function setRoundSale(plan: CoursePlan, key: string, patch: Partial<RoundSale>, cellFor: (key: string) => PriceCell): CoursePlan {
  const fill = (d: DayPlan): DayPlan => d.prices[key]?.length === d.changes.length + 1 ? d
    : { ...d, prices: { ...d.prices, [key]: Array.from({ length: d.changes.length + 1 }, (_, j) => d.prices[key]?.[j] ?? cellFor(key)) } };
  return { ...plan, rounds: plan.rounds.map(r => r.key === key ? { ...r, ...patch } : r), usual: fill(plan.usual), different: plan.different.map(fill) };
}
