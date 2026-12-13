// SETUP-RATES (Cam 2026-12-12, "build the rates one too"; spec lanes/dashboard/setup-rates-mockup.html): the setup
// page "Rates and tee times" is ScheduleEditor's setup mode drawn as cards. Same plan, same saves as the old setup tabs.
// Pure + source guards. Run: npx tsx scripts/setup-rates-test.ts
import { readFileSync } from 'fs';
import { blankPlan, addPriceColumn, syncModes, withMode, compilePlan, normalizePlan, type DayPlan } from '../src/lib/course-plan';
let failed = 0;
const check = (label: string, ok: boolean, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !info ? '' : ' — ' + info}`); if (!ok) failed++; };
const read = (f: string) => readFileSync(f, 'utf8');
const editor = read('src/components/dashboard/schedule/ScheduleEditor.tsx');
const hp = read('src/components/dashboard/schedule/HoursPrices.tsx');
const br = read('src/components/dashboard/schedule/BookableRounds.tsx');
const cd = read('src/components/dashboard/schedule/ClosedDays.tsx');
const setupBody = editor.slice(editor.indexOf('const setupBody = ('), editor.indexOf('const body = ('));
const setupHp = hp.slice(hp.indexOf('  if (setup) {'), hp.indexOf("<CardHead title=\"Hours and prices\""));

// The page: the cards in the mockup's order, nothing the old setup tabs hid.
const order = ['Your tee sheet', '<BookableRounds setup', '<HoursPrices setup', '<ClosedDays setup'].map(x => setupBody.indexOf(x));
check('setup cards in order: Your tee sheet, What golfers can book, the sets of days and More prices, Closed days', order.every((n, i) => n > 0 && (i === 0 || n > order[i - 1])), order.join());
check('setup: no Promotions, Demand pricing, last-minute deals or tabs', !/Promotions|DemandLocked|LastMinuteDeals|SlidingTabs/.test(setupBody));
check('setup: member and resident rows never show', setupBody.includes('showMember={false} showResident={false}'));
check('setup: one save — the pill opens the preview (review), Undo goes back to what was saved', setupBody.includes('onClick={review}') && setupBody.includes('setPlan(saved ? JSON.parse(saved) : plan)'));
check('the save itself is unchanged: PUT /api/operator/schedule with normalizePlan, then onSaved', editor.includes("const sent = normalizePlan(plan);") && editor.includes("dfetch<Row[]>('/api/operator/schedule', { method: 'PUT', body: JSON.stringify({ coursePlan: sent }) })") && editor.includes('setup?.onSaved?.();'));
check('setup: the frame still hears about unsaved changes', editor.includes('useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);'));
check('setup: rounds and closed days use their own saves (the same functions as the Schedule page)', setupBody.includes('saveRound={saveRound} addRound={addRound}') && setupBody.includes('saveRules={saveRules}') && setupBody.includes('reload={loadBlackouts}'));
check('BookableRounds and ClosedDays: one pop-up for both layouts', br.includes('const popup = draft && (') && (br.match(/\{popup\}/g) ?? []).length === 2 && (cd.match(/<Popup /g) ?? []).length === 2);

// Prices: both layouts write through one helper, so a box writes the same PriceCell keys on both pages.
check('one price-field helper for both layouts', hp.includes('const fieldsFor = (i: number, d: DayPlan, key: string, who = \'\') =>') && hp.includes('const { pair, walk } = fieldsFor(i, d, round.key);') && setupHp.includes('fieldsFor(i, d, sale.key, `${label}, `)'));
check('setup: Closed on these days only for sets other than the usual week (as the old editor)', setupHp.includes('{i > 0 && (\n            <QRow label="Closed on these days">'));
check('setup: the first column offers "Not sold then" only when it reads back not sold (TIME-PRICE-ROUNDS)', setupHp.includes("const chooser = (col > 0 && names.length > 1) || mode === 'off' ? ("));
check('a new time-of-day price gives its own price to the round on screen, the first sold one in setup (as the old setup editor)', hp.includes('const onScreen = round?.key;') && hp.includes('const shown = onScreen;') && !/onScreen = setup/.test(hp));
check('setup: senior and junior rows hide again only while none is set', setupHp.includes('disabled={!canEdit || (showAges && (agesSet || !onHideAges))}') && setupBody.includes('onHideAges={storedAges ? undefined : () => setAddAges(false)}'));
check('setup: a "Same as before" period says the price it sells at', setupHp.includes('Same price as ${names[col - 1]}: ${samePrice(cells[col])}'));

// The plan rule behind "the round on screen": one round, Early bird to 8:00, then $40 typed in the Early bird box.
const rounds = [{ key: '', label: 'Tee times', holes: 18 }];
const p = blankPlan(rounds);
const set = (d: DayPlan, col: number, patch: object): DayPlan => ({ ...d, prices: { ...d.prices, '': syncModes(d.prices[''].map((c, j) => (j === col ? { ...c, ...patch } : c))) } });
const early = set({ ...addPriceColumn(p.usual, '08:00', null, '').day, firstName: 'Early bird' }, 0, { weekday: 40, weekend: 40 });
const rows = compilePlan(normalizePlan({ ...p, usual: early }), rounds);
check('Early bird on the round on screen: $40 until 8:00, the earlier price after (not the whole day at $40)', rows.length === 2 && rows.some(r => r.greenFeeWeekday === 40 && r.endTime <= '08:08') && rows.some(r => r.greenFeeWeekday !== 40), JSON.stringify(rows.map(r => [r.startTime, r.endTime, r.greenFeeWeekday])));
// The first column can't be taken off sale from setup; this is what that would have done (Twilight lost with it).
const two = addPriceColumn(p.usual, '15:00', null, undefined).day;
const offOn = syncModes(syncModes(two.prices[''].map((c, j) => (j === 0 ? withMode(c, 'off') : c))).map((c, j) => (j === 0 ? withMode(c, undefined) : c)));
check('why the first-column guard matters: off then own leaves a "same" twilight off sale', offOn[1].mode === 'off');

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nsetup-rates: all passed');
