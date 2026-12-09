// Tee Sheet rework, batch 1 (Cam 2026-10-19, OPERATOR_REWORK_SPEC §4): header
// counts incl. awaiting check-in, the rate off the header, Find golfer + a
// refresh icon in the sheet's bar, late groups and the color key in the bar
// under the date, tinted squares, the calendar opening on screen, and an
// agreement announcement clearing once signed. Source-level guards. Pure.
// Run: npx tsx scripts/teesheet-1-test.ts
import { readFileSync } from 'fs';
let failed = 0;
const check = (label: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failed++; };
const src = (p: string) => readFileSync(p, 'utf8');
const page = src('src/app/dashboard/page.tsx');
// DENSE-4b (Cam 2026-10-27, "yes to all four numbers"): the day strip replaced the header sentence.
check('the day strip shows players, checked in, and paid / not paid yet only with money.payments', page.includes('{livePlayers}<span') && page.includes('{checkedInPlayers}<span') && page.includes("access.can('money.payments')") && page.includes('/api/operator/sheet-money?date='));
check('the strip\'s Not paid yet is every unpaid group on the day, with how many are past their time', src('src/app/api/operator/sheet-money/route.ts').includes('a.revenue.notPaidCents') && page.includes('{dayMoney.lateGroups} past'));
check('a walk-in who already played gets no booking confirmation', src('src/app/api/operator/bookings/route.ts').includes('if (golferEmail && !checkInNow && body.late !== true)'));
check('the strip\'s money route needs money.payments', src('src/app/api/operator/sheet-money/route.ts').includes("requirePermission(session, 'money.payments')"));
check('the rate is no longer in the header', !page.includes('commonRate'));
check('the time panel always shows its rate', page.includes("{roundName(panelSlot)} · ${panelSlot.greenFee.toFixed(2)} a player"));
check('Find golfer sits in the sheet bar with a refresh icon', page.includes('id="sheet-search"') && page.includes('aria-label="Refresh the sheet"'));
check('no Refresh text button in the header', !/>\s*Refresh\s*</.test(page));
check('mark no-show is reachable from the time panel', page.includes("bookingLifecycle(b, 'no_show')") && page.includes("noShowReady && mayDoOnSheet(access, 'booking.no_show') && (\n              <button onClick={() => bookingLifecycle(b, 'no_show')") && page.includes('mins(nowHM) - mins(tt.time) >= 10'));
check('a late group stays on the late list until it is checked in or marked a no-show (Cam 2026-11-08: no local hide)', page.includes(".filter(b => b.status === 'confirmed' && !b.noShowAt)") && !page.includes('setStillComing'));
// DENSE-4 (Cam 2026-10-27): seat rows replaced the board — the key shows the money edge and the checked-in / member fills the rows use.
// FILL-1 (Cam 2026-11-06, "fully filled"): the cell's colour is the money; In / M / R say who they are.
check('the key swatches match the seat cells', page.includes('bg-paid-fill shadow-[0_0_0_1px_var(--color-line)]" />Paid') && page.includes('bg-owes-fill shadow-[0_0_0_1px_var(--color-line)]" />Owes') && page.includes('>In</b> checked in') && src('src/components/dashboard/TeeSheetRows.tsx').includes("FILL: Record<Tone, string> = { ok: 'bg-paid-fill', warn: 'bg-owes-fill', bad: 'bg-bad-fill' }"));
check('late groups use the course clock', page.includes("Number(nowHM.slice(0, 2)) * 60"));
check('late groups and the color key live in the bar under the date', page.includes('not checked in`') && page.includes('/>Owes</span>'));
const rows = src('src/components/dashboard/TeeSheetRows.tsx');
check('a group cell is filled with its money colour and tagged In / R / M', rows.includes('+ FILL[t] +') && rows.includes("g.status === 'completed' ? ['In'] : []"));
check('no key or helper sentence under the rows', !rows.includes('Tap a time to'));
check('the calendar opens left-aligned, inside the screen', src('src/components/ui/MonthPicker.tsx').includes('absolute left-0 top-full') && src('src/components/ui/MonthPicker.tsx').includes('max-w-[calc(100vw-32px)]'));
check('an agreement announcement clears once nothing is left to sign', src('src/app/api/operator/announcements/route.ts').includes('/agreement/i.test(newest.title)') && src('src/app/api/operator/announcements/route.ts').includes('st.total > 0 && st.documents.every(d => !d.needsSigning)'));
check('the announcement banner uses the attention style', src('src/components/AnnouncementBanner.tsx').includes('border-l-[3px] border-l-warn'));
// Cam 2026-10-27: a time LATE_ADD_MINUTES (20) after it went off drops to "Past tee times" at the bottom, and nobody new joins it.
const late = src('src/lib/late-add.ts'), claim = src('src/lib/claim-tee-time.ts');
check('the late-add rule is 20 minutes, in one place', late.includes('LATE_ADD_MINUTES = 20') && late.includes('m(time) + LATE_ADD_MINUTES < m(clock)'));
check('every booking path refuses a time 20 minutes gone (claimTeeTime)', claim.includes("throw new TeeTimeClaimError('PAST')") && claim.includes('LATE_ADD_MINUTES * 60_000 < Date.now()'));
check('the three callers map PAST to a message', ['src/app/api/bookings/route.ts', 'src/lib/counter-pay.ts', 'src/app/api/admin/tee-sheet/route.ts'].every(f => src(f).includes("'PAST'")));
check('today\'s gone times move to a collapsed Past tee times section (not while searching)', page.includes('isGone={selectedDate === today() && !q ? (t => lateForAdding(t.time, nowHM))') && rows.includes("const PAST = 'Past tee times'") && rows.includes('{PAST} · {gone.length}') && rows.includes('useState(false)') && rows.includes('aria-expanded={goneOpen}'));
// TT-CARD (Cam 2026-11-12, the approved time card): the card no longer offers the late walk-in button; the form's
// late path (sent as late, LATE-ADD's allowLate) stays for when it comes back.
check('a gone time offers no new players on the card; the late path stays', page.includes("selectedDate === today() && !lateForAdding(panelSlot.time, nowHM)))") && !page.includes('Add a walk-in who already played') && page.includes("...(late ? { late: true } : {})"));
check('only a staff walk-in marked late skips the cut-off', src('src/lib/counter-pay.ts').includes("{ allowLate: input.late === true && source === 'walk_in' && actor.type === 'staff', refuseRepeat: input.refuseRepeat === true }") && claim.includes('if (!opts.allowLate && teeAt'));
check('the sheet re-reads the clock every minute', page.includes('setInterval(() => setClockTick(t => t + 1), 60_000)'));
const demo = src('src/components/home/tee-film-engine.ts');
check('the homepage demo mirrors: players and checked in, no rate, key above', demo.includes('<small>Players</small>') && demo.includes('<small>Checked in</small>') && !demo.includes('{HOLES} holes'));
console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
