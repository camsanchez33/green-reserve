// W2-6 Schedule simplification: the course plan (open hours · rounds · one
// price table) and the rows it is stored as. Pure. Run: npx tsx scripts/course-plan-test.ts
import { setRoundSale, checkRows, compilePlan, readPlan, checkPlan, blankPlan, columnNames, autoName, snap, emptyCell, type CoursePlan, type PlanRound } from '../src/lib/course-plan';
import assert from 'node:assert/strict';
import { syncModes, withMode, addPriceColumn, removePriceColumn, normalizePlan, savedPlanFor, readPlanKept } from '../src/lib/course-plan';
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
// …and says so: the control shows "Not sold then", never "Same" over a period that sells nothing.
check('same right after off IS off (syncModes), so the page shows Not sold then', offSame.usual.prices.pb9.map(c => c.mode ?? 'own').join() === 'own,off,off');
const rawOffSame: CoursePlan = { ...base, usual: { ...base.usual, prices: { ...base.usual.prices, pb9: [base.usual.prices.pb9[0], { ...base.usual.prices.pb9[1], mode: 'off' }, { ...base.usual.prices.pb9[2], mode: 'same' }] } } };
check('a plan sent with same after off compiles to the same rows and is kept as off', eq(compilePlan(rawOffSame, rounds), compilePlan(offSame, rounds)) && normalizePlan(rawOffSame).usual.prices.pb9[2].mode === 'off');
check('off, then own, then same: the last keeps the own price before it', syncModes([cellN(1, 1, 1), { ...cellN(2, 2, 2), mode: 'off' }, cellN(3, 3, 3), { ...cellN(4, 4, 4), mode: 'same' }]).map(c => `${c.mode ?? 'own'}:${c.weekday}`).join() === 'own:1,off:1,own:3,same:3');
// Review defect 1: "same" after an own-price column that lies outside the round's sold window still sells, at that price.
const f9late: CoursePlan = { rounds: [{ key: 'p18', on: true, from: null, to: null }, { key: 'pf9', on: true, from: '15:00', to: null }, { key: 'pb9', on: false, from: null, to: null }],
  usual: { days: [], closed: false, first: '07:00', last: '17:00', interval: 10, firstName: null, changes: [], prices: { p18: [cellN(65, 85, 20)], pf9: [cellN(30, 35, 12)] } }, different: [] };
const f9col: CoursePlan = { ...f9late, usual: addPriceColumn(f9late.usual, '15:00', null, 'p18').day };
const f9before = slots(compilePlan(f9late, rounds), '2030-06-12'), f9after = slots(compilePlan(f9col, rounds), '2030-06-12');
check('front 9 sold from 3 PM keeps all 13 of its times when 18 holes gets a twilight column', [...f9before.keys()].filter(k => k.startsWith('pf9')).length === 13 && [...f9before.keys()].filter(k => k.startsWith('pf9')).every(k => f9after.get(k)?.greenFeeCents === 3000), JSON.stringify(rowsOf(f9col, 'pf9')));
check('…also when it starts part-way into the new column, and two columns later', rowsOf({ ...f9col, rounds: f9col.rounds.map(r => r.key === 'pf9' ? { ...r, from: '15:30' } : r) }, 'pf9').map(r => `${r.startTime}-${r.endTime}:${r.greenFeeWeekday}`).join() === '15:30-17:00:30'
  && rowsOf({ ...f9late, rounds: f9late.rounds.map(r => r.key === 'pf9' ? { ...r, from: '12:00' } : r), usual: { ...f9late.usual, changes: [{ at: '11:00', name: null }, { at: '15:00', name: null }], prices: { p18: [cellN(65, 85, 20), cellN(55, 75, 20), cellN(40, 50, 15)], pf9: syncModes([cellN(30, 35, 12), { ...cellN(0, 0, 0), mode: 'same' }, { ...cellN(0, 0, 0), mode: 'same' }]) } } }, 'pf9').map(r => `${r.startTime}-${r.endTime}:${r.greenFeeWeekday}`).join() === '12:00-17:00:30');
const offOwn = withModes(['own', 'off', 'own']);
check('off in the middle, own price after', rowsOf(offOwn, 'pb9').map(r => `${r.startTime}-${r.endTime}:${r.greenFeeWeekday}`).join() === '07:00-10:50:35,15:00-17:00:25');
const everyMode = [offTw, sameTw, sameSame, offSame, offOwn, withModes(['own', 'same', 'off'], ['own', 'off', 'same'])];
check('no $0 row ever comes from a mode', everyMode.every(p => compilePlan(p, rounds).every(r => r.greenFeeWeekday > 0 && r.greenFeeWeekend > 0)));
check('the first column can\'t be same', checkPlan({ ...base, usual: { ...base.usual, prices: { ...base.usual.prices, pb9: [{ ...base.usual.prices.pb9[0], mode: 'same' }, ...base.usual.prices.pb9.slice(1)] } } }, rounds) !== null);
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

// What the page does when a column is added (HoursPrices calls addPriceColumn): the shown round gets its own price
// there, every other round keeps its earlier one.
const colless: CoursePlan = { ...base, usual: { ...base.usual, changes: [], prices: { p18: [base.usual.prices.p18[0]], pb9: [base.usual.prices.pb9[0]], pf9: [base.usual.prices.pf9[0]] } } };
const addedCol = addPriceColumn(colless.usual, '15:00', null, 'p18');
const added: CoursePlan = { ...colless, usual: addedCol.day };
check('a new column: the shown round has its own price, the others the earlier one', addedCol.col === 1 && added.usual.changes.length === 1 && added.usual.prices.p18[1].mode === undefined && added.usual.prices.pb9[1].mode === 'same' && added.usual.prices.pf9[1].mode === 'same');
check('a new column checks out and charges the same as before for the others', checkPlan(added, rounds) === null && eq(rowsOf(added, 'pb9').map(r => [r.startTime, r.endTime, r.greenFeeWeekday]), [['07:00', '17:00', 35]]) && rowsOf(added, 'p18').length === 2);
check('…and the shown round is priced separately after it', rowsOf(added, 'p18')[1].startTime === '15:00' && rowsOf(added, 'p18')[1].greenFeeWeekday === 65);
check('…a new column read back keeps the same/own split', eq(pricesOf(trip(added)).pb9, pricesOf(added).pb9) && trip(added).usual.changes.length === 1);
const earlier = addPriceColumn(added.usual, '11:00', 'Lunch', 'pb9');
check('a column added before another lands in time order, with its name, and the later column keeps its modes', earlier.col === 1 && earlier.day.changes.map(c => `${c.at}:${c.name}`).join() === '11:00:Lunch,15:00:null' && earlier.day.prices.pb9.map(c => c.mode ?? 'own').join() === 'own,own,same' && earlier.day.prices.p18.map(c => c.mode ?? 'own').join() === 'own,same,own');
const splitOff = addPriceColumn(offTw.usual, '16:00', null, 'p18');
check('a new column inside a period a round is not sold in: that round stays not sold, it does not go on sale', splitOff.day.prices.pb9.map(c => c.mode ?? 'own').join() === 'own,own,off,off' && eq(rowsOf({ ...offTw, usual: splitOff.day }, 'pb9'), rowsOf(offTw, 'pb9')));
const splitShown = addPriceColumn(offTw.usual, '16:00', null, 'pb9');
check('a new column inside a period the round ON SCREEN is not sold in: it stays not sold too', splitShown.day.prices.pb9.map(c => c.mode ?? 'own').join() === 'own,own,off,off' && eq(rowsOf({ ...offTw, usual: splitShown.day }, 'pb9'), rowsOf(offTw, 'pb9')) && splitShown.day.prices.p18.map(c => c.mode ?? 'own').join() === 'own,own,own,same');
const splitShownSold = addPriceColumn(offTw.usual, '13:00', null, 'pb9');
check('…and where it is sold, the round on screen gets its own price, a copy of the column it splits', splitShownSold.day.prices.pb9.map(c => c.mode ?? 'own').join() === 'own,own,own,off' && splitShownSold.day.prices.pb9[2].weekday === 30);

// The saved plan (CourseSchedulePlan): read back with it, a plan is exactly the plan that was saved.
const keep = (p: CoursePlan) => { const n = normalizePlan(p); const rws = compilePlan(n, rounds); return { n, rws, back: readPlan(rws.map(r => ({ ...r })), rounds, JSON.parse(JSON.stringify(n))) }; };
// Review defect 2: "not sold" in one set of days must not leak into the other.
const wkOff: CoursePlan = { ...offTw, different: [{ ...deepClone(base.usual), days: [6, 0] }] };
const weOff: CoursePlan = { ...base, different: [{ ...deepClone(offTw.usual), days: [6, 0] }] };
for (const [name, p] of [['weekdays not sold at twilight, weekends sold', wkOff], ['weekends not sold at twilight, weekdays sold', weOff]] as const) {
  const k = keep(p);
  check(`two sets, ${name}: read back exactly as saved, no round window invented`, eq(k.back, k.n) && k.back.rounds.every(r => r.to === null));
  check(`two sets, ${name}: reload and save sells the same tee times at the same prices`, eq(compilePlan(k.back, rounds), k.rws) && ['2030-06-12', '2030-06-15'].every(day => eq([...slots(compilePlan(k.back, rounds), day)], [...slots(k.rws, day)])));
}
// Review defect 3: a lunch closure — a column where every round is same or off.
const lunch = withModes(['own', 'off', 'own'], ['own', 'same', 'own']);
const kl = keep(lunch);
check('a column where every round is same or off is still there on read-back, the off round still off', kl.back.usual.changes.length === 2 && kl.back.usual.prices.pb9[1].mode === 'off' && kl.back.usual.prices.p18[1].mode === 'same' && eq(kl.back, kl.n) && eq(compilePlan(kl.back, rounds), kl.rws));
const kt = keep(withModes(['own', 'own', 'off'], ['own', 'own', 'same']));
check('…and so is a last column like it', kt.back.usual.changes.length === 2 && kt.back.usual.prices.pb9[2].mode === 'off' && eq(compilePlan(kt.back, rounds), kt.rws));
// The saved plan is only used while it is the plan of the rows.
const kb = keep(wkOff);
check('no saved plan: the rows are read on their own, as before', eq(readPlan(kb.rws, rounds), readPlan(kb.rws, rounds, null)) && savedPlanFor(null, kb.rws, rounds) === null);
const repriced = kb.rws.map(r => r.productId === 'pb9' && r.startTime === '07:00' && r.daysOfWeek.length === 5 ? { ...r, greenFeeWeekday: 33, cartFee: 9, cartFeeWeekend: 9, walkingAllowed: false } : { ...r });
const afterPrice = readPlan(repriced, rounds, kb.n);
check('a price changed on a row elsewhere: the saved plan takes the new price and keeps every mode', afterPrice.usual.prices.pb9[0].weekday === 33 && afterPrice.usual.prices.pb9[0].walk === false && afterPrice.usual.prices.pb9[2].mode === 'off' && afterPrice.different[0].prices.pb9[2].mode === undefined
  && eq(compilePlan(afterPrice, rounds).map(r => JSON.stringify(r)).sort(), repriced.map(r => JSON.stringify(r)).sort()));
const moved = kb.rws.map(r => r.productId === 'pb9' && r.startTime === '07:00' && r.daysOfWeek.length === 5 ? { ...r, startTime: '08:00' } : { ...r });
check('tee times moved or removed elsewhere: the kept plan is no longer the plan of the rows as a whole', savedPlanFor(kb.n, moved, rounds) === null && savedPlanFor(kb.n, kb.rws.slice(1), rounds) === null);
// Re-review: a change to one row elsewhere must never touch another set of days, or another round.
// kb: weekdays, back 9 not sold at twilight; weekends, everything its own price.
const weekendTw = (r: { productId: string | null; daysOfWeek: number[]; startTime: string }) => r.productId === 'p18' && r.daysOfWeek.length === 2 && r.startTime === '15:00';
const outside = (label: string, change: (r: (typeof kb.rws)[number]) => Partial<(typeof kb.rws)[number]> & { active?: boolean }, also: (p: CoursePlan) => boolean) => {
  const rs = kb.rws.map(r => (weekendTw(r) ? { ...r, ...change(r) } : { ...r })) as typeof kb.rws;
  const got = readPlanKept(rs, rounds, kb.n);
  const live = rs.filter(r => (r as { active: boolean }).active);
  const next = compilePlan(got.plan, rounds);
  check(`${label}: the weekday set reads back exactly as kept, back 9 still not sold at twilight`, eq(got.plan.usual, kb.n.usual) && got.plan.usual.prices.pb9[2].mode === 'off' && eq(got.plan.rounds, kb.n.rounds));
  check(`${label}: a save sells the same weekday tee times, and the same weekend back 9`, eq([...slots(next, '2030-06-12')], [...slots(live, '2030-06-12')]) && eq(next.filter(r => r.productId === 'pb9').map(r => ({ ...r, tierName: '' })), kb.rws.filter(r => r.productId === 'pb9').map(r => ({ ...r, tierName: '' }))));
  check(`${label}: ${also.name || 'the weekend set'}`, also(got.plan) && got.setAside === (label !== 'renamed'), JSON.stringify(got.plan.different[0].prices.p18.map(c => `${c.mode ?? 'own'}:${c.weekday}`)));
};
outside('last tee moved', () => ({ endTime: '17:30' }), p => p.different[0].prices.p18.map(c => c.mode ?? 'own').join() === 'own,own,own' && p.different[0].last === '17:00');
outside('paused', () => ({ active: false as never }), p => p.different[0].prices.p18.map(c => c.mode ?? 'own').join() === 'own,own,off');
outside('first tee moved', () => ({ startTime: '15:30' }), p => p.different[0].prices.p18.map(c => c.mode ?? 'own').join() === 'own,own,own');
outside('gap changed', () => ({ intervalMinutes: 12 }), p => p.different[0].interval === 10);
outside('days changed', () => ({ daysOfWeek: [6] }), p => p.different[0].prices.p18[2].mode === 'off' && p.different[0].days.join() === '6,0');
outside('renamed', () => ({ tierName: 'Sunset' }), p => p.different[0].changes[1].name === 'Sunset' && eq(p.different[0].prices, kb.n.different[0].prices) && compilePlan(p, rounds).filter(r => r.daysOfWeek.length === 2 && r.startTime === '15:00').every(r => r.tierName === 'Sunset'));
check('a rename alone is still the kept plan, with the name on its column', savedPlanFor(kb.n, kb.rws.map(r => (weekendTw(r) ? { ...r, tierName: 'Sunset' } : { ...r })), rounds)?.different[0].changes[1].name === 'Sunset');
check('nothing changed elsewhere, or no kept plan: nothing is said', !readPlanKept(kb.rws, rounds, kb.n).setAside && !readPlanKept(kb.rws, rounds).setAside && !readPlanKept(repriced, rounds, kb.n).setAside);
check('a kept plan that fits none of the rows is set aside whole, and the page says so', readPlanKept(kb.rws.map(r => ({ ...r, startTime: '06:00' })), rounds, kb.n).setAside && eq(readPlan(kb.rws.map(r => ({ ...r, startTime: '06:00' })), rounds, kb.n), readPlan(kb.rws.map(r => ({ ...r, startTime: '06:00' })), rounds)));
// Re-review 2: a row moved part-way into a period the kept plan has as "not sold then" never puts the rest of it on sale.
const league: CoursePlan = { ...withModes(['own', 'same', 'same'], ['own', 'off', 'own']), different: [{ ...deepClone(base.usual), days: [6, 0] }] };
const lg = keep(league);
const wkRow = (key: string, start: string) => (r: { productId: string | null; daysOfWeek: number[]; startTime: string }) => r.productId === key && r.daysOfWeek.length === 5 && r.startTime === start;
const sellsOnly = (rs: typeof lg.rws, label: string) => {
  const got = readPlanKept(rs, rounds, lg.n);
  const next = slots(compilePlan(normalizePlan(got.plan), rounds), '2030-06-12'), had = slots(lg.rws, '2030-06-12'), nowS = slots(rs.filter(r => (r as { active: boolean }).active), '2030-06-12');
  check(`${label}: a save sells nothing that neither the kept plan nor the rows sold, and the page says times were changed`, got.setAside && [...next.keys()].every(k => had.has(k) || nowS.has(k)), [...next.keys()].filter(k => !had.has(k) && !nowS.has(k)).join(' '));
  return got.plan;
};
const early = sellsOnly(lg.rws.map(r => (wkRow('p18', '15:00')(r) ? { ...r, startTime: '14:30' } : { ...r })), 'first tee moved earlier into a not-sold period');
check('…the not-sold period is still not sold', early.usual.prices.p18.map(c => c.mode ?? 'own').join() === 'own,off,own');
const late = sellsOnly(keep(wkOff).rws.map(r => (wkRow('pb9', '11:00')(r) ? { ...r, endTime: '16:00' } : { ...r })), 'last tee moved later into a not-sold period');
void late;
const whole = readPlanKept(lg.rws.map(r => (wkRow('p18', '15:00')(r) ? { ...r, startTime: '11:00' } : wkRow('p18', '07:00')(r) ? { ...r, endTime: '11:00' } : { ...r })), rounds, lg.n).plan;
check('a not-sold period the rows now sell every tee time of reads as sold', whole.usual.prices.p18[1].mode !== 'off' && rowsOf(whole, 'p18').filter(r => r.daysOfWeek.length === 5).some(r => r.startTime === '11:00'));
// The first column is a price or "not sold" — a round the rows don't sell at the start of the day, or on those days at all.
const firstOff = withModes(['off', 'own', 'own']);
check('first column not sold: checks out, no row for it, the round starts at the next column', checkPlan(firstOff, rounds) === null && firstOff.usual.prices.pb9[0].mode === 'off' && rowsOf(firstOff, 'pb9').map(r => `${r.startTime}-${r.endTime}:${r.greenFeeWeekday}`).join() === '11:00-15:00:30,15:00-17:00:25');
check('first column not sold, then same: not sold either', withModes(['off', 'same', 'own']).usual.prices.pb9.map(c => c.mode ?? 'own').join() === 'off,off,own');
check('first column not sold reads back as saved', eq(keep(firstOff).back, keep(firstOff).n));
const pausedFirst = sellsOnly(lg.rws.map(r => (wkRow('p18', '07:00')(r) ? { ...r, active: false as never } : { ...r })), 'the first row of the day paused');
check('…that round is not sold in the first period, and a save changes no tee time', pausedFirst.usual.prices.p18[0].mode === 'off' && eq([...slots(compilePlan(pausedFirst, rounds), '2030-06-12')], [...slots(lg.rws.filter(r => !wkRow('p18', '07:00')(r)), '2030-06-12')]));
// Re-review 2 (4): a round whose only row on some days was paused elsewhere must never read back as a $0 price on sale.
const oneCol = (days: number[]) => ({ days, closed: false, first: '07:00', last: '17:00', interval: 10, firstName: null, changes: [], prices: { p18: [cellN(65, 85, 20)], pb9: [cellN(35, 45, 12)] } });
const onePlan = normalizePlan({ rounds: [{ key: 'p18', on: true, from: null, to: null }, { key: 'pb9', on: true, from: null, to: null }, { key: 'pf9', on: false, from: null, to: null }], usual: oneCol([]), different: [oneCol([6, 0])] });
const oneRows = compilePlan(onePlan, rounds).map(r => ({ ...r, active: !(r.productId === 'p18' && r.daysOfWeek.length === 5) }));
for (const [label, kept] of [['no kept plan', undefined], ['a kept plan', onePlan]] as const) {
  const got = readPlanKept(oneRows, rounds, kept);
  const next = compilePlan(normalizePlan(got.plan), rounds);
  check(`one All day column, the weekday 18-hole row paused elsewhere, ${label}: read as not sold on weekdays, still sold on weekends`, checkPlan(got.plan, rounds) === null && got.plan.usual.prices.p18[0].mode === 'off' && got.plan.usual.prices.p18[0].weekday === 65 && got.plan.different[0].prices.p18[0].mode === undefined);
  check(`…${label}: a save writes no $0 row and changes no tee time`, next.every(r => r.greenFeeWeekday > 0 && r.greenFeeWeekend > 0) && ['2030-06-12', '2030-06-15'].every(day => eq([...slots(next, day)], [...slots(oneRows.filter(r => r.active) as never, day)])));
}

// Removing a column: a round's later "same" that kept the removed price, after a period it is not sold in, is not sold now.
const gone = removePriceColumn({ ...base.usual, changes: [...base.usual.changes, { at: '16:00', name: null }], prices: { p18: [cellN(65, 85, 20), cellN(55, 75, 20), cellN(40, 50, 15), cellN(30, 40, 15)], pb9: syncModes([cellN(35, 45, 12), { ...cellN(0, 0, 0), mode: 'off' }, cellN(25, 30, 10), { ...cellN(0, 0, 0), mode: 'same' }]) } }, 2);
check('a column removed: the round whose later "same" lost its price is named, from the removed period on, and is not sold then', eq(gone.nowOff, [{ key: 'pb9', from: '15:00', to: null }]) && gone.nowOn.length === 0 && gone.day.prices.pb9.map(c => c.mode ?? 'own').join() === 'own,off,off' && gone.day.changes.map(c => c.at).join() === '11:00,16:00' && gone.day.prices.p18.length === 3);
check('a column removed where every round keeps selling: no round is named', removePriceColumn(sameTw.usual, 1).nowOff.length === 0 && removePriceColumn(sameTw.usual, 1).nowOn.length === 0 && removePriceColumn(base.usual, 1).nowOn.length === 0 && removePriceColumn(base.usual, 2).nowOff.length === 0);
// Review 2026-12-07: taking one column out must never quietly change what another round sells.
// 18 holes own price morning, midday, twilight; Back 9 morning $35, midday not sold, twilight $25.
const b9mid = withModes(['own', 'off', 'own']);
const dropMid = removePriceColumn(b9mid.usual, 1, b9mid.rounds);
check('midday removed while Back 9 is not sold then: Back 9 would go on sale 11:00 to 3:00 at its morning price, so it is named (the page refuses)', eq(dropMid.nowOn, [{ key: 'pb9', from: '11:00', to: '15:00' }]) && dropMid.nowOff.length === 0
  && rowsOf({ ...b9mid, usual: dropMid.day }, 'pb9').some(r => r.startTime <= '11:00' && r.endTime >= '14:50'), JSON.stringify(dropMid));
const dropTw = removePriceColumn(b9mid.usual, 2, b9mid.rounds);
check('twilight removed while Back 9 is not sold at midday: Back 9 stops being sold after 3:00 and is named', eq(dropTw.nowOff, [{ key: 'pb9', from: '15:00', to: null }]) && dropTw.nowOn.length === 0 && rowsOf({ ...b9mid, usual: dropTw.day }, 'pb9').every(r => r.endTime <= '11:00'));
const dropOffTw = removePriceColumn(offTw.usual, 2, offTw.rounds);
check('twilight removed where Back 9 is not sold at twilight: it would go on sale after 3:00, so it is named', eq(dropOffTw.nowOn, [{ key: 'pb9', from: '15:00', to: null }]) && dropOffTw.nowOff.length === 0);
const lateB9 = { ...b9mid, rounds: b9mid.rounds.map(r => (r.key === 'pb9' ? { ...r, to: '10:00' } : r)) };
check('a period outside the round\'s hours is no change: Back 9 sold only until 10:00 is not named when midday or twilight goes', removePriceColumn(lateB9.usual, 1, lateB9.rounds).nowOn.length === 0 && removePriceColumn(lateB9.usual, 2, lateB9.rounds).nowOff.length === 0);
check('the round on screen is named too (the page refuses whichever round would go on sale)', eq(removePriceColumn(withModes(['own', 'own', 'own'], ['own', 'off', 'own']).usual, 1, base.rounds).nowOn, [{ key: 'p18', from: '11:00', to: '15:00' }]));
// Coordinator 2026-12-07: a column removed changes another round's price there; that is named too (the note, no refusal).
const prOf = (x: ReturnType<typeof removePriceColumn>) => x.newPrice.map(c => `${c.key}:${c.from}-${c.to}:${c.was.weekday}>${c.now.weekday}`).join();
const dropTwBase = removePriceColumn(base.usual, 2, base.rounds);
check('twilight removed while viewing 18 holes: Back 9 3:00–5:00 goes from $25 to its midday $30, and is named', prOf(dropTwBase) === 'p18:15:00-null:40>55,pb9:15:00-null:25>30,pf9:15:00-null:25>30' && dropTwBase.nowOn.length === 0 && dropTwBase.nowOff.length === 0, prOf(dropTwBase));
const b9same = withModes(['own', 'same', 'own']);
check('…where Back 9 kept its morning price at midday, it goes from $25 to $35', prOf(removePriceColumn(b9same.usual, 2, b9same.rounds)).includes('pb9:15:00-null:25>35'));
check('…a column whose price a later "same" kept: the whole stretch is one change', prOf(removePriceColumn(withModes(['own', 'own', 'same']).usual, 1, base.rounds)).includes('pb9:11:00-null:30>35'));
check('no price change where the round already kept the earlier price, nor outside its hours, nor where it is not sold', prOf(removePriceColumn(sameTw.usual, 2, sameTw.rounds)).split(',').every(x => !x.startsWith('pb9')) && prOf(removePriceColumn(lateB9.usual, 2, lateB9.rounds)).split(',').every(x => !x.startsWith('pb9')) && prOf(dropTw).split(',').every(x => !x.startsWith('pb9')));
check('the price change carries no mode', dropTwBase.newPrice.every(c => c.was.mode === undefined && c.now.mode === undefined));
check('a paused row is not the saved plan either', savedPlanFor(kb.n, kb.rws.map((r, i) => ({ ...r, active: i !== 0 })), rounds) === null);
check('a saved plan that is not a plan is ignored', eq(readPlan(kb.rws, rounds, { rounds: 'x' }), readPlan(kb.rws, rounds)) && eq(readPlan(kb.rws, rounds, 'junk'), readPlan(kb.rws, rounds)) && eq(readPlan(kb.rws, rounds, { rounds: [], usual: {}, different: [] }), readPlan(kb.rws, rounds)));
const fourth: PlanRound = { key: 'pnew', label: 'Par 3', holes: 9 };
const withNew = readPlan(kb.rws, [...rounds, fourth], kb.n);
check('a round added since: the saved plan still reads, the new round off', withNew.rounds.find(r => r.key === 'pnew')?.on === false && withNew.usual.prices.pb9[2].mode === 'off' && eq(compilePlan(withNew, [...rounds, fourth]), kb.rws));
check('the plan is kept without anything a plan does not have', !('junk' in normalizePlan({ ...base, junk: 1 } as never)) && !('junk' in normalizePlan({ ...base, usual: { ...base.usual, prices: { ...base.usual.prices, p18: base.usual.prices.p18.map(c => ({ ...c, junk: 1 })) } } } as never).usual.prices.p18[0]));
// A plan with no modes at all (every plan before TIME-PRICE-ROUNDS) is kept and read back untouched.
check('an old mode-less plan is kept and read back as it is', eq(keep(plan).back, normalizePlan(plan)) && eq(keep(plan).rws, compilePlan(plan, rounds)));

// Weekend sets copy the usual week, modes included.
const split = { ...offOwn, different: [{ ...deepClone(offOwn.usual), days: [6, 0] }] };
check('a weekend set with modes round trips', eq(trip(split).different.map(d => d.prices.pb9), split.different.map(d => d.prices.pb9)));

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
