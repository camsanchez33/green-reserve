// #457 follow-up (lanes/build.md "Golfer lane: the golfer confirmation page shows the new confirmation-email parts"):
// the booking confirmation page shows the same course-written lines as the confirmation email — arrival, dress code,
// parking, note and contact — from the one function (lib/confirmation-parts confirmationLines), never a second copy.
// Run: npx tsx scripts/confirmation-page-parts-test.ts
import { readFileSync } from 'fs';
import { normalizeDbCourse } from '../src/lib/normalize-course';
import { confirmationLines, confirmationPartsOf, DEFAULT_ARRIVAL } from '../src/lib/confirmation-parts';
import { confirmationNotes } from '../src/lib/email-golfer';

let failed = 0;
const check = (name: string, ok: boolean, d?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!ok) failed++; };

const base = { id: 'c1', slug: 'x', name: 'Pine Hollow', schedules: [], photos: [], teeSets: [], nines: [], shopItems: [] };
const written = {
  ...base,
  confirmationArrival: ' Check in at the starter hut. ',
  dresscode: ['Collared shirts', ' ', 'No denim'],
  confirmationParking: 'Lot behind the clubhouse.',
  confirmationNote: 'Carts are 90-degree today.',
  confirmationContact: 'Questions: (555) 010-2000',
};

const page = normalizeDbCourse(written).confirmation_lines;
check('the payload carries every part the course wrote, in the email\'s order', JSON.stringify(page) === JSON.stringify([
  { label: 'Arrival', text: 'Check in at the starter hut.' },
  { label: 'Dress code', text: 'Collared shirts\nNo denim' },
  { label: 'Parking', text: 'Lot behind the clubhouse.' },
  { label: '', text: 'Carts are 90-degree today.' },
  { label: '', text: 'Questions: (555) 010-2000' },
]), page);
const email = confirmationNotes({ parts: confirmationPartsOf(written) });
check('…exactly the lines the confirmation email shows', JSON.stringify(page.map(l => [l.label || undefined, l.text])) === JSON.stringify(email.map(n => [n.label, n.text])), { page, email });

check('nothing written → the email\'s default arrival line, unlabelled', JSON.stringify(normalizeDbCourse(base).confirmation_lines) === JSON.stringify([{ label: '', text: DEFAULT_ARRIVAL }]));
check('only a note (PERS-1) → the note alone, no default arrival, as the email', JSON.stringify(normalizeDbCourse({ ...base, confirmationNote: 'See you soon' }).confirmation_lines) === JSON.stringify([{ label: '', text: 'See you soon' }]));
check('the payload is confirmationLines itself, not a copy', JSON.stringify(normalizeDbCourse(written).confirmation_lines) === JSON.stringify(confirmationLines(confirmationPartsOf(written))));
check('the old note field stays for older pages', normalizeDbCourse(written).confirmation_note === 'Carts are 90-degree today.');

const src = readFileSync('src/app/book/BookClient.tsx', 'utf8');
const conf = src.slice(src.indexOf('if (confirmedData) {'), src.indexOf('What happens next'));
check('the confirmation page renders confirmation_lines', conf.includes('course.confirmation_lines') && conf.includes('l.label') && conf.includes('l.text'));
check('…and falls back to the note when the payload has no lines', conf.includes('course?.confirmation_note'));
check('…never policy wording of its own (describePolicy stays the only source)', !/refund|cancel/i.test(conf.slice(conf.indexOf('PERS-1 / #457'))));

if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
