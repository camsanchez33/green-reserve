// Onboarding v2 PR 3 (Build 2026-12-03), pure: lib/setup-owner's page checks and Stripe "started", lib/stripe-return's
// allow-list, and the middleware's paths (/dashboard/setup needs a session; /setup is outside the dashboard guard).
// Run: npx tsx scripts/setup-owner-test.ts
import { readFileSync } from 'fs';
import { pageDataMissing, stripeAccountUnderReview, isPageNow, isPageLater, FIX_PAGE, type PageCourse } from '../src/lib/setup-owner';
import { stripeFrom, stripeReturnPage, stripeReturnUrl, isStripeFullyActive } from '../src/lib/stripe-return';
import { setupV2Switch } from '../src/lib/onboarding-switch';

let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };

const SCHED = { active: true, daysOfWeek: [1, 2], startTime: '07:00', endTime: '17:00', intervalMinutes: 10, greenFeeWeekdayCents: 4000, greenFeeWeekendCents: 0, productId: null, product: null };
const base: PageCourse = {
  name: 'Pine Hollow', address: '1 Fairway Rd', city: 'Hollow', state: 'VT', zipCode: '05001', bookingAccent: null, logoUrl: '',
  cancellationHours: 24, lateCancellationFeeCents: 0, lateFeeBasis: 'booking', lateFeeTiming: 'hold_at_cutoff',
  noShowFeeCents: 0, noShowFeeBasis: 'player', autoNoShowMinutes: null, checkInWindowHours: 2, schedules: [SCHED],
};
const noAns = { hasMemberships: null, runsEvents: null };

ok('basics: all five set → ready', pageDataMissing('basics', base, noAns) === null);
ok('basics: a blank zip or a whitespace address → missing', !!pageDataMissing('basics', { ...base, zipCode: '' }, noAns) && !!pageDataMissing('basics', { ...base, address: '  ' }, noAns));
ok('rates: a bookable priced schedule → ready', pageDataMissing('rates', base, noAns) === null);
ok('rates: none, $0, off, or tied to a round that is off → missing', [[], [{ ...SCHED, greenFeeWeekdayCents: 0 }], [{ ...SCHED, active: false }], [{ ...SCHED, productId: 'p', product: { active: false } }]].every(s => !!pageDataMissing('rates', { ...base, schedules: s }, noAns)));
const cancelOk = pageDataMissing('cancel', base, noAns);
ok('cancel: a whole stored policy → ready', cancelOk === null, cancelOk);
ok('cancel: an unknown timing or basis, or a negative fee → missing', !!pageDataMissing('cancel', { ...base, lateFeeTiming: 'whenever' }, noAns) && !!pageDataMissing('cancel', { ...base, lateFeeBasis: 'per_player' }, noAns) && !!pageDataMissing('cancel', { ...base, noShowFeeCents: -1 }, noAns));
ok('look: always passes, even with nothing saved (Continue always works; "Logo added" reads the real logo)', pageDataMissing('look', base, noAns) === null && pageDataMissing('look', { ...base, bookingAccent: 'green' }, noAns) === null);
ok('extras: both answered (false counts) → ready; one missing → missing', pageDataMissing('extras', base, { hasMemberships: false, runsEvents: false }) === null && !!pageDataMissing('extras', base, { hasMemberships: true, runsEvents: null }));
ok('pages now vs counter mode', isPageNow('rates') && !isPageNow('counters') && isPageLater('devices') && !isPageLater('rates') && !isPageNow('__proto__') && !isPageNow(1));
ok('every Go live row has a Fix target', Object.keys(FIX_PAGE).length === 10 && FIX_PAGE.logo === 'look' && FIX_PAGE.stripe === 'paid' && FIX_PAGE.basics === 'basics' && FIX_PAGE.reader === 'reader');

const FULL = { charges_enabled: true, payouts_enabled: true, capabilities: { card_payments: 'active' } };
ok('stripe fully active: charges, payouts and card_payments active, all three', isStripeFullyActive(FULL) && !isStripeFullyActive({ ...FULL, payouts_enabled: false }) && !isStripeFullyActive({ ...FULL, capabilities: { card_payments: 'pending' } }) && !isStripeFullyActive({ ...FULL, charges_enabled: false }) && !isStripeFullyActive({}));
ok('stripe started: submitted and not charging → true', stripeAccountUnderReview({ details_submitted: true, charges_enabled: false }));
ok('stripe started: submitted, charging but not fully active (no payouts, or card_payments pending) → true', stripeAccountUnderReview({ details_submitted: true, ...FULL, payouts_enabled: false }) && stripeAccountUnderReview({ details_submitted: true, ...FULL, capabilities: { card_payments: 'pending' } }));
ok('stripe started: not submitted, fully active, or no account → false', !stripeAccountUnderReview({ details_submitted: false, charges_enabled: false }) && !stripeAccountUnderReview({ details_submitted: true, ...FULL }) && !stripeAccountUnderReview(null) && !stripeAccountUnderReview({}));

setupV2Switch.isOn = () => false;
ok('stripe from: while onboarding v2 is off, setup is settings (onboarding still passes)', stripeFrom('setup') === 'settings' && stripeFrom('onboarding') === 'onboarding');
setupV2Switch.isOn = () => true;
ok('stripe from: setup and onboarding pass, anything else is settings', stripeFrom('setup') === 'setup' && stripeFrom('onboarding') === 'onboarding' && ['https://evil.test', '//evil.test', '', null, undefined, 'Setup', 'setup ', 'settings'].every(v => stripeFrom(v) === 'settings'));
ok('stripe return: setup → its Get paid step', stripeReturnPage('setup') === '/dashboard/setup?step=paid' && stripeReturnUrl('https://g.test', 'setup', 'success') === 'https://g.test/dashboard/setup?step=paid&stripe=success');
ok('stripe return: onboarding and settings exactly as before', stripeReturnUrl('https://g.test', 'onboarding', 'pending') === 'https://g.test/dashboard/onboarding?stripe=pending' && stripeReturnUrl('https://g.test', 'settings', 'error') === 'https://g.test/dashboard/money?tab=payouts&stripe=error');

const mw = readFileSync('src/middleware.ts', 'utf8');
// #794: the public list lives in src/lib/dashboard-public.ts, which middleware imports (shared with the shell's idle lock).
const pubSrc = readFileSync('src/lib/dashboard-public.ts', 'utf8');
const pub = /isDashboardPublic\(pathname\)/.test(mw) ? [...(pubSrc.match(/const DASHBOARD_PUBLIC = \[([\s\S]*?)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)].map(m => m[1]) : [];
const isPublic = (p: string) => pub.some(x => p === x || p.startsWith(x + '/'));
ok('middleware: /dashboard/setup is not public (session required)', pub.length >= 6 && !isPublic('/dashboard/setup') && !isPublic('/dashboard/setup/anything'), pub);
ok('middleware: it matches only /dashboard and /admin (the owner-app launch flag), so the public /setup page is not blocked', /matcher:\s*\['\/dashboard\/:path\*', '\/admin\/:path\*'\]/.test(mw) && !/'\/setup/.test(mw.split('matcher')[1]));

if (failed) { console.log(`setup-owner: ${failed} FAILED`); process.exit(1); }
console.log('setup-owner: all passed');
