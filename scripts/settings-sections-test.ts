// Settings rework part 1 (Cam 2026-10-19), redone by SETTINGS-6 (Cam 2026-11-17, approved mockup
// lanes/dashboard/settings-mockup.html): source checks for the four areas in order, the old ?section= names still
// landing somewhere, the photo count waiting for its load, and owner-only account rows.
// Run: npx tsx scripts/settings-sections-test.ts
import { readFileSync } from 'fs';
import { cardValue, noShowValue } from '../src/components/dashboard/settings/cancel-values';

const page = readFileSync('src/app/dashboard/settings/page.tsx', 'utf8');
const course = readFileSync('src/components/dashboard/settings/CourseArea.tsx', 'utf8');
const account = readFileSync('src/components/dashboard/settings/AccountArea.tsx', 'utf8');
const cx = readFileSync('src/components/dashboard/money/CancellationsPanel.tsx', 'utf8');
let failed = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failed++; };

const order = ["key: 'course', title: 'Your course'", "key: 'booking', title: 'Booking'", "key: 'payments', title: 'Payments'", "key: 'account', title: 'Your account'"];
check('four areas, in order', order.every((s, i) => page.includes(s) && (i === 0 || page.indexOf(s) > page.indexOf(order[i - 1]))));
check('old Pricing & cancellation link resolves', page.includes(`'Pricing & cancellation': { area: 'payments' }`));
check('old Staff & account link resolves', page.includes(`'Staff & account': { area: 'staff' }`));
check('old Pro shop link lands on the register', page.includes(`'Pro shop': { area: 'payments', target: 'g-register' }`));
check('Money links to a section name that still resolves', cx.includes('/dashboard/settings?section=Prices+%26+fees') && page.includes(`'Prices & fees': { area: 'payments' }`));
// TEAM-1: staff moved to Team; every old link to them lands there.
check('old staff links go to Team', page.includes("router.replace('/dashboard/team')") && page.includes("if (to === 'staff') { router.push('/dashboard/team')"));
check('the old staff screen is gone from Settings', !page.includes('<StaffPermissions />'));
check('status strip is gone', !page.includes('staff account{staffCount'));
check('"Getting paid moved" note is gone', !page.includes('Getting paid moved'));
check('the photo count waits for the photo list', course.includes("photos ? plural(photos.length, 'photo') : '…'"));
check('password and two-step are the owner’s only', account.includes('{ctx.owner && <Row id="signin-pw"') && account.includes('{ctx.owner && <Row id="signin-2fa"'));

// CANCEL-GROUPS (Cam 2026-12-07): the Payments side rail and the search index land on cards and rows that exist.
const payments = readFileSync('src/components/dashboard/settings/PaymentsArea.tsx', 'utf8');
const payLine = page.slice(page.indexOf("key: 'payments'"), page.indexOf("key: 'assistant'"));
const payIds = [...payLine.slice(payLine.indexOf('sections:')).matchAll(/\['([\w-]+)', '[^']+'\]/g)].map(m => m[1]);
check('payments rail: Cancelling, No-shows, Reminders and weather, What golfers see, Sales tax, Register', payIds.join() === 'cancel,cancel-noshow,cancel-remind,cancel-golfers,tax,register');
for (const id of payIds) check(`payments rail "${id}" has its <Group id="${id}">`, payments.includes(`<Group id="${id}"`));
const targets = [...page.matchAll(/\['[^']+', 'payments', '([\w-]+)'/g)].map(m => m[1]);
check('the search index has payments entries', targets.length >= 10);
for (const tg of targets) {
  const id = tg.slice(2);
  const found = tg.startsWith('g-') ? payments.includes(`<Group id="${id}"`) : payments.includes(`<Row id="${id}"`) || payments.includes(`id="${tg}"`);
  check(`search target ${tg} exists in PaymentsArea`, found);
}

// The owner-facing "Card at booking" and "No-show" values for every timing (golfer wording is describePolicy()'s).
const HOLD = 'Asked for · a hold at the cutoff, refunded at check-in', LATER = 'Asked for, nothing charged until check-in';
const fees = (lateCents: number, noShowCents: number, timing: unknown) => ({ lateCents, noShowCents, timing });
check('card: hold at the cutoff', cardValue(fees(1000, 0, 'hold_at_cutoff')) === HOLD);
check('card: only if they cancel late', cardValue(fees(1000, 0, 'late_cancel')) === LATER);
check('card: cancel late or don’t show', cardValue(fees(1000, 0, 'late_cancel_or_no_show')) === LATER);
check('card: a missing timing is a hold (policyFrom’s default)', cardValue(fees(1000, 0, null)) === HOLD && cardValue(fees(1000, 0, '')) === HOLD);
check('card: an unknown timing is a hold', cardValue(fees(1000, 0, 'bogus')) === HOLD);
check('card: a no-show fee alone charges nothing before check-in', cardValue(fees(0, 2000, 'hold_at_cutoff')) === LATER);
check('card: no fees, no card', cardValue(fees(0, 0, 'hold_at_cutoff')) === 'Not asked for');
check('no-show: its own fee wins', noShowValue(fees(1000, 2000, 'late_cancel'), '$20 per booking') === '$20 per booking');
check('no-show: under a hold the late fee applies', noShowValue(fees(1000, 0, 'hold_at_cutoff'), 'x') === 'No extra fee (the late fee applies)' && noShowValue(fees(1000, 0, null), 'x') === 'No extra fee (the late fee applies)');
check('no-show: under cancel late or don’t show the late fee applies', noShowValue(fees(1000, 0, 'late_cancel_or_no_show'), 'x') === 'No extra fee (the late fee applies)');
check('no-show: only-if-they-cancel-late is Off', noShowValue(fees(1000, 0, 'late_cancel'), 'x') === 'Off');
check('no-show: no fees is Off', noShowValue(fees(0, 0, 'hold_at_cutoff'), 'x') === 'Off');
check('golfer wording stays describePolicy()’s lines, untouched', payments.includes('t.lines.map((l, i) => <li key={i}>{l}</li>)'));
check('setup shows What golfers see first, Settings last', payments.includes('{setup && golfersSee}') && payments.includes('{!setup && golfersSee}') && payments.indexOf('{setup && golfersSee}') < payments.indexOf('<Group id="cancel" ') && payments.indexOf('{!setup && golfersSee}') > payments.indexOf('<Group id="cancel-remind"'));
check('a staff login reads why on every editable card', (payments.match(/note=\{staffNote\}/g) ?? []).length === 2 && payments.includes('note={policyNote}'));
check('the no-card line follows cardAtBooking', payments.includes("!t.cardAtBooking ? 'No fee to charge"));

if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
console.log('\nALL PASS');
