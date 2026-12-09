// TT-CARD (Cam 2026-10-19, OPERATOR_REWORK_SPEC "do your idea"): the tee
// time's card. On a laptop it sits beside the sheet with no backdrop (staff
// still see who's next and can drag); on a phone it is a full sheet that
// slides up. It carries the price line, each group's money, and every action
// the old side panel had. The homepage demo mirrors it. Source-level. Pure.
// Run: npx tsx scripts/tt-card-test.ts
import { readFileSync } from 'fs';
let failed = 0;
const check = (label: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failed++; };
const page = readFileSync('src/app/dashboard/page.tsx', 'utf8');
const card = page.slice(page.indexOf('TT-CARD (Cam 2026-10-19'), page.indexOf('ACT-1: move a group to another time'));

check('on a laptop the card has no backdrop over the sheet', /md:inset-auto md:top-\d+ md:right-4/.test(card) && card.includes('<Scrim className="md:hidden" onDismiss={() => setPanelId(null)} />')); // FOCUS-1: the shared scrim, phone only
check('on a phone it is a full sheet from the bottom', /absolute inset-x-0 bottom-0 top-12 md:static/.test(card));
check('the slide respects reduced motion', /prefers-reduced-motion: no-preference[\s\S]*tt-card-up/.test(readFileSync('src/app/globals.css', 'utf8')));
check('the price line is in the card', card.includes('a player{panelSlot.cartFee > 0'));
check('each group shows what it owes, to logins that can take the payment (STRESS-1110); what was paid stays with money.payments', page.includes("const showMoney = access.can('money.payments');") && page.includes("const seesDue = showMoney || access.can('sheet.counter_payment') || access.can('sheet.checkin');") && page.includes('{showMoney && !(unpaid && !b.noShowAt) && <span') && page.includes('{seesDue && unpaid && !b.noShowAt && !inFlow && <span className="shrink-0 text-[14px] font-semibold text-ink tabular-nums">${(cashDue / 100).toFixed(2)}</span>}')); // DASH-D: unpaid groups show it as the ticket's Total
for (const a of ["checkInBooking(b, cardDue)", "bookingLifecycle(b, 'take_cash', cashDue, ", "sendPayLink(b, 'sms')", "sendPayLink(b)", 'setMoveTarget(', "bookingLifecycle(b, 'no_show')", 'cancelGroup(b, false)', 'cancelGroup(b, true)', 'setResidents(b,', '<ShopItemsForGroup', 'setWalkInSlot(panelSlot)', 'setSeatsClosed(panelSlot, ', 'deleteTime(panelSlot)']) {
  check(`the card keeps ${a}`, page.includes(a));
}
// TT-CARD (Cam 2026-11-12): "Still coming" is now "Undo no-show", shown only on a group already marked a no-show.
check('Undo no-show, only on a group marked a no-show, through still_coming', page.includes("{b.status === 'confirmed' && b.noShowAt && mayDoOnSheet(access, 'booking.no_show') && (\n              <button onClick={() => bookingLifecycle(b, 'still_coming')}") && page.includes("'Undo no-show'") && !page.includes(">Still coming<") && !page.includes("'Still coming'"));
check('cancel sits last in Edit group: keep or waive the fee when one could be kept, each confirming once', /canRemove && \([\s\S]{0,400}canCancel && canWaive && \([\s\S]{0,600}canCancel && \(/.test(page) && page.includes("{canWaive ? 'Cancel, keep the fee' : 'Cancel booking'}") && page.includes('<span>Cancel, waive the fee</span>'));
check('no box inside the card: groups are rows with hairlines', card.includes('divide-y divide-line-soft') && !page.includes('bg-paper/60 rounded-md px-3 py-2'));
const demo = readFileSync('src/components/home/tee-film-engine.ts', 'utf8');
check('the homepage demo mirrors: price line, money per group, walk-in wording', demo.includes('a player</span>') && demo.includes('money(cardAmount(g))') && demo.includes('>Add players</button>'));
console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
