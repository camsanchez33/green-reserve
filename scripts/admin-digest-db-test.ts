// ADMIN-DAILY-DIGEST (Cam 2026-12-07): the daily admin digest against a real database.
//   - each section from seeded data (calls today, replies waiting on us, setups stuck, ready to go live, fees missed
//     yesterday), and "None." when a section is empty;
//   - TEST-2: a test course, an inquiry whose course is a test course, and an inquiry made before outreach started
//     are in none of it;
//   - once a day: a second run the same Eastern day sends nothing, a failed send is released, a dead claim is taken over;
//   - the cron is in vercel.json, before 7 AM Eastern all year, off every other job's minute, and uses cronRoute;
//   - DIGEST-FOLD: the morning digest's sections (summary, problems, Needs you, month's money, pipeline counts) are in
//     it, nothing twice; the job runs again 30 minutes later and sends only when the day's hasn't gone; an email that
//     went is never sent again even when marking it failed; typed values can't break a line; a Stripe step is setup
//     progress; check-in calls are with live courses only;
//   - no golfer is named: a chargeback, failed refund or declined hold goes without its detail, in the text, the HTML
//     and the facts the model is given; every outside call is time-limited; only a check-in row gives way to a call today.
// Needs a database; the email is stubbed (RESEND_API_KEY is emptied, so nothing can be sent from here).
// Run: npx tsx scripts/admin-digest-db-test.ts
// ADMIN_DIGEST_SAMPLE_DIR=<dir> also writes the seeded digest as sample.txt and sample.html there.
process.env.RESEND_API_KEY = '';
process.env.ANTHROPIC_API_KEY = ''; // no model call from a test: the summary's writer is passed in
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_admin_digest';
process.env.CRON_SECRET = process.env.CRON_SECRET || 'test-cron-secret-admin-digest';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { NextRequest } from 'next/server';
import { buildDailyDigest, runDailyDigest, dailyDigestKey, isTestInquiry, lastSetupProgress, alsoNeeds, SETUP_STUCK_DAYS, SETUP_INDEX_TIMEOUT_MS } from '../src/lib/admin-digest';
import { GOLFER_NAMED_PROBLEM_PREFIXES, SUMMARY_TIMEOUT_MS, DIGEST_STRIPE_TIMEOUT_MS, type DigestFacts } from '../src/lib/admin-checks';
import { adminDailyDigestEmail, digestLine, DAILY_DIGEST_PAGES, type DailyDigest } from '../src/lib/email-staff';
import { stampStripeStep } from '../src/lib/setup-stripe-step';
import { RESUBMIT_ACTOR, REPLY_EVENT_PREFIX } from '../src/lib/inquiry-status';
import { currentVersion } from '../src/lib/agreements';
import { OUTREACH_START } from '../src/lib/data-reset';
import { ADMIN_EMAIL } from '../src/lib/contact';
import { platformHour } from '../src/lib/admin-day';
import { setCounterModeForTests } from '../src/lib/counter-mode';
// COUNTER-ON (2026-12-11): written for counter mode off (steps 4-6 as answers); pinned off for this run.
setCounterModeForTests(false);

const prisma = new PrismaClient();
const TAG = 'admindigesttest';
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail !== undefined && !ok ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); if (!ok) failed++; };

// Monday 10 March 2031, 10:30 UTC = 6:30 AM Eastern (daylight time): the cron's own minute, far from any real row.
const NOW = new Date('2031-03-10T10:30:00Z');
const at = (iso: string) => new Date(iso);

async function cleanup() {
  const inquiries = await prisma.courseInquiry.findMany({ where: { email: { endsWith: `@${TAG}.test` } }, select: { id: true } });
  const iq = inquiries.map(i => i.id);
  await prisma.call.deleteMany({ where: { OR: [{ inquiryId: { in: iq } }, { course: { slug: { startsWith: TAG } } }] } });
  await prisma.courseContact.deleteMany({ where: { inquiryId: { in: iq } } });
  await prisma.inquiryStatusEvent.deleteMany({ where: { inquiryId: { in: iq } } });
  await prisma.courseInquiry.deleteMany({ where: { id: { in: iq } } });
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.paymentEvent.deleteMany({ where: { booking: { courseId: { in: ids } } } });
  await prisma.bookingEvent.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTimeSchedule.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.agreementAcceptance.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseSetup.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { endsWith: `@${TAG}.test` } } });
  await prisma.adminAlert.deleteMany({ where: { OR: [{ key: { startsWith: 'daily-digest:2031-' } }, { key: { startsWith: `${TAG}:` } }, { key: { endsWith: `-${TAG}` } }] } });
  await prisma.sentMessage.deleteMany({ where: { kind: { startsWith: 'admin_daily_digest' }, createdAt: { gte: at('2031-01-01T00:00:00Z') } } });
}

let n = 0;
const inquiry = (name: string, data: Record<string, unknown> = {}) => prisma.courseInquiry.create({ data: {
  contactName: 'Form Filler', contactTitle: 'Owner', email: `i${n++}@${TAG}.test`, phone: '555-0100', courseName: `${TAG} ${name}`,
  address: '1 Test Dr', city: 'Sanford', state: 'NC', zipCode: '27330', courseType: 'public', status: 'pending', createdAt: at('2031-03-01T15:00:00Z'), ...data,
} });
const operator = (name: string) => prisma.courseOperator.create({ data: { name, email: `o${n++}@${TAG}.test`, password: 'x' } });
const course = async (name: string, owner: string, data: Record<string, unknown> = {}) => {
  const op = await operator(owner);
  return prisma.course.create({ data: { name: `${TAG} ${name}`, slug: `${TAG}-${n++}`, operatorId: op.id, address: '1 Test Dr', city: 'Sanford', state: 'NC', zipCode: '27330', holes: 18, active: false, timezone: 'America/New_York', createdAt: at('2031-03-01T15:00:00Z'), ...data } });
};
let slot = 0;
/** An online booking paid at the counter at `paidAt`, with a $1.50-a-player booking fee nobody collected. */
const counterPaid = async (courseId: string, paidAt: Date, players = 2) => {
  const tt = await prisma.teeTime.create({ data: { courseId, date: '2031-03-09', time: `09:${String(slot++).padStart(2, '0')}`, holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 4, playersBooked: players, status: 'available' } });
  return prisma.booking.create({ data: { teeTimeId: tt.id, courseId, golferName: 'Private Golfer', golferEmail: `golfer${slot}@${TAG}.test`, players,
    greenFeeTotal: 5000 * players, cartFeeTotal: 0, accessFeeTotal: 150 * players, totalAmount: 5150 * players, status: 'confirmed', paymentStatus: 'paid_offline', paidAt } });
};

async function seed() {
  // ---- Calls today, and the inquiries around them ----
  const callToday = await inquiry('Tall Pines', { status: 'in_review' });
  await prisma.courseContact.create({ data: { inquiryId: callToday.id, name: 'Dana Reyes', role: 'General manager', email: `dana@${TAG}.test`, phone: '555-0101', decisionMaker: true } });
  await prisma.call.create({ data: { kind: 'discovery', inquiryId: callToday.id, scheduledAt: at('2031-03-10T15:00:00Z'), outcome: 'scheduled' } }); // 11:00 AM Eastern
  const callEarly = await inquiry('Quail Hollow Muni', { status: 'in_review' });
  await prisma.call.create({ data: { kind: 'discovery', inquiryId: callEarly.id, scheduledAt: at('2031-03-10T13:30:00Z'), outcome: 'scheduled', attendeeName: 'Sam Ortiz' } }); // 9:30 AM
  const callTomorrow = await inquiry('Tomorrow Links', { status: 'in_review' });
  await prisma.call.create({ data: { kind: 'discovery', inquiryId: callTomorrow.id, scheduledAt: at('2031-03-11T15:00:00Z'), outcome: 'scheduled' } });
  const callCancelled = await inquiry('Cancelled Call Club', { status: 'in_review', createdAt: at('2031-03-09T15:00:00Z') });
  await prisma.call.create({ data: { kind: 'discovery', inquiryId: callCancelled.id, scheduledAt: at('2031-03-10T16:00:00Z'), outcome: 'cancelled' } });

  // ---- Replies waiting on us ----
  await inquiry('New Question Golf'); // pending, nobody answered: ours since Mar 1
  const again = await inquiry('Form Again Club', { status: 'in_review', createdAt: at('2031-03-08T15:00:00Z') });
  await prisma.inquiryStatusEvent.create({ data: { inquiryId: again.id, fromStatus: 'in_review', toStatus: 'in_review', trigger: 'system', actorName: `${RESUBMIT_ACTOR}::{}`, createdAt: at('2031-03-09T15:00:00Z') } });
  const answered = await inquiry('Answered Yesterday GC');
  await prisma.inquiryStatusEvent.create({ data: { inquiryId: answered.id, fromStatus: 'pending', toStatus: 'pending', trigger: 'admin', actorName: `${REPLY_EVENT_PREFIX} by Cam`, createdAt: at('2031-03-09T15:00:00Z') } });
  await inquiry('Snoozed Until April', { snoozeUntil: at('2031-04-01T12:00:00Z') });
  await inquiry('Before Outreach Fake', { createdAt: new Date(OUTREACH_START.getTime() - 86_400_000) }); // test data by date

  // ---- Setups ----
  const stuck = await course('Stuck Creek', 'Pat Stuck', { setup: { create: { startedAt: at('2031-02-20T15:00:00Z'), basicsDoneAt: at('2031-02-25T15:00:00Z'), reminderCount: 3, lastReminderAt: at('2031-03-06T14:00:00Z') } } });
  await course('Fresh Start', 'Flo Fresh', { setup: { create: { startedAt: at('2031-03-07T15:00:00Z') } } });
  await course('Moving Along', 'Mo Moving', { setup: { create: { startedAt: at('2031-02-01T15:00:00Z'), basicsDoneAt: at('2031-03-08T15:00:00Z') } } }); // old, but a step two days ago
  const readySetup = { startedAt: at('2031-02-15T15:00:00Z'), basicsDoneAt: at('2031-02-16T15:00:00Z'), ratesDoneAt: at('2031-02-17T15:00:00Z'), cancelDoneAt: at('2031-02-18T15:00:00Z'), readyAt: at('2031-03-08T09:00:00Z') };
  const makeReady = async (name: string, owner: string, data: Record<string, unknown> = {}) => {
    const c = await course(name, owner, { stripeAccountActive: true, setup: { create: readySetup }, ...data });
    await prisma.teeTimeSchedule.create({ data: { courseId: c.id, daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTime: '07:00', endTime: '17:00', intervalMinutes: 10, holes: 18, greenFeeWeekdayCents: 5000, greenFeeWeekendCents: 6000 } });
    await prisma.agreementAcceptance.create({ data: { courseId: c.id, document: 'operator_agreement', version: currentVersion('operator_agreement'), textHash: 'x', signerName: owner, signerTitle: 'Owner', signerEmail: `sign${n++}@${TAG}.test`, acceptedAt: at('2031-02-15T16:00:00Z') } });
    return c;
  };
  const ready = await makeReady('Ready Ridge', 'Rae Ready');
  // Asked to go live long ago, but Stripe is not connected: not ready (something blocks), and nothing has moved since.
  await course('Asked But Blocked', 'Bo Blocked', { setup: { create: { ...readySetup, readyAt: at('2031-02-20T09:00:00Z') } } });
  const testStuck = await course('Test Stuck', 'Tess Test', { isTest: true, setup: { create: { startedAt: at('2031-02-01T15:00:00Z') } } });
  await makeReady('Test Ready', 'Tess Test', { isTest: true });
  await course('Archived Stuck', 'Art Archived', { archivedAt: at('2031-03-01T00:00:00Z'), setup: { create: { startedAt: at('2031-02-01T15:00:00Z') } } });
  await course('Was Live', 'Wes Waslive', { firstWentLiveAt: at('2031-01-05T00:00:00Z'), setup: { create: { startedAt: at('2030-12-01T15:00:00Z') } } });

  // An inquiry whose course is a test course: out of Replies and out of Calls today.
  const testInq = await inquiry('Test Course Inquiry', { builtCourseId: testStuck.id, status: 'in_review' });
  await prisma.inquiryStatusEvent.create({ data: { inquiryId: testInq.id, fromStatus: 'in_review', toStatus: 'in_review', trigger: 'system', actorName: `${RESUBMIT_ACTOR}::{}`, createdAt: at('2031-03-09T15:00:00Z') } });
  const testCallInq = await inquiry('Test Course Call', { builtCourseId: testStuck.id, status: 'in_review' });
  await prisma.call.create({ data: { kind: 'discovery', inquiryId: testCallInq.id, scheduledAt: at('2031-03-10T17:00:00Z'), outcome: 'scheduled' } });

  // ---- Live courses: a check-in call today, and yesterday's counter payments ----
  const live = await course('Live Oaks', 'Lee Live', { active: true, liveStatus: 'live', stripeAccountActive: true, firstWentLiveAt: at('2031-01-01T00:00:00Z') });
  await prisma.call.create({ data: { kind: 'checkin', courseId: live.id, scheduledAt: at('2031-03-10T18:00:00Z'), outcome: 'scheduled' } }); // 2:00 PM
  const liveTest = await course('Live Test', 'Tess Test', { active: true, liveStatus: 'live', isTest: true });
  await prisma.call.create({ data: { kind: 'checkin', courseId: liveTest.id, scheduledAt: at('2031-03-10T19:00:00Z'), outcome: 'scheduled' } });
  await counterPaid(live.id, at('2031-03-09T18:00:00Z'), 2);           // yesterday: $3.00 missed
  await counterPaid(live.id, at('2031-03-09T05:30:00Z'), 1);           // 12:30 AM Eastern yesterday (still standard time until 2 AM): $1.50 missed
  const collected = await counterPaid(live.id, at('2031-03-09T19:00:00Z'), 4);
  await prisma.paymentEvent.create({ data: { bookingId: collected.id, kind: 'fee_charged', amountCents: 600, detail: 'charged separately' } });
  await counterPaid(live.id, at('2031-03-09T04:30:00Z'), 3);           // 11:30 PM Eastern the day before: not yesterday
  await counterPaid(live.id, at('2031-03-10T04:30:00Z'), 3);           // 12:30 AM today: not yesterday
  await counterPaid(liveTest.id, at('2031-03-09T18:00:00Z'), 4);       // a test course
  // Check-in calls are with live courses: one booked with a course that is not live (taken offline) is not listed.
  const offline = await course('Offline Now', 'Ola Offline', { active: false, firstWentLiveAt: at('2031-01-01T00:00:00Z') });
  await prisma.call.create({ data: { kind: 'checkin', courseId: offline.id, scheduledAt: at('2031-03-10T20:00:00Z'), outcome: 'scheduled' } });

  // A Stripe step is progress: nothing else for five weeks, but the Get paid step moved two days ago.
  const stripeRecent = await course('Stripe This Week', 'Sid Stripe', { stripeAccountId: `acct_${TAG}_recent`, stripeAccountActive: true, setup: { create: { startedAt: at('2031-02-01T15:00:00Z'), stripeStepAt: at('2031-03-08T15:00:00Z') } } });
  await course('Stripe Long Ago', 'Lou Longago', { setup: { create: { startedAt: at('2031-02-01T15:00:00Z'), stripeStepAt: at('2031-02-10T15:00:00Z') } } });

  // DIGEST-FOLD: an open problem, a problem about an inquiry already under Replies, and a Needs-you row that is neither.
  const newQuestion = await prisma.courseInquiry.findFirstOrThrow({ where: { courseName: `${TAG} New Question Golf` }, select: { id: true } });
  await prisma.adminAlert.create({ data: { key: `${TAG}:declined`, kind: 'urgent', title: `Card declined at check-in — ${TAG} Live Oaks`, detail: '1 round, $51.50 not collected.', href: `/admin/courses/${live.id}`, firstSeenAt: at('2031-03-07T12:00:00Z'), lastSeenAt: at('2031-03-10T10:00:00Z') } });
  await prisma.adminAlert.create({ data: { key: `${TAG}:stuck`, kind: 'urgent', title: `Stuck in onboarding — ${TAG} New Question Golf`, detail: '8 days at "New", waiting on us.', href: `/admin/inquiries/${newQuestion.id}`, firstSeenAt: at('2031-03-08T12:00:00Z'), lastSeenAt: at('2031-03-10T10:00:00Z') } });
  await prisma.adminAlert.create({ data: { key: `${TAG}:gone`, kind: 'urgent', title: `Cleared — ${TAG} Live Oaks`, href: '/admin/system', firstSeenAt: at('2031-03-01T12:00:00Z'), lastSeenAt: at('2031-03-02T10:00:00Z'), resolvedAt: at('2031-03-02T11:00:00Z') } });
  // Problems whose detail names a golfer, worded as lib/admin-checks urgentFindings words them.
  for (const [key, title, detail] of [
    ['dispute:x1', 'Chargeback opened', '$51.50 from Gina Golfer. The course answers it in its Stripe before the deadline — check the course knows.'],
    ['refundfail:x2', 'Refund failed', '$20.00 owed to Gina Golfer. Refund it in Stripe; this clears once the refund is recorded.'],
    ['holddeclined:x3', 'Cancellation hold declined', '$10.00 for Gina Golfer’s round on 2031-03-12. The round is charged in full at check-in.'],
  ]) await prisma.adminAlert.create({ data: { key: `${TAG}:${key}`, kind: 'urgent', title: `${title} — ${TAG} Live Oaks`, detail, href: `/admin/courses/${live.id}?tab=timeline`, firstSeenAt: at('2031-03-09T12:00:00Z'), lastSeenAt: at('2031-03-10T10:00:00Z') } });
  const draft = await course('Old Draft', 'Dee Draft'); // built the old way (no setup), never finished: Needs you's "Draft not yet live"
  return { stuck, ready, live, stripeRecent, draft, newQuestion };
}

async function main() {
  await cleanup();
  const s = await seed();
  // The golfer-named problems get their real keys for the run (cleanup removes them by these keys too).
  for (const k of ['dispute:x1', 'refundfail:x2', 'holddeclined:x3']) await prisma.adminAlert.update({ where: { key: `${TAG}:${k}` }, data: { key: `${k}-${TAG}` } });
  let modelInput: DigestFacts | null = null;
  const d = await buildDailyDigest(NOW, { summarize: async facts => { modelInput = facts; return 'One course is ready to go live. The month is quiet so far.'; } });
  const mine = <T extends { course: string }>(rows: T[]) => rows.filter(r => r.course.startsWith(TAG)).map(r => ({ ...r, course: r.course.slice(TAG.length + 1) }));
  const names = (rows: { course: string }[]) => mine(rows).map(r => r.course);

  check('the digest is for the Eastern day', d.date === '2031-03-10');

  // ---- Calls today ----
  const calls = mine(d.calls);
  check('calls today: only today’s booked calls, soonest first', JSON.stringify(calls.map(c => c.course)) === JSON.stringify(['Quail Hollow Muni', 'Tall Pines', 'Live Oaks']), calls);
  check('…with the time in Eastern', JSON.stringify(calls.map(c => c.time)) === JSON.stringify(['9:30 AM', '11:00 AM', '2:00 PM']), calls.map(c => c.time));
  check('…who and their role, from the course’s contacts', calls[1]?.who === 'Dana Reyes' && calls[1]?.role === 'General manager', calls[1]);
  check('…or whoever booked it on Cal.com', calls[0]?.who === 'Sam Ortiz', calls[0]);
  check('…a check-in call with a live course is there, marked', calls[2]?.checkIn === true && calls[2]?.who === 'Lee Live' && calls[2]?.href === `/admin/courses/${s.live.id}`, calls[2]);
  check('…each discovery call opens its call page', calls.slice(0, 2).every(c => /^\/admin\/inquiries\/calls\/[a-z0-9]+$/.test(c.href)), calls.map(c => c.href));
  check('…not tomorrow’s, a cancelled one, or a test course’s', !names(d.calls).some(x => ['Tomorrow Links', 'Cancelled Call Club', 'Test Course Call', 'Live Test'].includes(x)));

  // ---- Replies waiting on us ----
  const replies = mine(d.replies);
  const reply = (name: string) => replies.find(r => r.course === name);
  check('replies: a new question nobody answered, with how long', reply('New Question Golf')?.reason === 'New question, unanswered for 8d' && reply('New Question Golf')?.days === 8, reply('New Question Golf'));
  check('…a course that sent the form again', !!reply('Form Again Club')?.reason.startsWith('Submitted the interest form again'), reply('Form Again Club'));
  check('…each opens its course page', replies.every(r => /^\/admin\/inquiries\/[a-z0-9]+$/.test(r.href)));
  check('…not one we answered yesterday, a snoozed one, or one with a call booked', !reply('Answered Yesterday GC') && !reply('Snoozed Until April') && !reply('Tomorrow Links'), replies.map(r => r.course));
  check('…a call booked for today is under Calls today only', !reply('Tall Pines') && !reply('Quail Hollow Muni'));
  check('…the most pressing first', replies.findIndex(r => r.course === 'New Question Golf') < replies.findIndex(r => r.course === 'Cancelled Call Club') || !reply('Cancelled Call Club'), replies.map(r => r.course));
  check('TEST-2: not an inquiry whose course is a test course', !reply('Test Course Inquiry'));
  check('TEST-2: not an inquiry made before outreach started', !reply('Before Outreach Fake'));

  // ---- Setups stuck ----
  const stuck = mine(d.stuck);
  const st = stuck.find(r => r.course === 'Stuck Creek');
  check(`stuck: a setup with no step finished for ${SETUP_STUCK_DAYS}+ days`, st?.days === 12, st);
  check('…says the step it is on and how far along', st?.step === 'Agreements' && st?.done === 0 && st?.total === 7, st);
  check('…who it waits on and the reminders sent', st?.waitingOn === 'Pat' && st?.reminders === 3, st);
  check('…and opens the course’s setup page', st?.href === `/admin/onboarding/${s.stuck.id}`, st?.href);
  check('…a request to go live that something blocks is a stuck setup, not a ready one', stuck.some(r => r.course === 'Asked But Blocked') && !names(d.ready).includes('Asked But Blocked'), stuck);
  check('…not a new setup, or one that moved two days ago', !stuck.some(r => r.course === 'Fresh Start' || r.course === 'Moving Along'), stuck.map(r => r.course));
  check('…not an archived course or one that was live before', !stuck.some(r => r.course === 'Archived Stuck' || r.course === 'Was Live'));
  check('…longest stuck first', stuck.every((r, i) => i === 0 || stuck[i - 1].days >= r.days));
  check('TEST-2: not a test course', !stuck.some(r => r.course.startsWith('Test')));

  // ---- Ready to go live ----
  const ready = mine(d.ready);
  check('ready: asked to go live, nothing blocks, not live', ready.length === 1 && ready[0].course === 'Ready Ridge' && ready[0].days === 2 && ready[0].href === `/admin/onboarding/${s.ready.id}`, ready);
  check('TEST-2: not a test course that is ready', !ready.some(r => r.course === 'Test Ready'));
  check('a ready course is not also listed as stuck', !stuck.some(r => r.course === 'Ready Ridge'));

  // ---- Fees missed yesterday ----
  const fee = mine(d.fees.byCourse);
  check('fees: yesterday’s Eastern day', d.fees.day === '2031-03-09');
  check('…counter-paid rounds whose booking fee was never collected', fee.length === 1 && fee[0].course === 'Live Oaks' && fee[0].rounds === 2 && fee[0].cents === 450, fee);
  check('…the total is the courses’ sum', d.fees.rounds === d.fees.byCourse.reduce((a, c) => a + c.rounds, 0) && d.fees.cents === d.fees.byCourse.reduce((a, c) => a + c.cents, 0), d.fees);
  check('TEST-2: not a test course’s', !fee.some(r => r.course === 'Live Test'));

  // ---- The email ----
  const tidy = (x: DailyDigest): DailyDigest => JSON.parse(JSON.stringify(x).split(`${TAG} `).join(''));
  const onlyMine: DailyDigest = tidy({ ...d,
    problems: d.problems.filter(r => r.title.includes(TAG)), needs: d.needs.filter(r => r.who.startsWith(TAG)),
    calls: d.calls.filter(r => r.course.startsWith(TAG)), replies: d.replies.filter(r => r.course.startsWith(TAG)), stuck: d.stuck.filter(r => r.course.startsWith(TAG)),
    ready: d.ready.filter(r => r.course.startsWith(TAG)), fees: { ...d.fees, byCourse: d.fees.byCourse.filter(r => r.course.startsWith(TAG)), rounds: 2, cents: 450 } });
  const mail = adminDailyDigestEmail(onlyMine);
  check('the subject names the day', mail.subject === '[GreenReserve] Daily admin digest – 2031-03-10', mail.subject);
  for (const [title, line] of [
    ['CALLS TODAY (3)', '9:30 AM Eastern, Quail Hollow Muni. Sam Ortiz'],
    ['REPLIES WAITING ON US', 'New Question Golf. New question, unanswered for 8d · at this stage for 8 days'],
    ['SETUPS STUCK', 'Stuck Creek. On "Agreements" (0 of 7 steps done) · nothing finished for 12 days · waiting on Pat · 3 reminders sent'],
    ['READY TO GO LIVE (1)', 'Ready Ridge. Asked to go live 2 days ago'],
    ['FEES MISSED YESTERDAY (2 ROUNDS, $4.50)', 'Live Oaks. 2 rounds paid at the counter · $4.50 in booking fees not collected'],
  ]) check(`the plain text has ${title} with its line`, mail.text.includes(title) && mail.text.includes(line), mail.text);
  for (const [k, href] of Object.entries(DAILY_DIGEST_PAGES)) check(`the ${k} section links ${href}`, mail.text.includes(`http://localhost:3000${href})`) || mail.text.includes(`${href})`), href);
  check('the HTML links every item and section', ['/admin/inquiries/calls/', `/admin/onboarding/${s.stuck.id}`, `/admin/courses/${s.live.id}`, '/admin/revenue'].every(h => mail.html.includes(h)));
  check('no golfer name, email, phone or contact email is in it', ![mail.text, mail.html].some(x => /Private Golfer|@admindigesttest\.test|555-01/.test(x)));
  const EMPTY: DailyDigest = { date: '2031-03-10', summary: '', problems: [], calls: [], replies: [], stuck: [], stuckDays: SETUP_STUCK_DAYS, ready: [], needs: [],
    fees: { day: '2031-03-09', rounds: 0, cents: 0, byCourse: [] }, money: { daysIn: 10, volume: 0, volumeLastMonth: 0, fees: 0, feesLastMonth: 0, net: 0, netLastMonth: 0 }, pipeline: [] };
  const none = adminDailyDigestEmail(EMPTY);
  check('an empty digest says None in every list section', (none.text.match(/^None\.$/gm) ?? []).length === 8 && (none.html.match(/>None\.</g) ?? []).length === 8, none.text);
  check('…and still links each section’s page', Object.values(DAILY_DIGEST_PAGES).every(h => none.text.includes(`${h})`)));
  check('…with zeros in the headings', none.text.includes('CALLS TODAY (0)') && none.text.includes('FEES MISSED YESTERDAY (0 ROUNDS, $0.00)'), none.text);
  check('a quiet day far from the seed is empty for these courses', await buildDailyDigest(at('2032-06-10T10:30:00Z'), { summarize: null }).then(q => !names(q.calls).length && !names(q.fees.byCourse).length));

  // ---- DIGEST-FOLD: the morning digest's sections, each thing once ----
  check('the summary is at the top', d.summary.startsWith('One course is ready') && mail.text.split('\n')[2].startsWith('One course is ready'), mail.text.split('\n').slice(0, 4));
  check('…dropped when it carries a number the facts don’t', (await buildDailyDigest(NOW, { summarize: async () => 'Fees are up 437% on last month.' })).summary === '');
  check('…and absent with no writer', (await buildDailyDigest(NOW, { summarize: null })).summary === '');
  const probs = d.problems.filter(x => x.title.includes(TAG));
  check('problems: an open one, with since and its link', probs.some(x => x.title === `Card declined at check-in — ${TAG} Live Oaks` && x.since === '2031-03-07' && x.href === `/admin/courses/${s.live.id}`), probs);
  check('…not a cleared one', !probs.some(x => x.title.startsWith('Cleared')));
  check('…a problem about an inquiry already under Replies is not said twice', !probs.some(x => x.title.includes('New Question Golf')) && replies.some(r => r.href === `/admin/inquiries/${s.newQuestion.id}`), probs);
  const needs = d.needs.filter(x => x.who.startsWith(TAG));
  check('also needs you: what Needs you holds beyond problems and replies', needs.some(x => x.who === `${TAG} Old Draft` && x.why === 'Draft not yet live'), needs);
  check('…never an inquiry row (those are Replies waiting on us)', !d.needs.some(x => /^\/admin\/inquiries\/[a-z0-9]+$/.test(x.href)) && !needs.some(x => x.who.includes('New Question Golf')), d.needs);
  check('…nothing in it links what another section already lists (a check-in booked today is under Calls today)', d.needs.every(x => ![...d.replies, ...d.stuck, ...d.ready, ...d.calls].some(r => r.href === x.href)) && !needs.some(x => x.who === `${TAG} Live Oaks`), needs);
  check('this month’s money is carried', ['daysIn', 'volume', 'volumeLastMonth', 'fees', 'feesLastMonth'].every(k => typeof (d.money as Record<string, unknown>)[k] === 'number') && d.money.daysIn === 10, d.money);
  check('the pipeline counts are carried, one number per stage', d.pipeline.length > 0 && d.pipeline.every(x => typeof x.count === 'number' && !!x.stage) && !JSON.stringify(d.pipeline).includes('stuck'), d.pipeline);
  for (const [title, line] of [
    ['PROBLEMS (4)', 'Card declined at check-in — Live Oaks. 1 round, $51.50 not collected. · since 2031-03-07'],
    ['ALSO NEEDS YOU', 'Old Draft. Draft not yet live · for 8 days'],
    ['THIS MONTH SO FAR (10 DAYS)', 'GreenReserve fees: $'],
    ['PIPELINE', 'Pipeline. Open in admin.'],
  ]) check(`the plain text has ${title} with its line`, mail.text.includes(title) && mail.text.includes(line), mail.text);
  const order = ['PROBLEMS (', 'CALLS TODAY (', 'REPLIES WAITING ON US (', 'SETUPS STUCK (', 'READY TO GO LIVE (', 'ALSO NEEDS YOU (', 'FEES MISSED YESTERDAY (', 'THIS MONTH SO FAR (', 'PIPELINE'].map(h => mail.text.indexOf(`\n${h}`));
  check('each section is there once, in a fixed order', order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])) && (mail.text.match(/^[A-Z][A-Z ]+(\(.*\))?$/gm) ?? []).length === 9, order);

  // ---- No golfer is named (BLOCK fix): chargebacks, failed refunds and declined holds go without their detail ----
  const named = d.problems.filter(x => /^(Chargeback opened|Refund failed|Cancellation hold declined) — /.test(x.title) && x.title.includes(TAG));
  check('the three problem kinds that name a golfer are listed', named.length === 3, named);
  check('…each with a blank detail', named.every(x => x.detail === ''), named);
  check('…the email says to open it instead', (mail.text.match(/Live Oaks\. Open it for the detail\. · since 2031-03-09/g) ?? []).length === 3, mail.text);
  check('no golfer name is in the plain text or the HTML', !/Gina|Golfer/.test(mail.text) && !/Gina|Golfer/.test(mail.html) && !/Gina|Golfer/.test(adminDailyDigestEmail(d).text + adminDailyDigestEmail(d).html));
  const given = JSON.stringify(modelInput);
  check('…nor in the facts the model is given for the summary', !!modelInput && !/Gina|Golfer/.test(given) && given.includes('Chargeback opened') && given.includes('Card declined at check-in'), given);
  check('…a problem that names no golfer keeps its detail', d.problems.some(x => x.detail === '1 round, $51.50 not collected.') && given.includes('1 round, $51.50 not collected.'));
  const checksSrc = readFileSync('src/lib/admin-checks.ts', 'utf8');
  const namers = [...checksSrc.matchAll(/out\.push\(\{ key: `([a-z]+):[^\n]*/g)].filter(mm => /golferName/.test(mm[0])).map(mm => `${mm[1]}:`);
  check('every hourly problem whose words carry a golfer’s name is on the blank-detail list', namers.length === 3 && namers.every(k => (GOLFER_NAMED_PROBLEM_PREFIXES as readonly string[]).includes(k)), namers);

  // ---- Every outside call is time-limited, and the run fits its limit ----
  check('the summary is one model call of at most 30 s with no retry', SUMMARY_TIMEOUT_MS <= 30_000 && checksSrc.includes('new Anthropic({ timeout: SUMMARY_TIMEOUT_MS, maxRetries: 0 })'));
  check('the month’s net gives Stripe 15 s, then reads "Stripe didn’t answer"', DIGEST_STRIPE_TIMEOUT_MS <= 15_000 && checksSrc.includes('todayMoney(now, true, { stripeTimeoutMs: DIGEST_STRIPE_TIMEOUT_MS })') && /Promise\.race\(\[read,/.test(readFileSync('src/lib/admin-today.ts', 'utf8')));
  check('the setups read is limited too', readFileSync('src/lib/admin-digest.ts', 'utf8').includes('within(setupIndex({ seesNames: true, now }), SETUP_INDEX_TIMEOUT_MS,'));
  const durations = ['src/app/api/cron/admin-digest/route.ts', 'src/app/api/admin/digest-now/route.ts'].map(f => Number(/export const maxDuration = (\d+);/.exec(readFileSync(f, 'utf8'))?.[1]));
  check('the worst case is under 60% of both routes’ time limit', durations.every(sec => sec === 120 && (Math.max(SETUP_INDEX_TIMEOUT_MS, DIGEST_STRIPE_TIMEOUT_MS) + SUMMARY_TIMEOUT_MS) / 1000 <= sec * 0.6), durations);
  check('the stale notes are gone', !checksSrc.includes('runs inside the hourly cron') && !readFileSync('src/app/api/cron/hourly/route.ts', 'utf8').includes('bounded at 60s'));

  // ---- Only a check-in row gives way to a call today ----
  const row = (id: string, href: string, severity: 'bad' | 'warn' = 'warn') => ({ id, who: id, why: `why ${id}`, doThis: '', ageDays: 3, actionLabel: 'Open', href, severity });
  const kept = alsoNeeds([
    row('ci-c1', '/admin/courses/c1'), row('ag-c1', '/admin/courses/c1'), row('msg-t1', '/admin/support?id=t1'), row('ci-c2', '/admin/courses/c2'),
    row('iq-i1', '/admin/inquiries/i1'), row('fc-c1', '/admin/revenue', 'bad'), row('dr-c3', '/admin/onboarding/c3'),
  ], new Set(['/admin/onboarding/c3']), new Set(['/admin/courses/c1'])).map(x => x.who);
  check('a check-in row for a course with a check-in call today is dropped', !kept.includes('ci-c1'));
  check('…an overdue agreement for that same course is kept', kept.includes('ag-c1'), kept);
  check('…as are a check-in with no call today and an unanswered message', kept.includes('ci-c2') && kept.includes('msg-t1'));
  check('…and inquiry rows, money rows and rows another section lists stay out', JSON.stringify(kept) === JSON.stringify(['ag-c1', 'msg-t1', 'ci-c2']), kept);
  check('a discovery call today never hides a Needs-you row', readFileSync('src/lib/admin-digest.ts', 'utf8').includes('new Set(calls.filter(c => c.checkIn).map(c => c.href))'));

  // ---- Typed values can't break the email (line breaks, control and invisible characters) ----
  const ch = (...codes: number[]) => String.fromCharCode(...codes);
  const NL = ch(10), CR = ch(13), TAB = ch(9), NUL = ch(0), ESC = ch(27), LS = ch(0x2028), PS = ch(0x2029), ZW = ch(0x200b), RLO = ch(0x202e), BOM = ch(0xfeff), DEL = ch(0x7f), C1 = ch(0x85);
  const bad = `Evil${NL}${NL}CALLS TODAY (99)${CR}${NL}None.${LS}Pay${ZW}Pal${PS}x${TAB}y${NUL}${ESC}[31m${RLO}${BOM}${DEL}${C1}end`;
  const hostile = adminDailyDigestEmail({ ...EMPTY, summary: bad,
    problems: [{ title: bad, detail: bad, since: bad, href: '/admin/problems' }],
    calls: [{ time: bad, course: bad, who: bad, role: bad, checkIn: false, href: '/admin/inquiries/calls/x' }],
    replies: [{ course: bad, reason: bad, days: 3, href: '/admin/inquiries/x' }],
    stuck: [{ course: bad, step: bad, done: 1, total: 7, days: 9, waitingOn: bad, reminders: 2, href: '/admin/onboarding/x' }],
    ready: [{ course: bad, days: 1, href: '/admin/onboarding/y' }], needs: [{ who: bad, why: bad, days: 2, href: '/admin/courses/x' }],
    fees: { day: '2031-03-09', rounds: 1, cents: 150, byCourse: [{ course: bad, rounds: 1, cents: 150, href: '/admin/courses/x' }] },
    pipeline: [{ stage: bad, count: 1 }] });
  const forbidden = [CR, TAB, NUL, ESC, LS, PS, ZW, RLO, BOM, DEL, C1];
  check('digestLine: one line, no control or invisible characters', digestLine(bad) === 'Evil CALLS TODAY (99) None. Pay Pal x y [31m end', digestLine(bad));
  check('…cut at its limit, and empty for nothing', digestLine('x'.repeat(500)).length === 300 && digestLine(null) === '' && digestLine(`${NL}${TAB}`) === '');
  check('no typed value can start a line in the plain text', hostile.text.split(NL).filter(l => l.startsWith('CALLS TODAY')).length === 1 && !hostile.text.split(NL).some(l => l === 'None.' || l.startsWith('None.' + ' Pay')) && !hostile.text.includes('Evil' + NL), hostile.text);
  check('…the text has the same number of lines as a clean digest with the same rows', hostile.text.split(NL).length === adminDailyDigestEmail({ ...EMPTY, summary: 'ok', problems: [{ title: 'a', detail: 'b', since: 'c', href: '/admin/problems' }],
    calls: [{ time: 'a', course: 'b', who: 'c', role: 'd', checkIn: false, href: '/x' }], replies: [{ course: 'a', reason: 'b', days: 3, href: '/x' }], stuck: [{ course: 'a', step: 'b', done: 1, total: 7, days: 9, waitingOn: 'c', reminders: 2, href: '/x' }],
    ready: [{ course: 'a', days: 1, href: '/y' }], needs: [{ who: 'a', why: 'b', days: 2, href: '/x' }], fees: { day: '2031-03-09', rounds: 1, cents: 150, byCourse: [{ course: 'a', rounds: 1, cents: 150, href: '/x' }] }, pipeline: [{ stage: 'a', count: 1 }] }).text.split(NL).length);
  check('…no control or invisible character reaches either part', !forbidden.some(c => hostile.text.includes(c) || hostile.html.includes(c)) && !hostile.subject.includes(NL));
  check('…and no typed line break becomes a <br> in the HTML', !/Evil\s*<br|\(99\)\s*<br/.test(hostile.html) && hostile.html.includes('Evil CALLS TODAY (99) None. Pay Pal x y [31m end'));

  // ---- A Stripe step is setup progress ----
  check('a setup whose Get paid step moved this week is not stuck', !stuck.some(r => r.course === 'Stripe This Week'), stuck.map(r => r.course));
  check('…one whose Stripe step was weeks ago still is, counted from that day', stuck.find(r => r.course === 'Stripe Long Ago')?.days === 27, stuck.find(r => r.course === 'Stripe Long Ago'));
  check('lastSetupProgress counts the Stripe step, not a reminder we sent', lastSetupProgress({ startedAt: at('2031-01-01T00:00:00Z'), stripeStepAt: at('2031-01-20T00:00:00Z'), lastReminderAt: at('2031-02-01T00:00:00Z') }, []).toISOString() === '2031-01-20T00:00:00.000Z');
  const stepAt = async (id: string) => (await prisma.courseSetup.findUnique({ where: { courseId: id }, select: { stripeStepAt: true } }))?.stripeStepAt?.toISOString() ?? null;
  await stampStripeStep({ id: s.stuck.id }, at('2031-03-09T12:00:00Z'));
  check('stampStripeStep stamps the course’s setup', await stepAt(s.stuck.id) === '2031-03-09T12:00:00.000Z');
  check('…after it the course is no longer stuck', !(await buildDailyDigest(NOW, { summarize: null })).stuck.some(r => r.course === `${TAG} Stuck Creek`));
  await prisma.courseSetup.update({ where: { courseId: s.stuck.id }, data: { stripeStepAt: null } });
  let threw = false;
  await stampStripeStep({ id: s.draft.id }).catch(() => { threw = true; }); // a course with no setup row: nothing to stamp
  await stampStripeStep({ nope: true } as never).catch(() => { threw = true; }); // a broken filter is logged, never thrown
  check('…and never throws', !threw);
  {
    const { POST } = await import('../src/app/api/stripe/webhook/route');
    const { stripe } = await import('../src/lib/stripe');
    const acct = `acct_${TAG}_recent`;
    const hook = async (id: string, on: boolean) => {
      const evt = JSON.stringify({ id, object: 'event', type: 'account.updated', data: { object: { id: acct, object: 'account', charges_enabled: on, payouts_enabled: on, capabilities: { card_payments: on ? 'active' : 'inactive' } } } });
      const sig = stripe.webhooks.generateTestHeaderString({ payload: evt, secret: process.env.STRIPE_WEBHOOK_SECRET! });
      return POST(new NextRequest('http://localhost/api/stripe/webhook', { method: 'POST', body: evt, headers: { 'stripe-signature': sig } }));
    };
    const before = await stepAt(s.stripeRecent.id);
    const same = await hook(`evt_${TAG}_same`, true);
    check('the Stripe webhook leaves the stamp alone when nothing changed', same.status === 200 && await stepAt(s.stripeRecent.id) === before, { status: same.status, before });
    const off = await hook(`evt_${TAG}_off`, false);
    const flipped = await prisma.course.findUnique({ where: { id: s.stripeRecent.id }, select: { stripeAccountActive: true } });
    const after = await stepAt(s.stripeRecent.id);
    check('…and stamps it when Stripe switches the account’s payments', off.status === 200 && flipped?.stripeAccountActive === false && !!after && after !== before && Date.parse(after) > Date.now() - 60_000, { status: off.status, after });
    await prisma.cronRunLog.deleteMany({ where: { job: 'webhook:stripe', detail: { contains: TAG } } });
  }
  const cb = readFileSync('src/app/api/operator/stripe/callback/route.ts', 'utf8');
  const cn = readFileSync('src/app/api/operator/stripe/connect/route.ts', 'utf8');
  check('the owner starting Stripe’s form, and coming back from it, stamp the step', cb.includes('await stampStripeStep({ id: course.id });') && (cn.match(/await stampStripeStep\(\{ id: course\.id \}\);/g) ?? []).length === 2);
  check('the stamp is the only thing added to the Stripe webhook’s account case', /await stampStripeStep\(\{ stripeAccountId: account\.id, stripeAccountActive: !isActive \}\);\n\s+await prisma\.course\.updateMany\(\{ where: \{ stripeAccountId: account\.id \}, data: \{ stripeAccountActive: isActive \} \}\);/.test(readFileSync('src/app/api/stripe/webhook/route.ts', 'utf8')));
  check('the column is one additive, nullable migration', /^ALTER TABLE "CourseSetup" ADD COLUMN "stripeStepAt" TIMESTAMP\(3\);$/m.test(readFileSync('prisma/migrations/20261207150000_setup_stripe_step/migration.sql', 'utf8'))
    && readFileSync('prisma/migrations/20261207150000_setup_stripe_step/migration.sql', 'utf8').split('\n').filter(l => l.trim() && !l.startsWith('--')).length === 1);

  // ---- Check-in calls: live courses only ----
  check('a check-in call with a course that is not live is not listed', !names(d.calls).includes('Offline Now') && names(d.calls).includes('Live Oaks'), names(d.calls));

  const dir = process.env.ADMIN_DIGEST_SAMPLE_DIR;
  if (dir) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'sample.txt'), `Subject: ${mail.subject}\nTo: ${ADMIN_EMAIL}\n\n${mail.text}`);
    writeFileSync(join(dir, 'sample.html'), mail.html);
    writeFileSync(join(dir, 'sample-empty.txt'), `Subject: ${none.subject}\nTo: ${ADMIN_EMAIL}\n\n${none.text}`);
    writeFileSync(join(dir, 'sample-empty.html'), none.html);
    console.log(`samples written to ${dir}`);
  }

  // ---- Pure rules ----
  const tests = new Set(['t1']);
  check('isTestInquiry: by its course, or by the date outreach started', isTestInquiry({ createdAt: NOW, builtCourseId: 't1' }, tests) && isTestInquiry({ createdAt: new Date(OUTREACH_START.getTime() - 1), builtCourseId: null }, tests)
    && !isTestInquiry({ createdAt: OUTREACH_START, builtCourseId: null }, tests) && !isTestInquiry({ createdAt: NOW, builtCourseId: 'real' }, tests));
  check('lastSetupProgress: the latest page stamp, agreement or ask to go live', lastSetupProgress({ startedAt: at('2031-01-01T00:00:00Z'), basicsDoneAt: at('2031-01-05T00:00:00Z'), ratesDoneAt: null, lastReminderAt: at('2031-02-01T00:00:00Z'), updatedAt: at('2031-02-02T00:00:00Z') }, [at('2031-01-03T00:00:00Z')]).toISOString() === '2031-01-05T00:00:00.000Z'
    && lastSetupProgress({ startedAt: at('2031-01-01T00:00:00Z') }, [at('2031-01-09T00:00:00Z')]).toISOString() === '2031-01-09T00:00:00.000Z');

  // ---- Once a day ----
  const QUIET = { summarize: null };
  const sent: DailyDigest[] = [];
  const send = async (x: DailyDigest) => { sent.push(x); };
  const first = await runDailyDigest(NOW, send, QUIET);
  check('the first run of the day sends', first.outcome === 'sent' && sent.length === 1 && sent[0].date === '2031-03-10');
  check('…and marks the day sent', !!(await prisma.adminAlert.findUnique({ where: { key: dailyDigestKey(NOW) } }))?.alertedAt);
  check('a retry the same minute sends nothing', (await runDailyDigest(NOW, send, QUIET)).outcome === 'already' && sent.length === 1);
  check('a run later the same Eastern day sends nothing', (await runDailyDigest(at('2031-03-11T03:30:00Z'), send, QUIET)).outcome === 'already' && sent.length === 1); // 11:30 PM Eastern, still Mar 10
  check('the next day sends again', (await runDailyDigest(at('2031-03-11T10:30:00Z'), send, QUIET)).outcome === 'sent' && sent.length === 2 && sent[1].date === '2031-03-11');
  const both = await Promise.all([runDailyDigest(at('2031-03-12T10:30:00Z'), send, QUIET), runDailyDigest(at('2031-03-12T10:30:01Z'), send, QUIET)]);
  check('two runs at once: one sends, one stands down', both.map(b => b.outcome).sort().join() === 'already,sent' && sent.length === 3, both.map(b => b.outcome));
  const down = await runDailyDigest(at('2031-03-13T10:05:00Z'), async () => { throw new Error('resend down'); }, QUIET);
  check('a failed send is reported', down.outcome === 'failed' && down.error === 'resend down', down);
  check('…and released', !(await prisma.adminAlert.findUnique({ where: { key: 'daily-digest:2031-03-13' } })));
  check('the run 30 minutes later sends it', (await runDailyDigest(at('2031-03-13T10:35:00Z'), send, QUIET)).outcome === 'sent' && sent.length === 4);
  check('…and the two runs after that send nothing', (await runDailyDigest(at('2031-03-13T11:05:00Z'), send, QUIET)).outcome === 'already' && (await runDailyDigest(at('2031-03-13T11:35:00Z'), send, QUIET)).outcome === 'already' && sent.length === 4);
  await prisma.adminAlert.create({ data: { key: 'daily-digest:2031-03-14', kind: 'daily_digest', firstSeenAt: at('2031-03-14T10:30:00Z'), lastSeenAt: at('2031-03-14T10:30:00Z') } });
  check('a fresh claim from another run is left alone', (await runDailyDigest(at('2031-03-14T10:35:00Z'), send, QUIET)).outcome === 'already' && sent.length === 4);
  check('a claim left by a run that died is taken over after 20 minutes', (await runDailyDigest(at('2031-03-14T11:00:00Z'), send, QUIET)).outcome === 'sent' && sent.length === 5);
  const once: DailyDigest[] = [];
  // The email went but the day's row vanished before it could be marked: it is put back marked, never left to look dead.
  const lost = await runDailyDigest(at('2031-03-15T10:05:00Z'), async x => { once.push(x); await prisma.adminAlert.deleteMany({ where: { key: 'daily-digest:2031-03-15' } }); }, QUIET);
  check('sent but not marked still counts as sent', lost.outcome === 'sent' && once.length === 1);
  check('…the mark is retried until the day is marked sent', !!(await prisma.adminAlert.findUnique({ where: { key: 'daily-digest:2031-03-15' } }))?.alertedAt);
  check('…so the later runs that morning never send it again', (await runDailyDigest(at('2031-03-15T10:35:00Z'), async x => { once.push(x); }, QUIET)).outcome === 'already'
    && (await runDailyDigest(at('2031-03-15T11:35:00Z'), async x => { once.push(x); }, QUIET)).outcome === 'already' && once.length === 1);
  // The email went and marking failed for good (the claim sits unmarked, 30 minutes old): the send record stops a second one.
  await prisma.adminAlert.create({ data: { key: 'daily-digest:2031-03-16', kind: 'daily_digest', firstSeenAt: at('2031-03-16T10:05:00Z'), lastSeenAt: at('2031-03-16T10:05:00Z') } });
  await prisma.sentMessage.create({ data: { channel: 'email', kind: 'admin_daily_digest', to: ADMIN_EMAIL, status: 'sent', createdAt: at('2031-03-16T10:05:20Z') } });
  check('a stale claim whose email is on record as sent is never taken over', (await runDailyDigest(at('2031-03-16T10:35:00Z'), async x => { once.push(x); }, QUIET)).outcome === 'already' && once.length === 1);
  check('…and is marked sent there and then', !!(await prisma.adminAlert.findUnique({ where: { key: 'daily-digest:2031-03-16' } }))?.alertedAt);
  // Not proof the day's email went: a failed attempt, an earlier day's send, or the owner's "Email me today's digest".
  await prisma.adminAlert.create({ data: { key: 'daily-digest:2031-03-17', kind: 'daily_digest', firstSeenAt: at('2031-03-17T10:05:00Z'), lastSeenAt: at('2031-03-17T10:05:00Z') } });
  await prisma.sentMessage.createMany({ data: [
    { channel: 'email', kind: 'admin_daily_digest', to: ADMIN_EMAIL, status: 'failed', createdAt: at('2031-03-17T10:05:20Z') },
    { channel: 'email', kind: 'admin_daily_digest_now', to: ADMIN_EMAIL, status: 'sent', createdAt: at('2031-03-17T10:20:00Z') },
  ] });
  check('a stale claim with no sent record (a run that died before sending) is taken over and sent', (await runDailyDigest(at('2031-03-17T10:35:00Z'), async x => { once.push(x); }, QUIET)).outcome === 'sent' && once.length === 2);
  check('the morning digest’s own day record is a different key', !dailyDigestKey(NOW).startsWith('digest:'));

  // ---- The cron ----
  type Cron = { path: string; schedule: string };
  const crons = (JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: Cron[] }).crons;
  const cron = crons.find(c => c.path === '/api/cron/admin-digest');
  // "5,35 10-11 * * *": minutes as a list, hours as a range, every day.
  const m = /^(\d+(?:,\d+)*) (\d+)(?:-(\d+))? \* \* \*$/.exec(cron?.schedule ?? '');
  check('vercel.json runs /api/cron/admin-digest every day, as one entry', !!m && crons.filter(c => c.path === '/api/cron/admin-digest').length === 1, cron);
  if (m) {
    const minutes = m[1].split(',').map(Number);
    const hours = Array.from({ length: Number(m[3] ?? m[2]) - Number(m[2]) + 1 }, (_, i) => Number(m[2]) + i);
    const runs = hours.flatMap(h => minutes.map(mi => h * 60 + mi)).sort((a, b) => a - b);
    const firstEt = ['2031-01-15', '2031-07-15'].map(day => platformHour(new Date(Date.parse(`${day}T00:00:00Z`) + runs[0] * 60_000)));
    check('…first before 7 AM Eastern in winter and in summer, and not before 5', firstEt.every(h => h >= 5 && h < 7), firstEt);
    check('…then again about 30 minutes later, at least twice more', runs.length >= 3 && runs.slice(1).every((r, i) => r - runs[i] >= 25 && r - runs[i] <= 35), runs);
    check('…each gap longer than the 20 minutes after which a dead run’s claim is taken over', runs.slice(1).every((r, i) => r - runs[i] > 20));
    check('…all on the same Eastern day as the first', ['2031-01-15', '2031-07-15'].every(day => new Set(runs.map(r => new Date(Date.parse(`${day}T00:00:00Z`) + r * 60_000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }))).size === 1));
    check('…on minutes no other job starts on', crons.filter(c => c !== cron).every(c => !minutes.includes(Number(c.schedule.split(' ')[0]))), crons.map(c => c.schedule));
  }
  const routeSrc = readFileSync('src/app/api/cron/admin-digest/route.ts', 'utf8');
  check('the route is wrapped in cronRoute and checks the cron secret', /export const GET = cronRoute\('admin-digest',/.test(routeSrc) && routeSrc.includes('cronAuthFailure(req)') && routeSrc.includes('runDailyDigest(') && /export const maxDuration = 120;/.test(routeSrc));
  const lib = readFileSync('src/lib/admin-digest.ts', 'utf8');
  check('the digest reads the pages’ own derivations', ['listCalls(', 'queueSignal(', 'setupIndex(', 'counterFeesUncollected(', 'digestInputs(', 'digestSummary(', 'REAL_COURSE', 'OUTREACH_START'].every(x => lib.includes(x)));
  const emailSrc = readFileSync('src/lib/email.ts', 'utf8');
  check('it is sent through getResend to the admin inbox only, and recorded by kind', /sendAdminDailyDigest[\s\S]{0,260}getResend\(\)\.emails\.send\(\{ meta: \{ kind: sendNow \? 'admin_daily_digest_now' : 'admin_daily_digest' \}, from: FROM_ADMIN, to: ADMIN_EMAIL,/.test(emailSrc) && emailSrc.includes("export const DAILY_DIGEST_NOW_KIND = 'admin_daily_digest_now';") && emailSrc.includes("export const DAILY_DIGEST_KIND = 'admin_daily_digest';"));

  const { GET } = await import('../src/app/api/cron/admin-digest/route');
  const call = (auth?: string) => GET(new NextRequest('http://localhost/api/cron/admin-digest', { headers: auth ? { authorization: auth } : {} }));
  await prisma.cronRunLog.deleteMany({ where: { job: 'admin-digest' } });
  check('the cron refuses a call without the secret', (await call()).status === 401 && (await call('Bearer wrong')).status === 401 && (await prisma.cronRunLog.count({ where: { job: 'admin-digest' } })) === 0);
  // No Resend key here, so the real sender refuses: the run must say so, log it and release today's claim.
  const todayKey = dailyDigestKey(new Date());
  await prisma.adminAlert.deleteMany({ where: { key: todayKey, kind: 'daily_digest' } });
  const res = await call(`Bearer ${process.env.CRON_SECRET}`);
  const body = await res.json() as { ok: boolean; error?: string };
  const log = await prisma.cronRunLog.findFirst({ where: { job: 'admin-digest' }, orderBy: { startedAt: 'desc' } });
  check('a run that cannot send reports the failure', res.status === 200 && body.ok === false && !!body.error, body);
  check('…is logged as a failed run for Platform activity', log?.outcome === 'error' && !!log.finishedAt, log);
  check('…and keeps no claim, so the day can still be sent', !(await prisma.adminAlert.findUnique({ where: { key: todayKey } })));
  await prisma.cronRunLog.deleteMany({ where: { job: 'admin-digest' } });

  // ---- "Email me today's digest" (owner only) ----
  const now = readFileSync('src/app/api/admin/digest-now/route.ts', 'utf8');
  check('the send-now route is owner only, rate-limited and audited', now.includes('requireOwner(session)') && /rateLimit\(`send:admin-digest-now:\$\{session\.adminId\}`, PER_HOUR, 3600\)/.test(now) && now.includes("action: 'digest_send_now'") && !/SUPPORT_PLUS|MANAGER_PLUS|VIEWER_PLUS/.test(now));
  check('…awaits the send, under its own kind, and never touches the once-a-day record', now.includes('await sendAdminDailyDigest(digest, true)') && !now.includes('runDailyDigest(') && !now.includes('adminAlert'));
  const page = readFileSync('src/app/admin/page.tsx', 'utf8');
  check('Overview shows the button to the owner only', page.includes("{role === 'owner' && <DigestNow />}") && readFileSync('src/components/admin/DigestNow.tsx', 'utf8').includes("fetch('/api/admin/digest-now', { method: 'POST' })"));

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
}
main().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
