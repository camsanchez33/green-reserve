// W2-6 Schedule simplification: the course plan (open hours · rounds · one
// price table) and the rows it is stored as. Pure. Run: npx tsx scripts/course-plan-test.ts
import { setRoundSale, checkRows, compilePlan, readPlan, checkPlan, blankPlan, columnNames, autoName, snap, emptyCell, type CoursePlan, type PlanRound } from '../src/lib/course-plan';
import assert from 'node:assert/strict';
import { syncModes, withMode } from '../src/lib/course-plan';
import { desiredSlots } from '../src/lib/tee-sheet-engine';
import { scheduleMoneyForCreate } from '../src/lib/schedule-wire';

let failed = 0;
const check = (label: string, ok: boolean, detail?: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail && !ok ? ' — ' + detail : ''}`); if (!ok) failed++; };

const R18: PlanRound = { key: 'p18', label: '18 holes', holes: 18 };
const B9: PlanRound = { key: 'pb9', label: 'Back 9', holes: 9 };
const F9: PlanRound = { key: 'pf9', label: 'Front 9', holes: 9 };
const rounds = [R18, B9, F9];
const cell = (wd: number, we: number, cart: number) => ({ ...emptyCell(), weekday: wd, weekend: we, cart, cartWeekend: cart });

// Slots a set of compiled rows makes on a date (the generator's own rule).
const slots = (rows: ReturnType<typeof compilePlan>, date: string) => desiredSlots(date, rows.map(r => ({ ...r, ...scheduleMoneyForCreate(r) })) as never,
  [{ id: 'p18', holes: 18, active: true, nineIds: ['F', 'B'] }, { id: 'pb9', holes: 9, active: true, nineIds: ['B'] }, { id: 'pf9', holes: 9, active: true, nineIds: ['F'] }]);

check('auto names', autoName('07:00', true) === 'All day' && autoName('07:00', false) === 'Morning' && autoName('12:00', false) === 'Midday' && autoName('14:30', false) === 'Afternoon' && autoName('15:00', false) === 'Twilight');
check('snap to the grid', snap({ first: '07:00', interval: 8 }, '15:02') === '15:08' && snap({ first: '07:00', interval: 10 }, '15:00') === '15:00');

// The common course: 18 all day, back 9 mornings until 10:00, front 9 from 3pm; twilight price from 3pm.
const plan: CoursePlan = {
  rounds: [{ key: 'p18', on: true, from: null, to: '15:00' }, { key: 'pb9', on: true, from: null, to: '10:00' }, { key: 'pf9', on: true, from: '15:00', to: null }],
  usual: { days: [], closed: false, first: '07:00', last: '17:00', interval: 10, firstName: null, changes: [{ at: '15:00', name: null }],
    prices: { p18: [cell(65, 85, 20), cell(40, 50, 15)], pb9: [cell(35, 45, 12), cell(25, 30, 10)], pf9: [cell(35, 45, 12), cell(25, 30, 10)] } },
  different: [{ days: [1], closed: false, first: '10:00', last: '17:00', interval: 10, firstName: null, changes: [], prices: { p18: [cell(50, 50, 18)], pb9: [cell(30, 30, 10)], pf9: [cell(30, 30, 10)] } }],
};
check('the plan checks out', checkPlan(plan, rounds) === null, String(checkPlan(plan, rounds)));
check('column names: Morning, Twilight', columnNames(plan.usual).join(',') === 'Morning,Twilight');
const rows = compilePlan(plan, rounds);
const usualRows = rows.filter(r => r.daysOfWeek.length === 6);
check('usual week covers every day but Monday', usualRows.length > 0 && !usualRows[0].daysOfWeek.includes(1));
check('Monday has its own rows', rows.some(r => r.daysOfWeek.join() === '1' && r.startTime === '10:00'));

// Wednesday 2030-06-12 (weekday), Saturday 2030-06-15 (weekend), Monday 2030-06-10.
const wed = slots(rows, '2030-06-12');
const get = (m: ReturnType<typeof slots>, p: string, t: string) => m.get(`${p}|${t}`);
check('18 holes 7:00 at the morning weekday price', get(wed, 'p18', '07:00')?.greenFeeCents === 6500, JSON.stringify(get(wed, 'p18', '07:00')));
check('18 holes last sold 14:50 (front 9 owns 15:00 on the shared nine)', !!get(wed, 'p18', '14:50') && !get(wed, 'p18', '15:00'));
check('back 9 sold 7:00 through 10:00, not after', !!get(wed, 'pb9', '07:00') && !!get(wed, 'pb9', '10:00') && !get(wed, 'pb9', '10:10'));
check('front 9 from 15:00 to 17:00 at twilight with its cart', get(wed, 'pf9', '15:00')?.greenFeeCents === 2500 && get(wed, 'pf9', '15:00')?.cartFeeCents === 1000 && !!get(wed, 'pf9', '17:00') && !get(wed, 'pf9', '14:50'));
const sat = slots(rows, '2030-06-15');
check('weekend price on Saturday', get(sat, 'p18', '07:00')?.greenFeeCents === 8500);
const mon = slots(rows, '2030-06-10');
check('Monday: first tee 10:00, its own price', !get(mon, 'p18', '07:00') && get(mon, 'p18', '10:00')?.greenFeeCents === 5000, JSON.stringify(get(mon, 'p18', '10:00')));

// Read back.
const back = readPlan(rows.map(r => ({ ...r })), rounds);
check('read back: usual hours', back.usual.first === '07:00' && back.usual.last === '17:00' && back.usual.interval === 10, JSON.stringify(back.usual));
check('read back: one price change at 15:00', back.usual.changes.length === 1 && back.usual.changes[0].at === '15:00', JSON.stringify(back.usual.changes));
check('read back: Monday is different', back.different.length === 1 && back.different[0].days.join() === '1' && back.different[0].first === '10:00');
check('read back: back 9 sold until 10:00, front 9 from 15:00', back.rounds.find(r => r.key === 'pb9')?.to === '10:00' && back.rounds.find(r => r.key === 'pf9')?.from === '15:00', JSON.stringify(back.rounds));
check('read back: 18 morning and twilight prices', back.usual.prices.p18?.[0].weekday === 65 && back.usual.prices.p18?.[1].weekday === 40, JSON.stringify(back.usual.prices.p18));
const again = compilePlan(back, rounds);
const sameSlots = (a: ReturnType<typeof slots>, b: ReturnType<typeof slots>) => a.size === b.size && [...a].every(([k, v]) => JSON.stringify(b.get(k)) === JSON.stringify(v));
check('read back then saved again makes the same tee sheet (weekday, weekend, Monday)', sameSlots(slots(again, '2030-06-12'), wed) && sameSlots(slots(again, '2030-06-15'), sat) && sameSlots(slots(again, '2030-06-10'), mon));

// Overlap rules (W2-6 slice 2) over the rows a plan makes.
const P = [{ id: 'p18', label: '18 holes', nineIds: ['F', 'B'], holes: 18 }, { id: 'pb9', label: 'Back 9', nineIds: ['B'], holes: 9 }, { id: 'pf9', label: 'Front 9', nineIds: ['F'], holes: 9 }];
const N = [{ id: 'F', name: 'Front' }, { id: 'B', name: 'Back' }];
const ok = checkRows(rows, P, N);
check('the common course saves (no refusal)', ok.refusal === null, String(ok.refusal));
check('…with a note about back-nine starts meeting the 18s at the turn', ok.warnings.length > 0, JSON.stringify(ok.warnings));
const twice = compilePlan({ ...plan, rounds: plan.rounds.map(r => r.key === 'pf9' ? { ...r, from: null } : r) }, rounds);
check('front 9 all day on the 18’s first tee is refused (one tee time sold twice)', checkRows(twice, P, N).refusal !== null);

// Closed days and refusals.
const closedMon: CoursePlan = { ...plan, different: [{ ...plan.different[0], closed: true }] };
check('a closed Monday makes no Monday tee times', slots(compilePlan(closedMon, rounds), '2030-06-10').size === 0);
check('read back: Monday closed', readPlan(compilePlan(closedMon, rounds), rounds).different.some(d => d.closed && d.days.join() === '1'));
check('a day in two sets is refused', checkPlan({ ...plan, different: [plan.different[0], { ...plan.different[0] }] }, rounds) !== null);
check('no round on is refused', checkPlan({ ...plan, rounds: plan.rounds.map(r => ({ ...r, on: false })) }, rounds) !== null);
check('a price change after the last tee is refused', checkPlan({ ...plan, usual: { ...plan.usual, changes: [{ at: '18:00', name: null }] } }, rounds) !== null);
check('last before first is refused', checkPlan({ ...plan, usual: { ...plan.usual, first: '18:00' } }, rounds) !== null);
const blank = blankPlan([{ key: '', label: 'The course', holes: 18 }]);
check('a course with no named rounds: one row, the course as a whole', compilePlan(blank, [{ key: '', label: 'The course', holes: 18 }]).length === 1 && compilePlan(blank, [{ key: '', label: 'The course', holes: 18 }])[0].productId === null);
check('renamed column keeps its name in the rows', compilePlan({ ...plan, usual: { ...plan.usual, firstName: 'Early bird' } }, rounds).some(r => r.tierName === 'Early bird'));

// Review fixes (2026-10-22).
// CART-1 (Cam 2026-10-24): walking and the cart price per cell, weekday and weekend.
// 18 holes: weekend mornings ride only, twilight walkable every day; weekend cart $25.
const flex: CoursePlan = { ...plan, usual: { ...plan.usual, prices: { ...plan.usual.prices,
  p18: [{ ...cell(65, 85, 20), cartWeekend: 25, walk: true, walkWeekend: false }, { ...cell(40, 50, 15), walk: true, walkWeekend: true }] } } };
const flexRows = compilePlan(flex, rounds);
check('a cell stores weekend walking and cart apart from weekdays', flexRows.some(r => r.productId === 'p18' && r.walkingAllowed === true && r.walkingWeekend === false && r.cartFee === 20 && r.cartFeeWeekend === 25));
const wedF = slots(flexRows, '2030-06-12'), satF = slots(flexRows, '2030-06-15');
check('weekday morning: walkable, $20 cart', get(wedF, 'p18', '07:00')?.walkingAllowed === true && get(wedF, 'p18', '07:00')?.cartFeeCents === 2000);
check('weekend morning: ride only, $25 cart', get(satF, 'p18', '07:00')?.walkingAllowed === false && get(satF, 'p18', '07:00')?.cartFeeCents === 2500, JSON.stringify(get(satF, 'p18', '07:00')));
check('…the same round at twilight on the weekend can be walked', flexRows.some(r => r.productId === 'p18' && r.startTime === '15:00' && r.walkingWeekend === true && r.walkingAllowed === true));
check('…and the 9-hole round keeps its own walking', get(satF, 'pb9', '07:00')?.walkingAllowed === true);
const flexBack = readPlan(flexRows, rounds);
check('read back and saved again, walking and cart prices are kept', JSON.stringify(compilePlan(flexBack, rounds).filter(r => r.productId === 'p18' && r.daysOfWeek.length === 6)) === JSON.stringify(flexRows.filter(r => r.productId === 'p18' && r.daysOfWeek.length === 6)));
// An older stored row (no weekend values) reads as the weekday ones.
const old = flexRows.map(r => ({ ...r, walkingWeekend: undefined, cartFeeWeekend: undefined }));
check('an older row without weekend values follows the weekday ones', readPlan(old, rounds).usual.prices.p18[0].walkWeekend === true && readPlan(old, rounds).usual.prices.p18[0].cartWeekend === 20);
check('a negative weekend cart price is refused', checkPlan({ ...flex, usual: { ...flex.usual, prices: { ...flex.usual.prices, p18: [{ ...cell(65, 85, 20), cartWeekend: -1 }, cell(40, 50, 15)] } } }, rounds) !== null);
const closedRead = readPlan(compilePlan(closedMon, rounds), rounds);
const reopened = { ...closedRead, different: closedRead.different.map(d => ({ ...d, closed: false })) };
check('a reopened day sells at the usual prices, never $0', get(slots(compilePlan(reopened, rounds), '2030-06-10'), 'p18', '07:00')?.greenFeeCents === 6500, JSON.stringify(get(slots(compilePlan(reopened, rounds), '2030-06-10'), 'p18', '07:00')));
const neg = { ...plan, usual: { ...plan.usual, prices: { ...plan.usual.prices, p18: [{ ...cell(65, 85, 20), memberWeekday: -5 }, cell(40, 50, 15)] } } };
check('a negative member price is refused', checkPlan(neg, rounds) !== null);
check('a fractional interval is refused', checkPlan({ ...plan, usual: { ...plan.usual, interval: 7.5 } }, rounds) !== null);
check('a day that is not a weekday is refused', checkPlan({ ...plan, different: [{ ...plan.different[0], days: [9] }] }, rounds) !== null);
const off = { ...plan, rounds: plan.rounds.map(r => r.key === 'pf9' ? { ...r, on: false } : r), usual: { ...plan.usual, prices: { p18: plan.usual.prices.p18, pb9: plan.usual.prices.pb9 } } };
const on = setRoundSale(off, 'pf9', { on: true }, () => cell(9, 9, 9));
check('a round switched on is priced in every column of every set of days', on.usual.prices.pf9?.length === 2 && on.different.every(d => d.prices.pf9?.length === d.changes.length + 1) && checkPlan(on, rounds) === null);

// TIME-PRICE-ROUNDS (Cam 2026-12-07): per round, each time-of-day column is its own price, the earlier price, or not sold.
const eq = (a: unknown, b: unknown) => { try { assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b))); return true; } catch { return false; } };
const deepClone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
// Cells as readPlan builds them (the optional age prices written out as null), so a round trip can be compared whole.
const cellN = (wd: number, we: number, cart: number) => ({ ...cell(wd, we, cart), seniorWeekday: null, seniorWeekend: null, juniorWeekday: null, juniorWeekend: null });
const weekdayOnly = (p: CoursePlan): CoursePlan => ({ ...p, different: [] });
// 18 holes and back 9 sold all day, two time-of-day columns: Morning, Midday from 11:00, Twilight from 15:00.
const base: CoursePlan = weekdayOnly({
  rounds: [{ key: 'p18', on: true, from: null, to: null }, { key: 'pb9', on: true, from: null, to: null }, { key: 'pf9', on: false, from: null, to: null }],
  usual: { days: [], closed: false, first: '07:00', last: '17:00', interval: 10, firstName: null, changes: [{ at: '11:00', name: null }, { at: '15:00', name: null }],
    prices: { p18: [cellN(65, 85, 20), cellN(55, 75, 20), cellN(40, 50, 15)], pb9: [cellN(35, 45, 12), cellN(30, 40, 12), cellN(25, 30, 10)], pf9: [cellN(35, 45, 12), cellN(30, 40, 12), cellN(25, 30, 10)] } },
  different: [],
});
const withModes = (pb9: ('own' | 'same' | 'off')[], p18?: ('own' | 'same' | 'off')[]): CoursePlan => {
  const mk = (key: string, modes: ('own' | 'same' | 'off')[]) => syncModes(base.usual.prices[key].map((c, j) => withMode(c, modes[j] === 'own' || !modes[j] ? undefined : modes[j] as 'same' | 'off')));
  return { ...base, usual: { ...base.usual, prices: { ...base.usual.prices, pb9: mk('pb9', pb9), ...(p18 ? { p18: mk('p18', p18) } : {}) } } };
};
const rowsOf = (p: CoursePlan, key: string) => compilePlan(p, rounds).filter(r => r.productId === key);
const noModeRows = compilePlan(base, rounds);
check('old plan (no modes): one row per round and column, as before', noModeRows.filter(r => r.productId === 'pb9').length === 3 && noModeRows.filter(r => r.productId === 'pb9').map(r => `${r.startTime}-${r.endTime}:${r.greenFeeWeekday}:${r.tierName}`).join() === '07:00-11:00:35:Morning,11:00-15:00:30:Midday,15:00-17:00:25:Twilight');
check('a plan that sets mode on an own-price cell compiles like one without it', eq(compilePlan(withModes(['own', 'own', 'own']), rounds), noModeRows));

const offTw = withModes(['own', 'own', 'off']);
check('modes check out', checkPlan(offTw, rounds) === null && checkPlan(withModes(['own', 'same', 'off']), rounds) === null);
check('off: no row for that round in that period', rowsOf(offTw, 'pb9').map(r => `${r.startTime}-${r.endTime}`).join() === '07:00-11:00,11:00-14:50' && rowsOf(offTw, 'p18').length === 3);
const offSlots = slots(compilePlan(offTw, rounds), '2030-06-12');
check('off: nothing sold at twilight for that round, others unchanged', !!get(offSlots, 'pb9', '14:50') && !get(offSlots, 'pb9', '15:00') && !get(offSlots, 'pb9', '16:50') && get(offSlots, 'p18', '15:00')?.greenFeeCents === 4000);

const bothOff = slots(compilePlan(withModes(['own', 'own', 'off'], ['own', 'own', 'off']), rounds), '2030-06-12');
check('off: with every round off at twilight, not even the 3:00 tee time is sold', !get(bothOff, 'p18', '15:00') && !get(bothOff, 'pb9', '15:00') && !!get(bothOff, 'p18', '14:50'));
const sameTw = withModes(['own', 'own', 'same']);
const sameRows = rowsOf(sameTw, 'pb9');
check('same: the period joins the earlier price in one row', sameRows.length === 2 && sameRows[1].startTime === '11:00' && sameRows[1].endTime === '17:00' && sameRows[1].greenFeeWeekday === 30, JSON.stringify(sameRows.map(r => [r.startTime, r.endTime, r.greenFeeWeekday])));
const sameSl = slots(compilePlan(sameTw, rounds), '2030-06-12');
check('same: golfers pay exactly the earlier price at twilight', get(sameSl, 'pb9', '15:00')?.greenFeeCents === 3000 && get(sameSl, 'pb9', '16:50')?.greenFeeCents === 3000 && get(sameSl, 'pb9', '14:50')?.greenFeeCents === 3000);
const edited = deepClone(sameTw); edited.usual.prices.pb9[1] = { ...edited.usual.prices.pb9[1], weekday: 28, cart: 11 };
const editedSl = slots(compilePlan(edited, rounds), '2030-06-12');
check('same: follows an edit to the earlier price (green fee and cart)', get(editedSl, 'pb9', '15:00')?.greenFeeCents === 2800 && get(editedSl, 'pb9', '15:00')?.cartFeeCents === 1100 && get(editedSl, 'pb9', '12:00')?.greenFeeCents === 2800);
// A stale copy sitting in a same cell never charges.
const stale = deepClone(sameTw); stale.usual.prices.pb9[2] = { ...stale.usual.prices.pb9[2], weekday: 1, mode: 'same' };
check('same: the cell\'s own numbers are never used', eq(compilePlan(stale, rounds), compilePlan(sameTw, rounds)));
const sameSame = withModes(['own', 'same', 'same']);
check('same, same: one row all day at the first price', rowsOf(sameSame, 'pb9').length === 1 && rowsOf(sameSame, 'pb9')[0].endTime === '17:00' && rowsOf(sameSame, 'pb9')[0].greenFeeWeekday === 35);
const offSame = withModes(['own', 'off', 'same']);
check('same right after off stays off', rowsOf(offSame, 'pb9').length === 1 && rowsOf(offSame, 'pb9')[0].endTime === '10:50');
const offOwn = withModes(['own', 'off', 'own']);
check('off in the middle, own price after', rowsOf(offOwn, 'pb9').map(r => `${r.startTime}-${r.endTime}:${r.greenFeeWeekday}`).join() === '07:00-10:50:35,15:00-17:00:25');
const everyMode = [offTw, sameTw, sameSame, offSame, offOwn, withModes(['own', 'same', 'off'], ['own', 'off', 'same'])];
check('no $0 row ever comes from a mode', everyMode.every(p => compilePlan(p, rounds).every(r => r.greenFeeWeekday > 0 && r.greenFeeWeekend > 0)));
check('the first column can\'t be same or off', checkPlan({ ...base, usual: { ...base.usual, prices: { ...base.usual.prices, pb9: [{ ...base.usual.prices.pb9[0], mode: 'same' }, ...base.usual.prices.pb9.slice(1)] } } }, rounds) !== null);
check('an unknown mode is refused', checkPlan({ ...base, usual: { ...base.usual, prices: { ...base.usual.prices, pb9: [base.usual.prices.pb9[0], { ...base.usual.prices.pb9[1], mode: 'skip' as never }, base.usual.prices.pb9[2]] } } }, rounds) !== null);

// Round trips: readPlan(compilePlan(plan)) is the plan.
const trip = (p: CoursePlan) => readPlan(compilePlan(p, rounds), rounds);
const pricesOf = (p: CoursePlan) => p.usual.prices;
for (const [name, p] of [['same', sameTw], ['same, same', sameSame], ['own, same', withModes(['own', 'own', 'own'], ['own', 'same', 'own'])], ['off then own', offOwn], ['off then own, other round same', withModes(['own', 'off', 'own'], ['own', 'own', 'same'])]] as const) {
  const t = trip(p);
  check(`round trip keeps the modes: ${name}`, eq(pricesOf(t).pb9, pricesOf(p).pb9) && eq(pricesOf(t).p18, pricesOf(p).p18) && eq(t.usual.changes, p.usual.changes), JSON.stringify(pricesOf(t).pb9.map(c => c.mode ?? 'own')));
  check(`round trip compiles to the same rows: ${name}`, eq(compilePlan(t, rounds), compilePlan(p, rounds)));
}
// A round not sold in the LAST period reads back as sold until its last tee before that period (the round's own end time): the same rows.
const tOff = trip(offTw);
check('round trip: not sold in the last period reads as the round ending one gap before it starts, same rows', tOff.rounds.find(r => r.key === 'pb9')?.to === '14:50' && eq(compilePlan(tOff, rounds), compilePlan(offTw, rounds)));
const mixed = withModes(['own', 'off', 'own'], ['own', 'own', 'same']);
check('round trip: off in the middle is off, and the whole mixed plan compiles to the same rows', trip(mixed).usual.prices.pb9[1].mode === 'off' && trip(mixed).usual.prices.p18[2].mode === 'same' && eq(compilePlan(trip(mixed), rounds), compilePlan(mixed, rounds)));
check('round trip of an old plan has no modes', [...Object.values(pricesOf(trip(base)))].every(cs => cs.every(c => c.mode === undefined)));
check('round trip: a round sold only from 3 PM is not marked off before it starts', trip(plan).usual.prices.pf9.every(c => !c.mode) && trip(plan).usual.prices.pb9.every(c => !c.mode));
// Editing the earlier price of a stored same plan, read back: still same.
const reread = trip(edited);
check('round trip after an edit: still same, at the edited price', reread.usual.prices.pb9[2].mode === 'same' && reread.usual.prices.pb9[2].weekday === 28);

// What the page does when a column is added: the shown round gets its own price there, every other round keeps its earlier one.
const colless: CoursePlan = { ...base, usual: { ...base.usual, changes: [], prices: { p18: [base.usual.prices.p18[0]], pb9: [base.usual.prices.pb9[0]], pf9: [base.usual.prices.pf9[0]] } } };
const added = ((p: CoursePlan, shown: string, col: number): CoursePlan => ({ ...p, usual: { ...p.usual, changes: [{ at: '15:00', name: null }],
  prices: Object.fromEntries(Object.entries(p.usual.prices).map(([k, cs]) => [k, syncModes([...cs.slice(0, col), k === shown ? withMode(cs[col - 1], undefined) : { ...cs[col - 1], mode: 'same' as const }, ...cs.slice(col)])])) } }))(colless, 'p18', 1);
check('a new column: the shown round has its own price, the others the earlier one', added.usual.prices.p18[1].mode === undefined && added.usual.prices.pb9[1].mode === 'same' && added.usual.prices.pf9[1].mode === 'same');
check('a new column checks out and charges the same as before for the others', checkPlan(added, rounds) === null && eq(rowsOf(added, 'pb9').map(r => [r.startTime, r.endTime, r.greenFeeWeekday]), [['07:00', '17:00', 35]]) && rowsOf(added, 'p18').length === 2);
check('…and the shown round is priced separately after it', rowsOf(added, 'p18')[1].startTime === '15:00' && rowsOf(added, 'p18')[1].greenFeeWeekday === 65);
check('…a new column read back keeps the same/own split', eq(pricesOf(trip(added)).pb9, pricesOf(added).pb9) && trip(added).usual.changes.length === 1);
// Weekend sets copy the usual week, modes included.
const split = { ...offOwn, different: [{ ...deepClone(offOwn.usual), days: [6, 0] }] };
check('a weekend set with modes round trips', eq(trip(split).different.map(d => d.prices.pb9), split.different.map(d => d.prices.pb9)));

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
