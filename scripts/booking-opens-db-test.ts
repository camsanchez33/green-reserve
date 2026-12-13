// OPENS-LATER (Cam 2026-12-07: "make it so when they are set live the booking page will be set live in 48 hours, not
// immediate") against a real database, through the real route handlers. Resend is stubbed.
//   1. Set live takes the time the booking page opens (the review's binding carries it: a different time is a 409, none
//      is a 400, one in the past is a 400); the review's default is 48 hours on, on the hour, in the course's zone.
//   2. While the time is ahead: the course is not listed (API list, sitemap), its page is not bookable (the course API
//      and the tee-time API 404, the public page says "opens"), a booking POST is refused on the server, and the
//      owner's dashboard and the admin's own reads work.
//   3. After the time passes: all of that opens. A course with no time (every course before this) stays bookable.
//   4. The email says the open date; the admin course page and Pipeline say "Opens <date>".
//   npx tsx scripts/booking-opens-db-test.ts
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
import { signToken } from '../src/lib/auth';
import { currentVersion } from '../src/lib/agreements';
import { todayIn, addDaysStr } from '../src/lib/course-time';
import { isPubliclyBookable, defaultBookingOpensAt, formatOpensAt, zonedLocalToUtc, utcToZonedLocal } from '../src/lib/booking-open';
import { goLivePlanNow, goLiveBuilt, goLivePreview, readReviewed, sameReviewed, type GoLivePreview } from '../src/lib/setup-answers';
import { loadPublicCourse, loadOpeningCourse } from '../src/lib/public-course';
import { setupIndex } from '../src/lib/setup-index';
import { PATCH as courseDetailPATCH, GET as courseDetailGET } from '../src/app/api/admin/course-detail/route';
import { GET as answersGET } from '../src/app/api/admin/setup-answers/route';
import { GET as listGET } from '../src/app/api/courses/route';
import { GET as courseGET } from '../src/app/api/courses/[slug]/route';
import { GET as timesGET } from '../src/app/api/courses/[slug]/tee-times/route';
import { POST as bookingPOST } from '../src/app/api/bookings/route';
import { GET as myCoursesGET } from '../src/app/api/operator/my-courses/route';
import { GET as settingsGET } from '../src/app/api/operator/settings/route';
import sitemap from '../src/app/sitemap';

const TAG = 'opensatr';
const MAIL = (n: string) => `${TAG}+${n}@t.local`;
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d).slice(0, 300)}`); if (!c) failed++; };
const HOUR = 3600_000;

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.adminAuditLog.deleteMany({ where: { actorName: `${TAG} admin` } });
  await prisma.agreementAcceptance.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTimeSchedule.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeSet.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
}

const SCHEDULE = { tierName: 'standard', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTime: '07:00', endTime: '17:30', intervalMinutes: 10, greenFeeWeekdayCents: 4500, greenFeeWeekendCents: 5500, cartFeeCents: 1800 };
async function makeCourse(n: string, extra: Record<string, unknown> = {}) {
  const op = await prisma.courseOperator.create({ data: { name: 'Dale Whitfield', email: MAIL(n), password: '$2a$04$opens-hash', phone: '+19195550142' } });
  const course = await prisma.course.create({
    data: {
      name: `${TAG} ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '410 Fairway Lane', city: 'Cary', state: 'NC', zipCode: '27511', phone: '(919) 555-0188',
      timezone: 'America/New_York', holes: 18, par: 71, logoUrl: 'https://abc.public.blob.vercel-storage.com/logos/x.png',
      cancellationHours: 24, lateCancellationFeeCents: 1000, lateFeeBasis: 'player', lateFeeTiming: 'late_cancel', noShowFeeCents: 2500, noShowFeeBasis: 'booking',
      stripeAccountId: 'acct_1OPENSATR', stripeAccountActive: true,
      setup: { create: { basicsDoneAt: new Date(), ratesDoneAt: new Date(), cancelDoneAt: new Date() } },
      schedules: { create: [SCHEDULE] },
      ...extra,
    },
  });
  await prisma.agreementAcceptance.create({ data: { courseId: course.id, document: 'operator_agreement', version: currentVersion('operator_agreement'), textHash: 'x', signerName: 'Dale Whitfield', signerTitle: 'GM', signerEmail: MAIL('signer'), ip: '203.0.113.9' } });
  const tee = await prisma.teeTime.create({ data: { courseId: course.id, date: addDaysStr(todayIn('America/New_York'), 1), time: '08:00', greenFeeCents: 4500 } });
  return { op, course, tee };
}

const getJson = async (r: Response) => ({ status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, unknown> });
const url = (p: string) => new NextRequest(`http://localhost${p}`);
const patch = (body: unknown) => courseDetailPATCH(new NextRequest('http://localhost/api/admin/course-detail', { method: 'PATCH', body: JSON.stringify(body) }));
const review = async (id: string, opensAt?: Date) => (await (await answersGET(url(`/api/admin/setup-answers?courseId=${id}&part=golive${opensAt ? `&opensAt=${encodeURIComponent(opensAt.toISOString())}` : ''}`))).json()) as GoLivePreview;
const params = (slug: string) => ({ params: Promise.resolve({ slug }) });
const book = (teeTimeId: string) => bookingPOST(new NextRequest('http://localhost/api/bookings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ teeTimeId, players: 2, golferName: 'Pat Golfer', golferEmail: MAIL('golfer'), termsAccepted: true }) }));
const listed = async (slug: string) => ((await (await listGET(url('/api/courses'))).json()) as { slug: string }[] | { courses: { slug: string }[] });
const inList = async (slug: string) => { const l = await listed(slug); return (Array.isArray(l) ? l : l.courses).some(c => c.slug === slug); };

(async () => {
  await cleanup();
  const admin = await prisma.adminUser.create({ data: { name: `${TAG} admin`, email: MAIL('admin'), passwordHash: 'x', role: 'manager', active: true, areas: ['courses'], areasSetAt: new Date() } });
  jar = { admin_session: await signAdminToken({ adminId: admin.id, email: admin.email, name: admin.name, role: 'manager', mfa: true, sv: 0 }) };

  // ── The pure pieces ──
  const now = new Date('2026-12-07T18:20:00Z');
  const d1 = defaultBookingOpensAt(now, 'America/New_York');
  ok('default: 48 hours on, rounded up to the hour in the course’s zone', d1.toISOString() === '2026-12-09T19:00:00.000Z' && formatOpensAt(d1, 'America/New_York') === 'Wednesday, Dec 9 at 2:00 PM');
  ok('…on an exact hour it stays', defaultBookingOpensAt(new Date('2026-12-07T18:00:00Z'), 'America/New_York').toISOString() === '2026-12-09T18:00:00.000Z');
  ok('…another zone reads its own clock', formatOpensAt(defaultBookingOpensAt(now, 'America/Los_Angeles'), 'America/Los_Angeles') === 'Wednesday, Dec 9 at 11:00 AM' && zonedLocalToUtc('2026-12-10T09:00', 'America/Phoenix')?.toISOString() === '2026-12-10T16:00:00.000Z' && utcToZonedLocal(new Date('2026-12-10T14:00:00Z'), 'America/New_York') === '2026-12-10T09:00');
  const T = (bookingOpensAt: Date | null, active = true) => ({ active, bookingOpensAt });
  ok('isPubliclyBookable: active and (no time, or the time has come)', isPubliclyBookable(T(null), now) && isPubliclyBookable(T(new Date(now.getTime() - 1)), now) && isPubliclyBookable(T(now), now) && !isPubliclyBookable(T(new Date(now.getTime() + 1)), now) && !isPubliclyBookable(T(null, false), now) && !isPubliclyBookable(T(new Date(0), false), now));

  // ── Set live with a time: the binding ──
  const { op, course, tee } = await makeCourse('later');
  const pv = await review(course.id);
  ok('the review offers the default time (48 hours on, on the hour) and says it in words', pv.opens.default === pv.opens.at && new Date(pv.opens.at).getTime() - Date.now() > 47 * HOUR && new Date(pv.opens.at).getTime() - Date.now() <= 49 * HOUR + 1000 && new Date(pv.opens.at).getUTCMinutes() === 0 && pv.opens.timezone === 'America/New_York' && pv.opens.text === formatOpensAt(new Date(pv.opens.at), 'America/New_York') && pv.live.opensText === pv.opens.text, pv.opens);
  ok('…the email says the open date, the address it will be at and the dashboard button', !!pv.email.text && pv.email.text.includes(`Your booking page opens ${pv.opens.text} at `) && pv.email.text.includes(`/courses/${course.slug}`) && pv.email.subject === `${course.name} is live on GreenReserve. Your booking page opens ${pv.opens.text}` && pv.email.html!.includes('Open your dashboard'));
  const picked = new Date(new Date(pv.opens.at).getTime() + 5 * HOUR);
  const pv5 = await review(course.id, picked);
  ok('a chosen time moves the review and the email with it, and is part of what is reviewed', pv5.opens.at === picked.toISOString() && pv5.email.reviewed.opensAt === picked.toISOString() && pv5.email.text !== pv.email.text && pv5.email.text!.includes(pv5.opens.text) && pv5.email.reviewed.hash !== pv.email.reviewed.hash);
  const behind = await review(course.id, new Date(Date.now() - 3 * HOUR));
  ok('a time in the past is not taken for the review: the default is shown', behind.opens.at === behind.opens.default);

  const rev = pv5.email.reviewed;
  ok('reviewed reads back with its time; a bad time is not in shape', readReviewed(rev)?.opensAt === picked.toISOString() && readReviewed({ ...rev, opensAt: 'tomorrow' }) === null && readReviewed({ version: null, to: null, hash: null }) === null && !sameReviewed(rev, { ...rev, opensAt: pv.opens.at }));
  const none = await getJson(await patch({ courseId: course.id, active: true, reviewed: rev }));
  ok('Set live without a time: 400, nothing set live', none.status === 400 && none.body.code === 'opens_required' && !(await prisma.course.findUniqueOrThrow({ where: { id: course.id } })).active, none);
  const past = await getJson(await patch({ courseId: course.id, active: true, reviewed: { ...rev, opensAt: new Date(Date.now() - HOUR).toISOString() }, bookingOpensAt: new Date(Date.now() - HOUR).toISOString() }));
  ok('Set live with a time in the past: 400, nothing set live', past.status === 400 && past.body.code === 'opens_past' && !(await prisma.course.findUniqueOrThrow({ where: { id: course.id } })).active, past);
  const other = await getJson(await patch({ courseId: course.id, active: true, reviewed: rev, bookingOpensAt: pv.opens.at }));
  ok('a time other than the one reviewed: 409 review_changed, nothing set live, nothing sent', other.status === 409 && other.body.code === 'review_changed' && !(await prisma.course.findUniqueOrThrow({ where: { id: course.id } })).active && sent.length === 0, other);
  const swapped = await getJson(await patch({ courseId: course.id, active: true, reviewed: { ...rev, opensAt: pv.opens.at }, bookingOpensAt: picked.toISOString() }));
  ok('a review of another time sent with this one: 409 too', swapped.status === 409 && swapped.body.code === 'review_changed' && !(await prisma.course.findUniqueOrThrow({ where: { id: course.id } })).active, swapped);
  ok('…a review made with a hash of a different time is refused', (await patch({ courseId: course.id, active: true, reviewed: { ...rev, hash: pv.email.reviewed.hash }, bookingOpensAt: picked.toISOString() })).status === 409);

  // ── Set live: the dashboard opens, the page does not ──
  const go = await getJson(await patch({ courseId: course.id, active: true, reviewed: rev, bookingOpensAt: picked.toISOString() }));
  const row = await prisma.course.findUniqueOrThrow({ where: { id: course.id } });
  ok('Set live with the reviewed time: live, and the time is stored', go.status === 200 && row.active && row.liveStatus === 'live' && row.bookingOpensAt?.toISOString() === picked.toISOString() && go.body.bookingOpensText === pv5.opens.text, go);
  const mail = sent.filter(m => m.to === op.email);
  ok('the welcome email went at Set live, and is the one reviewed (it says when the page opens)', mail.length === 1 && mail[0].text === pv5.email.text && mail[0].subject === pv5.email.subject && mail[0].text.includes(pv5.opens.text));

  ok('golfers: not in the course list', !(await inList(course.slug)));
  ok('golfers: not in the sitemap', !(await sitemap()).some(e => e.url.endsWith(`/courses/${course.slug}`)));
  ok('golfers: the course API and the page loader find nothing', (await courseGET(url(`/api/courses/${course.slug}`), params(course.slug))).status === 404 && (await loadPublicCourse(course.slug)) === null);
  ok('golfers: the page says when it opens (name and time), nothing else', (await loadOpeningCourse(course.slug))?.name === course.name && (await loadOpeningCourse(course.slug))?.opensText === pv5.opens.text);
  const date = tee.date;
  ok('golfers: the tee-time API refuses', (await timesGET(url(`/api/courses/${course.slug}/tee-times?date=${date}`), params(course.slug))).status === 404);
  const refused = await getJson(await book(tee.id));
  ok('golfers: a booking POST is refused on the server', refused.status === 404 && refused.body.error === 'Tee time not found.' && (await prisma.booking.count({ where: { courseId: course.id } })) === 0, refused);
  jar = { gr_operator: await signToken({ operatorId: op.id, email: op.email, sv: 0 }) };
  const mine = await getJson(await myCoursesGET());
  const settings = await settingsGET();
  ok('the owner’s dashboard works meanwhile', mine.status === 200 && (mine.body.courses as { id: string; active: boolean }[]).some(c => c.id === course.id && c.active) && settings.status === 200, { mine: mine.status, settings: settings.status });
  jar = { admin_session: await signAdminToken({ adminId: admin.id, email: admin.email, name: admin.name, role: 'manager', mfa: true, sv: 0 }) };
  const detail = await getJson(await courseDetailGET(new NextRequest(`http://localhost/api/admin/course-detail?courseId=${course.id}`)));
  ok('admin’s course page says "Opens <date>"', (detail.body.bookingOpens as { text: string } | null)?.text === pv5.opens.text, detail.body.bookingOpens);
  const idx = (await setupIndex({ seesNames: true })).find(r => r.courseId === course.id);
  ok('Pipeline’s row says it opens, not just Live', idx?.live === true && idx.opensText === pv5.opens.text, idx);
  const pvLive = await prisma.course.findUniqueOrThrow({ where: { id: course.id }, select: { bookingOpensAt: true } });
  ok('the audit row records the time', ((await prisma.adminAuditLog.findFirst({ where: { actorName: `${TAG} admin`, action: 'course_go_live', courseId: course.id } }))?.after ? JSON.stringify((await prisma.adminAuditLog.findFirst({ where: { actorName: `${TAG} admin`, action: 'course_go_live', courseId: course.id } }))!.after).includes('bookingOpensAt') : false) && !!pvLive.bookingOpensAt);

  // ── After the time passes ──
  await prisma.course.update({ where: { id: course.id }, data: { bookingOpensAt: new Date(Date.now() - 60_000) } });
  ok('after the time: listed, in the sitemap, the course API and page load, the tee-time API answers', (await inList(course.slug)) && (await sitemap()).some(e => e.url.endsWith(`/courses/${course.slug}`)) && (await courseGET(url(`/api/courses/${course.slug}`), params(course.slug))).status === 200 && !!(await loadPublicCourse(course.slug)) && (await loadOpeningCourse(course.slug)) === null && (await timesGET(url(`/api/courses/${course.slug}/tee-times?date=${date}`), params(course.slug))).status === 200);
  const after = await getJson(await book(tee.id));
  ok('after the time: a booking is no longer refused for the page being closed', !(after.status === 404 && after.body.error === 'Tee time not found.'), after);
  const idx2 = (await setupIndex({ seesNames: true })).find(r => r.courseId === course.id);
  const detail2 = await getJson(await courseDetailGET(new NextRequest(`http://localhost/api/admin/course-detail?courseId=${course.id}`)));
  ok('…and admin no longer says "Opens"', idx2?.opensText === null && detail2.body.bookingOpens === null);

  // ── An old course (no time) is unchanged ──
  const old = await makeCourse('old', { active: true, liveStatus: 'live', firstWentLiveAt: new Date() });
  ok('a live course with no time (every course before this) is listed, loads, and is bookable', old.course.bookingOpensAt === null && (await inList(old.course.slug)) && !!(await loadPublicCourse(old.course.slug)) && (await courseGET(url(`/api/courses/${old.course.slug}`), params(old.course.slug))).status === 200);
  const oldBook = await getJson(await book(old.tee.id));
  ok('…and its booking is not refused for the page being closed', !(oldBook.status === 404 && oldBook.body.error === 'Tee time not found.'), oldBook);
  // Set live again on a course whose page is already open never closes it.
  const again = await review(old.course.id);
  const rego = await patch({ courseId: old.course.id, active: true, reviewed: again.email.reviewed, bookingOpensAt: again.opens.at });
  ok('pressing Set live on a course whose page is already open keeps it open', rego.status === 200 && (await prisma.course.findUniqueOrThrow({ where: { id: old.course.id } })).bookingOpensAt === null && (await inList(old.course.slug)));

  // ── A time set while taken offline: not bookable (active is still the first condition) ──
  await prisma.course.update({ where: { id: old.course.id }, data: { active: false, liveStatus: 'draft' } });
  ok('a course taken offline is not bookable whatever its time', !(await inList(old.course.slug)) && !isPubliclyBookable({ active: false, bookingOpensAt: null }));

  // ── The helper is the one rule everywhere golfers read or book ──
  const fs = await import('fs');
  const src = (f: string) => fs.readFileSync(f, 'utf8');
  const users = ['src/app/api/bookings/route.ts', 'src/lib/public-course.ts', 'src/lib/public-tee-times.ts', 'src/lib/tee-time-alerts.ts', 'src/app/api/assistant/golfer/route.ts', 'src/app/api/member/[courseSlug]/send-code/route.ts', 'src/app/api/member/[courseSlug]/verify-code/route.ts', 'src/app/api/member/[courseSlug]/tee-times/route.ts', 'src/lib/event-signup.ts'];
  ok('booking, page, tee times, alerts, assistant, member and event paths all use isPubliclyBookable', users.every(f => src(f).includes('isPubliclyBookable')), users.filter(f => !src(f).includes('isPubliclyBookable')));
  ok('the list, the group page and the sitemap use the time clause', ['src/app/api/courses/route.ts', 'src/app/g/[slug]/page.tsx', 'src/app/sitemap.ts'].every(f => src(f).includes('bookingOpenedClause')));

  void goLivePlanNow; void goLiveBuilt; void goLivePreview;
  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `booking-opens-db: ${failed} failed` : 'booking-opens-db: all passed');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
