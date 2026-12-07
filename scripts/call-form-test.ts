// The structured call form (Cam 2026-12-07, lib/call-form.ts), pure: the form is the approved 11-topic agenda in
// order, every field cleans to its type, a patch sets and clears, a login below support reads no typed text, each
// result needs its next step, and the setup pre-fill writes plain course facts only.
//   npx tsx scripts/call-form-test.ts
import { readFileSync } from 'node:fs';
import { AGENDA } from '../src/lib/inquiry-call';
import { CLOSED_REASONS } from '../src/lib/inquiry-status';
import {
  FORM_TOPICS, TOPIC_FIELDS, FORM_RESULTS, NOT_FIT_REASONS, emptyForm, validateForm, applyFormPatch, formLines, lineText, redactForm, coveredCount,
  planOutcome, setupPrefill, loggedOutcome, type CallForm,
} from '../src/lib/call-form';
import { draftFollowUp } from '../src/lib/course-path';
import { callLoggedEmail } from '../src/lib/email-staff';

let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); if (!ok) failed++; };
const read = (f: string) => readFileSync(f, 'utf8');
const NOW = new Date('2026-12-07T15:00:00Z');
const inDays = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString();

// ── The form is the agenda ──
check('the form is the 11 agenda topics, in the agenda’s order', FORM_TOPICS.length === 11 && FORM_TOPICS.every((t, i) => t.key === AGENDA[i].key && t.label === AGENDA[i].label));
check('every topic has quick fields, and no field of a topic has no topic', FORM_TOPICS.every(t => t.fields.length >= 3 && t.fields.length <= 6) && Object.keys(TOPIC_FIELDS).every(k => AGENDA.some(a => a.key === k)));
check('field keys are unique within a topic; a pick or chips field has options', FORM_TOPICS.every(t => new Set(t.fields.map(f => f.key)).size === t.fields.length && t.fields.every(f => (f.type === 'pick' || f.type === 'chips') === !!f.options?.length)));
const has = (topic: string, key: string) => !!TOPIC_FIELDS[topic]?.some(f => f.key === key);
check('Cam’s list maps onto the real topics', has('booking_today', 'how') && has('booking_today', 'software') && has('booking_today', 'pains') && has('tee_times', 'interval') && has('tee_times', 'first') && has('tee_times', 'last')
  && has('tee_times', 'holes') && has('tee_times', 'par') && has('green_fees', 'weekday') && has('green_fees', 'weekend') && has('green_fees', 'twilight') && has('carts_caddies', 'cartFee') && has('carts_caddies', 'range')
  && has('resident_member', 'memberships') && has('people', 'decider') && has('people', 'others') && has('fee_model', 'timing') && has('fee_model', 'objections') && has('fee_model', 'showed'));
check('the four results Cam named, then No answer', FORM_RESULTS.map(r => r.label).join('|') === 'Said yes|Follow-up call|Thinking it over|Not a fit|No answer');
check('every Not a fit reason is a closed reason the pipeline already counts', NOT_FIT_REASONS.every(([k]) => (CLOSED_REASONS as readonly string[]).includes(k)));

// ── Cleaning ──
const junk = validateForm({ topics: { green_fees: { covered: 'yes', fields: { weekday: 3800, weekend: '46', twilight: -1, nope: 1 } }, made_up: { covered: true }, tee_times: { fields: { holes: '18', par: 72.5, interval: '11', first: '7:00', last: '18:30' } }, booking_today: { fields: { how: ['phone', 'fax', 'walk_in'], software: '  Fore  \n Up ' } } }, outcome: { result: 'won' } });
check('only known topics, known fields and well-typed values are kept', JSON.stringify(junk.topics) === JSON.stringify({ green_fees: { covered: false, fields: { weekday: 3800 } }, tee_times: { covered: false, fields: { holes: '18', last: '18:30' } }, booking_today: { covered: false, fields: { how: ['phone', 'walk_in'], software: 'Fore Up' } } }) && !junk.outcome.result, junk);
check('junk in, an empty form out', [null, 'x', 5, [], { topics: 7 }].every(v => JSON.stringify(validateForm(v)) === JSON.stringify(emptyForm())));

// ── A patch sets, clears and ticks; a bad one is refused whole ──
let f = applyFormPatch(emptyForm(), { topics: { green_fees: { covered: true, fields: { weekday: 3800, weekend: 4600 } }, people: { fields: { decider: 'Carol Hill', deciderRole: 'gm' } } } }) as CallForm;
check('patch: fields set, topic ticked', f.topics.green_fees.covered && f.topics.green_fees.fields.weekend === 4600 && f.topics.people.fields.decider === 'Carol Hill' && coveredCount(f) === 1);
f = applyFormPatch(f, { topics: { green_fees: { fields: { weekend: null, twilight: 3000 } } } }) as CallForm;
check('patch: null clears one field and leaves the rest', f.topics.green_fees.fields.weekend === undefined && f.topics.green_fees.fields.weekday === 3800 && f.topics.green_fees.fields.twilight === 3000 && f.topics.green_fees.covered);
check('patch: an unknown topic, an unknown field and a bad value are each refused in words', typeof applyFormPatch(f, { topics: { nope: {} } }) === 'string' && typeof applyFormPatch(f, { topics: { green_fees: { fields: { nope: 1 } } } }) === 'string' && applyFormPatch(f, { topics: { tee_times: { fields: { par: 900 } } } }) === 'Tee times / day: Par isn’t a value that fits.');
check('patch: nothing to apply leaves the form as it is', applyFormPatch(f, null) === f && typeof applyFormPatch(f, 'x') === 'string');

// ── Reading it back ──
f = applyFormPatch(f, { topics: { tee_times: { covered: true, fields: { holes: '18', par: 72, interval: '10', first: '07:00', last: '17:30' } }, booking_today: { covered: true, fields: { how: ['phone', 'software'], software: 'ForeUp', pains: ['no_shows'] } }, assets: { covered: true } } }) as CallForm;
const lines = formLines(f, { green_fees: 'Seniors $30 Tuesdays', cancellation: 'None today' }, true);
check('one line per topic covered or captured, in agenda order', lines.map(l => l.key).join(',') === 'green_fees,tee_times,booking_today,cancellation,assets,people', lines.map(l => l.key));
check('a line reads as the call did', lineText(lines[0]) === 'Green fees: Weekday $38 · Twilight $30 — Seniors $30 Tuesdays' && lineText(lines[1]) === 'Tee times / day: Holes: 18 · Par: 72 · Interval: 10 min · First tee time 7:00 AM · Last tee time 5:30 PM' && lineText(lines[4]) === 'Logo / photos: covered', lines.map(lineText));
const seen = formLines(redactForm(f), { green_fees: 'Seniors $30 Tuesdays' }, false);
check('below support: the picks and numbers, never typed text or a note', !JSON.stringify(seen).includes('Carol') && !JSON.stringify(seen).includes('ForeUp') && !JSON.stringify(seen).includes('Seniors') && seen.some(l => l.text.includes('Pain points: No-shows')) && !JSON.stringify(redactForm(f)).includes('Carol'), seen);
check('…and of a Not a fit, the reason picked but not the words typed with it', JSON.stringify(redactForm({ ...f, outcome: { result: 'not_a_fit', reason: 'Price', reasonNote: 'Town board said no' } }).outcome) === JSON.stringify({ result: 'not_a_fit', reason: 'Price' }));

// ── Each result needs its next step ──
const plan = (i: Record<string, unknown>) => planOutcome(i, NOW);
check('no result: refused', 'error' in plan({}) && 'error' in plan({ result: 'not_now' }));
const yes = plan({ result: 'said_yes' });
check('Said yes needs nothing more', !('error' in yes) && yes.log.result === 'said_yes' && yes.nextCallAt === null);
const fu = plan({ result: 'follow_up_call', nextCallAt: inDays(3) });
check('Follow-up call needs its date and time, and books it', 'error' in plan({ result: 'follow_up_call' }) && 'error' in plan({ result: 'follow_up_call', nextCallAt: inDays(-1) }) && 'error' in plan({ result: 'follow_up_call', nextCallAt: inDays(400) }) && !('error' in fu) && fu.log.result === 'follow_up' && fu.nextCallAt === inDays(3) && fu.log.followUpAt === inDays(3));
const th = plan({ result: 'thinking', checkBackAt: inDays(10) });
check('Thinking it over needs the day to check back, and books no call', 'error' in plan({ result: 'thinking' }) && !('error' in th) && th.log.result === 'follow_up' && th.log.followUpAt === inDays(10) && th.nextCallAt === null);
const nf = plan({ result: 'not_a_fit', reason: 'Uses another platform', reasonNote: '  Three more years on  their contract ', recheckAt: inDays(30) });
check('Not a fit needs a reason; it closes with that reason and keeps the short note', 'error' in plan({ result: 'not_a_fit' }) && 'error' in plan({ result: 'not_a_fit', reason: 'Because' }) && !('error' in nf) && nf.log.result === 'not_now' && nf.log.closedReason === 'Uses another platform' && nf.log.recheckAt === undefined && nf.outcome.reasonNote === 'Three more years on their contract', nf);
const nn = plan({ result: 'not_a_fit', reason: 'Not now', recheckAt: inDays(90) });
check('…only "Timing: not now" keeps a recheck date', !('error' in nn) && nn.log.closedReason === 'Not now' && nn.log.recheckAt === inDays(90) && 'error' in plan({ result: 'not_a_fit', reason: 'Not now', recheckAt: inDays(-2) }));
const na = plan({ result: 'no_answer' });
check('No answer needs nothing; a day to try again is kept when given', !('error' in na) && na.log.result === 'no_answer' && na.log.followUpAt === undefined && (plan({ result: 'no_answer', tryAgainAt: inDays(2) }) as typeof na).log.followUpAt === inDays(2));

// ── The follow-up email: topics covered, the note typed, never the picks and numbers ──
const mail = draftFollowUp({ contactName: 'Glenn Mabry', courseName: 'Tall Pines', result: 'follow_up', covered: lines.map(l => ({ topic: l.short, note: l.note })), nextStep: null, followUpAt: null, nextCall: null, saidYes: false, courseMade: false, linkDays: 7 });
check('the follow-up names each topic covered, with its note when there is one', mail.body.includes('- Green fees: Seniors $30 Tuesdays') && mail.body.includes('\n- Tee times / day\n') && mail.body.includes('- Logo / photos'));
check('…and carries none of the form’s picks or numbers', !mail.body.includes('$38') && !mail.body.includes('7:00') && !mail.body.includes('ForeUp') && !mail.body.includes('No-shows'), mail.body);

// ── What the answers pre-fill ──
const older = applyFormPatch(emptyForm(), { topics: { tee_times: { fields: { holes: '9', par: 36 } }, assets: { fields: { website: 'WWW.TallPines.com/', address: '12 Fairway Rd' } }, carts_caddies: { fields: { range: true, cartFee: 1800 } } } }) as CallForm;
const pre = setupPrefill([f, older]);
check('pre-fill: the newest call that answered wins, the older call fills what it left open', pre.course.holes === 18 && pre.course.par === 72 && pre.course.website === 'https://www.tallpines.com/' && pre.course.address === '12 Fairway Rd', pre.course);
check('pre-fill: only plain course facts are written (holes, par, website, address)', Object.keys(pre.course).sort().join(',') === 'address,holes,par,website');
check('…rates, tee times, the cart fee, memberships and the range are read for the owner, not written', pre.owner.weekdayCents === 3800 && pre.owner.intervalMinutes === 10 && pre.owner.firstTeeTime === '07:00' && pre.owner.lastTeeTime === '17:30' && pre.owner.cartFeeCents === 1800 && pre.owner.hasDrivingRange === true);
const shapeOf = (holes: string | null, par: number | null) => setupPrefill([applyFormPatch(emptyForm(), { topics: { tee_times: { fields: { ...(holes ? { holes } : {}), ...(par ? { par } : {}) } } } }) as CallForm]).course;
check('pre-fill: 27 and 36 holes need nines and rounds, so holes and par are both left for the owner', JSON.stringify(shapeOf('27', 108)) === '{}' && JSON.stringify(shapeOf('36', 144)) === '{}' && JSON.stringify(shapeOf('27', 72)) === '{}');
check('pre-fill: par only inside the shape’s range (9: 27 to 40, 18: 54 to 80)', JSON.stringify(shapeOf('9', 36)) === '{"holes":9,"par":36}' && JSON.stringify(shapeOf('9', 72)) === '{"holes":9}' && JSON.stringify(shapeOf('18', 36)) === '{"holes":18}' && JSON.stringify(shapeOf('18', 108)) === '{"holes":18}' && JSON.stringify(shapeOf(null, 71)) === '{"par":71}' && JSON.stringify(shapeOf(null, 36)) === '{}');
check('pre-fill: the website is stored as the owner’s own save stores it, a whole http(s) address, or not at all', setupPrefill([applyFormPatch(emptyForm(), { topics: { assets: { fields: { website: 'tallpines.example.com/golf' } } } }) as CallForm]).course.website === 'https://tallpines.example.com/golf' && !('website' in setupPrefill([applyFormPatch(emptyForm(), { topics: { assets: { fields: { website: 'ftp://tallpines.example.com' } } } }) as CallForm]).course));
// ── How it went is read from the form only when the call log agrees ──
const withOutcome = (result: string) => ({ ...emptyForm(), outcome: { result } }) as CallForm;
check('the form’s outcome counts only when the call log agrees with it', loggedOutcome(withOutcome('thinking'), { outcome: 'talked', result: 'follow_up' })?.result === 'thinking' && loggedOutcome(withOutcome('follow_up_call'), { outcome: 'talked', result: 'follow_up' })?.result === 'follow_up_call' && loggedOutcome(withOutcome('not_a_fit'), { outcome: 'talked', result: 'not_now' })?.result === 'not_a_fit' && loggedOutcome(withOutcome('said_yes'), { outcome: 'talked', result: 'said_yes' })?.result === 'said_yes' && loggedOutcome(withOutcome('no_answer'), { outcome: 'no_answer', result: 'no_answer' })?.result === 'no_answer');
check('…never on a draft, a cancelled call, or a call logged another way', loggedOutcome(withOutcome('said_yes'), { outcome: 'scheduled', result: null }) === null && loggedOutcome(withOutcome('said_yes'), { outcome: 'cancelled', result: null }) === null && loggedOutcome(withOutcome('said_yes'), { outcome: 'cancelled', result: 'said_yes' }) === null && loggedOutcome(withOutcome('not_a_fit'), { outcome: 'talked', result: 'follow_up' }) === null && loggedOutcome(withOutcome('said_yes'), { outcome: 'talked', result: null }) === null && loggedOutcome(emptyForm(), { outcome: 'talked', result: 'said_yes' }) === null);
check('pre-fill: no calls, nothing', JSON.stringify(setupPrefill([])) === '{"course":{},"owner":{}}' && !('website' in setupPrefill([applyFormPatch(emptyForm(), { topics: { assets: { fields: { website: 'not a site' } } } }) as CallForm]).course));

// ── The page ──
const form = read('src/app/admin/inquiries/[id]/CallForm.tsx');
const path = read('src/app/admin/inquiries/[id]/CoursePath.tsx');
check('the page’s one call guide is the structured form; the logged call reads back as a summary', path.includes('<CallForm key={nextCall.id} path={path} call={nextCall}') && path.includes('<CallSummary key={`summary-${lastCall.id}`} call={lastCall} mail={path.summaryEmail} />') && !read('src/app/admin/inquiries/[id]/PathWork.tsx').includes('CallGuide'));
check('top to bottom: before the call, the topics, the outcome', form.indexOf('<h2>Before the call</h2>') > 0 && form.indexOf('<h2>Before the call</h2>') < form.indexOf('{FORM_TOPICS.map((t, i) => (') && form.indexOf('{FORM_TOPICS.map((t, i) => (') < form.indexOf('<h2>Outcome</h2>'));
check('every topic is a fieldset with a tick, its fields and one short note', form.includes('{FORM_TOPICS.map((t, i) => (') && form.includes('<input type="checkbox" checked={!!covered[t.key]}') && form.includes('aria-label={`Note for ${t.short}`}'));
check('chips are real buttons that say whether they are on (keyboard and screen reader)', form.includes('<button key={String(v)} type="button" aria-pressed={on(v)}') && form.includes('role="group" aria-label={f.label}'));
check('a failed log puts the unsaved changes back, and no autosave can land after the log', form.includes('dirty.current = mergeDirt(unsent, dirty.current);') && form.indexOf('if (inFlight.current) await inFlight.current;') < form.indexOf("action: 'log_call'") && form.indexOf('if (inFlight.current) await inFlight.current;') > form.indexOf('const log = async'));
check('the autosave never carries how the call went', !/save_call[^\n]*outcome/.test(form) && read('src/lib/call-form-server.ts').includes("delete (patch as Record<string, unknown>).outcome;"));
check('the old inquiry read never sends the form (it answers viewers)', /calls: \{ where: \{ kind: 'discovery' \}, orderBy: \{ scheduledAt: 'desc' \}, select: CALL_SELECT \}/.test(read('src/app/api/admin/inquiries/route.ts')) && !/CALL_SELECT = \{[^}]*formJson/.test(read('src/app/api/admin/inquiries/route.ts')));
check('no placeholder words in any input', !/placeholder=/.test(form));
check('the draft saves through the page’s route and the log is one call', form.includes("action: 'save_call'") && form.includes("action: 'log_call'") && !form.includes('/api/admin/outreach/calls/'));
check('the look: no pills, no big radii, no heavy type', !/rounded-(xl|2xl|3xl)|font-black|tracking-widest|uppercase/.test(form + read('src/app/admin/inquiries/[id]/call-form.module.css')));
const route = read('src/app/api/admin/course-path/route.ts');
check('both writes sit behind the route’s gates (signed in, Pipeline area, manager and up)', route.indexOf("areaGate(session, 'pipeline')", route.indexOf('export async function POST')) < route.indexOf("action === 'save_call'") && route.indexOf('outreachRole(session, true)') < route.indexOf("action === 'save_call'") && route.includes("action: 'outreach_call_log'"));
const setup = read('src/app/api/admin/course-setup/route.ts');
check('the pre-fill is written only when the course is created, inside the create', setup.includes('...prefill.course, setup: { create: {} }') && (setup.match(/prefill\.course/g) ?? []).length === 4 && (setup.match(/callPrefill\(/g) ?? []).length === 1);

// ── The summary email: one recipient, never typed ──
const emailSrc = read('src/lib/email.ts');
const sender = emailSrc.slice(emailSrc.indexOf('export async function sendCallLoggedEmail'), emailSrc.indexOf('\n}\n', emailSrc.indexOf('export async function sendCallLoggedEmail')));
check('the call summary goes through getResend() to the admin inbox from lib/contact, and takes no recipient', sender.includes('getResend().emails.send(') && sender.includes('to: ADMIN_EMAIL') && sender.includes('sendCallLoggedEmail(data: CallLoggedData)') && !/@greenreserve\.app/.test(read('src/lib/call-form-server.ts')));
const srv = read('src/lib/call-form-server.ts');
check('…sent only after the log is saved, awaited, and a failure is caught (never undoes the log)', srv.indexOf('await logOutreachCall(') < srv.indexOf('await emailCallSummary(') && srv.includes('return { sent: false, error };') && srv.includes("status: 'failed', error });") && !/void sendCallLoggedEmail|sendCallLoggedEmail\([^)]*\)\.catch/.test(srv));
const built = callLoggedEmail({ inquiryId: 'inq_1', courseName: 'Tall Pines', town: 'Wilson, NC', loggedBy: 'Cam', who: { name: 'Glenn Mabry', role: 'General manager', email: 'glenn@example.com', phone: '+19195550153' }, when: 'Mon, Dec 7 at 10:00 AM ET', result: 'Thinking it over', nextStep: 'Send the one-pager', nextDate: 'Check back Thu, Dec 17', topics: lines.map(l => ({ short: l.short, text: l.text, note: l.note })), otherNotes: 'Friendly.' });
check('the summary email: subject, who, when, result, next step and date, each topic, the link', built.subject === 'Call logged: Tall Pines' && ['Glenn Mabry, General manager', 'glenn@example.com', 'Mon, Dec 7 at 10:00 AM ET', 'Thinking it over', 'Send the one-pager', 'Check back Thu, Dec 17', 'Weekday $38 · Twilight $30', 'Seniors $30 Tuesdays', 'Who decides: Carol Hill', 'Friendly.', '/admin/inquiries/inq_1'].every(x => built.text.includes(x)), built.text);
check('…a topic ticked with nothing captured reads "Covered"; no topics says so', built.text.includes('Covered') && callLoggedEmail({ inquiryId: 'i', courseName: 'X', town: '', loggedBy: 'Cam', who: { name: '', role: '', email: '', phone: '' }, when: 'now', result: 'No answer', topics: [] }).text.includes('Nothing was captured under the agenda topics.'));

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
