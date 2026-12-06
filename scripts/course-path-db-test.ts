// One page per course (Cam 2026-12-04) against a real database: the page's read (brief, stage, calls with their
// agenda notes, the follow-up draft, one notes list, the timeline), its writes (note, Said yes, book a call, send
// the follow-up) and what a viewer may not see. Resend is stubbed: every email is captured, none leaves.
//   npx tsx scripts/course-path-db-test.ts
type Sent = { to: string; subject: string; html: string; text: string };
const sent: Sent[] = [];
let sendFails = false;
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('resend').Resend = class { emails = { send: async (o: Sent) => { if (sendFails) return { data: null, error: { message: 'Resend down' } }; sent.push(o); return { data: { id: 'stub' }, error: null }; } }; };
process.env.RESEND_API_KEY ||= 're_test';

import { PrismaClient } from '@prisma/client';
import { coursePath, openInquiries, addPipelineNote, markSaidYes, scheduleCall, sendPathEmail, eventLine } from '../src/lib/course-path-server';
import { addCourse, logOutreachCall, saveCallNotes, listOutreach } from '../src/lib/outreach-server';
import { WIPED_TABLES, KEPT_TABLES } from '../src/lib/data-reset';
import { withNewSetup, isNewSetup } from '../src/lib/new-setup';
import { goLive } from '../src/lib/course-golive';
import { nextStep } from '../src/lib/inquiry-board';
import { buildInquiryQueueRows } from '../src/lib/inquiry-action-queue';
import { currentVersion } from '../src/lib/agreements';
import { queueSignal, encodeResubmit } from '../src/lib/inquiry-status';
import { encodeChangesRequested } from '../src/lib/change-requests';

const prisma = new PrismaClient();
const TAG = 'coursepathdbtest';
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); if (!ok) failed++; };
const ADMIN = { id: 'admin-test', name: 'Test Admin' };
const full = { canSeeContactDetails: true }, viewerOnly = { canSeeContactDetails: false };
const INQ = { contactTitle: '', phone: '+19195550153', address: '', zipCode: '', courseType: '', lookingFor: [] as string[] };

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.courseInquiry.deleteMany({ where: { courseName: { startsWith: TAG } } });
  await prisma.courseSetup.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.agreementAcceptance.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

async function main() {
  await cleanup();
  check('the new tables survive the launch wipe with the pipeline', ['PipelineNote', 'PipelineEmail'].every(t => (KEPT_TABLES as readonly string[]).includes(t) && !(WIPED_TABLES as readonly string[]).includes(t)));

  // ── A demo booking: a name, an email and a call; nothing else ──
  const inq = await prisma.courseInquiry.create({ data: { ...INQ, firstName: 'Glenn', lastName: 'Mabry', contactName: 'Glenn Mabry', email: `${TAG}+glenn@t.local`, courseName: `${TAG} Tall Pines`, city: '', state: '', source: 'Demo booking', additionalNotes: 'Booked a demo on Cal.com from the homepage before filling in the inquiry form.' } });
  const call = await prisma.call.create({ data: { kind: 'discovery', inquiryId: inq.id, scheduledAt: new Date(Date.now() - 5 * 60_000), bookedByCourse: true, createdBy: 'calcom:abc' } });
  let p = (await coursePath({ inquiryId: inq.id }, full))!;
  check('read: a booked call puts it at Call, new setup, not closed', p.stage === 'call' && p.era === 'v2' && !p.closed && p.nextCallId === call.id, { stage: p.stage });
  check('brief: who, how they found us, what they wrote, and every missing basic', p.brief!.contacts[0].name === 'Glenn Mabry' && p.brief!.source === 'Demo booking' && !!p.brief!.wrote && p.brief!.missing.length === 6, p.brief!.missing);
  check('the call guide is the 11-topic agenda, each with its note', p.calls[0].agenda.length === 11 && p.calls[0].agenda.every(a => a.note === ''));
  check('no follow-up to send before a call is logged', p.followUp === null);
  check('the open list: it is there, at Call, call due', (await openInquiries(full)).some(r => r.id === inq.id && r.stage === 'call' && r.callDue));

  // ── Log the call: Follow up on a date ──
  await saveCallNotes(call.id, { agendaNotes: { green_fees: '$38 weekdays, $46 weekends' } });
  const logged = await logOutreachCall(call.id, { result: 'follow_up', followUpAt: new Date(Date.now() + 4 * 86_400_000).toISOString(), nextStep: 'Second call with Carol', agendaNotes: { booking_today: 'Phone only' }, notes: 'Runs the pro shop himself.' }, ADMIN.name);
  check('log: follow up', logged.ok, logged);
  p = (await coursePath({ inquiryId: inq.id }, full))!;
  check('after the call: Follow-up, with the notes under their topics', p.stage === 'followup' && p.calls[0].agenda.find(a => a.key === 'green_fees')!.note.includes('$38') && p.calls[0].agenda.find(a => a.key === 'booking_today')!.note === 'Phone only');
  check('the follow-up is drafted from the call: covered, the follow-up day, the next step', !!p.followUp && p.followUp.callId === call.id && p.followUp.body.includes('- Green fees: $38 weekdays, $46 weekends') && p.followUp.body.includes('Before then: Second call with Carol.') && p.followUp.body.startsWith('Hi Glenn,'), p.followUp);
  check('the private call note is never in the draft', !p.followUp!.body.includes('pro shop himself'));

  // ── Book the next call; the draft names its time ──
  const when = new Date(Date.now() + 4 * 86_400_000);
  const badDate = await scheduleCall(inq.id, { scheduledAt: 'nope' }, ADMIN.name);
  check('book: a bad date → 400', !badDate.ok && badDate.status === 400, badDate);
  const booked = await scheduleCall(inq.id, { scheduledAt: when.toISOString(), emailContact: true }, ADMIN.name);
  check('book the next call: made, with the whole agenda and a confirmation email', booked.ok && booked.emailSent === true && sent.some(s => s.to === inq.email && /Your call with GreenReserve/.test(s.subject)), booked);
  p = (await coursePath({ inquiryId: inq.id }, full))!;
  const twice = await scheduleCall(inq.id, { scheduledAt: new Date(when.getTime() + 86_400_000).toISOString() }, ADMIN.name);
  check('book: a second call while one is booked → 409, none made', !twice.ok && twice.status === 409 && twice.error.includes('already booked') && (await prisma.call.count({ where: { inquiryId: inq.id, outcome: 'scheduled' } })) === 1, twice);
  check('with the next call booked: back at Call, and the draft says when', p.stage === 'call' && p.calls.length === 2 && !!p.followUp && /Our next call is .* ET\. I’ll call you\./.test(p.followUp.body) && !p.followUp.body.includes('I’ll follow up on'), p.followUp?.body);

  // ── Send the follow-up ──
  sent.length = 0;
  check('send: an empty subject → 400, nothing sent or recorded', !(await sendPathEmail(inq.id, { subject: '', body: 'x', callId: call.id }, ADMIN)).ok && sent.length === 0);
  check('send: a call from another course → 404', !(await sendPathEmail(inq.id, { subject: 's', body: 'b', callId: 'nope' }, ADMIN)).ok && sent.length === 0);
  sendFails = true;
  const down = await sendPathEmail(inq.id, { subject: p.followUp!.subject, body: p.followUp!.body, callId: call.id }, ADMIN);
  check('send: Resend refuses → 502 in plain words, nothing recorded', !down.ok && down.status === 502 && down.error.includes('Resend down') && (await prisma.pipelineEmail.count({ where: { inquiryId: inq.id } })) === 0, down);
  sendFails = false;
  const edited = p.followUp!.body + '\n\nP.S. Carol is welcome on the call.';
  const went = await sendPathEmail(inq.id, { subject: p.followUp!.subject, body: edited, callId: call.id }, ADMIN);
  check('send: goes to the contact with the edited words and admin’s sign-off', went.ok && sent.length === 1 && sent[0].to === inq.email && sent[0].subject === p.followUp!.subject && sent[0].text.includes('P.S. Carol is welcome') && sent[0].text.includes('Test Admin'), sent[0]?.text);
  p = (await coursePath({ inquiryId: inq.id }, full))!;
  check('sent: recorded with its words, on the timeline, and the draft is gone', p.emails.length === 1 && p.emails[0].callId === call.id && p.emails[0].body === edited && p.timeline.some(t => t.kind === 'email' && t.text.startsWith('Email sent: ')) && p.followUp === null && p.calls.find(c => c.id === call.id)!.followUpSent);
  sent.length = 0;
  const again = await sendPathEmail(inq.id, { subject: 'Again', body: 'Again', callId: call.id }, ADMIN);
  check('send: a second follow-up for the same call → 409, nothing sent or recorded', !again.ok && again.status === 409 && sent.length === 0 && (await prisma.pipelineEmail.count({ where: { inquiryId: inq.id } })) === 1, again);

  // ── One notes list ──
  check('note: empty → 400', !(await addPipelineNote(inq.id, '  ', ADMIN)).ok);
  await prisma.courseInquiry.update({ where: { id: inq.id }, data: { adminNotes: 'An older note.' } });
  const n1 = await addPipelineNote(inq.id, 'Carol does the books.', ADMIN);
  p = (await coursePath({ inquiryId: inq.id }, full))!;
  check('note: dated, with who wrote it, above the older notes text', n1.ok && p.notes!.list[0].body === 'Carol does the books.' && p.notes!.list[0].authorName === 'Test Admin' && p.notes!.older === 'An older note.');

  // ── What a viewer does not see ──
  const v = (await coursePath({ inquiryId: inq.id }, viewerOnly))!;
  check('viewer: the stage and the brief, but no email address, notes, call notes, email words or draft', v.stage === 'call' && v.brief!.contacts[0].email === '' && v.notes === null && v.emails.length === 0 && v.followUp === null && v.calls.every(c => c.agenda.every(a => a.note === '') && c.notes === '') && v.timeline.every(t => !t.detail && !t.by), v.timeline.filter(t => t.detail || t.by));
  check('viewer: the timeline has no email subject, no marker text, and not what they wrote', v.timeline.some(t => t.text === 'Email sent') && !v.timeline.some(t => t.text.startsWith('Email sent:')) && v.timeline.filter(t => t.kind === 'status').every(t => t.text.startsWith('Moved ')) && !JSON.stringify(v.timeline).includes('Call booked for') && v.brief!.wrote === null, v.timeline.map(t => t.text));
  check('support and up: the same timeline names the email and the booking', p.timeline.some(t => t.text.startsWith('Email sent: ')) && p.timeline.some(t => t.text.startsWith('Call booked for')) && !!p.brief!.wrote);
  check('event line: a viewer gets a stage move with no detail, and nothing for a marker', eventLine({ fromStatus: 'pending', toStatus: 'building', actorName: 'Cam' }, false)?.detail === null && eventLine({ fromStatus: 'pending', toStatus: 'building', actorName: 'Cam' }, false)!.text.startsWith('Moved ') && eventLine({ fromStatus: 'pending', toStatus: 'building', actorName: 'Cam' }, true)?.detail === 'Cam');
  check('event line: markers are never shown raw, and a contact change says so without the details', eventLine({ fromStatus: 'pending', toStatus: 'pending', actorName: 'SETTINGS_CHANGED::{"a":1}' }, true) === null && eventLine({ fromStatus: 'pending', toStatus: 'pending', actorName: 'Link sent to a@b.co by Cam' }, false) === null && eventLine({ fromStatus: 'pending', toStatus: 'contact_updated', actorName: 'a@b.co' }, true)?.text === 'Contact details updated' && eventLine({ fromStatus: 'pending', toStatus: 'contact_updated', actorName: 'a@b.co' }, false) === null);

  // ── Said yes ──
  const yes = await markSaidYes(inq.id, ADMIN.name);
  p = (await coursePath({ inquiryId: inq.id }, full))!;
  check('said yes: stamped once, the stage is Said yes, and it says so on the timeline', yes.ok && !!p.saidYesAt && p.stage === 'yes' && p.timeline.some(t => t.text === 'Said yes — by Test Admin'));
  const stamp = p.saidYesAt;
  await markSaidYes(inq.id, ADMIN.name);
  check('said yes again: the first moment stands', (await coursePath({ inquiryId: inq.id }, full))!.saidYesAt === stamp);
  check('the open list: at Said yes, first', (await openInquiries(full)).find(r => r.courseName.startsWith(TAG))?.id === inq.id);
  check('said yes this month counts a course that came to us, once', (await listOutreach()).saidYesThisMonth >= 1 && (await prisma.courseInquiry.count({ where: { id: inq.id, saidYesAt: { not: null } } })) === 1);
  check('a logged call is on the timeline once, as the call', p.timeline.filter(t => t.kind === 'call').length === 1 && !p.timeline.some(t => t.text.startsWith('Call logged')), p.timeline.map(t => t.text));

  // ── The course is made: Setup, then Live; opened by the course too ──
  const op = await prisma.courseOperator.create({ data: { name: 'Glenn Mabry', email: `${TAG}+op@t.local`, password: 'x' } });
  const course = await prisma.course.create({ data: { name: `${TAG} Tall Pines`, slug: `${TAG}-tp`, operatorId: op.id, city: 'Sanford', state: 'NC', active: false, setup: { create: {} } } });
  await prisma.courseInquiry.update({ where: { id: inq.id }, data: { builtCourseId: course.id, status: 'building' } });
  p = (await coursePath({ courseId: course.id }, full))!;
  check('opened by its course: the same page, at Setup, off the open list', p.id === inq.id && p.stage === 'setup' && p.course?.hasSetup === true && !(await openInquiries(full)).some(r => r.id === inq.id));
  check('said yes after the course is made → 409', !(await markSaidYes(inq.id, ADMIN.name)).ok);
  await prisma.course.update({ where: { id: course.id }, data: { active: true } });
  check('live', (await coursePath({ inquiryId: inq.id }, full))!.stage === 'live');

  // ── A course added by hand has no inquiry: its setup only ──
  const hand = await prisma.course.create({ data: { name: `${TAG} By Hand`, slug: `${TAG}-bh`, operatorId: op.id, city: 'Graham', state: 'NC', active: false, builtByHand: true, setup: { create: {} } } });
  const hp = (await coursePath({ courseId: hand.id }, full))!;
  check('by hand: Setup, no brief, calls or notes list', hp.id === null && hp.byHand && hp.stage === 'setup' && hp.brief === null && hp.notes === null && hp.calls.length === 0);
  // ── The old setup-sheet era opens this same page (RETIRE-OLD-INQUIRY, Cam 2026-12-06) ──
  // Seeded the way the old sheet made a course: the inquiry's sheet came back (detailsJson), the course was built from
  // it with no CourseSetup (build_course / create_draft_course), the preview went out and the course approved its page.
  const sheet = { holes: '18', par: '72', nineHoleSupport: 'no', firstTeeTime: '07:00', lastTeeTime: '17:00', intervalMinutes: '10', daysOpen: [1, 2, 3, 4, 5], walkingAllowed: 'yes', greenFeeWeekday: '38', greenFeeWeekend: '45', cancellationPolicy: 'yes', cancellationHours: '24', lateFee: '10', description: 'A walkable parkland eighteen by the river.', additionalNotes: 'Call Pat on his cell after six.', facilitiesV2: { range: true, rangeTeeType: 'grass', lessons: true, lessonsProName: 'Pat Pro', lessonsProPhone: '+19195550199' }, photos: ['https://abc.public.blob.vercel-storage.com/inquiries/p1.jpg', 'https://evil.example/x.jpg'] };
  const oldCourse = await prisma.course.create({ data: { name: `${TAG} Old Way`, slug: `${TAG}-old`, operatorId: op.id, city: 'Wilson', state: 'NC', active: false } });
  const oldInq = await prisma.courseInquiry.create({ data: { ...INQ, contactName: 'Old Owner', email: `${TAG}+old@t.local`, courseName: `${TAG} Old Way`, city: 'Wilson', state: 'NC', status: 'building', builtCourseId: oldCourse.id, detailsJson: JSON.stringify(sheet), teeTimesPerDay: 60, hasCaddies: true, pricingNotes: 'Seniors $30 on Tuesdays', needsJson: JSON.stringify({ callPreference: { times: ['Mornings'], days: ['Tue'] } }) } });
  const ev = (toStatus: string, actorName: string, fromStatus = toStatus, minsAgo = 0) => prisma.inquiryStatusEvent.create({ data: { inquiryId: oldInq.id, fromStatus, toStatus, trigger: 'admin', actorName, createdAt: new Date(Date.now() - minsAgo * 60_000) } });
  await ev('details_requested', 'Cam', 'in_review', 50); await ev('details_submitted', 'Course', 'details_requested', 40); await ev('building', 'Cam', 'details_submitted', 30);
  await ev('building', 'Preview sent by Cam', 'building', 20); await ev('building', 'Course approved their page', 'building', 10);
  let o = (await coursePath({ inquiryId: oldInq.id }, full))!;
  check('old era: a course built the old way (no CourseSetup) opens this page, at Setup, with its old setup', o.era === 'old' && o.stage === 'setup' && !!o.old && o.course?.hasSetup === false);
  check('old era: its sheet answers, read-only rows in the old order', o.old!.sheet.state === 'in' && o.old!.sheet.sections[0].title === 'Course basics' && o.old!.sheet.sections.some(sc => sc.title === 'Green fees' && sc.rows.some(r => r.k === 'Weekday green fee' && r.v === '$38')) && o.old!.sheet.checks.every(c => c.state === 'present'), o.old!.sheet.sections.map(sc => sc.title));
  check('old era: only our own uploads are linked', o.old!.sheet.photos.length === 1 && o.old!.sheet.photos[0].includes('.public.blob.vercel-storage.com/inquiries/'));
  check('old era: where it stands — building, sheet out and back, the page approved', o.old!.statusLabel.length > 0 && !!o.old!.sheetSentAt && !!o.old!.sheetBackAt && o.old!.preview?.decision === 'approved' && !!o.old!.preview?.approvedAt);
  check('old era: approved but not ready — the real gate (no Stripe, no agreement) blocks, so it never reads ready', o.old!.gate?.canGoLive === false && o.old!.gate.stripe === false && o.old!.gate.agreement === false);
  check('old era: the interest form answers the brief had no row for', o.brief!.course.teeTimesPerDay === 60 && o.brief!.course.hasCaddies && o.brief!.course.pricingNotes === 'Seniors $30 on Tuesdays' && o.brief!.needs.some(n => n.k === 'Good times for the call' && n.v === 'Mornings, Tue'));
  const ov = (await coursePath({ inquiryId: oldInq.id }, viewerOnly))!;
  check('old era: a viewer gets the sheet without its contact details (the lesson pro’s name and phone)', ov.old!.sheet.sections.some(sc => sc.title === 'Facilities') && !JSON.stringify(ov.old!.sheet).includes('+19195550199') && !JSON.stringify(ov.old!.sheet).includes('Pat Pro') && JSON.stringify(o.old!.sheet).includes('Pat Pro') && ov.owner === null);
  check('old era: their free text is support and up (sheet Additional notes, brief pricing notes)', JSON.stringify(o.old!.sheet).includes('after six') && !JSON.stringify(ov.old!.sheet).includes('after six') && o.brief!.course.pricingNotes === 'Seniors $30 on Tuesdays' && ov.brief!.course.pricingNotes === '');
  {
    // The course asks for changes to its page: what it wrote is support and up too.
    const ch = await prisma.inquiryStatusEvent.create({ data: { inquiryId: oldInq.id, fromStatus: 'building', toStatus: 'building', trigger: 'course', actorName: encodeChangesRequested([{ category: 'pricing', detail: 'Twilight is $22 not $25' }]) } });
    const cf = (await coursePath({ inquiryId: oldInq.id }, full))!, cv = (await coursePath({ inquiryId: oldInq.id }, viewerOnly))!;
    check('old era: changes asked — the detail for support and up, null for a viewer', cf.old!.preview?.decision === 'changes_requested' && cf.old!.preview.changes[0].detail === 'Twilight is $22 not $25' && cv.old!.preview?.changes[0].detail === null && !JSON.stringify(cv).includes('Twilight is $22'), cf.old!.preview);
    await prisma.inquiryStatusEvent.delete({ where: { id: ch.id } });
  }
  // The lists read the same gate (lib/new-setup withNewSetup → lib/old-golive): the board's step and Overview's queue.
  const listed = async () => (await withNewSetup([{ id: oldInq.id, courseName: oldInq.courseName, status: 'building', builtCourseId: oldCourse.id, createdAt: oldInq.createdAt, events: [], calls: [] }]))[0];
  let li = await listed();
  check('lists: the old course carries its gate; approved page, nothing in → Waiting on Stripe and the agreement, theirs to do', !li.newSetup && li.oldGate?.stripe === false && li.oldGate.agreement === false && nextStep(li)?.label === 'Waiting on Stripe and the agreement', li.oldGate);
  // Go-live: the same goLive() Set live calls (PATCH course-detail), gated on Stripe and the agreement, nothing else.
  const refused = await goLive(oldCourse.id, { kind: 'admin', adminId: 'a', name: 'Test Admin' });
  check('old era go-live: refused with no Stripe (the real gate), still not live', !refused.ok && refused.missing === 'stripe' && !(await prisma.course.findUniqueOrThrow({ where: { id: oldCourse.id } })).active);
  await prisma.course.update({ where: { id: oldCourse.id }, data: { stripeAccountActive: true } });
  const refused2 = await goLive(oldCourse.id, { kind: 'admin', adminId: 'a', name: 'Test Admin' });
  o = (await coursePath({ inquiryId: oldInq.id }, full))!;
  check('old era go-live: Stripe alone is not enough (the agreement), and the page says so', !refused2.ok && refused2.missing === 'agreement' && o.old!.gate?.stripe === true && o.old!.gate.canGoLive === false);
  await prisma.agreementAcceptance.create({ data: { courseId: oldCourse.id, document: 'operator_agreement', version: currentVersion('operator_agreement'), textHash: 'x', signerName: 'Old Owner', signerTitle: 'Owner', signerEmail: `${TAG}+old@t.local` } });
  o = (await coursePath({ inquiryId: oldInq.id }, full))!;
  check('old era: both met → the page shows nothing blocking (no setup checklist for a course with no CourseSetup)', o.old!.gate?.canGoLive === true);
  li = await listed();
  const qrow = buildInquiryQueueRows([li])[0];
  check('lists: both met → the board says Ready: Set live and Overview says set it live from the course’s page, the page agrees', nextStep(li)?.key === 'set_live' && !!qrow && /Set it live from the course’s page/.test(qrow.doThis) && !qrow.fire, qrow);
  const wentOld = await goLive(oldCourse.id, { kind: 'admin', adminId: 'a', name: 'Test Admin' });
  o = (await coursePath({ inquiryId: oldInq.id }, full))!;
  check('old era go-live: then it goes live, through the one goLive(), and the page is at Live with no gate left', wentOld.ok && o.stage === 'live' && o.old!.gate === null && !!o.course?.firstWentLiveAt);
  check('a course with no setup opened by its id is not this page’s', (await coursePath({ courseId: 'nope' }, full)) === null);

  // ── Which inquiries are of the new setup (the old sheet paths are retired for them) ──
  const flagged = await withNewSetup([{ status: 'building', builtCourseId: course.id }, { status: 'building', builtCourseId: oldCourse.id }, { status: 'pending', builtCourseId: null }, { status: 'details_requested', builtCourseId: null }, { status: 'details_submitted', builtCourseId: null }]);
  check('new setup: a course with a CourseSetup, and an inquiry with no course yet; not a course built the old way', flagged[0].newSetup && !flagged[1].newSetup && flagged[2].newSetup);
  check('…and not an inquiry mid-way through the old sheet (sheet out, or back and waiting to be built)', !flagged[3].newSetup && !flagged[4].newSetup);
  check('…with the switch off, only a course that has a setup', isNewSetup({ status: 'pending', builtCourseId: null }, new Set(), false) === false && isNewSetup({ status: 'building', builtCourseId: 'x' }, new Set(['x']), false));
  // An inquiry whose old sheet is out, with no course built: it keeps the old record and Onboarding's old list.
  const sheetOut = await prisma.courseInquiry.create({ data: { ...INQ, contactName: 'Sheet Owner', email: `${TAG}+sheet@t.local`, courseName: `${TAG} Sheet Out`, city: 'Cary', state: 'NC', status: 'details_requested' } });
  await prisma.inquiryStatusEvent.create({ data: { inquiryId: sheetOut.id, fromStatus: 'in_review', toStatus: 'details_requested', trigger: 'admin', actorName: 'Cam' } });
  const so = (await coursePath({ inquiryId: sheetOut.id }, full))!;
  check('sheet out, no course: this page, old era, the sheet not back yet, at Said yes (the next step is Create)', so.era === 'old' && so.stage === 'yes' && so.old!.sheet.state === 'none' && !!so.old!.sheetSentAt && so.old!.gate === null && so.old!.preview === null);
  check('…and not on the Inquiries open list', !(await openInquiries(full)).some(r => r.id === sheetOut.id));
  await prisma.courseInquiry.update({ where: { id: sheetOut.id }, data: { status: 'details_submitted' } });
  check('sheet back, no course: still old era, on this page', (await coursePath({ inquiryId: sheetOut.id }, full))!.era === 'old' && !(await openInquiries(full)).some(r => r.id === sheetOut.id));
  await prisma.courseInquiry.update({ where: { id: sheetOut.id }, data: { status: 'rejected' } });
  check('…until it is closed: then it is new-setup era (closed)', (await coursePath({ inquiryId: sheetOut.id }, full))!.era === 'v2');

  // ── A course still in outreach ──
  const lead = await addCourse({ facts: { courseName: `${TAG} Marrow Brook`, city: 'Goshen', state: 'NY', holes: 18, greenFeeRange: '$38 weekdays', fitTags: ['Phone-only booking'] }, contact: { name: 'Renee Albright', role: 'Parks director', email: `${TAG}+renee@t.local`, decisionMaker: true } }, ADMIN.name);
  if (!lead.ok) throw new Error('cannot add the lead');
  const lp = (await coursePath({ inquiryId: lead.id }, full))!;
  check('outreach: a Lead, in outreach, with its research in the brief', lp.stage === 'lead' && lp.inOutreach && lp.brief!.course.holes === 18 && lp.brief!.contacts[0].decides && lp.brief!.contacts[0].role === 'Parks director' && lp.brief!.fitTags.includes('Phone-only booking') && lp.brief!.missing.join(',') === 'Website,How they take bookings today', lp.brief!.missing);
  check('outreach: not on the open list (the outreach list has it)', !(await openInquiries(full)).some(r => r.id === lead.id));
  sent.length = 0;
  const cold = await sendPathEmail(lead.id, { subject: 'Hello', body: 'Hi' }, ADMIN);
  check('outreach: no email from the page before they have talked to us → 409, nothing sent', !cold.ok && cold.status === 409 && sent.length === 0, cold);
  const lb = await scheduleCall(lead.id, { scheduledAt: new Date(Date.now() - 60_000).toISOString() }, ADMIN.name);
  check('outreach: a call can be booked from the page', lb.ok);
  if (lb.ok) {
    const ll = await logOutreachCall(lb.callId, { result: 'said_yes' }, ADMIN.name);
    const after = (await coursePath({ inquiryId: lead.id }, full))!;
    check('outreach: a call logged Said yes hands it over and stamps the moment', ll.ok && after.stage === 'yes' && !after.inOutreach && !!after.saidYesAt && after.status === 'in_review', { stage: after.stage, status: after.status });
    check('…and the follow-up draft says the link comes next', !!after.followUp && after.followUp.body.includes('Next I’ll send your setup link.'));
  }

  // ── Closing undoes a yes: a restored inquiry starts over instead of opening at Said yes ──
  const back = await prisma.courseInquiry.create({ data: { ...INQ, contactName: 'Rae Close', email: `${TAG}+rae@t.local`, courseName: `${TAG} Closed Once`, city: 'Apex', state: 'NC', status: 'in_review' } });
  await markSaidYes(back.id, ADMIN.name);
  check('closed-then-restored: it said yes first', (await coursePath({ inquiryId: back.id }, full))!.stage === 'yes');
  const move = async (from: string, to: string, by: string) => { await prisma.courseInquiry.update({ where: { id: back.id }, data: { status: to } }); await prisma.inquiryStatusEvent.create({ data: { inquiryId: back.id, fromStatus: from, toStatus: to, trigger: 'admin', actorName: by } }); };
  await new Promise(r => setTimeout(r, 15));
  await move('in_review', 'rejected', 'Test Admin — Not a fit');
  let cb = (await coursePath({ inquiryId: back.id }, full))!;
  check('closed: the yes no longer counts', !!cb.closed && cb.stage !== 'yes' && cb.saidYesAt === null, { stage: cb.stage, at: cb.saidYesAt });
  await new Promise(r => setTimeout(r, 15));
  await move('rejected', 'in_review', 'Restored by Test Admin');
  cb = (await coursePath({ inquiryId: back.id }, full))!;
  check('restored: it does not open at Said yes', !cb.closed && cb.stage === 'lead' && cb.saidYesAt === null && (await openInquiries(full)).find(r => r.id === back.id)?.stage === 'lead', { stage: cb.stage, at: cb.saidYesAt });
  await new Promise(r => setTimeout(r, 15));
  const yesAgain = await markSaidYes(back.id, ADMIN.name);
  cb = (await coursePath({ inquiryId: back.id }, full))!;
  check('restored: saying yes again stamps a new moment', yesAgain.ok && cb.stage === 'yes' && !!cb.saidYesAt && (await openInquiries(full)).find(r => r.id === back.id)?.stage === 'yes', { stage: cb.stage, at: cb.saidYesAt });

  // ── A lead nobody answered: no follow-up is offered, because the page may not email it yet ──
  const lead3 = await addCourse({ facts: { courseName: `${TAG} No Answer`, city: 'Rye', state: 'NY' }, contact: { name: 'Sam Reed', role: 'Owner', email: `${TAG}+sam@t.local` } }, ADMIN.name);
  if (!lead3.ok) throw new Error('cannot add the third lead');
  const b3 = await scheduleCall(lead3.id, { scheduledAt: new Date(Date.now() - 60_000).toISOString() }, ADMIN.name);
  if (!b3.ok) throw new Error('cannot book the third lead’s call');
  const l3 = await logOutreachCall(b3.callId, { result: 'no_answer' }, ADMIN.name);
  const na = (await coursePath({ inquiryId: lead3.id }, full))!;
  check('outreach: after a call nobody answered there is no follow-up draft (the send would be refused)', l3.ok && na.stage === 'followup' && na.inOutreach && na.followUp === null, na.followUp);

  // ── A course in outreach keeps Said yes after its first logged call (it stays a lead until it says yes) ──
  const lead2 = await addCourse({ facts: { courseName: `${TAG} Quarry Hill`, city: 'Ossining', state: 'NY' }, contact: { name: 'Dana Voss', role: 'Owner' } }, ADMIN.name);
  if (!lead2.ok) throw new Error('cannot add the second lead');
  const b2 = await scheduleCall(lead2.id, { scheduledAt: new Date(Date.now() - 60_000).toISOString() }, ADMIN.name);
  if (!b2.ok) throw new Error('cannot book the second lead’s call');
  const l2 = await logOutreachCall(b2.callId, { result: 'follow_up', followUpAt: new Date(Date.now() + 5 * 86_400_000).toISOString() }, ADMIN.name);
  let q = (await coursePath({ inquiryId: lead2.id }, full))!;
  check('outreach: after a call logged Follow up it is at Follow-up and still in outreach', l2.ok && q.stage === 'followup' && q.inOutreach && q.status === 'lead', { stage: q.stage, status: q.status });
  const noMail = await markSaidYes(lead2.id, ADMIN.name);
  check('outreach: Said yes from the page with no email on file asks for one', !noMail.ok && noMail.status === 400 && (noMail as { code?: string }).code === 'email_needed', noMail);
  const y2 = await markSaidYes(lead2.id, ADMIN.name, `${TAG}+dana@t.local`);
  q = (await coursePath({ inquiryId: lead2.id }, full))!;
  check('outreach: Said yes from the page hands it over: Said yes, out of outreach, with the email', y2.ok && q.stage === 'yes' && !q.inOutreach && q.status === 'in_review' && !!q.saidYesAt && q.owner?.email === `${TAG}+dana@t.local`, { stage: q.stage, status: q.status });

  // ── Write to them (a plain email, no call) tells the pipeline we replied, as the old Reply did ──
  const asked = await prisma.courseInquiry.create({ data: { ...INQ, contactName: 'Asking Owner', email: `${TAG}+ask@t.local`, courseName: `${TAG} Asking`, city: 'Apex', state: 'NC', status: 'pending', additionalNotes: 'Do you do memberships?', createdAt: new Date(Date.now() - 2 * 86_400_000) } });
  const evs = async () => prisma.inquiryStatusEvent.findMany({ where: { inquiryId: asked.id }, orderBy: { createdAt: 'asc' } });
  check('a new question is our move first', /New question/.test(queueSignal({ ...asked, events: await evs(), calls: [] }).reason));
  sent.length = 0;
  const wr = await sendPathEmail(asked.id, { subject: 'Memberships', body: 'Yes, we do.' }, ADMIN);
  const ev1 = await evs();
  const sig = queueSignal({ ...asked, events: ev1, calls: [] });
  check('Write to them: sent, the reply line written (by whom), and the queue reads Replied — waiting on them', wr.ok && ev1.some(e => e.actorName === `Replied by email by ${ADMIN.name}`) && sig.waitingOn === 'them' && /^Replied/.test(sig.reason), { reason: sig.reason });
  const ap = (await coursePath({ inquiryId: asked.id }, full))!;
  check('…and the timeline shows the email once, not the reply line too', ap.timeline.filter(t => t.kind === 'email').length === 1 && !ap.timeline.some(t => t.text === 'Replied by email'), ap.timeline.map(t => t.text));

  // ── The interest form filled in again, while new or in review: what they resent, to apply or dismiss ──
  await prisma.inquiryStatusEvent.create({ data: { inquiryId: asked.id, fromStatus: 'pending', toStatus: 'pending', trigger: 'system', actorName: encodeResubmit({ verified: true, phone: '+19195550111', greenFeeRange: '$45' }) } });
  const rf = (await coursePath({ inquiryId: asked.id }, full))!, rv = (await coursePath({ inquiryId: asked.id }, viewerOnly))!;
  check('resent form: support+ see what differs (to apply or dismiss); a viewer sees none of it', !!rf.resubmit && rf.resubmit.stored && rf.resubmit.diff.some(d => d.field === 'phone' && d.to === '+19195550111') && rf.resubmit.diff.some(d => d.field === 'greenFeeRange') && rv.resubmit === null, rf.resubmit);
  await prisma.inquiryStatusEvent.create({ data: { inquiryId: asked.id, fromStatus: 'pending', toStatus: 'pending', trigger: 'admin', actorName: 'Re-submission reviewed — nothing applied, by Test Admin' } });
  check('…gone once reviewed (dismiss_resubmit writes this line)', (await coursePath({ inquiryId: asked.id }, full))!.resubmit === null);

  await cleanup();
  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
}
main().catch(e => { console.error(e); failed++; }).finally(async () => { await prisma.$disconnect(); process.exit(failed ? 1 : 0); });
