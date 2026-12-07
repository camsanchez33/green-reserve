// TIME-PRICE-ROUNDS (Cam 2026-12-07): the plan decides what golfers pay and which tee times are sold, so the
// rules are checked over thousands of random plans, not a handful of examples (the final review's fuzzers, kept):
//
//   1. A plan with no modes compiles byte for byte as it did before modes existed (the old compile is kept below).
//   2. Every plan sells exactly the tee times, at exactly the prices, an independent model of the decision says —
//      nothing lost, nothing extra, never a $0 or backwards row.
//   3. The plan kept beside the rows compiles to the same rows as the plan the page sent (normalizePlan).
//   4. Save, reload, save: readPlan with the kept plan gives back the plan itself, and compiles to the same rows —
//      compile(read(compile(plan))) = compile(plan) — for one, two and three sets of days with different modes.
//   5. Rows nobody kept a plan for (every course before this) read back with no mode on them.
//   6. A price changed on a row elsewhere is taken into the kept plan; the result still compiles to the rows.
//   7. One row changed elsewhere in a way the plan cannot follow (last or first tee, gap, days, paused) or renamed:
//      every OTHER set of days reads back exactly as kept, and a save neither puts a tee time on sale nor takes
//      one off for any other set of days or any other round; whatever the edit, nothing is on sale after the
//      save that neither the kept plan nor the rows sold.
//   8. No save ever writes a $0 green fee that was not in the plan or the rows: rows paused or removed elsewhere,
//      with and without a kept plan, and a round with no rows on some days is not sold on them.
//
// Pure, seeded (the same plans every run). Run: npx tsx scripts/course-plan-fuzz-test.ts
import { compilePlan, readPlan, readPlanKept, checkPlan, normalizePlan, syncModes, withMode, daysOf, snap, columnNames, emptyCell, type CoursePlan, type DayPlan, type PriceCell, type PlanRound, type CompiledRow } from '../src/lib/course-plan';
import { desiredSlots } from '../src/lib/tee-sheet-engine';
import { scheduleMoneyForCreate } from '../src/lib/schedule-wire';

let failed = 0;
const check = (label: string, ok: boolean, detail?: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail && !ok ? ' — ' + detail : ''}`); if (!ok) failed++; };

let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = <T,>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)];
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

const rounds: PlanRound[] = [{ key: 'p18', label: '18 holes', holes: 18 }, { key: 'pb9', label: 'Back 9', holes: 9 }, { key: 'pf9', label: 'Front 9', holes: 9 }];
const keys = rounds.map(r => r.key);
// Rounds that share no ground, so one round's tee time never hides another's and every sold time shows.
const apart = [{ id: 'p18', holes: 18, active: true, nineIds: ['X', 'Y'] }, { id: 'pb9', holes: 9, active: true, nineIds: ['B'] }, { id: 'pf9', holes: 9, active: true, nineIds: ['F'] }];
const slots = (rows: CompiledRow[], date: string) => desiredSlots(date, rows.map(r => ({ ...r, ...scheduleMoneyForCreate(r) })) as never, apart);
const WED = '2030-06-12', SAT = '2030-06-15', MON = '2030-06-10';
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (rows: CompiledRow[]) => rows.map(r => JSON.stringify(r)).sort();
/** A stored plan as Postgres hands it back: JSONB keeps no key order. */
const shuffled = (v: unknown): unknown => Array.isArray(v) ? v.map(shuffled) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, shuffled(x)])) : v;

const cell = (): PriceCell => ({ ...emptyCell(), weekday: 20 + Math.floor(rnd() * 60), weekend: 30 + Math.floor(rnd() * 60) + (rnd() < 0.2 ? 0.5 : 0), cart: 5 + Math.floor(rnd() * 20), cartWeekend: 5 + Math.floor(rnd() * 20),
  walk: rnd() < 0.8, walkWeekend: rnd() < 0.8, memberWeekday: rnd() < 0.3 ? 15 : null, memberWeekend: rnd() < 0.3 ? 18 : null });
type Mode = 'same' | 'off' | undefined;
function mkDay(days: number[], modeSet: Mode[] | null, onGrid: boolean): DayPlan {
  const interval = pick([8, 10, 12, 15]);
  const first = pick(['06:30', '07:00', '07:10']);
  const last = onGrid ? toTime(toMin(first) + interval * pick([40, 50, 60])) : pick(['16:58', '17:00', '17:30', '18:05']);
  const n = pick([0, 1, 1, 2, 2, 3]);
  const ats = new Set<string>();
  while (ats.size < n) { const m = toMin(first) + interval * (1 + Math.floor(rnd() * 38)); if (toTime(m) <= last) ats.add(onGrid || rnd() < 0.7 ? toTime(m) : toTime(m - 3)); }
  const changes = [...ats].sort().map(at => ({ at, name: rnd() < 0.2 ? 'Special' : null }));
  const prices: Record<string, PriceCell[]> = {};
  for (const k of keys) {
    const cs = Array.from({ length: n + 1 }, cell);
    // Raw modes, as any client could send them (same after off included); syncModes is the page's own tidy-up.
    // The first column is a price, or (now and then) not sold.
    prices[k] = modeSet ? cs.map((c, j) => (j === 0 ? (modeSet.includes('off') && rnd() < 0.1 ? withMode(c, 'off') : c) : withMode(c, pick(modeSet)))) : cs;
  }
  return { days, closed: false, first, last, interval, firstName: rnd() < 0.1 ? 'Early bird' : null, changes, prices };
}
function mkPlan(modeSet: Mode[] | null, windows: boolean, sets: number, onGrid: boolean): CoursePlan {
  const usual = mkDay([], modeSet, onGrid);
  const different = sets > 1 ? [mkDay([6, 0], modeSet, onGrid)] : [];
  if (sets > 2) different.push(rnd() < 0.3 ? { ...mkDay([1], modeSet, onGrid), closed: true } : mkDay([1], modeSet, onGrid));
  const win = () => { if (!windows || rnd() < 0.5) return { from: null, to: null }; const a = toMin(usual.first) + usual.interval * Math.floor(rnd() * 30); const b = a + usual.interval * (1 + Math.floor(rnd() * 30)); return { from: rnd() < 0.6 ? toTime(a) : null, to: rnd() < 0.6 ? toTime(b) : null }; };
  return { rounds: keys.map(k => ({ key: k, on: rnd() < 0.85, ...win() })), usual, different };
}
const ALL: Mode[] = [undefined, undefined, 'same', 'off'];

// compilePlan as it was before TIME-PRICE-ROUNDS (main at 5ed553c6e), word for word: what a mode-less plan must still make.
function oldCompile(plan: CoursePlan): CompiledRow[] {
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
      for (let i = 0; i < starts.length; i++) {
        const s = starts[i] > from ? starts[i] : from;
        const e = (starts[i + 1] ?? d.last) < to ? starts[i + 1] ?? d.last : to;
        if (s > e || (s === e && starts[i + 1] !== undefined && e === starts[i + 1])) continue;
        const c = d.prices[r.key]?.[i] ?? emptyCell();
        rows.push({
          productId: r.key || null, daysOfWeek: days, startTime: s, endTime: e, intervalMinutes: d.interval,
          holes: round.holes, tierName: names[i], active: true,
          walkingAllowed: c.walk !== false, walkingWeekend: (c.walkWeekend ?? c.walk) !== false,
          greenFeeWeekday: c.weekday, greenFeeWeekend: c.weekend, cartFee: c.cart, cartFeeWeekend: c.cartWeekend ?? c.cart,
          memberRateWeekday: c.memberWeekday, memberRateWeekend: c.memberWeekend,
          residentRateWeekday: c.residentWeekday, residentRateWeekend: c.residentWeekend,
          seniorRateWeekday: c.seniorWeekday ?? null, seniorRateWeekend: c.seniorWeekend ?? null,
          juniorRateWeekday: c.juniorWeekday ?? null, juniorRateWeekend: c.juniorWeekend ?? null,
        });
      }
    }
  }
  return rows;
}

// 1. Mode-less plans: byte-identical to the old compile.
{
  let n = 0, bad = 0;
  for (let i = 0; i < 4000; i++) {
    const p = mkPlan(null, true, pick([1, 2, 3]), rnd() < 0.5);
    if (checkPlan(p, rounds)) continue;
    n++;
    if (JSON.stringify(compilePlan(p, rounds)) !== JSON.stringify(oldCompile(p))) bad++;
  }
  check(`1. ${n} plans with no modes compile byte for byte as before`, n > 3000 && bad === 0, `${bad} differ`);
}

// 2. An independent model of the decision: every tee time on the day's grid inside the round's sold window is sold
//    at the price of its column — its own, or the nearest earlier own price through a run of "same" — unless that
//    column, or the one a "same" run leads back to, is "not sold then".
function model(p: CoursePlan, date: string): Map<string, string> {
  const dow = new Date(date + 'T12:00:00').getDay(); const we = dow === 0 || dow === 6;
  const out = new Map<string, string>();
  for (const d of [p.usual, ...p.different]) {
    if (!daysOf(p, d).includes(dow) || d.closed) continue;
    const starts = [d.first, ...d.changes.map(c => snap(d, c.at))];
    for (const r of p.rounds) {
      if (!r.on) continue;
      const from = r.from ? snap(d, r.from) : d.first; const to = r.to && r.to < d.last ? r.to : d.last;
      for (let m = toMin(d.first); m <= toMin(d.last); m += d.interval) {
        const t = toTime(m); if (t < from || t > to) continue;
        let j = 0; for (let k = 0; k < starts.length; k++) if (starts[k] <= t) j = k;
        let c = d.prices[r.key][j], sold = true;
        while (c.mode) { if (c.mode === 'off') { sold = false; break; } j--; c = d.prices[r.key][j]; }
        if (sold) out.set(`${r.key}|${t}`, `${Math.round((we ? c.weekend : c.weekday) * 100)}/${Math.round((we ? c.cartWeekend ?? c.cart : c.cart) * 100)}/${(we ? c.walkWeekend ?? c.walk : c.walk) !== false}`);
      }
    }
  }
  return out;
}
{
  let n = 0, bad = 0, zero = 0, example = '';
  for (let i = 0; i < 6000; i++) {
    const p = mkPlan(ALL, rnd() < 0.6, pick([1, 2, 3]), true);
    if (checkPlan(p, rounds)) continue;
    n++;
    const rows = compilePlan(p, rounds);
    if (rows.some(r => !(r.greenFeeWeekday > 0) || !(r.greenFeeWeekend > 0) || r.startTime > r.endTime)) zero++;
    for (const date of [WED, SAT, MON]) {
      const got = slots(rows, date), want = model(p, date);
      const wrong = [...want].filter(([k, v]) => { const g = got.get(k); return !g || `${g.greenFeeCents}/${g.cartFeeCents}/${g.walkingAllowed}` !== v; }), extra = [...got.keys()].filter(k => !want.has(k));
      if (wrong.length || extra.length) { bad++; example ||= `${date} missing or mispriced ${wrong.slice(0, 3).map(x => x[0])} extra ${extra.slice(0, 3)} ${JSON.stringify(p)}`; break; }
    }
  }
  check(`2. ${n} plans with modes sell exactly the model's tee times at the model's prices (none lost, none extra)`, n > 4000 && bad === 0, `${bad} disagree: ${example}`);
  check('2. …and never make a $0 or backwards row', zero === 0, `${zero}`);
}

// 3–4. Save, reload, save.
for (const sets of [1, 2, 3]) for (const windows of [false, true]) for (const onGrid of [true, false]) {
  let n = 0, kept = 0, notSame = 0, rowsDiffer = 0, sheet = 0, order = 0, example = '';
  for (let i = 0; i < 1500; i++) {
    const p = mkPlan(ALL, windows, sets, onGrid);
    if (checkPlan(p, rounds)) continue;
    const rows = compilePlan(p, rounds); if (!rows.length) continue;
    n++;
    const sent = normalizePlan(p);
    const saved = compilePlan(sent, rounds);
    if (JSON.stringify(saved) !== JSON.stringify(rows)) kept++;
    // What the page gets back: the rows (any order) and the stored plan (JSONB key order).
    const back = readPlan([...saved].reverse().map(r => ({ ...r })), rounds, shuffled(JSON.parse(JSON.stringify(sent))));
    if (!same(back, sent)) { notSame++; example ||= JSON.stringify(p); }
    if (!same(normalizePlan(back), sent)) order++;
    const again = compilePlan(back, rounds);
    if (JSON.stringify(again) !== JSON.stringify(rows)) rowsDiffer++;
    if ([WED, SAT, MON].some(date => !same([...slots(again, date)], [...slots(rows, date)]))) sheet++;
  }
  const what = `${sets} set(s) of days, ${windows ? 'round windows' : 'no round windows'}, ${onGrid ? 'on the grid' : 'off the grid'}`;
  check(`3. ${n} plans, ${what}: the kept plan compiles to the rows of the plan sent`, n > 800 && kept === 0, `${kept}`);
  check(`4. ${what}: read back is the plan that was saved, to the letter`, notSame === 0 && order === 0, `${notSame} ${example}`);
  check(`4. ${what}: reload and save writes the same rows — no tee time lost, added or repriced`, rowsDiffer === 0 && sheet === 0, `${rowsDiffer} rows, ${sheet} sheets`);
}

// 5. Rows with no kept plan (every course so far): the only mode read is "not sold" in every column for a round
//    that has no rows on those days (it used to read as a $0 price on sale); a save sells no $0 tee time.
{
  let n = 0, modes = 0, zero = 0, noRows = 0;
  for (let i = 0; i < 3000; i++) {
    const p = mkPlan(null, true, pick([1, 2]), true);
    if (checkPlan(p, rounds)) continue;
    const rows = oldCompile(p); if (!rows.length) continue;
    n++;
    const back = readPlan(rows.map(r => ({ ...r })), rounds);
    for (const d of [back.usual, ...back.different]) for (const [k, cs] of Object.entries(d.prices)) {
      if (!cs.some(c => c.mode)) continue;
      const has = rows.some(r => r.productId === k && r.daysOfWeek.join() === daysOf(back, d).join());
      if (has || !cs.every(c => c.mode === 'off')) modes++; else noRows++;
    }
    if (checkPlan(back, rounds) === null && compilePlan(back, rounds).some(r => !(r.greenFeeWeekday > 0) || !(r.greenFeeWeekend > 0))) zero++;
  }
  check(`5. ${n} sets of old rows with no kept plan: no mode read, but "not sold" for a round with no rows on those days (${noRows})`, n > 2000 && modes === 0, `${modes}`);
  check('5. …and a save of what was read writes no $0 row', zero === 0, `${zero}`);
}

// 6. A price changed on one row elsewhere (the admin row editor, the assistant's schedule card).
{
  let n = 0, lost = 0, wrong = 0;
  for (let i = 0; i < 3000; i++) {
    const p = mkPlan(ALL, rnd() < 0.5, pick([1, 2]), true);
    if (checkPlan(p, rounds)) continue;
    const sent = normalizePlan(p);
    const rows = compilePlan(sent, rounds).map(r => ({ ...r })); if (!rows.length) continue;
    n++;
    const hit = rows[Math.floor(rnd() * rows.length)];
    hit.greenFeeWeekday += 3; hit.cartFee += 1; hit.cartFeeWeekend += 1; hit.walkingAllowed = !hit.walkingAllowed;
    const back = readPlan(rows.map(r => ({ ...r })), rounds, sent);
    const modesOf = (q: CoursePlan) => [q.usual, ...q.different].map(d => keys.map(k => (d.prices[k] ?? []).map(c => c.mode ?? 'own')));
    if (!same(modesOf(back), modesOf(sent)) || !same(back.rounds, sent.rounds)) lost++;
    if (!same(sorted(compilePlan(back, rounds)), sorted(rows))) wrong++;
  }
  check(`6. ${n} plans with one row repriced elsewhere: every mode and round window kept`, n > 2000 && lost === 0, `${lost}`);
  check('6. …and the plan read back compiles to exactly the repriced rows', wrong === 0, `${wrong}`);
}

// 7. One row changed elsewhere (the assistant's schedule card: first or last tee, gap, days, pause; the admin row
//    editor: a rename). The re-review's fuzzer, on random plans.
{
  type LiveRow = Omit<CompiledRow, 'active'> & { active: boolean };
  const edits: Record<string, (r: LiveRow, d: DayPlan) => void> = {
    'last tee 30 minutes later': r => { r.endTime = toTime(toMin(r.endTime) + 30); },
    'first tee earlier': (r, d) => { r.startTime = toTime(Math.max(toMin(d.first), toMin(r.startTime) - d.interval * (1 + Math.floor(rnd() * 12)))); },
    'last tee later, inside the day': (r, d) => { r.endTime = toTime(Math.min(toMin(d.last), toMin(r.endTime) + d.interval * (1 + Math.floor(rnd() * 12)))); },
    'removed': r => { r.active = false; r.tierName = 'gone'; },
    'last tee earlier': (r, d) => { r.endTime = toTime(Math.max(toMin(r.startTime), toMin(r.endTime) - 2 * d.interval)); },
    'first tee later': (r, d) => { r.startTime = toTime(Math.min(toMin(r.endTime), toMin(r.startTime) + 2 * d.interval)); },
    'another gap': r => { r.intervalMinutes += 1; },
    'other days': r => { r.daysOfWeek = r.daysOfWeek.slice(0, 1); },
    'paused': r => { r.active = false; },
    'renamed': r => { r.tierName = 'Renamed'; },
  };
  const setsOf = (p: CoursePlan) => [p.usual, ...p.different];
  for (const [label, edit] of Object.entries(edits)) {
    let n = 0, otherSetRead = 0, otherSold = 0, offBack = 0, said = 0, zero = 0, example = '';
    for (let i = 0; i < 1500; i++) {
      const p = mkPlan(ALL, rnd() < 0.4, pick([2, 3]), true);
      if (checkPlan(p, rounds)) continue;
      const sent = normalizePlan(p);
      const rows: LiveRow[] = compilePlan(sent, rounds).map(r => ({ ...r, daysOfWeek: [...r.daysOfWeek] }));
      if (!rows.length) continue;
      const hit = rows[Math.floor(rnd() * rows.length)];
      const hitDays = hit.daysOfWeek.join(), hitKey = hit.productId;
      const hitSet = setsOf(sent).findIndex(d => daysOf(sent, d).join() === hitDays);
      const before = JSON.stringify(hit);
      edit(hit, setsOf(sent)[hitSet]);
      if (JSON.stringify(hit) === before) continue;
      n++;
      const got = readPlanKept(rows.map(r => ({ ...r })), rounds, JSON.parse(JSON.stringify(sent)));
      const back = got.plan;
      if (got.setAside !== (label !== 'renamed')) said++;
      // The page still has the kept sets of days, and every other one is the kept one to the letter.
      if (setsOf(back).length !== setsOf(sent).length || !same(back.rounds, sent.rounds) || setsOf(back).some((d, j) => j !== hitSet && !same(label === 'renamed' ? { ...d, days: 0 } : d, label === 'renamed' ? { ...setsOf(sent)[j], days: 0 } : setsOf(sent)[j]))) { otherSetRead++; example ||= JSON.stringify(p); }
      // A save: every row that is not the touched round on the touched days is written as it was.
      const again = compilePlan(back, rounds);
      const others = (rs: CompiledRow[]) => sorted(rs.filter(r => !(r.daysOfWeek.join() === hitDays && r.productId === hitKey)).map(r => ({ ...r, tierName: '' })));
      if (!same(others(again), others(compilePlan(sent, rounds)))) { otherSold++; example ||= JSON.stringify(p); }
      // And nothing is on sale after the save that neither the kept plan nor the rows as they are now sold.
      const live = rows.filter(r => r.active) as unknown as CompiledRow[];
      const had = new Set<string>(), now = new Set<string>();
      for (const date of [WED, SAT, MON]) { for (const k of slots(compilePlan(sent, rounds), date).keys()) had.add(date + k); for (const k of slots(live, date).keys()) had.add(date + k); for (const k of slots(again, date).keys()) now.add(date + k); }
      if ([...now].some(k => !had.has(k))) { offBack++; example ||= JSON.stringify(p); }
      if (again.some(r => !(r.greenFeeWeekday > 0) || !(r.greenFeeWeekend > 0))) zero++;
    }
    check(`7. ${n} plans, one row ${label} elsewhere: every other set of days reads back exactly as kept`, n > 500 && otherSetRead === 0, `${otherSetRead} ${example}`);
    check(`7. ${label}: a save writes every other round and set of days as it was`, otherSold === 0, `${otherSold} ${example}`);
    check(`7. ${label}: on sale after a save is inside what the kept plan sold or the rows sell now`, offBack === 0, `${offBack} ${example}`);
    check(`7. ${label}: a save writes no $0 row`, zero === 0, `${zero}`);
    check(`7. ${label}: the page ${label === 'renamed' ? 'says nothing (the name is taken in)' : 'says times were changed outside it'}`, said === 0, `${said}`);
  }
}

// 8. Rows paused or removed elsewhere, one to three of them, with a kept plan and with none (every older course).
//    Every price in these plans is above $0, so a $0 row in a save could only come from the reader.
for (const keptPlan of [true, false]) {
  let n = 0, zero = 0, sells = 0, example = '';
  for (let i = 0; i < 3000; i++) {
    const p = mkPlan(keptPlan ? ALL : null, rnd() < 0.3, pick([1, 2, 3]), true);
    if (checkPlan(p, rounds)) continue;
    const sent = normalizePlan(p);
    const all = (keptPlan ? compilePlan(sent, rounds) : oldCompile(p)).map(r => ({ ...r, active: true as boolean }));
    if (all.length < 2) continue;
    for (let k = pick([1, 2, 3]); k > 0; k--) all[Math.floor(rnd() * all.length)].active = false;
    const rows = rnd() < 0.5 ? all.filter(r => r.active) : all;
    const live = all.filter(r => r.active) as unknown as CompiledRow[];
    if (!live.length) continue;
    n++;
    const back = readPlan(rows.map(r => ({ ...r })), rounds, keptPlan ? sent : undefined);
    if (checkPlan(back, rounds) !== null) continue; // the page refuses to save it
    const again = compilePlan(normalizePlan(back), rounds);
    if (again.some(r => !(r.greenFeeWeekday > 0) || !(r.greenFeeWeekend > 0))) { zero++; example ||= JSON.stringify(rows); }
    // A round with no rows left on a set of days is not sold on those days after the save.
    const daysWith = (rs: CompiledRow[], key: string | null) => new Set(rs.filter(r => r.productId === key).flatMap(r => r.daysOfWeek));
    for (const key of keys) { const a = daysWith(live, key), b = daysWith(again, key); if ((keptPlan || a.size) && [...b].some(d => !a.has(d))) { sells++; example ||= JSON.stringify(rows); break; } }
  }
  check(`8. ${n} sets of rows with some paused or removed elsewhere, ${keptPlan ? 'with a kept plan' : 'no kept plan'}: a save writes no $0 row`, n > 2000 && zero === 0, `${zero} ${example}`);
  check(`8. ${keptPlan ? 'with a kept plan' : 'no kept plan'}: a round with no rows left on some days is not sold on them`, sells === 0, `${sells} ${example}`);
}

// syncModes is stable: the page's cells never change under a second pass.
{
  let bad = 0;
  for (let i = 0; i < 2000; i++) { const cs = syncModes(mkDay([], ALL, true).prices.p18); if (!same(syncModes(cs), cs) || cs.some((c, j) => c.mode === 'same' && cs[j - 1].mode === 'off') || cs[0].mode === 'same') bad++; }
  check('syncModes: stable, the first column never "same", never "same" after "off"', bad === 0, `${bad}`);
}

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
