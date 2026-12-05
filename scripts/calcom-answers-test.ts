// Cal.com booking questions → the call brief (Cam 2026-12-05): the pure rules in lib/calcom-answers — reading every
// payload shape Cal.com sends, cleaning each answer, parsing the town and state, and filling only what is empty.
// Also checks docs/CALCOM.md lists every question exactly as the code reads it. No database.
//   npx tsx scripts/calcom-answers-test.ts
import { readFileSync } from 'node:fs';
import { CALCOM_QUESTIONS, filledLine, demoFilledKeys, readCalcomAnswers, briefFromAnswers, fillEmpty, parseTownState, bookingNote, NOTES_MAX, type BriefFields } from '../src/lib/calcom-answers';
import { missingBasics } from '../src/lib/course-path';

let failed = 0;
const check = (name: string, ok: boolean, info?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || info === undefined ? '' : `  ${JSON.stringify(info)}`}`); if (!ok) failed++; };
const r = (value: unknown, label = 'x') => ({ label, value, isHidden: false });
const P = { bookerIsPrimary: true };
const EMPTY: BriefFields = { courseName: '', city: '', state: '', website: '', contactTitle: '', additionalNotes: '' };

// ── The list (Cam 2026-12-05: no holes, no booking method, no green fee) ──
const ids = CALCOM_QUESTIONS.map(q => q.id);
check('the questions, in order', ids.join(' ') === 'course-name town-state website role anything-else', ids);
check('identifiers are Cal.com-safe (lower case, digits, hyphens)', ids.every(id => /^[a-z0-9-]+$/.test(id)));
check('every select has options', CALCOM_QUESTIONS.every(q => q.type !== 'select' || (q.options?.length ?? 0) >= 2));
const doc = readFileSync('docs/CALCOM.md', 'utf8');
check('docs/CALCOM.md names every identifier, label and option exactly', CALCOM_QUESTIONS.every(q => doc.includes('`' + q.id + '`') && doc.includes(q.label) && (q.options ?? []).every(o => doc.includes(o.label))),
  CALCOM_QUESTIONS.filter(q => !doc.includes('`' + q.id + '`') || !doc.includes(q.label) || !(q.options ?? []).every(o => doc.includes(o.label))).map(q => q.id));

// ── A full booking (Cal.com's `responses` shape today) ──
const full = readCalcomAnswers({ responses: {
  name: r('Glenn Mabry'), email: r('glenn@example.com'), attendeePhoneNumber: r('+15555550100'),
  'course-name': r('  Tall   Pines Golf Club '), 'town-state': r('Springfield, Illinois'), website: r('https://www.TallPines.com/'),
  role: r('Head pro'), 'anything-else': r('We run a league on Tuesdays.\r\n\r\n\r\n\r\nCall after 2.'),
} });
const b = briefFromAnswers(full);
check('course name: trimmed, spaces collapsed', b.courseName === 'Tall Pines Golf Club', b);
check('town and state: "Springfield, Illinois" → Springfield / IL', b.city === 'Springfield' && b.state === 'IL', b);
check('website: cleaned like the course facts form', b.website === 'tallpines.com', b.website);
check('role kept', b.role === 'Head pro', b);
check('notes keep paragraphs, at most one blank line', b.notes === 'We run a league on Tuesdays.\n\nCall after 2.', b.notes);
check('Cal.com’s own fields are not taken for brief fields', !('email' in b) && !('name' in b));
const all = fillEmpty(EMPTY, b, P);
check('an empty inquiry gets every answer', all.courseName === 'Tall Pines Golf Club' && all.city === 'Springfield' && all.state === 'IL' && all.website === 'tallpines.com' && all.contactTitle === 'Head pro' && all.additionalNotes === b.notes, all);
const left = missingBasics({ ...EMPTY, ...all, holes: null, greenFeeRange: '', currentBookingMethod: '' });
check('… its brief misses only what the form does not ask (holes, rates, how they book)', left.join('|') === 'Holes|Public rates|How they take bookings today', left);

// ── Not mapped (Cam 2026-12-05) ──
const not = briefFromAnswers(readCalcomAnswers({ responses: { holes: r('18'), 'booking-method': r('Phone calls'), 'green-fee': r('$40'), currentBookingMethod: 'x', greenFeeRange: 'y' } }));
check('holes, booking method and green fee are never mapped, even if Cal.com sends them', Object.keys(not).length === 0, not);

// ── Other shapes ──
const bare = briefFromAnswers(readCalcomAnswers({ responses: { course_name: 'Ridge View', TownState: 'Albany NY', Role: 'owner' } }));
check('bare values, underscores and case all match', bare.courseName === 'Ridge View' && bare.city === 'Albany' && bare.state === 'NY' && bare.role === 'Owner', bare);
const old = briefFromAnswers(readCalcomAnswers({ customInputs: { 'Course name': 'Old Mill', 'Your role at the course': 'Something else' } }));
check('the old customInputs (keyed by label) are read; "Something else" → Other', old.courseName === 'Old Mill' && old.role === 'Other', old);
const uf = briefFromAnswers(readCalcomAnswers({ userFieldsResponses: { website: { label: 'x', value: 'oldmill.org' }, role: { label: 'x', value: ['General manager', 'Head pro'] } } }));
check('userFieldsResponses and a multi-pick list', uf.website === 'oldmill.org' && uf.role === 'General manager, Head pro', uf);
check('responses win over the older shapes', briefFromAnswers(readCalcomAnswers({ responses: { 'course-name': r('New') }, customInputs: { 'Course name': 'Old' } })).courseName === 'New');
check('the old courseName / golfCourse keys still read', briefFromAnswers(readCalcomAnswers({ responses: { courseName: r('A') } })).courseName === 'A' && briefFromAnswers(readCalcomAnswers({ responses: { golf_course: 'B' } })).courseName === 'B');
check('a hidden field is ignored', briefFromAnswers(readCalcomAnswers({ responses: { 'course-name': { label: 'x', value: 'Hidden', isHidden: true } } })).courseName === undefined);
check('a typed role that matches no option is kept as typed', briefFromAnswers(readCalcomAnswers({ responses: { role: 'Superintendent' } })).role === 'Superintendent');

// ── Partial, missing, junk ──
check('nothing at all → nothing', Object.keys(briefFromAnswers(readCalcomAnswers(undefined))).length === 0 && Object.keys(briefFromAnswers(readCalcomAnswers({ responses: 'x', customInputs: [1, 2] } as never))).length === 0);
const part = briefFromAnswers(readCalcomAnswers({ responses: { 'course-name': r('Only Name'), unknown_question: r('ignored'), website: r('') } }));
check('partial answers: only what was answered; unknown questions ignored', JSON.stringify(part) === JSON.stringify({ courseName: 'Only Name' }), part);
check('a website that is not one → none', briefFromAnswers(readCalcomAnswers({ responses: { website: 'javascript:alert(1)' } })).website === undefined && briefFromAnswers(readCalcomAnswers({ responses: { website: 'not a site' } })).website === undefined);
check('an object for a text answer → none', briefFromAnswers(readCalcomAnswers({ responses: { 'course-name': { label: 'x', value: { firstName: 'a' } } } })).courseName === undefined);

// ── Town and state ──
const ts = (s: string) => { const t = parseTownState(s); return `${t.city}|${t.state}`; };
check('town/state forms', ts('Springfield, IL') === 'Springfield|IL' && ts('Springfield IL') === 'Springfield|IL' && ts('Lake Placid, New York 12946') === 'Lake Placid|NY' && ts('Washington, D.C.') === 'Washington|DC' && ts('St. Paul, mn') === 'St. Paul|MN' && ts('Port Washington, NY') === 'Port Washington|NY' && ts('Bend, Oregon, USA') === 'Bend|OR', [ts('Springfield, IL'), ts('Lake Placid, New York 12946'), ts('Washington, D.C.'), ts('St. Paul, mn'), ts('Port Washington, NY'), ts('Bend, Oregon, USA')]);
check('no comma and no capital code at the end → kept whole as the town', ['Port Washington', 'West Virginia', 'Kansas City Missouri', 'Come on in', 'Somewhere near the lake', 'New York', 'Springfield il'].every(t => ts(t) === `${t}|`), ['Port Washington', 'West Virginia', 'Come on in', 'Springfield il'].map(ts));
check('a comma with no state after it → kept whole', ts('not sure, call me') === 'not sure, call me|' && ts('Paris, France') === 'Paris, France|');
check('a state alone is kept as typed, never an empty town with a state', ts('IL') === 'IL|' && ts(', IL') === ', IL|', [ts('IL'), ts(', IL')]);
const city = parseTownState('Springfield, IL');
check('town and state fill together, only when both are empty', JSON.stringify(fillEmpty(EMPTY, city, P)) === JSON.stringify({ city: 'Springfield', state: 'IL' }) && Object.keys(fillEmpty({ ...EMPTY, state: 'MO' }, city, P)).length === 0 && Object.keys(fillEmpty({ ...EMPTY, city: 'Elsewhere' }, city, P)).length === 0);
check('a town with no state fills the town alone when both are empty', JSON.stringify(fillEmpty(EMPTY, { city: 'Somewhere' }, P)) === JSON.stringify({ city: 'Somewhere' }));

// ── Hostile and oversized ──
const huge = 'x'.repeat(50_000);
const h = briefFromAnswers(readCalcomAnswers({ responses: { 'course-name': r(`<script>alert(1)</script>${huge}`), 'town-state': r(huge), role: r(huge), website: r(`https://${huge}.com`), 'anything-else': r(`line\u202Eevil\u0000\u200B ${huge}`) } }));
check('every field is length-capped', (h.courseName?.length ?? 0) <= 200 && (h.city?.length ?? 0) <= 100 && (h.role?.length ?? 0) <= 100 && (h.website?.length ?? 0) <= 200 && (h.notes?.length ?? 0) <= NOTES_MAX, { n: h.courseName?.length, c: h.city?.length, w: h.website?.length, notes: h.notes?.length });
check('markup is kept as plain text, never interpreted (React escapes it)', h.courseName!.startsWith('<script>alert(1)</script>'));
check('control, zero-width and bidi-override characters are stripped', !/[\u0000\u200B\u202E]/.test(h.notes!) && h.notes!.startsWith('lineevil x'), h.notes?.slice(0, 20));
const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const cutEmoji = briefFromAnswers(readCalcomAnswers({ responses: { 'anything-else': 'x'.repeat(NOTES_MAX - 1) + '😀 more', 'course-name': 'y'.repeat(199) + '⛳🏌' } }));
check('a cut through an emoji leaves no half of it', !LONE.test(cutEmoji.notes!) && cutEmoji.notes!.length === NOTES_MAX - 1 && !LONE.test(cutEmoji.courseName!), [cutEmoji.notes?.length, cutEmoji.courseName?.slice(-3)]);
const lone = briefFromAnswers(readCalcomAnswers({ responses: { 'course-name': 'Tall \uD83D Pines\uDE00', 'town-state': 'Albany\uDC00, NY', 'anything-else': 'hi \uD800' } }));
check('a lone surrogate in the input is dropped', lone.courseName === 'Tall Pines' && lone.city === 'Albany' && lone.state === 'NY' && lone.notes === 'hi', lone);
check('a whole emoji is kept', briefFromAnswers(readCalcomAnswers({ responses: { 'anything-else': 'See you ⛳😀' } })).notes === 'See you ⛳😀');
check('newlines in a one-line field become spaces', briefFromAnswers(readCalcomAnswers({ responses: { 'course-name': 'Tall\nPines\tGC' } })).courseName === 'Tall Pines GC');
check('a huge payload with many keys does not throw', (() => { const many: Record<string, string> = {}; for (let i = 0; i < 5000; i++) many[`k${i}`] = huge; try { readCalcomAnswers({ responses: many }); return true; } catch { return false; } })());
check('a deeply nested value is not followed', briefFromAnswers(readCalcomAnswers({ responses: { 'course-name': { value: { value: { value: { value: 'deep' } } } } } })).courseName === undefined);

// ── Never overwrite ──
const filledIn: BriefFields = { courseName: 'Admin Name', city: 'Admin Town', state: '', website: 'admin.com', contactTitle: 'GM', additionalNotes: 'From the form.' };
const keep = fillEmpty(filledIn, b, P);
check('nothing is filled where anything is on record (state is empty but the town is not)', Object.keys(keep).length === 0, keep);
check('admin’s town, website, role and name are untouched', !('city' in keep) && !('state' in keep) && !('website' in keep) && !('contactTitle' in keep) && !('courseName' in keep));
check('"They wrote" is never added to: the note is kept apart', !('additionalNotes' in keep) && bookingNote(filledIn, b) === b.notes);
check('an empty "They wrote" takes the note, and then none is kept apart', all.additionalNotes === b.notes && bookingNote(EMPTY, b) === null);
check('the same note again (a reschedule) is not kept twice; a different note that only contains it still is', bookingNote({ additionalNotes: `  ${b.notes}  ` }, b) === null && bookingNote({ additionalNotes: 'Call' }, { notes: 'Call after 2' }) === 'Call after 2' && bookingNote({ additionalNotes: 'Call after 2. Thanks' }, { notes: 'Call' }) === 'Call');
check('whitespace-only on record counts as empty', fillEmpty({ ...EMPTY, city: '   ' }, { city: 'X' }, P).city === 'X' && fillEmpty({ ...EMPTY, additionalNotes: ' ' }, { notes: 'n' }, P).additionalNotes === 'n');
check('someone other than the inquiry’s contact booking does not set its role', !('contactTitle' in fillEmpty(EMPTY, { role: 'Owner', city: 'X' }, { bookerIsPrimary: false })) && fillEmpty(EMPTY, { role: 'Owner', city: 'X' }, { bookerIsPrimary: false }).city === 'X');
check('provenance: the fields filled, in plain words, once each', filledLine(['note', 'city', 'state', 'contactTitle', 'contactRole', 'additionalNotes']) === 'Filled in from the Cal.com booking: Town, State, Role, What they wrote, A note' && filledLine([]) === null && filledLine(['holes']) === null);
check('provenance: a demo names what its answers gave', filledLine(demoFilledKeys(b)) === 'Filled in from the Cal.com booking: Course name, Town, State, Website, Role, What they wrote' && demoFilledKeys({}).length === 0);
check('no answers → no update', Object.keys(fillEmpty(EMPTY, {}, P)).length === 0);

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
