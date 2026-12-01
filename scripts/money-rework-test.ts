// Money rework (Cam 2026-10-19, OPERATOR_REWORK_SPEC). Pure + source guards.
// Run: npx tsx scripts/money-rework-test.ts
import { readFileSync } from 'fs';
import { paymentStatus } from '../src/components/dashboard/money/PaymentsPanel';
import type { MoneyBooking } from '../src/components/dashboard/money/types';
let failed = 0;
const check = (label: string, ok: boolean, d = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ' — ' + d}`); if (!ok) failed++; };
const base: MoneyBooking = { id: 'b', golferName: 'A', golferEmail: '', players: 2, greenFeeTotal: 10000, cartFeeTotal: 0, rangeBallsTotal: 0, accessFeeTotal: 300, totalAmount: 10300, cancellationFeeTotal: 1000, paymentStatus: 'card_on_file', status: 'confirmed', createdAt: '2026-10-01T00:00:00Z', teeTime: { date: '2026-10-18', time: '08:00', holes: 18 } };
const st = (o: Partial<MoneyBooking>) => paymentStatus({ ...base, ...o }, '2026-10-19');
check('card payment', st({ status: 'completed', paymentStatus: 'paid' }).label === 'Paid by card');
check('counter payment', st({ status: 'completed', paymentStatus: 'paid_offline' }).label === 'Paid at the counter');
check('played, not paid', st({}).label === 'Not paid yet' && st({}).group === 'unpaid');
check('no-show', st({ noShowAt: '2026-10-18T13:00:00Z' }).label === 'No-show');
check('hold taken, not paid', st({ paymentStatus: 'cancellation_fee_charged' }).label.startsWith('Not paid yet · $10.00 hold'));
check('late cancel', st({ status: 'cancelled', paymentStatus: 'cancellation_fee_charged' }).label === 'Cancelled · $10.00 fee kept');
check('cancel in time', st({ status: 'cancelled' }).label === 'Cancelled, no fee');
check('a round charged before check-in reads paid, not unpaid', st({ status: 'confirmed', paymentStatus: 'paid' }).label === 'Paid by card');
check('a full refund reads Refunded', st({ status: 'completed', paymentStatus: 'refunded' }).label === 'Refunded');
check('a no-show whose hold was taken says no-show', st({ noShowAt: 'x', paymentStatus: 'cancellation_fee_charged' }).label.startsWith('No-show'));
check('future round is not a payment', st({ teeTime: { date: '2026-10-25', time: '08:00', holes: 18 } }).group === 'upcoming');

const page = readFileSync('src/app/dashboard/money/page.tsx', 'utf8');
const cx = readFileSync('src/components/dashboard/money/CancellationsPanel.tsx', 'utf8');
const pay = readFileSync('src/components/dashboard/money/PaymentsPanel.tsx', 'utf8');
// REVENUE-1 (Cam 2026-11-15): Money is Revenue.
const top = readFileSync('src/components/dashboard/money/revenue/Top.tsx', 'utf8');
check('title is Revenue', page.includes('>Revenue</h1>') && !page.includes("'Stripe connected'"));
// MONEY-1 (Cam 2026-11-09): Stripe's own button.
check('Stripe dashboard is the Stripe logo square, for owners only', page.includes('<StripeSquare label="Open your Stripe dashboard (new tab)" onClick={openStripe}') && page.includes('!access.isStaff && courseLoaded && course.stripeAccountActive'));
// DENSE-2 (Cam 2026-10-27): the overview line became the Sales view — today against last week, next payout, not paid yet.
const pending = readFileSync('src/components/dashboard/money/revenue/PendingPayments.tsx', 'utf8');
check('top: today, next payout, and what is owed (not paid yet)', top.includes('>Today so far<') && top.includes('>Next payout<') && pending.includes('not paid yet') && page.includes('<TodayCard') && page.includes('<PendingPayments'));
// MONEY-1 (Cam 2026-11-09: "the reload button isn't needed").
check('no reload button', !page.includes('aria-label="Refresh"') && !page.includes('↻'));
check('cancellation policy is not edited here — Change goes straight to it in Settings', !cx.includes('savePolicy') && cx.includes('/dashboard/settings?section=Prices+%26+fees&focus=cancellation-policy') && readFileSync('src/components/dashboard/settings/PaymentsArea.tsx', 'utf8').includes('setup="cancellation-policy"'));
check('no upcoming-bookings list on Money', !cx.includes('Upcoming bookings'));
check('payments grouped by day, future rounds left to the tee sheet', pay.includes("s.group === 'upcoming') return false"));
check('payouts come from Stripe, read-only, behind the payouts permission', readFileSync('src/app/api/operator/stripe/payouts/route.ts', 'utf8').includes("requirePermission(session, 'money.payouts')"));
check('settings opens the linked section', readFileSync('src/app/dashboard/settings/page.tsx', 'utf8').includes("params.get('section')") && readFileSync('src/app/dashboard/settings/page.tsx', 'utf8').includes("'Prices & fees': { area: 'payments' }"));
const payouts = readFileSync('src/components/dashboard/money/PayoutsPanel.tsx', 'utf8');
// MONEY-1 (Cam 2026-11-09: "we don't want to disclose how much we make"): the fee explainer is off the course's Money page.
check('no GreenReserve fee explainer on Payouts', !payouts.includes('passed to GreenReserve') && !/from your payouts/.test(payouts));
check('a failed payouts load is an error, never "nothing on its way"', page.includes('setPayoutError(p && !p.ok ? p.error') && top.indexOf('error ?') !== -1 && top.indexOf('error ?') < top.indexOf('None on its way'));
check('no money totals summed from the capped 200-row list', !pay.includes('$ paid') && !pay.includes("`${usd(paid)} paid`") && !pay.includes('{usd(paid)} paid') && !cx.includes('in fees kept') && !cx.includes('keptCents'));
check('an unconnected course is told to connect Stripe, not that nothing is on its way', page.includes('payouts ? payouts.connected') && top.indexOf("connected === false ?") !== -1 && top.indexOf("connected === false ?") < top.indexOf('None on its way'));
// DENSE-2: the Sales view's route is money.payments only, and the cash drawer count stays behind the close-out's own permission.
const salesRoute = readFileSync('src/app/api/operator/money/sales/route.ts', 'utf8');
check('the sales route needs money.payments', salesRoute.includes("requirePermission(session, 'money.payments')"));
// REGISTER-FIX (2026-12-01): the drawer is the latest close-out DAY (the sum of its sessions), not the newest row.
check('the drawer count is read only with shop.close', salesRoute.includes("can(session, 'shop.close') ? lastDayClose(") && salesRoute.split('lastDayClose(').length === 2);
check('next payout and what is owed show even while sales load or fail', page.includes('{seesPayouts && <NextPayoutCard') && page.includes('{seesPayments && overview && (') && !page.includes('{seesPayments && sales && overview'));
console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
