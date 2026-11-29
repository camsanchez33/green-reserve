// UI-KIT-4 signature moments (Cam 2026-11-26): Booking confirmed and Checked in are look only.
// Pins: which loads flag a group as just checked in (the pure diff), that the motion sits only in the
// no-preference block (reduced motion shows the final state), the approved timings, and that the hook and
// the page add no request and no state transition (setTeeTimes only inside loadTimes, with server data).
// Pure. Run: npx tsx scripts/signature-moments-test.ts
import { readFileSync } from 'fs';
import { justCheckedIn } from '../src/components/dashboard/useJustCheckedIn';

let failed = 0;
const ok = (l: string, c: boolean) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');
const slots = (...b: [string, string][]) => [{ bookings: b.map(([id, status]) => ({ id, status })) }];
const empty = new Map<string, string>();

// ── the diff ──
ok('a first load flags nothing', justCheckedIn(empty, slots(['a', 'completed'], ['b', 'confirmed'])).flipped.length === 0);
const first = justCheckedIn(empty, slots(['a', 'confirmed'], ['b', 'confirmed']));
ok('an unchanged re-read flags nothing', justCheckedIn(first.now, slots(['a', 'confirmed'], ['b', 'confirmed'])).flipped.length === 0);
ok('a day change (different ids) flags nothing', justCheckedIn(first.now, slots(['x', 'completed'], ['y', 'completed'])).flipped.length === 0);
const flip = justCheckedIn(first.now, slots(['a', 'completed'], ['b', 'confirmed']));
ok('confirmed to completed flags exactly that id', flip.flipped.length === 1 && flip.flipped[0] === 'a');
ok('and not again on the next read', justCheckedIn(flip.now, slots(['a', 'completed'], ['b', 'confirmed'])).flipped.length === 0);
const canc = justCheckedIn(empty, slots(['a', 'cancelled'], ['b', 'confirmed']));
ok('cancelled to completed flags nothing', justCheckedIn(canc.now, slots(['a', 'completed'], ['b', 'confirmed'])).flipped.length === 0);
ok('confirmed to cancelled flags nothing', justCheckedIn(first.now, slots(['a', 'cancelled'], ['b', 'confirmed'])).flipped.length === 0);
const afterEmpty = justCheckedIn(first.now, []);
ok('an error or empty load, then a reload, flags nothing', afterEmpty.flipped.length === 0 && justCheckedIn(afterEmpty.now, slots(['a', 'completed'], ['b', 'confirmed'])).flipped.length === 0);
ok('a slot with no bookings is fine', justCheckedIn(first.now, [{}]).flipped.length === 0);

// ── the CSS ──
const kit = read('src/app/ui-kit-v4.css');
const mod = read('src/components/golfer/golfer.module.css');
/** The body of the first `@media (…no-preference) { … }` block, by brace matching. */
function noPref(css: string): string {
  const i = css.search(/@media[^{]*prefers-reduced-motion: no-preference[^{]*\{/);
  if (i < 0) return '';
  let d = 0; const start = css.indexOf('{', i);
  for (let k = start; k < css.length; k++) { if (css[k] === '{') d++; else if (css[k] === '}' && --d === 0) return css.slice(start + 1, k); }
  return '';
}
const kitBlock = noPref(kit.slice(kit.indexOf('"Checked in"')));
ok('.sig-in is the status colour, set outside any motion block', kit.includes('.sig-in { color: var(--color-ok); }') && !kitBlock.includes('.sig-in'));
ok('.sig-lit::after and .sig-turn only inside the no-preference block', kitBlock.includes('.sig-lit::after') && kitBlock.includes('.sig-turn') && kit.indexOf('.sig-lit::after') > kit.indexOf('prefers-reduced-motion: no-preference', kit.indexOf('"Checked in"')) && (kit.match(/\.sig-lit::after/g) ?? []).length === 1 && (kit.match(/\.sig-turn \{/g) ?? []).length === 1);
ok('the glow is sig-light 1500ms with a peak of .24', kit.includes('animation: sig-light 1500ms') && /@keyframes sig-light \{ 12% \{ opacity: \.24; \}/.test(kit));
ok('the word turn is the spring, 640ms', kit.includes('animation: sig-turn 640ms var(--spring) 1;'));
const modBlock = noPref(mod.slice(mod.indexOf('Booking confirmed')));
const animLines = mod.split('\n').filter(l => /^\s*\.sig(Ring|Tick|Time)[^{]*\{[^}]*animation:/.test(l));
ok('the check and tee time animations sit only inside the no-preference block', animLines.length === 3 && animLines.every(l => modBlock.includes(l.trim())) && (mod.match(/\.sig\w+ \{[^}]*animation:/g) ?? []).length === 3);
ok('the check rests drawn: stroke-dashoffset 0', /\.sigRing, \.sigTick \{[^}]*stroke-dashoffset: 0;/.test(mod));
ok('the check is the approved size (72px)', read('src/app/book/BookClient.tsx').includes('className={g.sigCheck} width="72" height="72"'));

// ── nothing else changes ──
const hook = read('src/components/dashboard/useJustCheckedIn.ts');
ok('the hook makes no request', !/fetch|dfetch|XMLHttpRequest|axios/.test(hook.replace(/\/\/.*$/gm, '')));
ok('the hook flags in a layout effect (no first-frame gap)', hook.includes('useLayoutEffect(() => {'));
const page = read('src/app/dashboard/page.tsx');
ok('the page calls useJustCheckedIn(teeTimes)', page.includes('useJustCheckedIn(teeTimes)'));
const sets = [...page.matchAll(/setTeeTimes\(/g)].map(m => m.index!);
const ls = page.indexOf('const loadTimes = useCallback(');
const le = page.indexOf('}, [', ls);
ok('exactly two setTeeTimes calls, both inside loadTimes', sets.length === 2 && sets.every(i => i > ls && i < le));
ok('the second sets the server rows (r.data)', /setTeeTimes\(rows\.map\(/.test(page) && page.slice(ls, le).includes('rows'));
ok('Rows and List only read litIds (no new handler)', !/litIds\?*\.(add|delete)/.test(read('src/components/dashboard/TeeSheetRows.tsx') + read('src/components/dashboard/TeeSheetList.tsx')));
ok('a past row keeps the normal ink for the In tag', read('src/components/dashboard/TeeSheetList.tsx').includes("(isPast(s) ? 'text-ink' : 'sig-in')") && read('src/components/dashboard/TeeSheetRows.tsx').includes("(isPast(s) ? '' : 'sig-in')"));
ok('the time card panel (not faded) always shows the completed word green', page.includes("b.status === 'completed' ? 'sig-in' + (justCheckedIn.has(b.id) ? ' sig-turn' : '') : undefined") && !page.includes("(teedOff ? '' : 'sig-in')"));

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
