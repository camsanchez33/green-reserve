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
import { signAdminToken } from '../src/lib/admin-session';
import { currentVersion } from '../src/lib/agreements';
import { describePolicy, policyFrom } from '../src/lib/cancel-policy';
import { todayIn, addDaysStr } from '../src/lib/course-time';
import { setupAnswers, goLivePreview, stripeRows, policyRows, daysWord, clock12, ourUpload, type SetupAnswers, type GoLivePreview } from '../src/lib/setup-answers';
import { GET as answersGET } from '../src/app/api/admin/setup-answers/route';
import { PATCH as courseDetailPATCH } from '../src/app/api/admin/course-detail/route';

const TAG = 'setupanswers';
const MAIL = (n: string) => `${TAG}+${n}@t.local`;
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const read = (f: string) => readFileSync(f, 'utf8');
const getAnswers = (courseId: string, part = '') => answersGET(new NextRequest(`http://localhost/api/admin/setup-answers?courseId=${courseId}${part ? `&part=${part}` : ''}`));
const setLive = (courseId: string) => courseDetailPATCH(new NextRequest('http://localhost/api/admin/course-detail', { method: 'PATCH', body: JSON.stringify({ courseId, active: true }) }));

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
  ok('Cancellations: the saved policy, then describePolicy()’s own lines (never other wording)', pr.find(r => r.k === 'Late cancellation fee')?.v === '$10 per player' && pr.find(r => r.k === 'No-show fee')?.v === '$25 per booking' && pr.find(r => r.k === 'What golfers read')?.v === describePolicy(policyFrom(pol)).lines.join('\n'), pr);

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
  ok('counters, managers, devices: whether each page was finished, and the team', s.counters[0].v === 'Not finished' && s.pins[1].v.includes('Rae Counter · manager') && s.devices[0].v === 'Not finished');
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
  ok('the route only reads: one GET, gated by area then role before anything is read', /export async function GET/.test(route) && !/export async function (POST|PATCH|PUT|DELETE)/.test(route) && route.indexOf("areaGate(session, 'courses')") > 0 && route.indexOf("areaGate(session, 'courses')") < route.indexOf('requireRole(session, SUPPORT_PLUS)') && route.indexOf('requireRole(session, SUPPORT_PLUS)') < route.indexOf('goLivePreview(courseId)') && !/prisma\.\w+\.(update|create|delete|upsert)/.test(route + read('src/lib/setup-answers.ts')));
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
  ok('the review: the tour version is due, to the owner, from admin@', pv.email.due && pv.email.version === 'tour' && pv.email.to === op.email && pv.email.toName === 'Dale Whitfield' && pv.email.from === 'admin@greenreserve.app' && pv.email.subject === `You're live! Here's how to run ${course.name} on GreenReserve`, pv.email);
  ok('what goes live: the booking page, the first day to book, the policy in describePolicy()’s words, the fees', pv.live.bookingUrl.endsWith(`/courses/${course.slug}`) && !!pv.live.firstBookable && pv.live.firstBookable.includes(String(Number(tomorrow.slice(8)))) && JSON.stringify(pv.live.policy.lines) === JSON.stringify(describePolicy(policyFrom(before)).lines) && pv.live.fees.some(f => f.k === 'Green fees' && f.v.startsWith('$45 to $55')) && pv.live.fees.some(f => f.k === 'GreenReserve' && f.v.includes('$1.50 per player')) && pv.live.fees.some(f => f.k === 'Late cancellation' && f.v === '$10 per player'), pv.live);
  const go = await setLive(course.id);
  const goBody = await go.json();
  const mail = sent.filter(m => m.to === op.email);
  ok('Set live sends exactly one go-live email', go.status === 200 && goBody.emailSent === true && goBody.emailTo === op.email && mail.length === 1, { status: go.status, n: mail.length });
  ok('TOUR: what the review showed is what was sent (subject, text, HTML)', mail[0]?.subject === pv.email.subject && mail[0]?.text === pv.email.text && mail[0]?.html === pv.email.html && !!pv.email.html && /where everything lives/i.test(pv.email.text!));
  const after = (await (await getAnswers(course.id, 'golive')).json()) as GoLivePreview;
  ok('once welcomed, the review says no email will go, and why', after.email.due === false && after.email.whyNot === 'welcomed' && after.email.subject === null && after.email.html === null, after.email);

  // ── …and the short version: the owner already had dashboard access ──
  const { op: op2, course: c2 } = await makeCourse('oak', 'Glenn Mabry');
  const inq = await prisma.courseInquiry.create({ data: { ...INQ, contactName: 'Glenn Mabry', email: MAIL('oakinq'), courseName: c2.name, city: 'Cary', state: 'NC', status: 'building', builtCourseId: c2.id } });
  await prisma.inquiryStatusEvent.create({ data: { inquiryId: inq.id, fromStatus: 'building', toStatus: 'building', trigger: 'admin', actorName: 'Dashboard access sent by Test Admin' } });
  sent.length = 0;
  const pv2 = (await (await getAnswers(c2.id, 'golive')).json()) as GoLivePreview;
  ok('the review: the short version, because dashboard access was sent', pv2.email.due && pv2.email.version === 'short' && pv2.email.subject === `You're live! ${c2.name} is now bookable on GreenReserve` && !/where everything lives/i.test(pv2.email.text!) && sent.length === 0, pv2.email);
  ok('no open tee time: the review says so instead of a date', pv2.live.firstBookable === null && pv2.live.firstBookableNote.startsWith('No open tee time'));
  const go2 = await setLive(c2.id);
  const mail2 = sent.filter(m => m.to === op2.email);
  ok('SHORT: what the review showed is what was sent (subject, text, HTML)', go2.status === 200 && mail2.length === 1 && mail2[0].subject === pv2.email.subject && mail2[0].text === pv2.email.text && mail2[0].html === pv2.email.html);
  ok('the two versions differ, so the review can’t show one and send the other unnoticed', pv.email.html !== pv2.email.html && pv.email.subject !== pv2.email.subject);

  // ── No owner login: none goes, and the review says so ──
  const bare = await prisma.course.create({ data: { name: `${TAG} bare`, slug: `${TAG}-bare` } });
  const pv3 = (await (await getAnswers(bare.id, 'golive')).json()) as GoLivePreview;
  ok('no owner login: the review says no email will go', pv3.email.due === false && pv3.email.whyNot === 'no_owner' && pv3.email.to === null);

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

  const review = read('src/app/admin/onboarding/GoLiveReview.tsx');
  const dialogs = read('src/app/admin/onboarding/SetupDialogs.tsx');
  const old = read('src/app/admin/inquiries/[id]/OldSetup.tsx');
  const hook = read('src/app/admin/courses/[id]/_parts/useCourseDetail.tsx');
  const patch = read('src/app/api/admin/course-detail/route.ts');
  ok('the send and the review share one rule and one builder', patch.includes('const mail = await goLiveEmailPlan(courseId, updated);') && patch.includes('await sendCourseLiveOrientationEmail({ ...mail.send });') && read('src/lib/setup-answers.ts').includes('const built = plan.send ? goLiveEmail(plan.send) : null;') && read('src/lib/email.ts').includes('...mail(goLiveEmail({ ...data, tour }))'));
  ok('Set live is still PATCH course-detail active:true through step-up, from all three places', dialogs.includes("send={() => send('/api/admin/course-detail', 'PATCH', { courseId: status.courseId, active: true }, true)}") && old.includes("send={() => send('/api/admin/course-detail', 'PATCH', { courseId: path.course!.id, active: true }, true)}") && /async function sendSetLive\(\)[\s\S]{0,200}stepUpFetch\('\/api\/admin\/course-detail', \{ method: 'PATCH'/.test(hook));
  ok('nothing is sent until the last button: the request is made only by its confirm', (review.match(/await send\(\)/g) ?? []).length === 1 && /const confirm = async \(\) => \{\s*setBusy\(true\); setErr\(null\);\s*const r = await send\(\);/.test(review) && review.includes('onConfirm={confirm}') && !/useEffect\([^)]*send\(/.test(review));
  ok('…which can’t be pressed while a check blocks or before the review has loaded; Cancel closes', review.includes("disabled={!ready || state !== 'in'}") && review.includes('<ModalActions onCancel={onClose}') && review.includes('confirmLabel={A.confirm(!!e?.due)}') && read('src/app/admin/onboarding/answers-terms.ts').includes("confirm: (email: boolean) => (email ? 'Set live and send' : 'Set live')"));
  ok('the email is shown in a sandboxed frame (nothing in it can run)', review.includes('<iframe title="The go-live email" sandbox="" srcDoc={e.html ?? \'\'}'));
  ok('the course page’s Set live opens the same review instead of going live at once', hook.includes('if (active === true) { setLiveBlockReason(\'\'); setLiveBlockMissing(null); setClosureError(\'\'); setLiveReview(true); return; }') && read('src/app/admin/courses/[id]/page.tsx').includes('send={s.sendSetLive}'));
  ok('after it: the existing outcome (sent, failed, already welcomed) from liveSaid', read('src/app/admin/onboarding/SetupCourse.tsx').includes('const o = liveSaid(courseName, first, answer); if (o.failed) setLiveNote(o.text); else say(o.text);') && old.includes('const o = liveSaid(path.name, who, answer);'));

  await cleanup();
  await prisma.$disconnect();
  if (failed) { console.error(`setup-answers-db: ${failed} failed`); process.exit(1); }
  console.log('setup-answers-db: all passed');
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
