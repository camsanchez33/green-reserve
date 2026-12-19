// SETUP-ANSWERS (Cam 2026-12-07: "the admin should be able to see the information put forth by the course if
// something is clicked on and also should be able to see what the course is going to see when they set them live
// before it sends") against a real database, through the real route handlers. Resend is stubbed: every email is
// captured, none leaves.
//   1. The Set live review's email is the email Set live sends: subject, text and HTML, for the tour version and for
//      the short one, and to the same address. The review itself sends nothing and changes nothing.
//   2. The rows a step opens to: what the course entered, and never a Stripe id, a signer's IP or email, or a login.
//   3. Who may read them: the Courses area, support and up (course-detail's gate). A viewer and a login without the
//      area get 403, as they do there.
//   4. Set live is still the one request, through step-up, behind the same gate (a manager with the Courses area;
//      goLive()'s refusals), and only from the review's last button.
//   npx tsx scripts/setup-answers-db-test.ts
import { readFileSync } from 'fs';
import { NextRequest } from 'next/server';

let jar: Record<string, string> = {};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers');
nextHeaders.headers = async () => new Headers({ 'user-agent': 'test-browser' });
nextHeaders.cookies = async () => ({
  get: (n: string) => (jar[n] ? { name: n, value: jar[n] } : undefined),
  getAll: () => Object.entries(jar).map(([name, value]) => ({ name, value })),
  has: (n: string) => n in jar,
  set: () => {},
});
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextServer = require('next/server');
nextServer.after = (task: unknown) => { void Promise.resolve(typeof task === 'function' ? (task as () => unknown)() : task).catch(() => {}); };
type Sent = { to: string; from: string; subject: string; html: string; text: string };
const sent: Sent[] = [];
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('resend').Resend = class { emails = { send: async (o: Sent) => { sent.push(o); return { data: { id: 'stub' }, error: null }; } }; };
process.env.RESEND_API_KEY ||= 're_test';

import { prisma } from '../src/lib/prisma';
import { setCounterModeForTests } from '../src/lib/counter-mode';
// COUNTER-ON (2026-12-11): written for counter mode off (steps 4-6 as answers); pinned off for this run.
setCounterModeForTests(false);
import { signAdminToken } from '../src/lib/admin-session';
import { signOwnerToken } from '../src/lib/owner-session';
import { previewPath } from '../src/app/admin/onboarding/answers-terms';
import { currentVersion } from '../src/lib/agreements';
import { describePolicy, policyFrom } from '../src/lib/cancel-policy';
import { todayIn, addDaysStr } from '../src/lib/course-time';
import { setupAnswers, goLivePreview, stripeRows, policyRows, daysWord, clock12, ourUpload, readReviewed, goLivePlanNow, goLiveBuilt, REVIEW_CHANGED_ERROR, REVIEW_REQUIRED_ERROR, type SetupAnswers, type GoLivePreview } from '../src/lib/setup-answers';
import { GET as answersGET } from '../src/app/api/admin/setup-answers/route';
import { PATCH as courseDetailPATCH } from '../src/app/api/admin/course-detail/route';

const TAG = 'setupanswers';
const MAIL = (n: string) => `${TAG}+${n}@t.local`;
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const read = (f: string) => readFileSync(f, 'utf8');
const getAnswers = (courseId: string, part = '') => answersGET(new NextRequest(`http://localhost/api/admin/setup-answers?courseId=${courseId}${part ? `&part=${part}` : ''}`));
const patchLive = (body: unknown) => courseDetailPATCH(new NextRequest('http://localhost/api/admin/course-detail', { method: 'PATCH', body: JSON.stringify(body) }));
/** Set live carrying `reviewed`; left out, the review of the email as it is at this moment (what a just-opened box sends). */
const setLive = async (courseId: string, reviewed?: unknown) => {
  // OPENS-LATER: the time reviewed travels with the review (and again as bookingOpensAt); left out, 48 hours on.
  const r = reviewed as { opensAt?: unknown } | null | undefined;
  const opens = r && typeof r === 'object' && typeof r.opensAt === 'string' ? r.opensAt : new Date(Date.now() + 48 * 3600_000).toISOString();
  const plan = reviewed === undefined ? await goLivePlanNow(courseId, new Date(opens)) : null;
  return patchLive({ courseId, active: true, bookingOpensAt: opens, reviewed: reviewed === undefined ? (plan ? goLiveBuilt(plan).reviewed : { version: null, to: null, hash: null, opensAt: opens }) : reviewed });
};

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  const inqs = (await prisma.courseInquiry.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } })).map(i => i.id);
  await prisma.inquiryStatusEvent.deleteMany({ where: { inquiryId: { in: inqs } } });
  await prisma.courseInquiry.deleteMany({ where: { id: { in: inqs } } });
  await prisma.adminAuditLog.deleteMany({ where: { actorName: `${TAG} admin` } });
  await prisma.agreementAcceptance.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTimeSchedule.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeSet.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.membershipTier.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.ownerSession.deleteMany({ where: { admin: { email: { startsWith: TAG } } } });
  await prisma.ownerDevice.deleteMany({ where: { admin: { email: { startsWith: TAG } } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
}

const INQ = { contactTitle: 'Owner', phone: '', address: '', zipCode: '', courseType: 'public' };
const SCHEDULE = { tierName: 'standard', daysOfWeek: [1, 2, 3, 4, 5], startTime: '07:00', endTime: '17:30', intervalMinutes: 10, greenFeeWeekdayCents: 4500, greenFeeWeekendCents: 5500, cartFeeCents: 1800 };
const SECRET = { stripe: 'acct_1SECRETsetupanswers', ip: '203.0.113.77', pw: '$2a$04$setupanswers-password-hash' };

/** A course ready to go live: its owner, a setup, a bookable schedule, a saved policy, Stripe and the agreement. */
async function makeCourse(n: string, owner: string, extra: Record<string, unknown> = {}) {
  const op = await prisma.courseOperator.create({ data: { name: owner, email: MAIL(n), password: SECRET.pw, phone: '+19195550142' } });
  const course = await prisma.course.create({
    data: {
      name: `${TAG} ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '410 Fairway Lane', city: 'Cary', state: 'NC', zipCode: '27511', phone: '(919) 555-0188',
      timezone: 'America/Chicago', holes: 18, par: 71, yardage: 6420, amenities: ['Covered patio'], hasDrivingRange: true, hasPuttingGreen: true, dresscode: ['Collared shirts'],
      description: 'A parkland course north of town.', website: 'pinehollow.example', logoUrl: 'https://abc.public.blob.vercel-storage.com/logos/x.png', bookingAccent: 'blue',
      cancellationHours: 24, lateCancellationFeeCents: 1000, lateFeeBasis: 'player', lateFeeTiming: 'late_cancel', noShowFeeCents: 2500, noShowFeeBasis: 'booking',
      stripeAccountId: SECRET.stripe, stripeAccountActive: true, hasMemberPricing: true,
      setup: { create: { basicsDoneAt: new Date(), ratesDoneAt: new Date(), cancelDoneAt: new Date(), hasMemberships: true, runsEvents: false } },
      schedules: { create: [SCHEDULE] },
      teeSets: { create: [{ name: 'Blue', yardage: 6420, rating: 71.2, slope: 128 }] },
      membershipTiers: { create: [{ name: 'Full Member', annualFeeCents: 240000, joinOnline: 'instant' }] },
      ...extra,
    },
  });
  await prisma.agreementAcceptance.create({ data: { courseId: course.id, document: 'operator_agreement', version: currentVersion('operator_agreement'), textHash: 'x', signerName: 'Dale Whitfield', signerTitle: 'General Manager', signerEmail: MAIL('signer'), ip: SECRET.ip } });
  await prisma.courseStaff.create({ data: { courseId: course.id, name: 'Rae Counter', email: MAIL(`${n}staff`), password: SECRET.pw, role: 'manager' } });
  return { op, course };
}

(async () => {
  await cleanup();
  const admin = await prisma.adminUser.create({ data: { name: `${TAG} admin`, email: MAIL('admin'), passwordHash: 'x', role: 'manager', active: true } });
  const as = async (role: string, areas: string[] | null) => {
    await prisma.adminUser.update({ where: { id: admin.id }, data: { role, areas: areas ?? [], areasSetAt: areas ? new Date() : null } });
    jar = { admin_session: await signAdminToken({ adminId: admin.id, email: admin.email, name: admin.name, role, mfa: true, sv: 0 }) };
  };

  // ── Pure pieces ──
  ok('days and times read plainly', daysWord([1, 2, 3, 4, 5]) === 'Mon to Fri' && daysWord([0, 1, 2, 3, 4, 5, 6]) === 'Every day' && daysWord([6, 0]) === 'Sun, Sat' && daysWord([]) === 'No days' && clock12('07:00') === '7:00 AM' && clock12('17:30') === '5:30 PM' && clock12('12:05') === '12:05 PM' && clock12('00:10') === '12:10 AM');
  ok('only a file our own upload route made is ever linked', ourUpload('https://abc.public.blob.vercel-storage.com/logos/x.png') !== undefined && ourUpload('https://evil.example/x.png') === undefined && ourUpload('http://abc.public.blob.vercel-storage.com/x.png') === undefined && ourUpload('javascript:alert(1)') === undefined && ourUpload('') === undefined);
  const sr = stripeRows({ hasAccount: true, active: false }, { details_submitted: true, charges_enabled: false, payouts_enabled: false, capabilities: { card_payments: 'pending' } });
  ok('Get paid: connected, details submitted, charges enabled, and the gate’s own fact', sr.find(r => r.k === 'Stripe account')?.v === 'Connected' && sr.find(r => r.k === 'Details submitted')?.v === 'Yes' && sr.find(r => r.k === 'Charges enabled')?.v === 'No' && sr.find(r => r.k === 'Can take payments')?.word === 'Blocking', sr);
  ok('…not connected says so; a Stripe read that failed says so and guesses nothing', stripeRows({ hasAccount: false, active: false }, undefined)[0].word === 'Not connected' && stripeRows({ hasAccount: true, active: true }, null).find(r => r.k === 'Charges enabled')?.v.startsWith('Couldn’t be read') === true);
  const pol = { cancellationHours: 24, lateCancellationFeeCents: 1000, lateFeeBasis: 'player', lateFeeTiming: 'late_cancel', noShowFeeCents: 2500, noShowFeeBasis: 'booking', autoNoShowMinutes: null, checkInWindowHours: 3 };
  const pr = policyRows(pol);
  ok('Cancellations: the saved policy, then describePolicy()’s own lines (never other wording)', pr.find(r => r.k === 'Late cancellation fee')?.v === '$10 per player' && pr.find(r => r.k === 'Separate no-show fee')?.v === '$25 per booking' && pr.find(r => r.k === 'What golfers read')?.v === describePolicy(policyFrom(pol)).lines.join('\n'), pr);

  // ── The rows a step opens to ──
  const { op, course } = await makeCourse('pine', 'Dale Whitfield');
  const raw = (await setupAnswers(course.id))!;
  const s = raw.sections;
  const val = (rows: { k: string; v: string }[], k: string) => rows.find(r => r.k === k)?.v ?? '';
  ok('basics: name, the full address, time zone, phone, holes, tees, amenities', val(s.basics, 'Name') === course.name && val(s.basics, 'Address') === '410 Fairway Lane, Cary, NC 27511' && val(s.basics, 'Time zone') === 'Central' && val(s.basics, 'Phone') === '(919) 555-0188' && val(s.basics, 'Holes') === '18 holes · par 71 · 6,420 yards' && val(s.basics, 'Tees').includes('Blue 6,420 yd (71.2 / 128)') && val(s.basics, 'Amenities').includes('Driving range') && val(s.basics, 'Amenities').includes('Covered patio'), s.basics);
  ok('rates and tee times: the schedule, its prices, the booking window', s.rates[0].v.includes('Mon to Fri · 7:00 AM to 5:30 PM · every 10 minutes · 18 holes') && s.rates[0].v.includes('Green fee $45 weekdays, $55 weekends') && s.rates[0].v.includes('Cart $18') && s.rates[0].word === 'Bookable' && val(s.rates, 'Booking window').startsWith('7 days ahead'), s.rates);
  ok('cancellations: the policy rows and the text golfers will read', val(s.cancel, 'Free cancellation') === 'Until 24 hours before the tee time' && val(s.cancel, 'What golfers read').includes('Free cancellation until 24 hours before your tee time.'), s.cancel);
  ok('look: logo (our upload, linked), colour, banner, photo count, description, website, dress code', s.look.find(r => r.k === 'Logo')?.href === 'https://abc.public.blob.vercel-storage.com/logos/x.png' && val(s.look, 'Colour') === 'Blue' && val(s.look, 'Banner photo') === 'Not added' && val(s.look, 'Photos') === 'None' && val(s.look, 'Description') === 'A parkland course north of town.' && val(s.look, 'Website') === 'pinehollow.example' && val(s.look, 'Dress code') === 'Collared shirts', s.look);
  ok('memberships and events: their answers and what they made', val(s.extras, 'Sells memberships') === 'Yes' && val(s.extras, 'Runs events') === 'No' && val(s.extras, 'Memberships').includes('Full Member · $2,400 a year · joins online'), s.extras);
  ok('agreements: which version, when, by whom', s.agreements.some(r => r.word === 'Signed' && r.v.includes(`Version ${currentVersion('operator_agreement')}`) && r.v.includes('by Dale Whitfield, General Manager')), s.agreements);
  ok('counters, managers, devices before they answer: not finished, not answered, and the team', s.counters[0].v === 'Not finished' && val(s.counters, 'Their answers') === 'Not answered yet' && val(s.pins, 'Team logins').includes('Rae Counter · manager') && s.devices[0].v === 'Not finished' && val(s.devices, 'Devices') === 'None set up yet');
  await prisma.courseSetup.update({ where: { courseId: course.id }, data: { countersDoneAt: new Date(), pinsJustMe: true,
    countersAnswers: { runs: 'both', proShopRegisters: 2, snackBarRegisters: 1, payments: 'cash_card', floatCents: 20000, closeOut: 'bank', closeOutOther: '' },
    // #802: a typed list is no longer read; the admin sees the course's real devices.
    devicesList: [{ id: 'd1', name: 'Typed iPad', type: 'tablet', installedAt: new Date().toISOString(), installedByOwner: false }] } });
  const ownerId = (await prisma.course.findUniqueOrThrow({ where: { id: course.id }, select: { operatorId: true } })).operatorId;
  await prisma.operatorDevice.createMany({ data: [
    { courseId: course.id, tokenHash: `h-${course.id}-1`, operatorId: ownerId, name: 'Jo phone', installedAt: new Date(), lastSeenAt: new Date(Date.now() - 1000) },
    { courseId: course.id, tokenHash: `h-${course.id}-2`, operatorId: ownerId, browser: 'Chrome on Windows', lastSeenAt: new Date(Date.now() - 2000) },
    { courseId: course.id, tokenHash: `h-${course.id}-3`, operatorId: null, name: 'Staff laptop', installedAt: new Date() },
  ] });
  const s46 = (await setupAnswers(course.id))!.sections;
  ok('…and once they do: what they run, payments, overnight cash, close-out, what each counter shows, just-me, each device', val(s46.counters, 'What they run') === 'Pro shop, 2 registers · Snack bar, 1 register' && val(s46.counters, 'Takes') === 'Cash and card' && val(s46.counters, 'Left overnight') === '$200 in each register' && val(s46.counters, 'At close') === 'Bank deposit' && val(s46.tabs, 'Pro shop') === 'Tee sheet · Register · Memberships' && val(s46.tabs, 'Snack bar') === 'Register' && val(s46.pins, 'Their answer') === 'Just the owner for now' && val(s46.devices, 'Devices') === 'Jo phone · owner’s own · app installed\nChrome on Windows · owner’s own · in the browser', { c: s46.counters, t: s46.tabs, d: s46.devices });
  ok('Get paid without a Stripe read: our own record only', val(s.paid, 'Stripe account') === 'Connected' && val(s.paid, 'Can take payments').startsWith('Yes'), s.paid);
  const whole = JSON.stringify(raw);
  ok('never a Stripe id, a signer’s IP or email, a password, or a login’s email or phone', ![SECRET.stripe, 'acct_', SECRET.ip, MAIL('signer'), SECRET.pw, op.email, '+19195550142', MAIL('pinestaff')].some(x => whole.includes(x)), whole.slice(0, 200));
  ok('a logo that isn’t our upload is never linked', (await (async () => { await prisma.course.update({ where: { id: course.id }, data: { heroPhotoUrl: 'https://evil.example/banner.png' } }); const b = (await setupAnswers(course.id))!.sections.look.find(r => r.k === 'Banner photo')!; return b.v === 'Added' && b.href === undefined; })()));
  ok('a course that doesn’t exist: null', (await setupAnswers('nope')) === null && (await goLivePreview('nope')) === null);

  // ── Who may read ──
  await as('viewer', null);
  ok('a viewer is refused the answers and the review (403), as on course-detail', (await getAnswers(course.id)).status === 403 && (await getAnswers(course.id, 'golive')).status === 403);
  await as('support', ['pipeline']);
  ok('support without the Courses area: 403', (await getAnswers(course.id)).status === 403 && (await getAnswers(course.id, 'golive')).status === 403);
  jar = {};
  ok('no session: 401', (await getAnswers(course.id)).status === 401);
  await as('support', ['courses']);
  const viaRoute = await getAnswers(course.id);
  const body = (await viaRoute.json()) as SetupAnswers;
  ok('support with the Courses area reads them', viaRoute.status === 200 && body.courseId === course.id && body.sections.basics.length > 0);
  ok('…Stripe couldn’t be reached here, and the rows say so; still no id', body.sections.paid.some(r => r.v.startsWith('Couldn’t be read')) && !JSON.stringify(body).includes('acct_'), body.sections.paid);
  ok('missing course id: 400; unknown course: 404', (await answersGET(new NextRequest('http://localhost/api/admin/setup-answers'))).status === 400 && (await getAnswers('nope')).status === 404 && (await getAnswers('nope', 'golive')).status === 404);
  const route = read('src/app/api/admin/setup-answers/route.ts');
  ok('the route only reads: one GET, gated by area then role before anything is read', /export async function GET/.test(route) && !/export async function (POST|PATCH|PUT|DELETE)/.test(route) && route.indexOf("areaGate(session, 'courses')") > 0 && route.indexOf("areaGate(session, 'courses')") < route.indexOf('requireRole(session, SUPPORT_PLUS)') && route.indexOf('requireRole(session, SUPPORT_PLUS)') < route.indexOf('goLivePreview(courseId, new Date(), parseOpensAt(') && !/prisma\.\w+\.(update|create|delete|upsert)/.test(route + read('src/lib/setup-answers.ts')));
  const card = read('src/app/admin/onboarding/SetupAnswers.tsx');
  ok('the card asks only when the login may (support and up with the Courses area), and says who can see more otherwise', card.includes("const may = SUPPORT_PLUS.includes(session.role) && session.areas.includes('courses');") && card.includes("if (!may) { setLoad({ state: 'denied' }); return; }") && card.includes('{A.needsRole}'));
  ok('the rows are read-only: no input, no write from the card', !/<input|<textarea|<select|method: 'P|send\(/.test(card));
  ok('See their booking page is the existing admin look link (works before live), never the public address', card.includes('/api/admin/course-look?courseId=') && !card.includes('/courses/${'));

  // ── The review's email is the email that goes: the tour version ──
  await as('manager', ['courses']);
  const tomorrow = addDaysStr(todayIn('America/Chicago'), 1);
  await prisma.teeTime.create({ data: { courseId: course.id, date: tomorrow, time: '08:00', greenFeeCents: 4500 } });
  sent.length = 0;
  const pvRes = await getAnswers(course.id, 'golive');
  const pv = (await pvRes.json()) as GoLivePreview;
  const before = await prisma.course.findUniqueOrThrow({ where: { id: course.id } });
  ok('the review reads only: nothing sent, the course not live, not marked welcomed', pvRes.status === 200 && sent.length === 0 && !before.active && before.liveStatus !== 'live' && !before.welcomeEmailSentAt && !before.firstWentLiveAt);
  ok('the review: the tour version is due, to the owner, from admin@', pv.email.due && pv.email.version === 'tour' && pv.email.to === op.email && pv.email.toName === 'Dale Whitfield' && pv.email.from === 'admin@greenreserve.app' && pv.email.subject === `${course.name} is live on GreenReserve. Your booking page opens ${pv.opens.text}` && /Your booking page opens .+ at .+\/courses\//.test(pv.email.text!), pv.email.subject);
  ok('what goes live: the booking page, the first day to book, the policy in describePolicy()’s words, the fees', pv.live.bookingUrl.endsWith(`/courses/${course.slug}`) && !!pv.live.firstBookable && pv.live.firstBookable.includes(String(Number(tomorrow.slice(8)))) && JSON.stringify(pv.live.policy.lines) === JSON.stringify(describePolicy(policyFrom(before)).lines) && pv.live.fees.some(f => f.k === 'Green fees' && f.v.startsWith('$45 to $55')) && pv.live.fees.some(f => f.k === 'GreenReserve' && f.v.includes('$1.50 per player')), pv.live);
  ok('…late and no-show charges are said once, in describePolicy()’s lines, never restated beside them', !pv.live.fees.some(f => /late|no-show/i.test(f.k)) && pv.live.policy.lines.some(l => l.includes('late-cancellation fee')) && pv.live.policy.lines.some(l => l.includes('$25 no-show fee')), pv.live.fees);
  const go = await setLive(course.id, pv.email.reviewed);
  const goBody = await go.json();
  const mail = sent.filter(m => m.to === op.email);
  ok('Set live sends exactly one go-live email', go.status === 200 && goBody.emailSent === true && goBody.emailTo === op.email && mail.length === 1, { status: go.status, n: mail.length });
  ok('TOUR: what the review showed is what was sent (subject, text, HTML)', mail[0]?.subject === pv.email.subject && mail[0]?.text === pv.email.text && mail[0]?.html === pv.email.html && !!pv.email.html && /where things are/i.test(pv.email.text!) && pv.email.text!.includes(pv.opens.text));
  const after = (await (await getAnswers(course.id, 'golive')).json()) as GoLivePreview;
  ok('once welcomed, the review says no email will go, and why', after.email.due === false && after.email.whyNot === 'welcomed' && after.email.subject === null && after.email.html === null, after.email);

  // ── …and the short version: the owner already had dashboard access ──
  const { op: op2, course: c2 } = await makeCourse('oak', 'Glenn Mabry');
  const inq = await prisma.courseInquiry.create({ data: { ...INQ, contactName: 'Glenn Mabry', email: MAIL('oakinq'), courseName: c2.name, city: 'Cary', state: 'NC', status: 'building', builtCourseId: c2.id } });
  await prisma.inquiryStatusEvent.create({ data: { inquiryId: inq.id, fromStatus: 'building', toStatus: 'building', trigger: 'admin', actorName: 'Dashboard access sent by Test Admin' } });
  sent.length = 0;
  const pv2 = (await (await getAnswers(c2.id, 'golive')).json()) as GoLivePreview;
  ok('the review: the short version, because dashboard access was sent', pv2.email.due && pv2.email.version === 'short' && pv2.email.subject === `${c2.name} is live on GreenReserve. Your booking page opens ${pv2.opens.text}` && !/where things are/i.test(pv2.email.text!) && sent.length === 0, pv2.email);
  ok('no open tee time: the review says so instead of a date', pv2.live.firstBookable === null && pv2.live.firstBookableNote.startsWith('No open tee time'));
  const go2 = await setLive(c2.id, pv2.email.reviewed);
  const mail2 = sent.filter(m => m.to === op2.email);
  ok('SHORT: what the review showed is what was sent (subject, text, HTML)', go2.status === 200 && mail2.length === 1 && mail2[0].subject === pv2.email.subject && mail2[0].text === pv2.email.text && mail2[0].html === pv2.email.html);
  ok('the two versions differ, so the review can’t show one and send the other unnoticed', pv.email.html !== pv2.email.html && pv.email.subject !== pv2.email.subject);

  // ── A hold at the cutoff is kept on a no-show: the review must never say "no fee" for it ──
  const { course: cHold } = await makeCourse('hold', 'Hal Dunn', { lateFeeTiming: 'hold_at_cutoff', noShowFeeCents: 0 });
  const pvHold = (await (await getAnswers(cHold.id, 'golive')).json()) as GoLivePreview;
  const holdAll = JSON.stringify(pvHold.live);
  ok('hold_at_cutoff with no separate no-show fee: the review says the hold is kept on a no-show, and nowhere "No fee"', pvHold.live.policy.lines.some(l => l.includes('hold is charged to your card') && l.includes('kept if you cancel late or don’t show')) && !/no fee/i.test(holdAll) && !pvHold.live.fees.some(f => /late|no-show/i.test(f.k)), pvHold.live);
  const holdRows = (await setupAnswers(cHold.id))!.sections.cancel;
  ok('…and the opened Cancellations row names the setting as a setting, with the real outcome in the golfer lines', holdRows.find(r => r.k === 'Separate no-show fee')?.v === 'Not set' && !holdRows.some(r => r.k === 'No-show fee') && holdRows.find(r => r.k === 'What golfers read')!.v.includes('kept if you cancel late or don’t show'), holdRows);

  // ── Bound to what was reviewed: if the email would now be a different one, nothing is set live ──
  const { op: op4, course: c4 } = await makeCourse('ash', 'Ana Ruiz');
  const inq4 = await prisma.courseInquiry.create({ data: { ...INQ, contactName: 'Ana Ruiz', email: MAIL('ashinq'), courseName: c4.name, city: 'Cary', state: 'NC', status: 'building', builtCourseId: c4.id } });
  const pv4 = (await (await getAnswers(c4.id, 'golive')).json()) as GoLivePreview;
  ok('the review carries what it showed: the version and the address', pv4.email.reviewed.version === 'tour' && pv4.email.reviewed.to === op4.email && /^[0-9a-f]{64}$/.test(pv4.email.reviewed.hash ?? '') && pv4.email.reviewed.hash !== pv.email.reviewed.hash);
  const stillOff = async () => { const c = await prisma.course.findUniqueOrThrow({ where: { id: c4.id } }); return !c.active && !c.welcomeEmailSentAt && !c.firstWentLiveAt && (await prisma.courseInquiry.findUniqueOrThrow({ where: { id: inq4.id } })).status === 'building' && (await prisma.adminAuditLog.count({ where: { action: 'course_go_live', courseId: c4.id } })) === 0; };
  // Dashboard access goes out after the review was opened: the email would now be the short one.
  await prisma.inquiryStatusEvent.create({ data: { inquiryId: inq4.id, fromStatus: 'building', toStatus: 'building', trigger: 'admin', actorName: 'Dashboard access sent by Test Admin' } });
  sent.length = 0;
  const stale = await setLive(c4.id, pv4.email.reviewed);
  const staleJ = await stale.json();
  ok('the version changed since the review: 409 review_changed in plain words, nothing sent, not live, inquiry and audit untouched', stale.status === 409 && staleJ.code === 'review_changed' && staleJ.error === REVIEW_CHANGED_ERROR && sent.length === 0 && (await stillOff()), { status: stale.status, staleJ });
  await prisma.courseOperator.update({ where: { id: op4.id }, data: { email: MAIL('ash-new') } });
  const pv4b = (await (await getAnswers(c4.id, 'golive')).json()) as GoLivePreview;
  await prisma.courseOperator.update({ where: { id: op4.id }, data: { email: MAIL('ash-newer') } });
  const moved = await setLive(c4.id, pv4b.email.reviewed);
  ok('the address changed since the review: 409 too, nothing sent', moved.status === 409 && sent.length === 0 && (await stillOff()), moved.status);
  const noReview = await patchLive({ courseId: c4.id, active: true });
  const bareJ = await noReview.json();
  ok('Set live without a review is refused (400 review_required), nothing changed', noReview.status === 400 && bareJ.code === 'review_required' && bareJ.error === REVIEW_REQUIRED_ERROR && sent.length === 0 && (await stillOff()), { status: noReview.status, bareJ });
  ok('a reviewed that isn’t in shape: 400 too, nothing changed', (await setLive(c4.id, 'tour')).status === 400 && (await setLive(c4.id, { version: 'long', to: null, hash: null })).status === 400 && (await setLive(c4.id, { version: 'tour', to: MAIL('ash-newer') })).status === 400 && (await setLive(c4.id, { version: 'tour', to: MAIL('ash-newer'), hash: 'abc' })).status === 400 && (await setLive(c4.id, { version: null, to: MAIL('ash-newer'), hash: null })).status === 400 && (await stillOff()) && readReviewed(undefined) === null && readReviewed(null) === null);
  // The words changed, not the version or the address: a rename, then a new slug (the booking address in the email).
  const pvName = (await (await getAnswers(c4.id, 'golive')).json()) as GoLivePreview;
  await prisma.course.update({ where: { id: c4.id }, data: { name: `${TAG} ash renamed` } });
  const renamed = await setLive(c4.id, pvName.email.reviewed);
  const pvSlug = (await (await getAnswers(c4.id, 'golive')).json()) as GoLivePreview;
  await prisma.course.update({ where: { id: c4.id }, data: { slug: `${TAG}-ash-moved` } });
  const reslugged = await setLive(c4.id, pvSlug.email.reviewed);
  ok('the course was renamed, or its booking address changed, since the review (same version, same recipient): 409, nothing sent', renamed.status === 409 && (await renamed.json()).code === 'review_changed' && reslugged.status === 409 && pvName.email.reviewed.version === pvSlug.email.reviewed.version && pvName.email.reviewed.to === pvSlug.email.reviewed.to && pvName.email.reviewed.hash !== pvSlug.email.reviewed.hash && sent.length === 0 && (await stillOff()), [renamed.status, reslugged.status]);
  ok('a right version and recipient with a made-up hash: 409', (await setLive(c4.id, { ...pvSlug.email.reviewed, hash: 'f'.repeat(64) })).status === 409 && (await stillOff()));
  const pv4c = (await (await getAnswers(c4.id, 'golive')).json()) as GoLivePreview;
  const fine = await setLive(c4.id, pv4c.email.reviewed);
  const fineMail = sent.filter(m => m.to === MAIL('ash-newer'));
  ok('reviewed again: it goes live, and the email is the one just shown (the short one, to the new address)', fine.status === 200 && pv4c.email.version === 'short' && fineMail.length === 1 && fineMail[0].subject === pv4c.email.subject && fineMail[0].html === pv4c.email.html);
  ok('already live (someone else pressed first): a second Set live with the old review is refused, no second email', (await setLive(c4.id, pv4c.email.reviewed)).status === 409 && sent.filter(m => m.to === MAIL('ash-newer')).length === 1);

  // ── No owner login: none goes, and the review says so ──
  const bare = await prisma.course.create({ data: { name: `${TAG} bare`, slug: `${TAG}-bare` } });
  const pv3 = (await (await getAnswers(bare.id, 'golive')).json()) as GoLivePreview;
  ok('no owner login: the review says no email will go', pv3.email.due === false && pv3.email.whyNot === 'no_owner' && pv3.email.to === null && JSON.stringify(pv3.email.reviewed) === JSON.stringify({ version: null, to: null, hash: null, opensAt: pv3.opens.at }));

  // ── Set live: the same request, step-up and gate ──
  const { course: c3 } = await makeCourse('elm', 'Jo Park', { stripeAccountActive: false });
  sent.length = 0;
  const refused = await setLive(c3.id);
  ok('the gate is unchanged: no Stripe is refused in today’s words, nothing sent, not live', refused.status === 400 && (await refused.json()).missing === 'stripe' && sent.length === 0 && !(await prisma.course.findUniqueOrThrow({ where: { id: c3.id } })).active);
  await prisma.course.update({ where: { id: c3.id }, data: { stripeAccountActive: true } });
  await as('support', ['courses']);
  ok('support can read the review but can’t set live (403)', (await getAnswers(c3.id, 'golive')).status === 200 && (await setLive(c3.id)).status === 403);
  await as('manager', ['pipeline']);
  ok('a manager without the Courses area can’t set live (403)', (await setLive(c3.id)).status === 403 && !(await prisma.course.findUniqueOrThrow({ where: { id: c3.id } })).active);

  // ── Step-up (Cam 2026-12-07): the owner must have confirmed it's them just now; without it nothing changes ──
  const ownerAdmin = await prisma.adminUser.create({ data: { name: `${TAG} admin`, email: MAIL('owner-admin'), passwordHash: 'x', role: 'owner', active: true } });
  const device = await prisma.ownerDevice.create({ data: { adminId: ownerAdmin.id, tokenHash: `${TAG}-dev`, approvedAt: new Date() } });
  const asOwner = async (stepUpAt: Date | null) => {
    const os = await prisma.ownerSession.create({ data: { adminId: ownerAdmin.id, deviceId: device.id, method: 'passkey', expiresAt: new Date(Date.now() + 3600_000), stepUpAt } });
    jar = { gr_owner: await signOwnerToken(os.id, ownerAdmin.id, os.expiresAt) };
  };
  const inq3 = await prisma.courseInquiry.create({ data: { ...INQ, contactName: 'Jo Park', email: MAIL('elminq'), courseName: c3.name, city: 'Cary', state: 'NC', status: 'building', builtCourseId: c3.id } });
  const untouched = async () => {
    const c = await prisma.course.findUniqueOrThrow({ where: { id: c3.id } });
    return !c.active && c.liveStatus !== 'live' && !c.firstWentLiveAt && !c.welcomeEmailSentAt && !c.nextCheckInAt
      && (await prisma.courseInquiry.findUniqueOrThrow({ where: { id: inq3.id } })).status === 'building'
      && (await prisma.adminAuditLog.count({ where: { action: 'course_go_live', courseId: c3.id } })) === 0;
  };
  sent.length = 0;
  for (const [label, at] of [['never confirmed', null], ['confirmed an hour ago', new Date(Date.now() - 3600_000)]] as const) {
    await asOwner(at);
    const r = await setLive(c3.id);
    const j = await r.json();
    ok(`the owner, ${label}: Set live answers 403 step_up and changes nothing (not live, no email, inquiry and audit untouched)`, r.status === 403 && j.code === 'step_up' && sent.length === 0 && (await untouched()), { status: r.status, j });
  }
  ok('…the review itself needs no step-up (it only reads)', (await getAnswers(c3.id, 'golive')).status === 200);
  await asOwner(new Date());
  const fresh = await setLive(c3.id);
  ok('the owner, just confirmed: Set live goes through, with its email', fresh.status === 200 && (await fresh.json()).emailSent === true && (await prisma.course.findUniqueOrThrow({ where: { id: c3.id } })).active && sent.length === 1, fresh.status);
  const patchSrc = read('src/app/api/admin/course-detail/route.ts');
  ok('step-up is asked before anything is read or changed for Set live', patchSrc.includes('const su = stepUpRequired(session); if (su) return su;') && patchSrc.indexOf('const su = stepUpRequired(session)') < patchSrc.indexOf('const live = await goLive(courseId') && patchSrc.indexOf('if (active === true) {') < patchSrc.indexOf('const su = stepUpRequired(session)'));

  // ── The booking page is in the review, not only a link out ──
  ok('the look link becomes a path on this site; anything else is refused', previewPath('https://greenreserve.app/preview/abc?token=t.t.t') === '/preview/abc?token=t.t.t' && previewPath('/preview/abc?token=x') === '/preview/abc?token=x' && previewPath('https://evil.example/login?token=x') === null && previewPath('https://greenreserve.app/preview/abc') === null && previewPath('') === null);

  const review = read('src/app/admin/onboarding/GoLiveReview.tsx');
  const dialogs = read('src/app/admin/onboarding/SetupDialogs.tsx');
  const old = read('src/app/admin/inquiries/[id]/OldSetup.tsx');
  const hook = read('src/app/admin/courses/[id]/_parts/useCourseDetail.tsx');
  const patch = read('src/app/api/admin/course-detail/route.ts');
  ok('the send and the review share one rule and one builder', patch.includes('mail = await goLivePlanNow(courseId, opensAt);') && patch.includes('if (mail && !sameReviewed(goLiveBuilt(mail).reviewed, reviewed)) {') && patch.includes('mail ??= (await goLivePlanNow(courseId, null))!;') && patch.includes('await sendCourseLiveOrientationEmail({ ...mail.send });') && read('src/lib/setup-answers.ts').includes('const { email: built, reviewed } = goLiveBuilt(plan);') && read('src/lib/setup-answers.ts').includes('const email = goLiveEmail(plan.send);') && read('src/lib/email.ts').includes('...mail(goLiveEmail({ ...data, tour }))'));
  ok('Set live is still PATCH course-detail active:true through step-up, from all three places', dialogs.includes("send={(reviewed, bookingOpensAt) => send('/api/admin/course-detail', 'PATCH', { courseId: status.courseId, active: true, reviewed, bookingOpensAt }, true)}") && old.includes("send={(reviewed, bookingOpensAt) => send('/api/admin/course-detail', 'PATCH', { courseId: path.course!.id, active: true, reviewed, bookingOpensAt }, true)}") && /async function sendSetLive\(reviewed: unknown, bookingOpensAt: string\)[\s\S]{0,200}stepUpFetch\('\/api\/admin\/course-detail', \{ method: 'PATCH', headers: H\(\), body: JSON\.stringify\(\{ courseId, active: true, reviewed, bookingOpensAt \}\)/.test(hook));
  ok('…carrying the email that was reviewed, and a changed email reloads the review instead of closing it', review.includes('const r = await send(preview!.email.reviewed, preview!.opens.at);') && review.includes("if (r.status === 409 && r.body.code === 'review_changed') { setErr(String(r.body.error)); load(preview!.opens.at); return; }") && patch.indexOf('const su = stepUpRequired(session)') < patch.indexOf("code: 'review_changed'") && patch.indexOf("code: 'review_changed'") < patch.indexOf('const live = await goLive(courseId'));
  ok('nothing is sent until the last button: the request is made only by its confirm', (review.match(/await send\(/g) ?? []).length === 1 && /const confirm = async \(\) => \{\s*if \(!preview\) return;\s*setBusy\(true\); setErr\(null\);\s*const r = await send\(preview!\.email\.reviewed, preview!\.opens\.at\);/.test(review) && review.includes('onConfirm={confirm}') && !/useEffect\([^)]*send\(/.test(review));
  ok('…which can’t be pressed while a check blocks or before the review has loaded; Cancel closes', review.includes("disabled={!ready || state !== 'in' || pageState !== 'in' || !inSync || behind}") && review.includes('<ModalActions onCancel={onClose}') && review.includes('confirmLabel={A.confirm(!!e?.due)}') && read('src/app/admin/onboarding/answers-terms.ts').includes("confirm: (email: boolean) => (email ? 'Set live and send' : 'Set live')"));
  ok('the review frames the existing view-only look link (course-look → /preview), at phone width, with a new-tab link', review.includes('/api/admin/course-look?courseId=') && review.includes('src={pageUrl} sandbox="allow-scripts allow-same-origin"') && review.includes('{A.pageHead}') && review.includes('target="_blank" rel="noopener noreferrer">{A.pageOpen}') && /\.phone \{ width: 390px;/.test(read('src/app/admin/onboarding/answers.module.css')) && review.indexOf('aria-label="The go-live email"') < review.indexOf('aria-label="What golfers will see"') && review.indexOf('aria-label="What golfers will see"') < review.indexOf('aria-label="What goes live"'));
  ok('…and it counts as loaded only when the frame really shows our /preview page (a refused frame is a failure, with Try again)', review.includes("el.contentWindow?.location.pathname.startsWith('/preview/') === true && !doc.querySelector('[data-preview-error]')") && review.includes('onClick={loadPage}>Try again') && /const loadPage = useCallback\(async \(\) => \{\s*setPageState\('loading'\); setPageUrl\(null\);\s*try \{\s*const r = await fetch\(`\/api\/admin\/course-look/.test(review));
  ok('…an expired or invalid link (“Preview unavailable”) is marked on the look page, so it never counts as loaded', /function PreviewError[\s\S]{0,120}<div data-preview-error=""/.test(read('src/app/preview/[courseId]/page.tsx')));
  ok('the email is shown in a sandboxed frame (nothing in it can run)', review.includes('<iframe title="The go-live email" sandbox="" srcDoc={e.html ?? \'\'}'));
  ok('the course page’s Set live opens the same review instead of going live at once', hook.includes('if (active === true) { setLiveBlockReason(\'\'); setLiveBlockMissing(null); setClosureError(\'\'); setLiveReview(true); return; }') && read('src/app/admin/courses/[id]/page.tsx').includes('send={s.sendSetLive}'));
  ok('after it: the existing outcome (sent, failed, already welcomed) from liveSaid', read('src/app/admin/onboarding/SetupCourse.tsx').includes('const o = liveSaid(courseName, first, answer); if (o.failed) setLiveNote(o.text); else say(o.text);') && old.includes('const o = liveSaid(path.name, who, answer);'));

  await cleanup();
  await prisma.$disconnect();
  if (failed) { console.error(`setup-answers-db: ${failed} failed`); process.exit(1); }
  console.log('setup-answers-db: all passed');
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
