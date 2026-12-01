// The tee sheet and Home stress tests (2026-11-10): the clear bugs they found are pinned here.
// Run: npx tsx scripts/stress-1110-test.ts
import { readFileSync } from 'fs';
import { getBookingStatus } from '../src/lib/booking-status';

let failed = 0;
const ok = (l: string, c: boolean) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');

// Home.
const home = read('src/app/dashboard/home/page.tsx');
// HOME-3 (Cam 2026-11-12) replaced the Next tee times scroller with one "Next off" card that truncates.
ok('Next off is one line that truncates (no sideways page scroll on a phone)', home.includes('<b className="font-semibold text-ink truncate">{fmtTime(next.time)}'));
ok('Home re-reads itself each minute and when the tab comes back, quietly, never while typing', home.includes('setInterval(tick, 60_000)') && home.includes("addEventListener('visibilitychange', tick)") && home.includes('load(true)') && home.includes("el.tagName === 'INPUT'"));
ok('a quiet re-read that fails keeps what is on screen', home.includes("if (!quiet) setError(r.ok ? 'Nothing came back — try again.' : r.error)"));
ok('no stray "None." in Action needed: the declined list shows only when there are declined cards', home.includes('{home.declinedTotal > 0 && <DeclinedCardList'));
ok('removing a declined card re-reads the counts', home.includes('onRemoved={() => load(true)}') && read('src/components/dashboard/DeclinedCardList.tsx').includes('onRemoved?.();'));
ok('the three board cards never share a React key', home.includes("key={'notes:' +") && home.includes("key={'cond:' +") && home.includes("key={'goals:' +"));
ok('rain shows only from 20%', read('src/lib/home-today.ts').includes('export const RAIN_PCT = 20;') && read('src/lib/home-today.ts').includes('(h.rainPct ?? 0) >= RAIN_PCT'));
// HOME-3: no count tiles; the unread line shows only with a count, and the route counts only for messages.use.
ok('a login without Messages sees no unread line and never asks for the count', home.includes('{home.unreadMessages > 0 && (') && read('src/app/api/operator/home/route.ts').includes("messages: can(session, 'messages.use')") && read('src/components/OperatorSidebar.tsx').includes("const seesMessages = access.loaded && access.can('messages.use');"));
const oh = read('src/lib/operator-home.ts');
ok('a blocked time that still holds a group stays on Home (late, no-shows, next), with no open seats', oh.includes("OR: [{ status: { not: 'blocked' } }, { bookings: { some: LIVE } }]") && oh.includes("open: s.status === 'blocked' ? 0 :"));

// Tee sheet.
const page = read('src/app/dashboard/page.tsx');
const loud = page.split('\n').filter(l => l.includes('loadTimes(selectedDate)'));
ok('after an action the sheet re-reads quietly (no spinner); only the day change, Retry, Refresh, a failed weather run and a new time show it', loud.length === 5);
ok('the background re-read keeps running while the check-in steps are open (a pay link sent from them shows paid)', page.includes('busyRef.current = !!(checkingInId || rowBusy || cardModalBooking || moveTarget);'));
ok('the golfer\'s pay page offers a new card after a definite decline; after a charge that may have gone through it keeps only the saved card', read('src/app/api/checkin/[bookingId]/route.ts').includes('hasCard: !!booking.stripePaymentMethodId && !(booking.checkInFailReason && !booking.shopLockedAt),'));
ok('Home\'s Retry re-reads loudly and a good read clears the error', home.includes('onRetry={() => load()}') && !home.includes('onRetry={load}') && home.includes("setHome(r.data); setError('');"));
ok('a declined card can be texted or emailed a pay link', page.includes("const canTextLink = b.status === 'confirmed' && (b.hasCard === false || !!b.checkInFailReason) &&") && page.includes("const canEmailLink = b.status === 'confirmed' && (b.hasCard === false || !!b.checkInFailReason) &&"));
ok('the change due stays in the checked-in box', page.includes("how: change > 0 ? `Cash · change $${(change / 100).toFixed(2)}` : 'Cash'"));
// CHECKOUT-FS: Exact and the next bills are QUIET_BTN (48px), the keypad keys 56px, the pay button 64px.
const cs = readFileSync('src/components/dashboard/CheckoutScreen.tsx', 'utf8');
ok('cash tenders are real buttons, 48px tall or more', page.includes("className={QUIET_BTN + ' flex-1'}>Exact</button>") && page.includes("className={QUIET_BTN + ' flex-1 tabular-nums'}>${c / 100}</button>") && cs.includes("export const QUIET_BTN = 'min-h-[48px]") && cs.includes("const key = 'h-14 ") && cs.includes("export const PAY_BTN = 'w-full min-h-[64px]"));
ok('"The other 1 stays booked"', page.includes("${rest === 1 ? 'stays' : 'stay'} booked."));
ok('the cancel confirm names the button the card shows', read('src/lib/cancel-confirm.ts').includes('Use “Cancel, waive the fee”') && page.includes('<span>Cancel, waive the fee</span>'));
ok('a group paid online, not yet here, reads "Paid online" (not "Card on File")', getBookingStatus('confirmed', 'paid').label === 'Paid online' && getBookingStatus('confirmed', 'card_on_file').label === 'Card on File');

// STRESS-1110 #1 review: shop items on a paid round show prices only with money.payments.
const items = read('src/components/dashboard/ShopItemsForGroup.tsx');
ok('shop items: owed prices for whoever takes payment, paid ones only with money.payments', page.includes("showMoney={unpaid ? seesDue : showMoney}") && (page.match(/canSell=\{access\.can\('shop\.sell'\)\} showMoney=\{seesDue\}/g) ?? []).length === 3 && items.includes("!editable && showMoney && <p"));

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
