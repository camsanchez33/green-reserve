// Cal.com booking questions → the call brief (Cam 2026-12-05): the pure rules in lib/calcom-answers — reading every
// payload shape Cal.com sends, cleaning each answer, parsing the town and state, and filling only what is empty.
// Also checks docs/CALCOM.md lists every question exactly as the code reads it. No database.
//   npx tsx scripts/calcom-answers-test.ts
import { readFileSync } from 'node:fs';
import {
  CALCOM_QUESTIONS, OLD_TOWN_STATE, OLD_NOTES, CALCOM_NOTES_ID, filledLine, demoFilledKeys, readCalcomAnswers, briefFromAnswers, fillEmpty, fillContact, readCalcomName, readCalcomPhone, cleanState,
  parseTownState, bookingNote, NOTES_MAX, type BriefFields, type ContactFields,
} from '../src/lib/calcom-answers';
import { calcomEmbedUrl } from '../src/lib/calcom-url';
import { missingBasics } from '../src/lib/course-path';

let failed = 0;
const check = (name: string, ok: boolean, info?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || info === undefined ? '' : `  ${JSON.stringify(info)}`}`); if (!ok) failed++; };
const r = (value: unknown, label = 'x') => ({ label, value, isHidden: false });
const P = { bookerIsPrimary: true };
const EMPTY: BriefFields = { courseName: '', city: '', state: '', website: '', contactTitle: '', additionalNotes: '' };

// ── The list (Cam 2026-12-05: no holes, no booking method, no green fee) ──
const ids = CALCOM_QUESTIONS.map(q => q.id);
check('the questions, in order (Cam 2026-12-07: city and state are two boxes)', ids.join(' ') === 'course-name city state website role', ids);
check('the labels Cam asked for', CALCOM_QUESTIONS.map(q => q.label).join('|') === 'Course name|City|State|Website|Position at the course');
check('website is optional, the rest required', CALCOM_QUESTIONS.filter(q => !q.required).map(q => q.id).join(' ') === 'website');
check('identifiers are Cal.com-safe (lower case, digits, hyphens)', ids.every(id => /^[a-z0-9-]+$/.test(id)));
check('every select has options', CALCOM_QUESTIONS.every(q => q.type !== 'select' || (q.options?.length ?? 0) >= 2));
const doc = readFileSync('docs/CALCOM.md', 'utf8');
check('docs/CALCOM.md names every identifier, label and option exactly', CALCOM_QUESTIONS.every(q => doc.includes('`' + q.id + '`') && doc.includes(q.label) && (q.options ?? []).every(o => doc.includes(o.label))),
  CALCOM_QUESTIONS.filter(q => !doc.includes('`' + q.id + '`') || !doc.includes(q.label) || !(q.options ?? []).every(o => doc.includes(o.label))).map(q => q.id));
check('docs/CALCOM.md gives each question its own line: identifier, then its label and Required/Optional', CALCOM_QUESTIONS.every(q => new RegExp('Identifier `' + q.id + '`\\n   - Input type: (Short Text|Long Text|Select)\\n   - Label: ' + q.label.replace(/[?.]/g, '\\$&') + '\\n(   - [^\\n]*\\n)*?   - ' + (q.required ? 'Required' : 'Optional') + '\\n').test(doc)));
const DOC_TYPE = { short: 'Short Text', long: 'Long Text', select: 'Select' } as const;
const block = (id: string) => { const at = doc.indexOf('Identifier `' + id + '`\n'); return at < 0 ? '' : doc.slice(at).split('\n\n')[0]; };
check('docs/CALCOM.md gives each question the input type the code expects', CALCOM_QUESTIONS.every(q => block(q.id).split('\n')[1] === `   - Input type: ${DOC_TYPE[q.type]}`), CALCOM_QUESTIONS.map(q => block(q.id).split('\n')[1]));
const order = (text: string, parts: string[]) => parts.every((x, i) => text.indexOf(x) >= 0 && (i === 0 || text.indexOf(x) > text.indexOf(parts[i - 1])));
check('docs/CALCOM.md lists the questions in the code’s order, City then State', order(doc.slice(doc.indexOf('## The questions')), CALCOM_QUESTIONS.map(q => 'Identifier `' + q.id + '`')) && ids.indexOf('state') === ids.indexOf('city') + 1);
check('docs/CALCOM.md: the form top to bottom is name, email, phone, course, city, state, website, position, notes', order(doc.slice(doc.indexOf('## The form, top to bottom'), doc.indexOf('## Set it up')), ['First name', 'Last name', 'Email', 'Phone number', '(`course-name`)', '(`city`)', '(`state`)', '(`website`)', '(`role`)', '`' + CALCOM_NOTES_ID + '`']));
check('docs/CALCOM.md: one notes box, Cal.com’s own; the custom one is not a question to add but is named as still read', doc.includes('identifier `' + CALCOM_NOTES_ID + '`') && !doc.includes('Identifier `' + OLD_NOTES.id + '`') && doc.includes('`' + OLD_NOTES.id + '`') && doc.includes('one notes box'));
check('docs/CALCOM.md says how to split the name, names the phone field and the old box still read', doc.includes('First name') && doc.includes('Last name') && doc.includes('`attendeePhoneNumber`') && doc.includes('`' + OLD_TOWN_STATE.id + '`'));

const LONE_HALF = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

// ── A full booking on the form as it was until 2026-12-07 (one name box, one town-and-state box): still read ──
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

// ── The new form (Cam 2026-12-07): city and state as two boxes ──
const brief = (responses: Record<string, unknown>) => briefFromAnswers(readCalcomAnswers({ responses }));
const nf = brief({ name: r({ firstName: 'Glenn', lastName: 'Mabry' }), email: r('glenn@example.com'), attendeePhoneNumber: r('+15555550100'),
  'course-name': r('Tall Pines Golf Club'), city: r('  Lake   Placid '), state: r('New York'), website: r('tallpines.com'), role: r('General manager'), 'anything-else': r('Call after 2.') });
check('new form: city and state boxes → town and the two-letter state', nf.city === 'Lake Placid' && nf.state === 'NY' && nf.courseName === 'Tall Pines Golf Club' && nf.website === 'tallpines.com' && nf.role === 'General manager' && nf.notes === 'Call after 2.', nf);
check('new form: the split name and the phone are not brief answers', JSON.stringify(Object.keys(nf).sort()) === JSON.stringify(['city', 'courseName', 'notes', 'role', 'state', 'website']), Object.keys(nf));
check('new form: an empty inquiry gets town and state', JSON.stringify(fillEmpty(EMPTY, { city: nf.city, state: nf.state }, P)) === JSON.stringify({ city: 'Lake Placid', state: 'NY' }));
const st = (v: string) => cleanState(v);
check('state: a code in any case or with dots → the code', st('NY') === 'NY' && st('ny') === 'NY' && st(' Ny ') === 'NY' && st('N.Y.') === 'NY' && st('d.c.') === 'DC', [st('ny'), st('N.Y.'), st('d.c.')]);
check('state: a full name in any case → the code', st('New York') === 'NY' && st('new  york') === 'NY' && st('NORTH CAROLINA') === 'NC' && st('District of Columbia') === 'DC' && st('west virginia') === 'WV', [st('new  york'), st('NORTH CAROLINA')]);
check('state: anything else is kept as typed, one line, capped', st('Ontario') === 'Ontario' && st('XX') === 'XX' && st('zz') === 'zz' && st('  Nova\nScotia ') === 'Nova Scotia' && st('x'.repeat(500)).length === 40 && st('') === '', [st('Ontario'), st('XX'), st('x'.repeat(500)).length]);
check('state box kept as typed reaches the brief', brief({ city: 'Toronto', state: 'Ontario' }).state === 'Ontario' && brief({ city: 'Toronto', state: 'Ontario' }).city === 'Toronto');
const cs = (city: string, state?: string) => { const x = brief({ city, ...(state === undefined ? {} : { state }) }); return `${x.city ?? ''}|${x.state ?? ''}`; };
check('"Springfield, IL" typed in the City box: the town alone when the State box agrees or is empty', cs('Springfield, IL', 'Illinois') === 'Springfield|IL' && cs('Springfield, IL') === 'Springfield|IL' && cs('Springfield IL', 'il') === 'Springfield|IL', [cs('Springfield, IL', 'Illinois'), cs('Springfield, IL'), cs('Springfield IL', 'il')]);
check('… and kept whole when the State box says another state', cs('Springfield, IL', 'MO') === 'Springfield, IL|MO', cs('Springfield, IL', 'MO'));
check('a city alone, or a state alone', cs('Port Washington') === 'Port Washington|' && cs('', 'vermont') === '|VT' && cs('West Virginia', 'WV') === 'West Virginia|WV', [cs('Port Washington'), cs('', 'vermont')]);
check('a state alone fills the state when town and state are both empty, and nothing when either is on record', JSON.stringify(fillEmpty(EMPTY, { state: 'VT' }, P)) === JSON.stringify({ state: 'VT' }) && Object.keys(fillEmpty({ ...EMPTY, city: 'Stowe' }, { state: 'VT' }, P)).length === 0 && Object.keys(fillEmpty({ ...EMPTY, state: 'NH' }, { city: 'Stowe', state: 'VT' }, P)).length === 0);
check('city and state boxes win over the old combined box when both are sent', cs('Albany', 'NY') === 'Albany|NY' && (() => { const x = brief({ city: 'Albany', state: 'NY', 'town-state': 'Stowe, VT' }); return x.city === 'Albany' && x.state === 'NY'; })() && (() => { const x = brief({ state: 'NY', 'town-state': 'Stowe, VT' }); return x.city === undefined && x.state === 'NY'; })());
check('the old combined box alone is still read', (() => { const x = brief({ 'town-state': 'Stowe, Vermont' }); return x.city === 'Stowe' && x.state === 'VT'; })() && (() => { const x = briefFromAnswers(readCalcomAnswers({ customInputs: { 'Town and state': 'Bend, OR' } })); return x.city === 'Bend' && x.state === 'OR'; })());
check('labels match too: the new ones and the ones the questions had before', (() => { const x = briefFromAnswers(readCalcomAnswers({ customInputs: { City: 'Bend', State: 'oregon', Website: 'bend.example.com', 'Position at the course': 'Owner', 'Additional notes': 'Hi' } })); return x.city === 'Bend' && x.state === 'OR' && x.website === 'bend.example.com' && x.role === 'Owner' && x.notes === 'Hi'; })()
  && (() => { const x = briefFromAnswers(readCalcomAnswers({ customInputs: { 'Course website': 'old.example.com', 'Your role at the course': 'Head pro', 'Anything you want us to know before the call?': 'Old' } })); return x.website === 'old.example.com' && x.role === 'Head pro' && x.notes === 'Old'; })());
check('a hidden or object City/State answer is ignored', cs('Albany', { firstName: 'x' } as never) === 'Albany|' && brief({ city: { label: 'x', value: 'Hidden', isHidden: true }, state: r('NY') }).city === undefined);

// ── Additional notes: Cal.com's own question (`notes`), the form's one notes box ──
check('notes: Cal.com’s own Additional notes (responses.notes) is what they wrote', brief({ notes: r('Two courses.\r\n\r\n\r\n\r\nOne pro shop.', 'additional_notes') }).notes === 'Two courses.\n\nOne pro shop.' && brief({ notes: 'Bare' }).notes === 'Bare' && brief({ Notes: r('Cased') }).notes === 'Cased');
check('notes: the old custom question is still read, alone, and by its old label', brief({ 'anything-else': r('Old box') }).notes === 'Old box' && briefFromAnswers(readCalcomAnswers({ customInputs: { 'Anything you want us to know before the call?': 'Older' } })).notes === 'Older');
check('notes: with both sent, Cal.com’s own wins; an empty or hidden one falls back to the old', brief({ notes: r('Own'), 'anything-else': r('Custom') }).notes === 'Own' && brief({ notes: r(''), 'anything-else': r('Custom') }).notes === 'Custom' && brief({ notes: { label: 'x', value: 'Hidden', isHidden: true }, 'anything-else': r('Custom') }).notes === 'Custom');
check('notes: capped and cleaned like any answer', (brief({ notes: `a\u202E\u0000b ${'x'.repeat(5000)}` }).notes ?? '').length === NOTES_MAX && brief({ notes: `a\u202E\u0000b` }).notes === 'ab' && brief({ notes: { a: 1 } }).notes === undefined);

// ── Words that are properties of every object are not states (a stranger types them) ──
const PROTO = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__', 'isPrototypeOf', 'toLocaleString', 'Constructor', 'to string'];
check('state: "constructor" and its kind stay text, never a function', PROTO.every(w => typeof cleanState(w) === 'string' && cleanState(w) === w), PROTO.map(w => typeof cleanState(w)));
check('town and state: "X, constructor" has a string state (none)', PROTO.every(w => { const t = parseTownState(`X, ${w}`); return t.state === '' && typeof t.city === 'string' && t.city === `X, ${w}`; }), PROTO.map(w => parseTownState(`X, ${w}`)));
check('… and through a whole booking every brief value is a string', PROTO.every(w => Object.values(brief({ city: w, state: w, 'town-state': `X, ${w}`, role: w, 'course-name': w, notes: w, website: w })).every(v => typeof v === 'string')) && PROTO.every(w => Object.values(brief({ 'town-state': `X, ${w}` })).every(v => typeof v === 'string')));
check('state: a ZIP typed after it is dropped', st('NY 12946') === 'NY' && st('New York, 12946-1234') === 'NY' && st('ny 12946') === 'NY' && st('Ontario 12345') === 'Ontario' && st('12946') === '12946', [st('NY 12946'), st('New York, 12946-1234'), st('Ontario 12345'), st('12946')]);

// ── Who booked: the name, split or not (Cal.com's Name field) ──
const nm = (p: Parameters<typeof readCalcomName>[0]) => { const n = readCalcomName(p); return `${n.firstName}|${n.lastName}|${n.name}`; };
check('name: { firstName, lastName } under value (the split Name field)', nm({ responses: { name: r({ firstName: ' Glenn ', lastName: 'Mabry' }) }, attendees: [{ name: 'Glenn Mabry' }] }) === 'Glenn|Mabry|Glenn Mabry', nm({ responses: { name: r({ firstName: ' Glenn ', lastName: 'Mabry' }) } }));
check('name: a bare { firstName, lastName }', nm({ responses: { name: { firstName: 'Mary Anne', lastName: 'van der Berg' } } }) === 'Mary Anne|van der Berg|Mary Anne van der Berg');
check('name: a string (one full-name box), bare or under value, splits at the first space', nm({ responses: { name: r('Glenn  Mabry Jr') } }) === 'Glenn|Mabry Jr|Glenn Mabry Jr' && nm({ responses: { name: 'Cher' } }) === 'Cher||Cher');
check('name: the split name wins over attendees[0].name; a multi-word first name is kept as typed', nm({ responses: { name: r({ firstName: 'Mary Anne', lastName: 'Lee' }) }, attendees: [{ name: 'Mary Anne Lee' }] }) === 'Mary Anne|Lee|Mary Anne Lee');
check('name: no name response → attendees[0] (its own first/last, else its name split)', nm({ attendees: [{ name: 'Robin Shaw', email: 'r@example.com' }] }) === 'Robin|Shaw|Robin Shaw' && nm({ attendees: [{ name: 'x', firstName: 'Robin', lastName: 'Shaw' }] }) === 'Robin|Shaw|Robin Shaw' && nm({ responses: { name: r('') }, attendees: [{ name: 'Robin Shaw' }] }) === 'Robin|Shaw|Robin Shaw');
check('name: first name only, last name only, and a whole name typed in the first box', nm({ responses: { name: r({ firstName: 'Glenn', lastName: '' }) } }) === 'Glenn||Glenn' && nm({ responses: { name: r({ lastName: 'Mabry' }) } }) === '|Mabry|Mabry' && nm({ responses: { name: r({ firstName: 'Glenn Mabry' }) } }) === 'Glenn|Mabry|Glenn Mabry');
check('name: separate firstName / lastName responses are read', nm({ responses: { firstName: r('Glenn'), lastName: 'Mabry' } }) === 'Glenn|Mabry|Glenn Mabry');
check('name: nothing, junk and odd shapes → empty, never a throw', [undefined, null, {}, { responses: 'x' }, { attendees: 'x' }, { responses: { name: 5 } }, { responses: { name: { firstName: 5, lastName: ['a'] } } }, { responses: { name: [] } }, { attendees: [null] }, { attendees: [{ name: {} }] }].every(p => { try { return nm(p as never) === '||'; } catch { return false; } }));
const bigName = readCalcomName({ responses: { name: r({ firstName: `Al\u202E\u0000 \n${'x'.repeat(5000)}`, lastName: 'y'.repeat(199) + '😀' }) } });
check('name: cleaned (control and bidi characters, newlines), capped, no half emoji', bigName.firstName.startsWith('Al x') && bigName.firstName.length <= 80 && bigName.lastName.length <= 80 && !LONE_HALF.test(bigName.name) && !/[\u0000\u202E\n]/.test(bigName.name), [bigName.firstName.length, bigName.lastName.length]);

// ── Who booked: the phone ──
const ph = (p: Parameters<typeof readCalcomPhone>[0]) => readCalcomPhone(p);
check('phone: the attendee’s number, then attendeePhoneNumber (bare or under value), then a `phone` question', ph({ attendees: [{ phoneNumber: '+15555550100' }], responses: { attendeePhoneNumber: r('+15555550199') } }) === '+15555550100' && ph({ responses: { attendeePhoneNumber: r('+1 (555) 555-0101') } }) === '+1 (555) 555-0101' && ph({ responses: { attendeePhoneNumber: '555.555.0102' } }) === '555.555.0102' && ph({ attendees: [{ phoneNumber: null }], responses: { phone: r('5555550103') } }) === '5555550103' && ph({ responses: { phoneNumber: '555-555-0104' } }) === '555-555-0104');
check('phone: only phone characters, capped; fewer than 7 digits is not a number', ph({ responses: { attendeePhoneNumber: '<b>+1 555 555 0105</b> call me' } }) === '+1 555 555 0105' && ph({ responses: { attendeePhoneNumber: 'x', phone: '12345' } }) === '' && ph({ responses: { attendeePhoneNumber: '5'.repeat(500) } }).length === 40 && ph({ attendees: [{ phoneNumber: 'n/a' }], responses: { attendeePhoneNumber: '5555550106' } }) === '5555550106');
check('phone: nothing and odd shapes → empty', [undefined, {}, { responses: { attendeePhoneNumber: { value: { a: 1 } } } }, { responses: { attendeePhoneNumber: 5555550100 } }, { attendees: [{ phoneNumber: ['5555550100'] }] }].every(p => ph(p as never) === ''));

// ── Who booked → the inquiry's own contact: empties only, and only its own contact ──
const NOBODY: ContactFields = { firstName: '', lastName: '', contactName: '', phone: '' };
const glenn = { name: readCalcomName({ responses: { name: { firstName: 'Glenn', lastName: 'Mabry' } } }), phone: '+15555550100' };
check('contact: an empty contact takes first, last, the joined name and the phone', JSON.stringify(fillContact(NOBODY, glenn, P)) === JSON.stringify({ firstName: 'Glenn', lastName: 'Mabry', contactName: 'Glenn Mabry', phone: '+15555550100' }), fillContact(NOBODY, glenn, P));
check('contact: the same name on record takes first/last and keeps its own spelling', JSON.stringify(fillContact({ ...NOBODY, contactName: 'glenn  mabry', phone: '555' }, glenn, P)) === JSON.stringify({ firstName: 'Glenn', lastName: 'Mabry' }));
check('contact: another name on record is left alone; the empty phone still fills', JSON.stringify(fillContact({ ...NOBODY, contactName: 'Dana Whitfield' }, glenn, P)) === JSON.stringify({ phone: '+15555550100' }));
const named = (first: string, last: string) => ({ name: readCalcomName({ responses: { name: { firstName: first, lastName: last } } }), phone: '' });
check('contact: names outside the Latin alphabet are compared whole: a different one on record is left alone', Object.keys(fillContact({ ...NOBODY, contactName: '王 芳' }, named('李', '伟'), P)).length === 0 && Object.keys(fillContact({ ...NOBODY, contactName: 'Олег Иванов' }, named('Анна', 'Петрова'), P)).length === 0 && Object.keys(fillContact({ ...NOBODY, contactName: '!!!' }, named('Glenn', 'Mabry'), P)).length === 0);
check('… and the same one takes first/last (any case or spacing)', JSON.stringify(fillContact({ ...NOBODY, contactName: ' олег   иванов ' }, named('Олег', 'Иванов'), P)) === JSON.stringify({ firstName: 'Олег', lastName: 'Иванов' }) && JSON.stringify(fillContact({ ...NOBODY, contactName: '李 伟' }, named('李', '伟'), P)) === JSON.stringify({ firstName: '李', lastName: '伟' }));
check('contact: punctuation counts: "Glenn Mabry-Jones" on record is not "Glenn Mabry Jones"', Object.keys(fillContact({ ...NOBODY, contactName: 'Glenn Mabry-Jones' }, named('Glenn', 'Mabry Jones'), P)).length === 0);
check('contact: a first or last name on record is never overwritten or completed', Object.keys(fillContact({ firstName: 'G', lastName: '', contactName: 'Glenn Mabry', phone: '1' }, glenn, P)).length === 0 && Object.keys(fillContact({ firstName: '', lastName: 'Mabry', contactName: '', phone: '1' }, glenn, P)).length === 0);
check('contact: a phone on record is never overwritten', !('phone' in fillContact({ ...NOBODY, phone: '(555) 010-2201' }, glenn, P)));
check('contact: someone other than the inquiry’s contact booking fills nothing', Object.keys(fillContact(NOBODY, glenn, { bookerIsPrimary: false })).length === 0);
check('contact: no name and no phone → nothing', Object.keys(fillContact(NOBODY, { name: readCalcomName({}), phone: '' }, P)).length === 0);
check('contact: nothing in the update is about texting', Object.keys(fillContact(NOBODY, glenn, P)).every(k => ['firstName', 'lastName', 'contactName', 'phone'].includes(k)));
check('provenance: name and phone are named once each', filledLine(['phone', 'firstName', 'lastName', 'contactName', 'contactPhone', 'website']) === 'Filled in from the Cal.com booking: Website, Name, Phone', filledLine(['phone', 'firstName', 'lastName', 'contactName', 'contactPhone', 'website']));

// ── The prefilled link: one name for the one-box form, first/last for the split one ──
const link = new URL(calcomEmbedUrl('https://cal.com/greenreserve/call', { name: ' Glenn  Mabry Jr ', email: 'glenn@example.com', phone: '(555) 555-0100' }));
check('prefill: name, firstName and lastName are all sent', link.searchParams.get('name') === ' Glenn  Mabry Jr ' && link.searchParams.get('firstName') === 'Glenn' && link.searchParams.get('lastName') === 'Mabry Jr' && link.searchParams.get('attendeePhoneNumber') === '+15555550100', link.search);
const linkOne = new URL(calcomEmbedUrl('https://cal.com/greenreserve/call', { name: 'Cher', email: 'c@example.com', phone: '' }));
check('prefill: one word → firstName only; no name → neither', linkOne.searchParams.get('firstName') === 'Cher' && !linkOne.searchParams.has('lastName') && !new URL(calcomEmbedUrl('https://cal.com/x/y', { name: '', email: 'c@example.com', phone: '' })).searchParams.has('firstName'));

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

// ── The webhook's logs never carry what was being saved (a Prisma error prints the whole call: name, phone, email) ──
const route = readFileSync('src/app/api/calcom/webhook/route.ts', 'utf8');
const logs = route.split('\n').filter(l => l.includes('console.error('));
check('webhook: every console.error logs a fixed message or errTag(err), never the error itself', logs.length >= 4 && logs.every(l => /console\.error\('[^']*'(, errTag\(err\))?\)/.test(l) && !/,\s*err\s*\)/.test(l)), logs);

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
