// Setup layout: the setup-only rows send the same request bodies as the Settings components they replace in setup,
// and keep to the approved mockup's rules. Each pair below is (the Settings component's body, the setup row's body).
import { readFileSync } from 'fs';
import { makeGate } from '../src/components/dashboard/setup/SetupRows';
let fails = 0;
const ok = (n: string, c: boolean) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fails++; };
const r = (p: string) => readFileSync(p, 'utf8');
const d = 'src/components/dashboard/';
const set = (f: string) => r(d + 'setup/' + f), st = (f: string) => r(d + 'settings/' + f);
const cancel = set('CancelPage.tsx'), pay = st('PaymentsArea.tsx'), basics = set('BasicsPage.tsx'), course = st('CourseArea.tsx');
const holes = set('HolesRows.tsx'), tab = r(d + 'CourseLayoutTab.tsx'), range = set('RangeRows.tsx'), rangeOld = st('RangeBuckets.tsx');
const same = (n: string, setup: string, old: string, a: string, b: string) => ok(n, setup.includes(a) && old.includes(b));

// Cancellation policy (PATCH /api/operator/settings through ctx.save)
same('fee body: fee, basis, late timing', cancel, pay,
  "[fee]: o ? Number(a) || 0 : 0, [basis]: bb, ...(timing && o ? { lateFeeTiming: t } : {})",
  "[fee]: on ? Number(amt) || 0 : 0, [basis]: b, ...(fee === 'lateCancellationFee' && on ? { lateFeeTiming: timing } : {})");
same('card: none zeroes both fees', cancel, pay, 'run({ lateCancellationFee: 0, noShowFee: 0 })', 'ctx.save({ lateCancellationFee: 0, noShowFee: 0 })');
same('card: ask turns on a $10 late fee', cancel, pay, 'run({ lateCancellationFee: 10 })', 'ctx.save({ lateCancellationFee: 10 })');
same('late fee default 10, no-show 20', cancel, pay, 'dflt={10}', 'dflt={10}');
ok('no-show default 20', cancel.includes('dflt={20}') && pay.includes('dflt={20}'));
same('mark no-shows earlier', cancel, pay, '{ autoNoShowMinutes: v ? num(m) : null }', '{ autoNoShowMinutes: on ? num(m) : null }');
same('repeat no-shows on', cancel, pay, '{ onlineBlockNoShows: num(a), onlineBlockLateCancels: num(b), onlineBlockMonths: num(c) ?? 12 }', '{ onlineBlockNoShows: num(ns), onlineBlockLateCancels: num(lc), onlineBlockMonths: num(mo) ?? 12 }');
same('repeat no-shows off', cancel, pay, '{ onlineBlockNoShows: null, onlineBlockLateCancels: null }', '{ onlineBlockNoShows: null, onlineBlockLateCancels: null }');
ok('free cancellation, check-in and rain fields', ['cancellationHours', 'checkInWindowHours', 'rainCheckPolicy'].every(f => cancel.includes(`field="${f}"`) && pay.includes(`field="${f}"`)));
ok('numbers go as num(), text as text', cancel.includes('{ [field]: numeric ? num(v) : v }'));
ok('golfer wording is describePolicy() only (termsOf)', cancel.includes("termsOf(f)") && cancel.includes('t.lines.map') && pay.includes('t.lines.map'));
ok('late-fee timings come from LATE_FEE_TIMINGS', cancel.includes('LATE_FEE_TIMINGS.map(t => ({ key: t.key, label: t.label }))'));

// Course basics
same('single field saves send only that field', basics, st('ui.tsx'), 'ctx.save({ [field]: v })', 'ctx.save({ [field]: conv(v) })');
same('address: four parts together', basics, course, 'ctx.save(taxMoves && confirmed ? { ...a, confirmTaxAddress: taxAddressKey(a.state, a.zipCode) } : a)', 'ctx.save(taxMoves && agreed ? { ...a, confirmTaxAddress: taxAddressKey(a.state, a.zipCode) } : a)');
same('address: same four field names', basics, course, 'address: s(f.address), city: s(f.city), state: s(f.state).toUpperCase(), zipCode: s(f.zipCode)', 'address: s(f.address), city: s(f.city), state: s(f.state).toUpperCase(), zipCode: s(f.zipCode)');
same('time zone saves { timezone }', basics, course, 'ctx.save({ timezone: e.target.value })', 'ctx.save({ [field]: v })');
same('driving range uses amenityPatch', basics, course, 'amenityPatch({ ...amen, range: next })', 'ctx.save(amenityPatch(a))');
ok('time zone labels as Settings', basics.includes('`${z.label} — ${z.id}`') && course.includes('`${z.label} — ${z.id}`'));

// Holes and tees
same('course shape body', holes, tab, "{ shape: shapeKey, names, par: Number(p), rounds: rounds.map(r => ({ key: r.key, on: isOn(r.key), label: pickOf(r.key)?.label || undefined })) }", "shape: shapeKey, names, par: Number(p),\n    rounds: rounds.map(r => ({ key: r.key, on: isOn(r.key), label: pickOf(r.key)?.label || undefined })),");
same('course shape preview first', holes, tab, "'/api/operator/course-shape', { method: 'POST', body: JSON.stringify({ ...body(), preview: true }) }", "send('/api/operator/course-shape', 'POST', { ...body(), preview: true })");
same('nine par body', holes, tab, "{ id: nine.id, par: v }", "{ id: nine.id, par }");

// Range buckets
same('bucket add body', range, rangeOld, "{ name: v.name, balls: Number(v.balls), priceCents: cents(v.price) }", "{ name: add.name, balls: Number(add.balls), priceCents: cents(add.price) }");
same('bucket edit body', range, rangeOld, "{ id: idRef.current, name: v.name, balls: Number(v.balls), priceCents: cents(v.price) }", "{ id: b.id, ...body }");
same('bucket stop body', range, rangeOld, "{ id: idRef.current, active: false }", "{ active: !b.active }");
same('cents()', range, rangeOld, 'Math.round(Number(v) * 100)', 'Math.round(Number(v) * 100)');

// The mockup's rules
const code = (s: string) => s.replace(/\/\/.*$/gm, '');
const all = [cancel, basics, holes, range, set('SetupRows.tsx'), set('CoursePages.tsx')].join('\n');
ok('no placeholder words', !/placeholder/.test(code(all)));
ok('no facilities question in setup (only the range)', !/AMENITY_GROUPS|Putting green|Restaurant|Pro shop/.test(code(basics + holes)));
ok('no "how golfers get balls" or "included with a round"', !/included with a round|how golfers get|sellRangeOnline|rangeBallsFree/i.test(code(basics + range)));
ok('no range type (grass / mats) control', !/RANGE_CHOICES|Grass tees|Mats/.test(code(basics + range)));
ok('Basics has Driving range No / Yes and Range balls', basics.includes("label: 'No'") && basics.includes("label: 'Yes'") && basics.includes('Range balls') && range.includes('Add a bucket'));
ok('headings are EB Garamond (font-serif)', set('SetupRows.tsx').includes('font-serif'));
ok('rows stack on a phone', set('SetupRows.tsx').includes('grid-cols-1 min-[821px]:grid-cols-'));
// The wiring setup-frame-test.ts used to pin (Course basics = CourseArea, Cancellations = PaymentsArea) is now:
const pages = set('CoursePages.tsx');
ok('Course basics and Cancellations are the setup rows', pages.includes('<BasicsPage ctx={ctx} />') && pages.includes('<CancelPage ctx={ctx} />') && !pages.includes('PaymentsArea'));
ok('Logo and photos is the setup rows (LookPage), no popups', pages.includes('<LookPage ctx={ctx} />') && !pages.includes('<CourseArea'));
// Logo and photos (Cam 2026-12-12): every field the old page set, saved the same way as Settings.
const look = set('LookPage.tsx');
ok('look: logo and banner use ImageUpload\'s own upload (POST/DELETE /api/operator/upload)', look.includes("useImageUpload(kind") && look.includes('kind="logo" field="logoUrl"') && look.includes('kind="hero" field="heroImageUrl"') && r(d + 'ImageUpload.tsx').includes("uploadWithProgress('/api/operator/upload'"));
ok('look: the gallery is Settings\' PhotoGrid', look.includes('<PhotoGrid ') && st('CourseArea.tsx').includes('export function PhotoGrid'));
ok('look: look and colour save through BookingLookInline', look.includes('<BookingLookInline ctx={ctx} bare />'));
ok('look: description, website and dress code send Settings\' bodies', look.includes('({ description: v })') && look.includes('({ website: v })') && look.includes('({ dresscode: dressLines(v) })'));
ok('look: text saves run through the gate, and Continue settles it on this page', look.includes('gate.run(key, () => ctx.save(body(v)))') && set('SetupFrame.tsx').includes("page === 'look') && !(await gate.current.settle())"));
ok('look: a box put back to what is stored clears its failure', look.includes('if (same(v, stored)) { setV(stored); gate.mark(key, false); setErr(\'\'); return; }'));
ok('look: read-only logins see no controls', look.includes('readOnly={disabled}') && look.includes('{!disabled && <>'));
ok('look: Go live Fix targets kept', ['logo', 'hero', 'gallery', 'description'].every(k => look.includes(`setupKey="${k}"`)));

// Review fixes: no silent failures, Continue waits for saves, counts from real answers
const rows = set('SetupRows.tsx'), frame = set('SetupFrame.tsx');
ok('range: a price or balls box that is not a number says so, never skipped', range.includes('PRICE_ERR') && range.includes('BALLS_ERR') && range.includes('setErr(BALLS_ERR)') && range.includes('setErr(PRICE_ERR)') && range.includes('Enter the price as a number, like 9.00') && range.includes('Enter the number of balls'));
ok('range: the price is checked before it is turned into cents', range.indexOf("test(v.price.trim())") > 0 && range.indexOf("test(v.price.trim())") < range.indexOf('priceCents: cents(v.price)'));
ok('range: an edit during a save is saved again after it, and the row says it is not saved yet', range.includes('again.current = true') && range.includes('while (again.current && !e)') && range.includes('Saving, not saved yet'));
ok('range: the save runs through the gate', range.includes('gate.run(key'));
ok('gate: settle waits for pending saves and reports failures', rows.includes('export function makeGate') && rows.includes('await Promise.all([...pending])') && rows.includes('failed.size === 0'));
ok('Continue on Basics and Cancellations awaits the saves and stops with the message', frame.includes("gate.current.settle()") && frame.includes("Fix the highlighted answer first.") && frame.includes('<GateProvider value={gate.current}>'));
ok('the stop comes before the page is stamped', frame.indexOf('gate.current.settle()') < frame.indexOf('continuePage(page'));
ok('Cancel rows save through the gate', cancel.includes('gate.run(key, () => ctx.save(p))'));
ok('Basics text, address, time zone and range saves go through the gate', (basics.match(/gate\.run\(/g) || []).length >= 4);
ok('Basics: unconfirmed tax address is a failed row, not a skipped one', basics.includes('gate.mark(key, true)'));
ok('Cancel count is from stored answers, not constants', !cancel.includes('const total') && cancel.includes('const answers = [') && cancel.includes('answers.filter(Boolean).length'));
ok('Driving range No reads as answered from the stored state', basics.includes("typeof f.hasDrivingRange === 'boolean'") && !basics.includes('chose'));
ok('chips use the neutral selected style, not the green ok colour', rows.includes('border-ink text-ink font-semibold bg-[var(--op-sel)]') && !/Chips[\s\S]*border-ok/.test(rows.slice(rows.indexOf('export function Chips'), rows.indexOf('export function Money'))));
// The gate, run for real
async function gateTests() {
  const g = makeGate();
  ok('gate: a failed save blocks, and clearing the row (mark false) settles clean', (await g.run('a', async () => 'bad')) === 'bad' && (await g.settle()) === false && (g.mark('a', false), await g.settle()) === true);
  const g2 = makeGate(); let done = false;
  const p = g2.run('b', async () => { await new Promise(r => setTimeout(r, 20)); done = true; return null; });
  ok('gate: settle waits for a save in flight', (await g2.settle()) === true && done && (await p) === null);
  const g3 = makeGate();
  const late = g3.run('c', async () => { await new Promise(r => setTimeout(r, 20)); return 'late failure'; });
  g3.reset(); await late;
  ok('gate: a save started before a reset cannot fail the next page', (await g3.settle()) === true);
  const g4 = makeGate();
  const gone = g4.run('d', async () => { await new Promise(r => setTimeout(r, 20)); return 'x'; });
  g4.forget('d'); await gone;
  ok('gate: a row that unmounted mid-save cannot fail Continue', (await g4.settle()) === true);
  const g5 = makeGate(); g5.mark('e', true);
  ok('gate: a marked row blocks until cleared; reset clears all', (await g5.settle()) === false && (g5.reset(), await g5.settle()) === true);
  ok('gate: a throwing save is a failure', (await makeGate().run('f', async () => { throw new Error('x'); })) !== null);
  // source checks for the rows
  ok('rows clear their failure when they unmount', [cancel, basics, range, holes].every(s => s.includes('gate.forget(key)')));
  ok('address: nothing changed clears the failure', basics.includes("if (!changed) { gate.mark(key, false); setErr(''); return; }"));
  ok('range: a half-filled bucket is a failure, not dropped', range.includes('Finish or remove this bucket') && range.includes('return HALF_ERR'));
  ok('nine pars save through the gate', holes.includes("gate.run(key, async () =>") && holes.includes("gate.mark(key, true)"));
  // One nine's row goes away while the others stay (36 -> 27 after a bad par on the fourth nine)
  const g6 = makeGate(); const rows6 = new Set(['A', 'B', 'C', 'D']);
  const mountRow = (n: string) => { const key = 'nine-' + n; return { fail: () => g6.mark(key, true), unmount: () => { rows6.delete(n); g6.forget(key); } }; };
  const r6 = ['A', 'B', 'C', 'D'].map(mountRow);
  r6[3].fail(); const blocked = (await g6.settle()) === false;
  r6[3].unmount();
  ok('gate: one nine\'s row going away clears only its failure', blocked && (await g6.settle()) === true);
  r6[1].fail(); ok('gate: the others still block', (await g6.settle()) === false);
  const g7 = makeGate(); const added = mountRow.call(null, 'E'); g7.mark('nine-E', true); g7.forget('nine-E');
  ok('gate: a nine added then removed leaves nothing behind', (await g7.settle()) === true && !!added);
  ok('each nine has its own row component that forgets on unmount', holes.includes('function NineParRow(') && holes.includes('useEffect(() => () => gate.forget(key), [gate, key])') && holes.includes('<NineParRow key={nine.id}'));
  ok('bucket remove is not disabled while saving; it waits for the save', range.includes('removeAfter.current = true') && !/aria-label="Remove this bucket"[^>]*/.exec(range)![0].includes('busy'));
  process.exit(fails ? 1 : 0);
}
gateTests();
if (false) process.exit(fails ? 1 : 0);
