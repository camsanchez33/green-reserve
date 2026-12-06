// One page per course (Cam 2026-12-04): the pure rules in lib/course-path — the stage a course is at, the brief's
// missing basics and the after-call email draft. No database.
//   npx tsx scripts/course-path-test.ts
import { pathStage, setupEra, saidYesMoment, stageStates, missingBasics, draftFollowUp, validateEmail, PATH_STAGES, EMAIL_BODY_MAX, EMAIL_SUBJECT_MAX, plainFactsEdit, factLabels } from '../src/lib/course-path';
import { subjectLine } from '../src/lib/email-layout';
import { nextStep } from '../src/lib/inquiry-board';
import { queueSignal } from '../src/lib/inquiry-status';
import { buildInquiryQueueRows } from '../src/lib/inquiry-action-queue';

let failed = 0;
const check = (name: string, ok: boolean, info?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || info === undefined ? '' : `  ${JSON.stringify(info)}`}`); if (!ok) failed++; };

// ── Stage ──
check('six stages, in order', PATH_STAGES.map(s => s.label).join(' · ') === 'Lead · Call · Follow-up · Said yes · Setup · Live');
check('nothing on record → lead', pathStage({ saidYes: false, calls: [], course: null }) === 'lead');
check('a call on the calendar → call', pathStage({ saidYes: false, calls: [{ outcome: 'scheduled' }], course: null }) === 'call');
check('a call logged, nothing booked → follow-up', pathStage({ saidYes: false, calls: [{ outcome: 'talked', result: 'follow_up' }], course: null }) === 'followup');
check('no answer is a logged call too', pathStage({ saidYes: false, calls: [{ outcome: 'no_answer', result: 'no_answer' }], course: null }) === 'followup');
check('a logged call and the next one booked → call', pathStage({ saidYes: false, calls: [{ outcome: 'talked', result: 'follow_up' }, { outcome: 'scheduled' }], course: null }) === 'call');
check('a cancelled call alone is still a lead', pathStage({ saidYes: false, calls: [{ outcome: 'cancelled' }], course: null }) === 'lead');
check('said yes (the stamp) → yes, even with a call booked', pathStage({ saidYes: true, calls: [{ outcome: 'scheduled' }], course: null }) === 'yes');
check('said yes (a call logged Said yes, no stamp) → yes', pathStage({ saidYes: false, calls: [{ outcome: 'talked', result: 'said_yes' }], course: null }) === 'yes');
check('a course in setup → setup', pathStage({ saidYes: true, calls: [], course: { hasSetup: true, live: false } }) === 'setup');
check('a live course → live', pathStage({ saidYes: false, calls: [], course: { hasSetup: true, live: true } }) === 'live');
const st = stageStates('followup');
check('the strip: earlier stages done, this one now, later ones to come', st.map(s => s.state).join(',') === 'done,done,now,todo,todo,todo');
check('live: every stage done', stageStates('live').every(s => s.state === 'done'));

// ── Brief ──
check('a demo booking is missing its basics', missingBasics({ city: '', state: '', holes: null, website: '', greenFeeRange: '', currentBookingMethod: '' }).join(',') === 'Town,State,Holes,Website,Public rates,How they take bookings today');
check('a full brief is missing nothing', missingBasics({ city: 'Sanford', state: 'NC', holes: 18, website: 'x.example', greenFeeRange: '$38', currentBookingMethod: 'Phone only' }).length === 0);

// ── The after-call email ──
const base = { contactName: 'Glenn Mabry', courseName: 'Tall Pines Golf Club', covered: [{ topic: 'Green fees', note: '$38 weekdays,\n$46 weekends' }, { topic: 'Booking method today', note: 'Phone only' }], nextStep: 'Send the fee one-pager.', followUpAt: '2026-12-08T17:00:00Z', nextCall: null, saidYes: false, courseMade: false, linkDays: 7 };
const d1 = draftFollowUp({ ...base, result: 'follow_up' });
check('draft: greets by first name and lists what was covered, one line each', d1.body.startsWith('Hi Glenn,\n\nThanks for the time on our call.') && d1.body.includes('- Green fees: $38 weekdays, $46 weekends\n- Booking method today: Phone only'), d1.body);
check('draft: no call booked → the follow-up day and the next step', d1.body.includes('I’ll follow up on Tue, Dec 8. Before then: Send the fee one-pager.') && d1.subject === 'Tall Pines Golf Club: what we covered and what’s next', d1);
const d2 = draftFollowUp({ ...base, result: 'follow_up', nextCall: { scheduledAt: '2026-12-08T20:00:00Z', direction: 'we_call' } });
check('draft: the next call’s time, in Eastern, replaces the follow-up day', d2.body.includes('Our next call is Tue, Dec 8 at 3:00 PM ET. I’ll call you.') && !d2.body.includes('I’ll follow up on'), d2.body);
const d3 = draftFollowUp({ ...base, result: 'said_yes', saidYes: true, courseMade: true, nextStep: null, followUpAt: null });
check('draft: said yes with the course made → names the setup-link email, never a link', d3.body.includes('Your setup link is in a separate email from GreenReserve, titled “Set up Tall Pines Golf Club on GreenReserve”. It works for 7 days') && !/https?:\/\//.test(d3.body), d3.body);
const d4 = draftFollowUp({ ...base, result: 'said_yes', saidYes: true, courseMade: false, nextStep: null, followUpAt: null });
check('draft: said yes, no course yet → the link comes next', d4.body.includes('Next I’ll send your setup link.'));
const d5 = draftFollowUp({ ...base, result: 'no_answer', covered: [] });
check('draft: no answer → a short sorry with the day to try again', d5.subject === 'Tall Pines Golf Club: sorry I missed you' && d5.body.includes('I’ll try you again on Tue, Dec 8.'), d5);
const d6 = draftFollowUp({ ...base, result: 'follow_up', covered: [], nextStep: null, followUpAt: null });
check('draft: nothing noted and nothing next → still a sendable note, no empty list', !d6.body.includes('Here is what we covered') && d6.subject === 'Tall Pines Golf Club: what we covered');
check('draft: no price or policy words of ours, and no sign-off (the email adds it)', ![d1, d2, d3, d4, d5, d6].some(d => /\$1\.50|cancellation fee|GreenReserve ·/.test(d.body)));
check('send: a subject and a body are both needed', 'error' in validateEmail({ subject: '', body: 'x' }) && 'error' in validateEmail({ subject: 'x', body: '  ' }));
check('send: an over-long body is refused', 'error' in validateEmail({ subject: 'x', body: 'y'.repeat(EMAIL_BODY_MAX + 1) }));
check('send: the subject cap is the one every email is cut to, so what is typed is what is sent', EMAIL_SUBJECT_MAX === 140 && subjectLine('s'.repeat(EMAIL_SUBJECT_MAX)).length === EMAIL_SUBJECT_MAX && !('error' in validateEmail({ subject: 's'.repeat(EMAIL_SUBJECT_MAX), body: 'x' })) && 'error' in validateEmail({ subject: 's'.repeat(EMAIL_SUBJECT_MAX + 1), body: 'x' }));
check('draft: a very long course name never drafts a subject over the cap', draftFollowUp({ contactName: 'A B', courseName: 'N'.repeat(150), result: 'follow_up', covered: [], nextStep: 'x', followUpAt: null, nextCall: null, saidYes: false, courseMade: false, linkDays: 7 }).subject.length <= EMAIL_SUBJECT_MAX);
const ok = validateEmail({ subject: '  Hello   there ', body: 'a\r\nb ' });
check('send: trimmed, one-line subject, Unix newlines', !('error' in ok) && ok.subject === 'Hello there' && ok.body === 'a\nb');

// ── An edit to the course's facts reads in plain words ──
check('facts edit: field names become plain labels, once each', plainFactsEdit('Course facts edited (city, state, website, holes, currentBookingMethod, greenFeeRange)') === 'Course facts edited (Town, State, Website, Holes, How they take bookings today, Public rates)' && factLabels(['latitude', 'longitude']).join() === 'Location');
check('facts edit: one already in plain words, and any other line, is left as it is', plainFactsEdit('Course facts edited (Town, Holes)') === 'Course facts edited (Town, Holes)' && plainFactsEdit('Call booked for Wed by Cam') === 'Call booked for Wed by Cam');

// ── A yes from before the inquiry was last closed does not count ──
const t0 = new Date('2026-11-01T12:00:00Z'), t1 = new Date('2026-11-10T12:00:00Z'), t2 = new Date('2026-11-20T12:00:00Z');
check('said yes: never closed → the earliest evidence is the moment', saidYesMoment([t1, null, t0], null)?.getTime() === t0.getTime() && saidYesMoment([null, undefined], null) === null);
check('said yes: closed after it → it no longer counts', saidYesMoment([t0], t1) === null && saidYesMoment([t1], t1) === null);
check('said yes: said again after the close → the new moment counts, the old one does not', saidYesMoment([t0, t2], t1)?.getTime() === t2.getTime());

// ── Which setup an inquiry belongs to ──
check('era: a built course decides (with a setup → new, without → old), whatever the status', setupEra({ status: 'building', course: { hasSetup: true } }) === 'v2' && setupEra({ status: 'details_submitted', course: { hasSetup: true } }) === 'v2' && setupEra({ status: 'building', course: { hasSetup: false } }) === 'old');
check('era: no course yet → new, unless its old sheet is out or back', setupEra({ status: 'pending', course: null }) === 'v2' && setupEra({ status: 'in_review', course: null }) === 'v2' && setupEra({ status: 'details_requested', course: null }) === 'old' && setupEra({ status: 'details_submitted', course: null }) === 'old' && setupEra({ status: 'rejected', course: null }) === 'v2');

// ── The old sheet paths are retired for a course of the new setup (decision 2) ──
const days = (n: number) => new Date(Date.now() - n * 86_400_000);
const talked = { status: 'in_review', createdAt: days(9), id: 'i1', calls: [{ scheduledAt: days(2), outcome: 'talked' }], events: [] };
check('board, old setup: after the call it still says Send the setup sheet', nextStep({ ...talked })?.key === 'send_sheet');
check('board, new setup: after the call it says Follow up, never the sheet', nextStep({ ...talked, newSetup: true })?.label === 'Follow up');
const yesNoCall = { status: 'in_review', createdAt: days(9), id: 'i4', calls: [], newSetup: true, saidYesAt: days(1), events: [] };
check('board, new setup: a course that said yes says Create the course, not Book a call', nextStep({ ...yesNoCall })?.label === 'Create the course' && nextStep({ ...yesNoCall, saidYesAt: null })?.key === 'book_call' && nextStep({ ...yesNoCall, newSetup: false })?.key === 'book_call');
check('…but not when it was closed and restored since that yes', nextStep({ ...yesNoCall, saidYesAt: days(5), events: [{ fromStatus: 'in_review', toStatus: 'rejected', actorName: 'Cam', createdAt: days(3) }, { fromStatus: 'rejected', toStatus: 'in_review', actorName: 'Restored by Cam', createdAt: days(2) }] })?.key === 'book_call');
const building = { status: 'building', createdAt: days(9), id: 'i2', calls: [], events: [{ fromStatus: 'in_review', toStatus: 'building', actorName: 'Cam', createdAt: days(6) }] };
check('board, old setup (RETIRE-OLD-INQUIRY): a built course says what blocks going live, never the preview', nextStep({ ...building })?.key === 'check_golive' && nextStep({ ...building, oldGate: { stripe: true, agreement: true } })?.key === 'set_live');
check('board, new setup: a course in setup says Open setup, never the preview', nextStep({ ...building, newSetup: true })?.label === 'Open setup');
check('queue, old setup: a built course with its gate unread is your move, to look (no preview words)', queueSignal({ ...building }).yourMove && !/preview/i.test(queueSignal({ ...building }).reason));
const ns = queueSignal({ ...building, newSetup: true });
check('queue, new setup: a course in setup waits on the owner and is not your move', !ns.yourMove && ns.waitingOn === 'them' && !/preview|sheet/i.test(ns.reason), ns);
const row = buildInquiryQueueRows([{ id: 'i3', courseName: 'X', status: 'in_review', createdAt: days(20), events: [], calls: [{ scheduledAt: days(10), outcome: 'talked' }], newSetup: true }])[0];
check('Overview, new setup: an inquiry that is your move is never told to request the details sheet', !!row && !/sheet/i.test(row.doThis) && row.doThis.includes('create the course once they say yes'), row);

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
