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
// Stored: compilePlan() turns the plan into TeeTimeSchedule rows (one per
// day-set × round × price period, back to back), which tee-sheet-engine
// generates from exactly as before. The rows cannot hold everything the owner
// chose (TIME-PRICE-ROUNDS: "same as before" and "not sold then" leave no row
// of their own), so the plan itself is saved beside them (CourseSchedulePlan)
// and readPlan() hands it back whenever it still compiles to exactly the rows
// on the course. Rows nobody saved a plan for (older courses, rows changed
// elsewhere) are read back from the rows alone, as before. Pure — no
// database; dollars on the wire.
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
   *  'off' = not sold in that period. The first column is its own price or 'off' (a round the rows don't sell in
   *  the first period of a set of days, or on those days at all, reads back so — never as a $0 price on sale). */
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

/** A round's cells with every 'same' or 'off' column carrying the numbers of the column before it (so switching it
 *  back to its own price starts from them). The first column has no earlier price: it is its own, or 'off'. "Same as before" right after
 *  "Not sold then" has no earlier price to keep and sells nothing, so it IS "Not sold then" — and shows as it. */
export function syncModes(cells: PriceCell[]): PriceCell[] {
  const out = [...cells];
  if (out[0]?.mode && out[0].mode !== 'off') { const { mode: _m, ...rest } = out[0]; out[0] = rest; }
  for (let j = 1; j < out.length; j++) {
    const mode = out[j].mode;
    if (mode === 'same' || mode === 'off') out[j] = { ...out[j - 1], mode: mode === 'same' && out[j - 1].mode === 'off' ? 'off' : mode };
  }
  return out;
}

/** A round's cell for column `col`, set to a mode (or back to its own price when `mode` is undefined). */
export function withMode(cell: PriceCell, mode: 'same' | 'off' | undefined): PriceCell {
  const { mode: _m, ...rest } = cell;
  return mode ? { ...rest, mode } : rest;
}

/** A new time-of-day column from `at` (a tee time on the day's grid, not one a column starts at already): the round
 *  on screen (`shownKey`) starts with its own price there, a copy of the column it splits; every other round keeps its
 *  earlier price until the owner changes it (TIME-PRICE-ROUNDS, Cam 2026-12-07). Any round, the one on screen too,
 *  stays not sold where the column it splits is not sold. `col` is where the new column landed. */
export function addPriceColumn(d: DayPlan, at: string, name: string | null, shownKey: string | undefined): { day: DayPlan; col: number } {
  const changes = [...d.changes, { at, name }].sort((a, b) => a.at.localeCompare(b.at));
  const col = changes.findIndex(c => c.at === at) + 1;
  const prices = Object.fromEntries(Object.entries(d.prices).map(([k, cells]) => [k,
    syncModes([...cells.slice(0, col), k === shownKey && cells[col - 1].mode !== 'off' ? withMode(cells[col - 1], undefined) : { ...cells[col - 1], mode: 'same' as const }, ...cells.slice(col)])]));
  return { day: { ...d, changes, prices }, col };
}

/** A stretch of the day a round's sales change over: from `from` until `to` (null = to the last tee). */
export type SaleChange = { key: string; from: string; to: string | null };
/** A stretch of the day a round stays sold over at another price: what it charged (`was`) and charges now. */
export type PriceChange = SaleChange & { was: PriceCell; now: PriceCell };

/** Which of a day's price periods have some tee time inside a round's hours (as compilePlan reads them). */
function periodsInHours(d: DayPlan, r: RoundSale | undefined): boolean[] {
  const starts = [d.first, ...d.changes.map(c => snap(d, c.at))];
  const from = r?.from ? snap(d, r.from) : d.first;
  const to = r?.to && r.to < d.last ? r.to : d.last;
  return starts.map((start, i) => {
    const s = start > from ? start : from;
    const e = (starts[i + 1] ?? d.last) < to ? starts[i + 1] ?? d.last : to;
    return !(s > e || (s === e && starts[i + 1] !== undefined && e === starts[i + 1]));
  });
}

/** Column `col` (after the first) taken out: its period joins the column before it, for every round. That can change
 *  what another round sells, so both ways are returned (TIME-PRICE-ROUNDS, review 2026-12-07). `nowOn`: rounds that
 *  would go on sale where they were "not sold then" (the column before is sold) — the page refuses the removal and
 *  names them, so nothing goes on sale the owner didn't pick. `nowOff`: rounds no longer sold where they were (the
 *  column before is "not sold then": the removed period, and any later "same" that kept its price, are not sold now)
 *  — the page names them. `newPrice`: rounds still sold where they were but at another price (the removed column had
 *  its own price, now the earlier one's) — the page names them too. `rounds` gives each round's hours, so a period
 *  outside them is no change. */
export function removePriceColumn(d: DayPlan, col: number, rounds: RoundSale[] = []): { day: DayPlan; nowOn: SaleChange[]; nowOff: SaleChange[]; newPrice: PriceChange[] } {
  const nowOn: SaleChange[] = [], nowOff: SaleChange[] = [], newPrice: PriceChange[] = [];
  // What a cell charges (every price and walking, not its mode). A synced "same" cell carries the price it keeps.
  const money = (c: PriceCell | undefined) => JSON.stringify(CELL_KEYS.filter(k => k !== 'mode').map(k => c?.[k] ?? null));
  const changes = d.changes.filter((_, j) => j !== col - 1);
  const starts = [d.first, ...d.changes.map(c => c.at)];
  const prices: Record<string, PriceCell[]> = {};
  for (const [k, cells] of Object.entries(d.prices)) {
    const old = syncModes(cells);
    const next = syncModes(cells.filter((_, j) => j !== col));
    prices[k] = next;
    const hours = periodsInHours(d, rounds.find(x => x.key === k));
    // Old period p's tee times are in new column p (before the removed one) or p - 1 (the removed one and after).
    const was = (p: number) => hours[p] && old[p]?.mode !== 'off';
    const now = (p: number) => hours[p] && next[p < col ? p : p - 1]?.mode !== 'off';
    for (const [list, flip] of [[nowOn, (p: number) => !was(p) && now(p)], [nowOff, (p: number) => was(p) && !now(p)]] as const) {
      for (let p = 0; p < starts.length; p++) {
        if (!flip(p)) continue;
        const last = list[list.length - 1];
        if (last && last.key === k && last.to === starts[p]) last.to = starts[p + 1] ?? null;
        else list.push({ key: k, from: starts[p], to: starts[p + 1] ?? null });
      }
    }
    for (let p = 0; p < starts.length; p++) {
      const was0 = old[p], now0 = next[p < col ? p : p - 1];
      if (!was(p) || !now(p) || money(was0) === money(now0)) continue;
      const last = newPrice[newPrice.length - 1];
      if (last && last.key === k && last.to === starts[p] && money(last.was) === money(was0) && money(last.now) === money(now0)) last.to = starts[p + 1] ?? null;
      else newPrice.push({ key: k, from: starts[p], to: starts[p + 1] ?? null, was: withMode(was0, undefined), now: withMode(now0, undefined) });
    }
  }
  return { day: { ...d, changes, prices }, nowOn, nowOff, newPrice };
}

const CELL_KEYS = ['weekday', 'weekend', 'cart', 'cartWeekend', 'walk', 'walkWeekend', 'memberWeekday', 'memberWeekend', 'residentWeekday', 'residentWeekend',
  'seniorWeekday', 'seniorWeekend', 'juniorWeekday', 'juniorWeekend', 'mode'] as const;

/** The plan as it is saved beside the rows: only the fields a plan has, every round's cells through syncModes. It
 *  compiles to exactly the rows the plan it was given does. The page sends this and the server stores this, so what
 *  is read back is what was saved, to the letter. Assumes checkPlan passed. */
export function normalizePlan(plan: CoursePlan): CoursePlan {
  const rounds: RoundSale[] = plan.rounds.map(r => ({ key: String(r.key), on: !!r.on, from: r.from || null, to: r.to || null }));
  const cellOut = (c: PriceCell): PriceCell => {
    const o: Record<string, unknown> = {};
    for (const k of CELL_KEYS) if (c && c[k] !== undefined) o[k] = c[k];
    return o as PriceCell;
  };
  const day = (d: DayPlan): DayPlan => {
    const prices: Record<string, PriceCell[]> = {};
    for (const r of rounds) if (Array.isArray(d.prices?.[r.key])) prices[r.key] = syncModes(d.prices[r.key].map(cellOut));
    return { days: Array.isArray(d.days) ? [...d.days] : [], closed: !!d.closed, first: d.first, last: d.last, interval: d.interval,
      changes: (Array.isArray(d.changes) ? d.changes : []).map(c => ({ at: c?.at, name: c?.name ?? null })), firstName: d.firstName ?? null, prices };
  };
  return { rounds, usual: { ...day(plan.usual), days: [] }, different: plan.different.map(day) };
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
      if (cells[0].mode !== undefined && cells[0].mode !== 'off') return 'The first price of the day can’t copy an earlier one.';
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
  return compileFrom(plan, rounds).map(x => x.row);
}

/** Each compiled row with the cell its prices came from — set of days (0 = the usual week), round, column — and the
 *  column it is named after. */
function compileFrom(plan: CoursePlan, rounds: PlanRound[]): { row: CompiledRow; set: number; key: string; col: number; name: number }[] {
  const rows: { row: CompiledRow; set: number; key: string; col: number; name: number }[] = [];
  const sets = [plan.usual, ...plan.different];
  for (let set = 0; set < sets.length; set++) {
    const d = sets[set];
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
      let src: PriceCell | null = null, srcCol = 0;
      let head: CompiledRow | null = null;
      for (let i = 0; i < starts.length; i++) {
        const own = d.prices[r.key]?.[i]?.mode;
        const mode = i === 0 && own !== 'off' ? undefined : own;
        if (mode === 'off') { src = null; head = null; continue; }
        // An own-price column is the price a later 'same' keeps even when none of it is inside the round's sold
        // window (a round sold from 3 PM with "same" at twilight sells twilight at its morning price).
        if (mode === undefined) { src = d.prices[r.key]?.[i] ?? emptyCell(); srcCol = i; }
        if (mode === 'same' && !src) continue;
        const s = starts[i] > from ? starts[i] : from;
        const e = (starts[i + 1] ?? d.last) < to ? starts[i + 1] ?? d.last : to;
        if (s > e || (s === e && starts[i + 1] !== undefined && e === starts[i + 1])) { if (mode !== 'same') head = null; continue; } // nothing of this period is sold
        // A row's last tee goes off AT its end time, so before a period this round isn't sold in, it stops one gap earlier.
        const e2 = starts[i + 1] !== undefined && e === starts[i + 1] && d.prices[r.key]?.[i + 1]?.mode === 'off' ? toTime(toMin(e) - d.interval) : e;
        if (e2 < s) { if (mode !== 'same') head = null; continue; }
        if (mode === 'same' && head && head.endTime === s) { head.endTime = e2; continue; }
        const cell: PriceCell = src!;
        rows.push({ set, key: r.key, col: srcCol, name: i, row: head = {
          productId: r.key || null, daysOfWeek: days, startTime: s, endTime: e2, intervalMinutes: d.interval,
          holes: round.holes, tierName: names[i], active: true,
          // A cell from an older page may lack the weekend values: they follow the weekday ones.
          walkingAllowed: cell.walk !== false, walkingWeekend: (cell.walkWeekend ?? cell.walk) !== false,
          greenFeeWeekday: cell.weekday, greenFeeWeekend: cell.weekend, cartFee: cell.cart, cartFeeWeekend: cell.cartWeekend ?? cell.cart,
          memberRateWeekday: cell.memberWeekday, memberRateWeekend: cell.memberWeekend,
          residentRateWeekday: cell.residentWeekday, residentRateWeekend: cell.residentWeekend,
          seniorRateWeekday: cell.seniorWeekday ?? null, seniorRateWeekend: cell.seniorWeekend ?? null,
          juniorRateWeekday: cell.juniorWeekday ?? null, juniorRateWeekend: cell.juniorWeekend ?? null,
        } });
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

const cents = (v: number | null | undefined) => (v == null ? 'x' : String(Math.round(v * 100)));
const daysKey = (days: number[]) => (days.length ? [...new Set(days)].sort() : ALL_DAYS).join('');
/** Where and when a row sells: its round, days, first and last tee, gap. Not its holes: those are the round's. */
const rowSpot = (r: StoredRow | CompiledRow) => [r.productId ?? '', daysKey(r.daysOfWeek), r.startTime, r.endTime, r.intervalMinutes].join('|');
/** What a row charges, and whether golfers can walk. */
const rowMoney = (r: StoredRow | CompiledRow) => [r.walkingAllowed !== false, (r.walkingWeekend ?? r.walkingAllowed) !== false, cents(r.greenFeeWeekday), cents(r.greenFeeWeekend), cents(r.cartFee), cents(r.cartFeeWeekend ?? r.cartFee),
  cents(r.memberRateWeekday), cents(r.memberRateWeekend), cents(r.residentRateWeekday), cents(r.residentRateWeekend),
  cents(r.seniorRateWeekday), cents(r.seniorRateWeekend), cents(r.juniorRateWeekday), cents(r.juniorRateWeekend)].join('|');

/** One round's cells in one set of days, read from the rows it has there now, on the columns the kept plan has: a
 *  column a row begins in is that row's price, a column a row runs on into is "same", a column inside the round's
 *  hours with no row is "not sold then". A column the kept plan has as "not sold then" stays so unless the rows sell
 *  every tee time of it inside the round's hours: a row moved part-way into it never puts the rest of it on sale. So
 *  a save sells nothing that neither the kept plan nor the rows sold. What the columns cannot say (part of a
 *  not-sold period sold, one round's last tee moved past the day's, another gap) is left out; the page says times
 *  were changed elsewhere. */
function cellsFromRows(d: DayPlan, r: RoundSale, have: StoredRow[]): PriceCell[] {
  const old = d.prices[r.key] ?? [];
  const starts = [d.first, ...d.changes.map(c => snap(d, c.at))];
  const from = r.from ? snap(d, r.from) : d.first, to = r.to && r.to < d.last ? r.to : d.last;
  let prev: StoredRow | null = null;
  return starts.map((start, j) => {
    const s = start > from ? start : from;
    const end = starts[j + 1] === undefined ? d.last : toTime(toMin(starts[j + 1]) - d.interval);
    const e = end < to ? end : to;
    // None of this column is inside the round's hours: nothing to read, the kept cell stays.
    if (s > e) { prev = null; return old[j] ?? emptyCell(); }
    // The row that begins in this column, else one running on into it. A row that only ends AT the column's first
    // tee (its last tee goes off at its end time) is the column before's, not this one's.
    const inCol = have.filter(x => x.startTime <= e && (x.endTime > s || (x.endTime === s && s === e))).sort((a, b) => a.startTime.localeCompare(b.startTime));
    const row = inCol.find(x => x.startTime >= s) ?? inCol[0];
    let all = !!row;
    for (let m = toMin(s); all && m <= toMin(e); m += d.interval) { const t = toTime(m); all = have.some(x => x.intervalMinutes === d.interval && x.startTime <= t && t <= x.endTime && (toMin(t) - toMin(x.startTime)) % d.interval === 0); }
    if (!row || (old[j]?.mode === 'off' && !all)) { prev = null; return { ...(old[j] ?? emptyCell()), mode: 'off' as const }; }
    const runsOn = j > 0 && row === prev;
    prev = row;
    return runsOn ? { ...(old[j] ?? emptyCell()), mode: 'same' as const } : cellOf(row);
  });
}

/**
 * The plan saved beside the rows, as far as it is still the plan of these rows. It is checked round by round within
 * each set of days, so a change made to one row elsewhere (the assistant's schedule card, the admin row editor) never
 * touches what any other set of days, or any other round, reads back and sells:
 *  - a round whose rows in a set are the ones the kept plan compiles to keeps its cells, modes and all;
 *  - same tee times, other prices or walking: the prices go into the cells those rows came from;
 *  - a row renamed: the name becomes its column's name;
 *  - tee times moved, paused or removed for a round in a set: that round's cells in that set are read from its rows
 *    (cellsFromRows). Rows on days no set of the kept plan has are left out.
 * `exact` is false when anything had to be read from the rows (the page then says so). Null when there is no kept plan,
 * it is not a plan any more (checkPlan), or no round in any set still has the rows it compiled to — then the rows are
 * read on their own.
 */
export function keptPlanFor(saved: unknown, rows: StoredRow[], rounds: PlanRound[]): { plan: CoursePlan; exact: boolean } | null {
  try {
    const s = saved as CoursePlan | null;
    if (!s || typeof s !== 'object' || !Array.isArray(s.rounds) || !s.usual || typeof s.usual !== 'object' || !Array.isArray(s.different)) return null;
    const clean = normalizePlan(s);
    // Rounds as the course has them now: a round it has no entry for is off, a round the course dropped is gone.
    const plan: CoursePlan = { ...clean, rounds: rounds.map(r => clean.rounds.find(x => x.key === r.key) ?? { key: r.key, on: false, from: null, to: null }) };
    if (checkPlan(plan, rounds) !== null) return null;
    const active = rows.filter(r => r.active);
    const made = compileFrom(plan, rounds);
    const sets = [plan.usual, ...plan.different];
    const setDays = sets.map(d => (d.closed ? '' : daysOf(plan, d).join('')));
    const sold = plan.rounds.filter(r => r.on);
    const next: CoursePlan = JSON.parse(JSON.stringify(plan));
    const nextSets = [next.usual, ...next.different];
    // Rows on days no set has, or for a round the plan doesn't sell, are not this plan's.
    let changed = active.some(r => !setDays.includes(daysKey(r.daysOfWeek)) || !sold.some(x => x.key === (r.productId ?? '')));
    let matched = 0;
    for (let i = 0; i < sets.length; i++) {
      if (!setDays[i]) continue;
      const mine = active.filter(r => daysKey(r.daysOfWeek) === setDays[i]);
      const d = nextSets[i];
      for (const r of sold) {
        const want = made.filter(m => m.set === i && m.key === r.key);
        const have = mine.filter(x => (x.productId ?? '') === r.key);
        const bySpot = new Map(have.map(x => [rowSpot(x), x]));
        if (want.length === have.length && bySpot.size === have.length && want.every(m => bySpot.has(rowSpot(m.row)))) {
          for (const m of want) {
            const row = bySpot.get(rowSpot(m.row))!;
            if (rowMoney(row) !== rowMoney(m.row)) d.prices[r.key][m.col] = cellOf(row);
            if (row.tierName && row.tierName !== m.row.tierName) { if (m.name === 0) d.firstName = row.tierName; else d.changes[m.name - 1].name = row.tierName; }
          }
          matched++; // a round not sold on these days, with no rows on them, is as kept too
        } else { changed = true; d.prices[r.key] = cellsFromRows(sets[i], r, have); }
      }
      for (const k of Object.keys(d.prices)) d.prices[k] = syncModes(d.prices[k]);
    }
    if (changed) return matched && checkPlan(next, rounds) === null ? { plan: next, exact: false } : null;
    // Nothing was read from the rows: the plan (with any price or name taken in) has to compile to exactly the rows.
    const sig = (r: StoredRow | CompiledRow) => `${rowSpot(r)}|${rowMoney(r)}`;
    const a = compilePlan(next, rounds).map(sig).sort(), b = active.map(sig).sort();
    return a.length === b.length && a.every((x, j) => x === b[j]) ? { plan: next, exact: true } : null;
  } catch { return null; }
}

/** The kept plan when it is the plan of these rows as a whole (prices and names changed elsewhere taken in), else null. */
export function savedPlanFor(saved: unknown, rows: StoredRow[], rounds: PlanRound[]): CoursePlan | null {
  const kept = keptPlanFor(saved, rows, rounds);
  return kept?.exact ? kept.plan : null;
}

/**
 * The course's stored rows read back as a plan. `saved` is the plan stored
 * beside them (CourseSchedulePlan): while it still compiles to these rows it
 * IS the plan, so every "same as before" and "not sold then" comes back as
 * the owner set it, per set of days; where rows were changed elsewhere, only
 * the round and set of days they belong to is read from the rows
 * (keptPlanFor). With no kept plan, or one that fits none of the rows, the
 * plan is rebuilt from the rows alone (best effort; the page shows what
 * saving would change before anything is written): rows are grouped by their
 * days, and the set covering the most days is the usual week.
 */
export function readPlan(stored: StoredRow[], rounds: PlanRound[], saved?: unknown): CoursePlan {
  return readPlanKept(stored, rounds, saved).plan;
}

/** readPlan, and whether a kept plan (or part of it) was set aside because times were changed outside the page. */
export function readPlanKept(stored: StoredRow[], rounds: PlanRound[], saved?: unknown): { plan: CoursePlan; setAside: boolean } {
  const rows = stored.filter(r => r.active);
  if (!rows.length) return { plan: blankPlan(rounds), setAside: false };
  const kept = saved == null ? null : keptPlanFor(saved, rows, rounds);
  if (kept) return { plan: kept.plan, setAside: !kept.exact };
  return { plan: planFromRows(rows, rounds), setAside: saved != null };
}

function planFromRows(rows: StoredRow[], rounds: PlanRound[]): CoursePlan {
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
      // A round with no rows on these days is not sold on them: every column "not sold then", holding the round's
      // price from another set of days for when the owner puts it on sale. It used to read as a $0 price on sale.
      const seed = cells.length ? null : [usual, ...different].map(x => x.prices[r.key]?.[0]).find(Boolean);
      d.prices[r.key] = seed ? Array.from({ length: d.changes.length + 1 }, () => ({ ...withMode(seed, undefined), mode: 'off' as const }))
        : Array.from({ length: d.changes.length + 1 }, (_, i) => cells[i] ?? cells[cells.length - 1] ?? emptyCell());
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
