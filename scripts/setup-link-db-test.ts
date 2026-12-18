// Onboarding v2 PR 2 (Build 2026-12-03): the setup link, the admin course-setup API and the one shared goLive().
//  1. With SETUP_V2_ON off the admin API answers 404 to everything (the switch is injected, never flipped).
//  2. create_and_send makes the owner login, the course, its CourseSetup row and one link, emails it, links and
//     moves the inquiry; a double click makes one course; no answer carries a token or its hash.
//  3. issue → open → use sets the password and signs the owner in with a gr_operator session; a manager too.
//  4. Expired, revoked, used, wrong-course, removed-recipient and made-up tokens all get the same answer and
//     each writes a security event; an address with too many failures is refused before any lookup.
//  5. Team's disable and remove revoke a manager's links.
//  6. goLive refuses a v2 course with no bookable rates or no whole policy even with both pages stamped done;
//     the owner's We're ready to go live never sets it live: it stamps readyAt once, audits and tells admin@ once;
//     admin's Set live (course-detail) is the approval: live, inquiry moved, the go-live email once (Cam 2026-12-03).
//  7. course-detail's Set live for a course with no CourseSetup row (the inquiry's mark_live is retired,
//     RETIRE-OLD-INQUIRY): the same gate; the linked inquiry goes live from any open stage; the go-live email's real
//     outcome is returned (sent, failed, or none due because already welcomed).
//  8. resend, remind (once per 24 hours) and revoke.
// Real database; Resend is stubbed (every email is captured, nothing is sent).
// Run: npx tsx scripts/setup-link-db-test.ts
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';

// next/headers only works inside a real request: route handlers here read this jar instead.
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
// Resend, stubbed: every send is captured here and none leaves.
type Sent = { to: string; subject: string; html: string; text: string };
const sent: Sent[] = [];
let sendDelay = 0; // ms each stubbed send takes, for overlap tests
// eslint-disable-next-line @typescript-eslint/no-require-imports
let sendFails = false;
require('resend').Resend = class { emails = { send: async (o: Sent) => { if (sendDelay) await new Promise(r => setTimeout(r, sendDelay)); if (sendFails) return { data: null, error: { message: 'Resend down' } }; sent.push(o); return { data: { id: 'stub' }, error: null }; } }; };

import { prisma } from '../src/lib/prisma';
import { setCounterModeForTests } from '../src/lib/counter-mode';
// COUNTER-ON (2026-12-11): written for counter mode off (steps 4-6 as answers); pinned off for this run.
setCounterModeForTests(false);
import { signAdminToken } from '../src/lib/admin-session';
import { setupIndex } from '../src/lib/setup-index';
import { verifyToken, signToken, signStaffResetToken } from '../src/lib/auth';
import { hashToken } from '../src/lib/token-hash';
import { setupV2Switch } from '../src/lib/onboarding-switch';
import { issueSetupLinkV2, redeemSetupLink, useSetupLink, revokeEarlierSetupLinks, SETUP_LINK_FAILED, SETUP_LINK_FAILS_PER_IP } from '../src/lib/setup-link';
import { codeVerifiedCookie } from './setup-code-helper';
import { POST as resetPOST } from '../src/app/api/auth/reset-password/route';
import { POST as changePwPOST } from '../src/app/api/operator/change-password/route';
import { goLive, askToGoLive, setupFacts } from '../src/lib/course-golive';
import { currentVersion } from '../src/lib/agreements';
import { setActive, removePerson } from '../src/lib/team';
import { GET as setupGET, POST as setupPOST } from '../src/app/api/admin/course-setup/route';
import { PATCH as courseDetailPATCH } from '../src/app/api/admin/course-detail/route';
import { goLivePlanNow, goLiveBuilt } from '../src/lib/setup-answers';
import { setDashboardLogin } from '../src/lib/paired-login';

const TAG = 'setuplinkv2';
const MAIL = (n: string) => `${TAG}+${n}@t.local`;
const PW = 'Correct-Horse-9-Battery';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
let ipN = 0;
const freshIp = () => `198.51.${100 + Math.floor(Math.random() * 50)}.${(ipN++ % 250) + 1}`;
const req = (ip = freshIp()) => new Request('http://localhost/setup', { headers: { 'x-real-ip': ip, 'user-agent': 'test-browser' } });
// SETUP-LINK-CODE (2026-12-07): a request from the browser that already typed this link's emailed code (the step
// itself is tested in scripts/setup-link-code-db-test.ts).
const vreq = async (token: string, ip = freshIp()) => new Request('http://localhost/setup', { headers: { 'x-real-ip': ip, 'user-agent': 'test-browser', cookie: await codeVerifiedCookie(token) } });
const post = (body: unknown) => setupPOST(new NextRequest('http://localhost/api/admin/course-setup', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), undefined as never);
const getStatus = (courseId: string) => setupGET(new NextRequest(`http://localhost/api/admin/course-setup?courseId=${courseId}`));
// Set live must carry what was reviewed of the go-live email (SETUP-ANSWERS, Cam 2026-12-07): here, the email as it is now.
// OPENS-LATER: and when the booking page opens (48 hours on), which the review carries too.
const reviewedBody = async <B extends { courseId: string }>(b: B) => { const opens = new Date(Date.now() + 48 * 3600_000); const plan = await goLivePlanNow(b.courseId, opens); return plan ? { ...b, reviewed: goLiveBuilt(plan).reviewed, bookingOpensAt: opens.toISOString() } : b; };
const tokenIn = (s: Sent | undefined) => (s?.text.match(/setup\?t=([A-Za-z0-9_-]{43})/) ?? [])[1] ?? '';

async function cleanup() {
  const courses = await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } });
  const ids = courses.map(c => c.id);
  const inqs = await prisma.courseInquiry.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } });
  await prisma.inquiryStatusEvent.deleteMany({ where: { inquiryId: { in: inqs.map(i => i.id) } } });
  await prisma.courseInquiry.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.securityEvent.deleteMany({ where: { OR: [{ email: { startsWith: TAG } }, { userAgent: 'test-browser' }] } }).catch(() => {});
  await prisma.rateLimit.deleteMany({ where: { OR: [{ key: { startsWith: 'setup-link:' } }, { key: { startsWith: 'change-pw:' } }] } }).catch(() => {});
  await prisma.sentMessage.deleteMany({ where: { OR: [{ courseId: { in: ids } }, { to: { startsWith: TAG } }] } }).catch(() => {});
  await prisma.courseSettingChange.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teamChange.deleteMany({ where: { courseId: { in: ids } } }).catch(() => {});
  await prisma.adminAuditLog.deleteMany({ where: { actorName: `${TAG} admin` } });
  await prisma.agreementAcceptance.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTimeSchedule.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
}

async function makeReady(courseId: string) {
  await prisma.course.update({ where: { id: courseId }, data: { stripeAccountActive: true } });
  await prisma.agreementAcceptance.create({ data: { courseId, document: 'operator_agreement', version: currentVersion('operator_agreement'), textHash: 'x', signerName: 'Jo', signerTitle: 'Owner', signerEmail: MAIL('sig') } });
}
const INQ = { contactTitle: 'Owner', phone: '', address: '', zipCode: '', courseType: 'public' };
const SCHEDULE = { tierName: 'standard', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTime: '07:00', endTime: '17:00', intervalMinutes: 10, greenFeeWeekdayCents: 4000, greenFeeWeekendCents: 5000 };

(async () => {
  await cleanup();
  const admin = await prisma.adminUser.create({ data: { name: `${TAG} admin`, email: MAIL('admin'), passwordHash: 'x', role: 'manager', active: true } });
  jar = { admin_session: await signAdminToken({ adminId: admin.id, email: admin.email, name: admin.name, role: 'manager', mfa: true, sv: 0 }) };

  // ---------- 1. Switch off ----------
  setupV2Switch.isOn = () => false;
  const offPost = await post({ action: 'create_and_send', courseName: `${TAG} Off`, city: 'Town', state: 'NY', ownerName: 'Off Owner', ownerEmail: MAIL('off') });
  const offGet = await getStatus('anything');
  ok('switch off: POST answers 404 and makes nothing', offPost.status === 404 && (await prisma.courseOperator.count({ where: { email: MAIL('off') } })) === 0);
  ok('switch off: GET answers 404', offGet.status === 404);
  setupV2Switch.isOn = () => true;

  // ---------- 2. create_and_send ----------
  const inquiry = await prisma.courseInquiry.create({ data: { contactName: 'Jo Park', email: MAIL('inq'), courseName: `${TAG} Pine Hollow`, ...INQ, city: 'Hollow', state: 'VT', status: 'in_review' } });
  const body = { action: 'create_and_send', inquiryId: inquiry.id, ownerEmail: MAIL('owner') };
  sent.length = 0;
  const [r1, r2] = await Promise.all([post(body), post(body)]);
  const [j1, j2] = [await r1.json(), await r2.json()];
  const made = [j1, j2].find(j => !j.alreadyCreated);
  const again = [j1, j2].find(j => j.alreadyCreated);
  ok('create_and_send: one press makes it, a double click finds it (both 200)', r1.status === 200 && r2.status === 200 && !!made && !!again && again.courseId === made.courseId, [j1, j2]);
  const courseId: string = made.courseId;
  const course = await prisma.course.findUniqueOrThrow({ where: { id: courseId }, include: { operator: true, setup: true, setupLinks: true } });
  ok('…one owner login, unconfirmed, with a password nobody knows', course.operator?.email === MAIL('owner') && course.operator.name === 'Jo Park' && !course.operator.emailVerified && course.operator.password.startsWith('$2'));
  ok('…the course from the inquiry, not live, with a CourseSetup row', course.name === `${TAG} Pine Hollow` && course.city === 'Hollow' && course.state === 'VT' && !course.active && course.liveStatus === 'draft' && !!course.setup && !course.builtByHand);
  ok('…exactly one link, to the owner, 7 days, hashed', course.setupLinks.length === 1 && course.setupLinks[0].role === 'owner' && course.setupLinks[0].operatorId === course.operatorId && /^[0-9a-f]{64}$/.test(course.setupLinks[0].tokenHash) && Math.abs(course.setupLinks[0].expiresAt.getTime() - Date.now() - 7 * 86_400_000) < 60_000);
  ok('…and one email, to the owner, with the button and the link', sent.length === 1 && sent[0].to === MAIL('owner') && sent[0].subject === `Set up ${TAG} Pine Hollow on GreenReserve` && sent[0].html.includes(`Set up ${TAG} Pine Hollow`) && !!tokenIn(sent[0]) && sent[0].text.length > 0, sent.map(s => s.subject));
  const inqAfter = await prisma.courseInquiry.findUniqueOrThrow({ where: { id: inquiry.id }, include: { events: true } });
  ok('…the inquiry is linked and moved to building with an event', inqAfter.builtCourseId === courseId && inqAfter.status === 'building' && inqAfter.events.some(e => e.fromStatus === 'in_review' && e.toStatus === 'building' && e.actorName === admin.name));
  ok('…recorded in the admin audit with the course', (await prisma.adminAuditLog.count({ where: { adminId: admin.id, action: 'setup_create_and_send', courseId } })) === 1);
  const firstToken = tokenIn(sent[0]);
  const hash = course.setupLinks[0].tokenHash;
  ok('…no answer carries the token or its hash', ![JSON.stringify(j1), JSON.stringify(j2)].some(s => s.includes(firstToken) || s.includes(hash)));
  ok('…the hash stored is the token’s', hash === hashToken(firstToken));
  const dup = await post({ action: 'create_and_send', courseName: 'Other', city: 'X', state: 'NY', ownerName: 'X', ownerEmail: MAIL('owner') });
  ok('an owner email already in use for another course is refused', dup.status === 409);

  const st = await getStatus(courseId);
  const sj = await st.json();
  ok('GET: progress built from real data (0 of 7, next Agreements) and the link as sent', st.status === 200 && sj.progress.done === 0 && sj.progress.next.key === 'agreements' && sj.links.length === 1 && sj.links[0].state === 'sent' && sj.links[0].email === MAIL('owner'), sj.progress?.next);
  ok('GET: no token or hash anywhere in it', !JSON.stringify(sj).includes(hash) && !JSON.stringify(sj).includes(firstToken) && !('tokenHash' in sj.links[0]));

  // ---------- 3. Open, then use ----------
  const opened = await redeemSetupLink(req(), firstToken);
  ok('open: a fresh link works and says whose it is', opened.ok && opened.courseId === courseId && opened.role === 'owner' && opened.email === MAIL('owner'), opened);
  const linkRow = await prisma.setupLink.findUniqueOrThrow({ where: { tokenHash: hash } });
  ok('…stamps openedAt, does not spend it', !!linkRow.openedAt && !linkRow.usedAt);
  ok('…and writes setup_link_opened', (await prisma.securityEvent.count({ where: { kind: 'setup_link_opened', accountId: course.operatorId } })) === 1);
  const weak = await useSetupLink(req(), firstToken, 'short');
  ok('use: a weak password is refused with the password rule, the link unspent', !weak.ok && weak.error.startsWith('Password must') && !(await prisma.setupLink.findUniqueOrThrow({ where: { id: linkRow.id } })).usedAt);
  const svBefore = course.operator!.sessionVersion;
  const used = await useSetupLink(await vreq(firstToken), firstToken, PW);
  const opAfter = await prisma.courseOperator.findUniqueOrThrow({ where: { id: course.operatorId! } });
  ok('use: signs a first-time owner (email codes) straight in, to the setup frame', used.ok && used.signedIn && !!used.session && used.redirect === '/dashboard/setup', used);
  const claims = used.ok && used.session ? await verifyToken(used.session) : null;
  ok('…with a normal operator session carrying the new session version', claims?.type === 'operator' && claims?.operatorId === opAfter.id && claims?.sv === opAfter.sessionVersion && opAfter.sessionVersion === svBefore + 1, claims);
  ok('…the password is set (bcrypt), the email confirmed, the sign-in stamped', (await bcrypt.compare(PW, opAfter.password)) && opAfter.emailVerified && !!opAfter.lastLoginAt && opAfter.verificationToken === null);
  ok('…the link is spent', !!(await prisma.setupLink.findUniqueOrThrow({ where: { id: linkRow.id } })).usedAt);
  ok('…password_changed and signin_ok are recorded', (await prisma.securityEvent.count({ where: { accountId: opAfter.id, kind: { in: ['password_changed', 'signin_ok'] }, detail: 'owner, onboarding setup link' } })) === 2);
  const res = NextResponse.json({});
  await setDashboardLogin(new Request('http://localhost/api/setup/use', { method: 'POST' }), res, 'abc'); // #794: the one funnel; no counter device here, so the normal cookie
  const cookie = res.headers.get('set-cookie') ?? '';
  ok('the session cookie is gr_operator, httpOnly, lax, 7 days, as the login route sets it', /^gr_operator=abc;/.test(cookie) && /HttpOnly/i.test(cookie) && /SameSite=lax/i.test(cookie) && /Max-Age=604800/.test(cookie) && /Path=\//.test(cookie), cookie);

  // An owner who gets codes by text sets the password but signs in normally.
  const smsOp = await prisma.courseOperator.create({ data: { name: 'Text Owner', email: MAIL('sms'), password: 'x', twoFactorMethod: 'sms', phone: '+15185550142' } });
  const smsCourse = await prisma.course.create({ data: { name: 'Sms GC', slug: `${TAG}-sms`, operatorId: smsOp.id, setup: { create: {} } } });
  const smsTok = new URL((await issueSetupLinkV2(smsCourse.id, { operatorId: smsOp.id })).url).searchParams.get('t')!;
  const smsUse = await useSetupLink(await vreq(smsTok), smsTok, PW);
  ok('an owner with text codes: password set, no session from the link', smsUse.ok && !smsUse.signedIn && smsUse.session === null && (await bcrypt.compare(PW, (await prisma.courseOperator.findUniqueOrThrow({ where: { id: smsOp.id } })).password)), smsUse);

  // ---------- 4. Every refusal is the same ----------
  const SAME = { ok: false, status: 400, error: SETUP_LINK_FAILED };
  const same = (r: unknown) => JSON.stringify(r) === JSON.stringify(SAME);
  const failsBefore = await prisma.securityEvent.count({ where: { kind: 'signin_failed', detail: { startsWith: 'setup link' } } });
  const tokOf = async (courseIdX: string, rcp: { operatorId: string } | { staffId: string }) => new URL((await issueSetupLinkV2(courseIdX, rcp)).url).searchParams.get('t')!;

  const usedAgainOpen = await redeemSetupLink(req(), firstToken);
  const usedAgainUse = await useSetupLink(req(), firstToken, PW);
  const expiredTok = await tokOf(smsCourse.id, { operatorId: smsOp.id });
  await prisma.setupLink.update({ where: { tokenHash: hashToken(expiredTok) }, data: { expiresAt: new Date(Date.now() - 1000) } });
  const expired = await useSetupLink(req(), expiredTok, PW);
  const revokedTok = await tokOf(smsCourse.id, { operatorId: smsOp.id });
  await tokOf(smsCourse.id, { operatorId: smsOp.id }); // a newer link revokes it
  const revoked = await useSetupLink(req(), revokedTok, PW);
  const wrongTok = await tokOf(smsCourse.id, { operatorId: smsOp.id });
  const otherOp = await prisma.courseOperator.create({ data: { name: 'Other Owner', email: MAIL('other'), password: 'x' } });
  await prisma.course.update({ where: { id: smsCourse.id }, data: { operatorId: otherOp.id } });
  const wrongCourse = await useSetupLink(req(), wrongTok, PW);
  await prisma.course.update({ where: { id: smsCourse.id }, data: { operatorId: smsOp.id } });
  const staff = await prisma.courseStaff.create({ data: { courseId: smsCourse.id, email: MAIL('mgr'), password: 'x', name: 'Mo Manager' } });
  const removedTok = await tokOf(smsCourse.id, { staffId: staff.id });
  await prisma.courseStaff.update({ where: { id: staff.id }, data: { removedAt: new Date(), active: false } });
  const removed = await redeemSetupLink(req(), removedTok);
  await prisma.courseStaff.update({ where: { id: staff.id }, data: { removedAt: null, active: true } });
  const madeUp = await redeemSetupLink(req(), 'A'.repeat(43));
  const garbage = await useSetupLink(req(), '../../etc', PW);
  const results = { usedAgainOpen, usedAgainUse, expired, revoked, wrongCourse, removed, madeUp, garbage };
  ok('used, expired, revoked, wrong course, removed recipient, made-up and garbage tokens all get the one answer', Object.values(results).every(same), results);
  const failsAfter = await prisma.securityEvent.count({ where: { kind: 'signin_failed', detail: { startsWith: 'setup link' } } });
  ok('…and each one writes a security event', failsAfter - failsBefore === Object.keys(results).length, { failsBefore, failsAfter });
  ok('…naming the reason only in the security log', (await prisma.securityEvent.count({ where: { kind: 'signin_failed', detail: { in: ['setup link use, expired', 'setup link use, revoked', 'setup link use, wrong course', 'setup link open, recipient off', 'setup link use, used', 'setup link open, missing'] } } })) >= 6);
  ok('…and nothing they tried took effect', (await prisma.courseOperator.findUniqueOrThrow({ where: { id: otherOp.id } })).password === 'x');

  const ip = freshIp();
  for (let i = 0; i < SETUP_LINK_FAILS_PER_IP; i++) await redeemSetupLink(req(ip), 'B'.repeat(43));
  const goodTok = await tokOf(smsCourse.id, { operatorId: smsOp.id });
  const limited = await redeemSetupLink(req(ip), goodTok);
  ok(`after ${SETUP_LINK_FAILS_PER_IP} failures an address is refused before any lookup, even with a good link`, !limited.ok && limited.status === 429, limited);
  ok('…recorded as rate_limited', (await prisma.securityEvent.count({ where: { kind: 'rate_limited', detail: 'setup link' } })) >= 1);
  ok('…another address with the same link is fine', (await redeemSetupLink(req(), goodTok)).ok);

  // ---------- A manager's link, and Team revoking it ----------
  const mgrTok = await tokOf(smsCourse.id, { staffId: staff.id });
  const mgrUse = await useSetupLink(await vreq(mgrTok), mgrTok, PW);
  const staffAfter = await prisma.courseStaff.findUniqueOrThrow({ where: { id: staff.id } });
  const mgrClaims = mgrUse.ok && mgrUse.session ? await verifyToken(mgrUse.session) : null;
  ok('a manager’s link sets their password and signs them in as staff', mgrUse.ok && mgrUse.role === 'manager' && mgrClaims?.type === 'staff' && mgrClaims?.staffId === staff.id && mgrClaims?.sv === staffAfter.sessionVersion && !!staffAfter.passwordSetAt && (await bcrypt.compare(PW, staffAfter.password)), mgrClaims);
  const ctx = { courseId: smsCourse.id, operatorId: smsOp.id, req: req() };
  await tokOf(smsCourse.id, { staffId: staff.id });
  await setActive(ctx, staff.id, false);
  ok('Team: turning a manager off revokes their unused link', (await prisma.setupLink.count({ where: { staffId: staff.id, usedAt: null, revokedAt: null } })) === 0);
  await setActive(ctx, staff.id, true);
  await tokOf(smsCourse.id, { staffId: staff.id });
  await removePerson(ctx, staff.id);
  ok('Team: removing a manager revokes their unused link', (await prisma.setupLink.count({ where: { staffId: staff.id, usedAt: null, revokedAt: null } })) === 0);

  // ---------- 6. goLive on a v2 course ----------
  await makeReady(courseId);
  await prisma.courseSetup.update({ where: { courseId }, data: { ratesDoneAt: new Date(), cancelDoneAt: new Date() } });
  // GO-LIVE-ADDRESS (Cam 2026-12-07): no full address, no going live — on the server, not only in the list.
  const noAddress = await goLive(courseId, { kind: 'admin', adminId: admin.id, name: admin.name });
  ok('goLive refuses a v2 course without its name and full address (GO-LIVE-ADDRESS)', !noAddress.ok && noAddress.missing === 'setup' && !!noAddress.blocking?.includes('Name and full address set'), noAddress);
  await prisma.course.update({ where: { id: courseId }, data: { address: '1 Main St', city: 'Town', state: 'VT', zipCode: '05001' } });
  const noRates = await goLive(courseId, { kind: 'admin', adminId: admin.id, name: admin.name });
  ok('goLive refuses a v2 course with Rates stamped done but no bookable schedule', !noRates.ok && noRates.missing === 'setup' && !!noRates.blocking?.includes('Rates and tee times set') && !noRates.blocking?.includes('Cancellation policy set'), noRates);
  await prisma.teeTimeSchedule.create({ data: { ...SCHEDULE, courseId, greenFeeWeekdayCents: 0, greenFeeWeekendCents: 0 } });
  const freeRates = await goLive(courseId, { kind: 'admin', adminId: admin.id, name: admin.name });
  ok('…or with only a $0 schedule', !freeRates.ok && !!freeRates.blocking?.includes('Rates and tee times set'), freeRates);
  await prisma.teeTimeSchedule.create({ data: { ...SCHEDULE, courseId } });
  await prisma.course.update({ where: { id: courseId }, data: { lateFeeTiming: 'whenever' } });
  const badPolicy = await goLive(courseId, { kind: 'admin', adminId: admin.id, name: admin.name });
  ok('…or with Cancellations stamped done but a policy that isn’t whole', !badPolicy.ok && JSON.stringify(badPolicy.blocking) === JSON.stringify(['Cancellation policy set']), badPolicy);
  const viaPage = await courseDetailPATCH(new NextRequest('http://localhost/api/admin/course-detail', { method: 'PATCH', body: JSON.stringify(await reviewedBody({ courseId, active: true })) }));
  ok('…and the course page’s Set live is refused the same way for it', viaPage.status === 400 && (await viaPage.json()).missing === 'setup' && !(await prisma.course.findUniqueOrThrow({ where: { id: courseId } })).active);
  await prisma.course.update({ where: { id: courseId }, data: { lateFeeTiming: 'hold_at_cutoff' } });
  await prisma.courseSetup.update({ where: { courseId }, data: { ratesDoneAt: null } });
  ok('…and a real schedule without the page stamped done is not enough either', !((await goLive(courseId, { kind: 'admin', adminId: admin.id, name: admin.name })).ok));
  await prisma.courseSetup.update({ where: { courseId }, data: { ratesDoneAt: new Date() } });
  const facts = await setupFacts(courseId);
  ok('setupFacts: agreements, Stripe, rates and policy read as done from real data; counters can wait', !!facts?.progress?.canGoLive && facts.ratesReal && facts.cancelReal, facts?.progress?.goLive);

  const wrongOwner = await askToGoLive(courseId, { operatorId: otherOp.id, name: 'Other' });
  ok('the owner’s ready is refused for someone who isn’t the course’s owner', !wrongOwner.ok && wrongOwner.status === 403);
  sent.length = 0;
  const [p1, p2] = await Promise.all([
    askToGoLive(courseId, { operatorId: course.operatorId!, name: 'Jo Park' }),
    askToGoLive(courseId, { operatorId: course.operatorId!, name: 'Jo Park' }),
  ]);
  const asked = await prisma.course.findUniqueOrThrow({ where: { id: courseId }, include: { setup: true } });
  ok('the owner’s ready never sets the course live (admin approves)', p1.ok && p2.ok && !asked.active && asked.liveStatus !== 'live' && !asked.firstWentLiveAt, [p1, p2]);
  ok('…stamps readyAt once, with one settings audit row', !!asked.setup?.readyAt && (await prisma.courseSettingChange.count({ where: { courseId, field: 'setup.readyToGoLive', actorId: course.operatorId! } })) === 1 && (await prisma.courseSettingChange.count({ where: { courseId, field: 'active' } })) === 0);
  ok('…tells admin@ once and sends the owner nothing', sent.filter(m => m.to === 'admin@greenreserve.app' && m.subject === `${TAG} Pine Hollow is ready to go live`).length === 1 && sent.filter(m => m.to === MAIL('owner')).length === 0 && !asked.welcomeEmailSentAt, sent.map(m => `${m.to}: ${m.subject}`));
  const inqAsked = await prisma.courseInquiry.findUniqueOrThrow({ where: { id: inquiry.id } });
  ok('…and leaves the inquiry where it is', inqAsked.status !== 'live');
  sent.length = 0;
  ok('a third press later: ok, nothing more sent, readyAt kept', (await askToGoLive(courseId, { operatorId: course.operatorId!, name: 'Jo Park' })).ok && sent.length === 0 && (await prisma.courseSetup.findUniqueOrThrow({ where: { courseId } })).readyAt?.getTime() === asked.setup?.readyAt?.getTime());
  const getReady = await (await getStatus(courseId)).json();
  ok('admin GET shows readyAt', getReady.setup.readyAt === asked.setup?.readyAt?.toISOString(), getReady.setup);
  const idxRow = async () => (await setupIndex({ seesNames: true })).find(r => r.courseId === courseId);
  const readyRow = await idxRow();
  ok('index: ready, and setup never waits on GreenReserve (Cam 2026-12-07)', readyRow?.readyAt === asked.setup?.readyAt?.toISOString() && readyRow?.waitingOn !== 'GreenReserve', readyRow);
  // Something breaks after the press (review): admin is not shown "ready", so it never offers a Set live goLive refuses.
  await prisma.teeTimeSchedule.updateMany({ where: { courseId }, data: { active: false } });
  const brokeGet = await (await getStatus(courseId)).json();
  const brokeRow = await idxRow();
  ok('rates turned off after the press: admin GET and the index say not ready', brokeGet.setup.readyAt === null && brokeRow?.readyAt === null && brokeRow?.waitingOn !== 'GreenReserve', { get: brokeGet.setup.readyAt, row: brokeRow });
  await prisma.teeTimeSchedule.updateMany({ where: { courseId }, data: { active: true } });
  ok('…fixed: ready again with the same request', (await (await getStatus(courseId)).json()).setup.readyAt === asked.setup?.readyAt?.toISOString() && (await idxRow())?.readyAt === asked.setup?.readyAt?.toISOString());

  const remindReady = await post({ action: 'remind', courseId });
  ok('admin’s reminder on a ready course is refused (nothing left for them to do)', remindReady.status === 400 && (await remindReady.json()).error === 'They are ready to go live. Nothing is left for them to do.');
  // Admin approves: course-detail's Set live, through goLive's gate.
  sent.length = 0;
  const approve = await courseDetailPATCH(new NextRequest('http://localhost/api/admin/course-detail', { method: 'PATCH', body: JSON.stringify(await reviewedBody({ courseId, active: true })) }));
  const live = await prisma.course.findUniqueOrThrow({ where: { id: courseId } });
  ok('admin’s Set live after ready sets the course live once', approve.status === 200 && live.active && live.liveStatus === 'live' && !!live.firstWentLiveAt && !!live.nextCheckInAt, approve.status);
  ok('…and clears readyAt (the request is answered)', (await prisma.courseSetup.findUniqueOrThrow({ where: { courseId } })).readyAt === null);
  const inqLive = await prisma.courseInquiry.findUniqueOrThrow({ where: { id: inquiry.id }, include: { events: true } });
  ok('…moves the inquiry to live', inqLive.status === 'live' && !!inqLive.wentLiveAt && inqLive.events.some(e => e.toStatus === 'live'));
  ok('…sends the owner the go-live email once and audits course_go_live', sent.filter(m => m.to === MAIL('owner')).length === 1 && !!live.welcomeEmailSentAt && (await prisma.adminAuditLog.count({ where: { adminId: admin.id, action: 'course_go_live', courseId } })) === 1, sent.map(m => `${m.to}: ${m.subject}`));
  const onLive = await askToGoLive(courseId, { operatorId: course.operatorId!, name: 'Jo Park' });
  ok('the owner’s ready on a live course → 409 already live', !onLive.ok && onLive.status === 409 && onLive.error === 'This course is already live.', onLive);

  // ---------- 7. The old paths, for a course with no CourseSetup row ----------
  const oldOp = await prisma.courseOperator.create({ data: { name: 'Old Owner', email: MAIL('old'), password: 'x' } });
  const oldCourse = await prisma.course.create({ data: { name: 'Old GC', slug: `${TAG}-old`, operatorId: oldOp.id } });
  const detail = async (b: { courseId: string; active?: boolean }) => courseDetailPATCH(new NextRequest('http://localhost/api/admin/course-detail', { method: 'PATCH', body: JSON.stringify(b.active === true ? await reviewedBody(b) : b) }));
  const noStripe = await detail({ courseId: oldCourse.id, active: true });
  ok('course-detail, no CourseSetup: no Stripe gives today’s words', noStripe.status === 400 && JSON.stringify(await noStripe.json()) === JSON.stringify({ error: 'Stripe must be connected before this course can go live — no exceptions.', missing: 'stripe' }));
  await prisma.course.update({ where: { id: oldCourse.id }, data: { stripeAccountActive: true } });
  const noAgreement = await detail({ courseId: oldCourse.id, active: true });
  ok('…no agreement gives today’s words', noAgreement.status === 400 && JSON.stringify(await noAgreement.json()) === JSON.stringify({ error: 'The operator must accept the Operator Agreement before this course can go live — no exceptions.', missing: 'agreement' }));
  await makeReady(oldCourse.id);
  const oldInq = await prisma.courseInquiry.create({ data: { contactName: 'Old Owner', email: MAIL('oldinq'), courseName: 'Old GC', ...INQ, city: 'X', state: 'NY', status: 'building', builtCourseId: oldCourse.id } });
  sent.length = 0;
  const setLive = await detail({ courseId: oldCourse.id, active: true });
  const oldAfter = await prisma.course.findUniqueOrThrow({ where: { id: oldCourse.id } });
  const sj2 = await setLive.json();
  ok('…with both, it goes live with no rates or policy needed (no CourseSetup row): the same answer as before', setLive.status === 200 && sj2.active === true && sj2.liveStatus === 'live' && sj2.operator?.email === MAIL('old') && oldAfter.active && !!oldAfter.firstWentLiveAt && !!oldAfter.nextCheckInAt, sj2);
  ok('…moves its building inquiry to live with the admin event, sends the go-live email (and says so), audits course_go_live from draft',
    (await prisma.courseInquiry.findUniqueOrThrow({ where: { id: oldInq.id } })).status === 'live'
    && (await prisma.inquiryStatusEvent.count({ where: { inquiryId: oldInq.id, actorName: `Set live by ${admin.name}`, toStatus: 'live', fromStatus: 'building' } })) === 1
    && sj2.emailDue === true && sj2.emailSent === true && sj2.emailError === null
    && sent.filter(s => s.to === MAIL('old')).length === 1 && !!oldAfter.welcomeEmailSentAt
    && (await prisma.adminAuditLog.count({ where: { adminId: admin.id, action: 'course_go_live', courseId: oldCourse.id, before: { equals: { active: false, liveStatus: 'draft', bookingOpensAt: null } } } })) === 1);
  ok('…nothing else was written for it (no settings audit row, no admin alert)', (await prisma.courseSettingChange.count({ where: { courseId: oldCourse.id } })) === 0 && !sent.some(s => s.to === 'admin@greenreserve.app'));

  // An old-era inquiry in any open stage goes live with its course (as the retired mark_live did), and a second Set
  // live says no email was due; a failed send is returned, never hidden, and leaves the email unsent for next time.
  const markOp = await prisma.courseOperator.create({ data: { name: 'Mark Owner', email: MAIL('mark'), password: 'x' } });
  const markCourse = await prisma.course.create({ data: { name: 'Mark GC', slug: `${TAG}-mark`, operatorId: markOp.id } });
  const markInq = await prisma.courseInquiry.create({ data: { contactName: 'Mark Owner', email: MAIL('markinq'), courseName: 'Mark GC', ...INQ, city: 'X', state: 'NY', status: 'details_submitted', builtCourseId: markCourse.id } });
  const closedInq = await prisma.courseInquiry.create({ data: { contactName: 'Mark Owner', email: MAIL('markold'), courseName: 'Mark GC', ...INQ, city: 'X', state: 'NY', status: 'rejected', builtCourseId: markCourse.id, createdAt: new Date(Date.now() - 86_400_000) } });
  const m1 = await detail({ courseId: markCourse.id, active: true });
  ok('Set live, no CourseSetup, no Stripe: refused with today’s Stripe words, nothing moved', m1.status === 400 && (await m1.json()).missing === 'stripe' && (await prisma.courseInquiry.findUniqueOrThrow({ where: { id: markInq.id } })).status === 'details_submitted');
  await makeReady(markCourse.id);
  sendFails = true; sent.length = 0;
  const m2 = await detail({ courseId: markCourse.id, active: true });
  const m2j = await m2.json();
  sendFails = false;
  const markAfter = await prisma.course.findUniqueOrThrow({ where: { id: markCourse.id } });
  const markInqAfter = await prisma.courseInquiry.findUniqueOrThrow({ where: { id: markInq.id }, include: { events: true } });
  ok('…then live: the inquiry goes live from Sheet In (any open stage), a closed one is left alone',
    m2.status === 200 && markAfter.active && markInqAfter.status === 'live' && markInqAfter.events.some(e => e.fromStatus === 'details_submitted' && e.toStatus === 'live')
    && (await prisma.courseInquiry.findUniqueOrThrow({ where: { id: closedInq.id } })).status === 'rejected');
  ok('…the go-live email failed: the answer says so (emailSent false, the error, to whom), and it is not marked sent',
    m2j.emailDue === true && m2j.emailSent === false && typeof m2j.emailError === 'string' && m2j.emailTo === MAIL('mark') && !markAfter.welcomeEmailSentAt, m2j);
  const m3 = await detail({ courseId: markCourse.id, active: true });
  const m3j = await m3.json();
  ok('…Set live again sends it now (still due), and once sent a further Set live says none was due: already welcomed',
    m3.status === 200 && m3j.emailSent === true && (await (await detail({ courseId: markCourse.id, active: true })).json()).emailWhyNot === 'welcomed', m3j);

  // ---------- 8. resend, remind, revoke ----------
  const second = await prisma.courseOperator.create({ data: { name: 'Sam Lee', email: MAIL('sam'), password: 'x' } });
  const c2 = await prisma.course.create({ data: { name: 'Second GC', slug: `${TAG}-second`, operatorId: second.id, setup: { create: {} } } });
  sent.length = 0;
  const rs1 = await post({ action: 'resend', courseId: c2.id });
  const t1 = tokenIn(sent[0]);
  const rs2 = await post({ action: 'resend', courseId: c2.id });
  const t2 = tokenIn(sent[1]);
  ok('resend: each press emails a new link', rs1.status === 200 && rs2.status === 200 && sent.length === 2 && !!t1 && !!t2 && t1 !== t2);
  ok('…and the old one stops working', !(await redeemSetupLink(req(), t1)).ok && (await redeemSetupLink(req(), t2)).ok);
  ok('…audited', (await prisma.adminAuditLog.count({ where: { adminId: admin.id, action: 'setup_resend', courseId: c2.id } })) === 2);
  ok('resend is 404 for a course with no CourseSetup row', (await post({ action: 'resend', courseId: oldCourse.id })).status === 404);

  sent.length = 0;
  const rm1 = await post({ action: 'remind', courseId: c2.id });
  const rmj = await rm1.json();
  const t3 = tokenIn(sent[0]);
  ok('remind: emails the step they are on, with a fresh link when they never used one', rm1.status === 200 && rmj.nextStep === 'Agreements' && sent.length === 1 && sent[0].subject === 'Second GC: next, Agreements' && !!t3, rmj);
  ok('…the link before it stops working', !(await redeemSetupLink(req(), t2)).ok && (await redeemSetupLink(req(), t3)).ok);
  const setup2 = await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: c2.id } });
  ok('…bumps reminderCount and lastReminderAt', setup2.reminderCount === 1 && !!setup2.lastReminderAt);
  const rm2 = await post({ action: 'remind', courseId: c2.id });
  ok('…and a second within 24 hours is refused, nothing sent', rm2.status === 429 && sent.length === 1 && (await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: c2.id } })).reminderCount === 1);
  await prisma.courseSetup.update({ where: { courseId: c2.id }, data: { lastReminderAt: new Date(Date.now() - 25 * 3_600_000) } });
  await useSetupLink(await vreq(t3), t3, PW);
  sent.length = 0;
  const rm3 = await post({ action: 'remind', courseId: c2.id });
  ok('…after 24 hours it goes again; an owner who has used a link gets the setup frame, no new link', rm3.status === 200 && sent.length === 1 && sent[0].text.includes('/dashboard/setup') && !tokenIn(sent[0]));

  await issueSetupLinkV2(c2.id, { operatorId: second.id });
  const rv = await post({ action: 'revoke', courseId: c2.id });
  ok('revoke: every unused link of the course stops working', rv.status === 200 && (await rv.json()).revoked === 1 && (await prisma.setupLink.count({ where: { courseId: c2.id, usedAt: null, revokedAt: null } })) === 0);

  // ---------- Review fixes (final-reviewer on 84f66fca) ----------
  const tick = () => new Promise(r => setTimeout(r, 100));
  const liveLinks = (cid: string) => prisma.setupLink.findMany({ where: { courseId: cid, usedAt: null, revokedAt: null }, select: { id: true } });
  const newest = async (cid: string) => (await prisma.setupLink.findFirst({ where: { courseId: cid }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true } }))!.id;

  // R1. A late older press never kills a newer link; overlapping presses leave exactly the newest.
  const r1op = await prisma.courseOperator.create({ data: { name: 'Race Owner', email: MAIL('race'), password: 'x' } });
  const r1c = await prisma.course.create({ data: { name: 'Race GC', slug: `${TAG}-race`, operatorId: r1op.id, setup: { create: {} } } });
  const la = await issueSetupLinkV2(r1c.id, { operatorId: r1op.id }, { revokeEarlier: false });
  const lb = await issueSetupLinkV2(r1c.id, { operatorId: r1op.id }, { revokeEarlier: false });
  await revokeEarlierSetupLinks(la.linkId);
  ok('R1: revoking the links before an older one leaves the newer one working', (await liveLinks(r1c.id)).some(l => l.id === lb.linkId));
  await revokeEarlierSetupLinks(lb.linkId);
  const [o1, o2] = await Promise.all([post({ action: 'resend', courseId: r1c.id }), post({ action: 'resend', courseId: r1c.id })]);
  const afterTwo = await liveLinks(r1c.id);
  ok('R1: two Send again presses at once leave exactly the newest link working', o1.status === 200 && o2.status === 200 && afterTwo.length === 1 && afterTwo[0].id === await newest(r1c.id), afterTwo);
  const [o3, o4] = await Promise.all([post({ action: 'resend', courseId: r1c.id }), post({ action: 'remind', courseId: r1c.id })]);
  const afterMix = await liveLinks(r1c.id);
  ok('R1: Send again overlapping a reminder leaves exactly the newest link working', o3.status === 200 && o4.status === 200 && afterMix.length === 1 && afterMix[0].id === await newest(r1c.id), { s: [o3.status, o4.status], afterMix });

  // R2. The owner's ready is for the first go-live only, and never with a Blocking row.
  const r2op = await prisma.courseOperator.create({ data: { name: 'Gone Owner', email: MAIL('gone'), password: 'x' } });
  const readyV2 = async (slug: string, extra: Record<string, unknown> = {}) => {
    const c = await prisma.course.create({ data: { name: `R ${slug}`, slug: `${TAG}-${slug}`, address: '1 Main St', city: 'Town', state: 'VT', zipCode: '05001', operatorId: r2op.id, setup: { create: { ratesDoneAt: new Date(), cancelDoneAt: new Date() } }, ...extra } });
    await makeReady(c.id);
    await prisma.teeTimeSchedule.create({ data: { ...SCHEDULE, courseId: c.id } });
    return c;
  };
  const owner2 = { operatorId: r2op.id, name: 'Gone Owner' };
  const archived = await readyV2('arch', { archivedAt: new Date() });
  const arch = await askToGoLive(archived.id, owner2);
  ok('R2: the owner cannot ask for an archived course (409), nothing stamped', !arch.ok && arch.status === 409 && !(await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: archived.id } })).readyAt, arch);
  const offline = await readyV2('offline', { firstWentLiveAt: new Date(Date.now() - 86_400_000) });
  const off = await askToGoLive(offline.id, owner2);
  ok('R2: the owner cannot ask for a course admin took offline (409, ask GreenReserve)', !off.ok && off.status === 409 && /Ask GreenReserve to set it live again/.test(off.error) && !(await prisma.course.findUniqueOrThrow({ where: { id: offline.id } })).active, off);
  ok('R2: admin still can', (await goLive(offline.id, { kind: 'admin', adminId: admin.id, name: admin.name })).ok);
  const blockedC = await prisma.course.create({ data: { name: 'R blocked', slug: `${TAG}-blocked`, operatorId: r2op.id, setup: { create: { cancelDoneAt: new Date() } } } });
  await makeReady(blockedC.id);
  sent.length = 0;
  const bl = await askToGoLive(blockedC.id, owner2);
  ok('R2: ready is refused while a Blocking row remains (no rates), nothing stamped or sent', !bl.ok && bl.status === 400 && bl.missing === 'setup' && !!bl.blocking?.length && !(await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: blockedC.id } })).readyAt && sent.length === 0, bl);

  // R9. Two presses a moment apart, with a slow email: exactly one admin alert, and still not live.
  const slow = await readyV2('slow');
  sent.length = 0;
  sendDelay = 400;
  const pA = askToGoLive(slow.id, owner2);
  await new Promise(r => setTimeout(r, 150));
  const pB = askToGoLive(slow.id, owner2);
  const [rA, rB] = await Promise.all([pA, pB]);
  sendDelay = 0;
  ok('R9: two presses 150ms apart with a 400ms email send one ready alert and leave it not live', rA.ok && rB.ok && sent.filter(m => /is ready to go live/.test(m.subject)).length === 1 && sent.length === 1 && !(await prisma.course.findUniqueOrThrow({ where: { id: slow.id } })).active, sent.map(m => `${m.to}: ${m.subject}`));

  // R4. The owner's tenant check comes first: another owner's course and a made-up one look the same.
  const theirs = await prisma.course.create({ data: { name: 'Theirs GC', slug: `${TAG}-theirs`, operatorId: r1op.id, setup: { create: {} } } });
  const t4a = await askToGoLive(theirs.id, owner2);
  const t4b = await askToGoLive('no-such-course', owner2);
  ok('R4: another owner’s course (no Stripe) and a missing course both get the same 403, nothing about Stripe', JSON.stringify(t4a) === JSON.stringify(t4b) && !t4a.ok && t4a.status === 403, { t4a, t4b });

  // R5. course-detail checks the body before Set live.
  const r5 = await readyV2('badbody');
  let r5status = 0;
  try { r5status = (await courseDetailPATCH(new NextRequest('http://localhost/api/admin/course-detail', { method: 'PATCH', body: JSON.stringify({ courseId: r5.id, active: true, featured: 'yes' }) }))).status; } catch { r5status = -1; }
  ok('R5: a bad featured is refused (400) and the course is not left live', r5status === 400 && !(await prisma.course.findUniqueOrThrow({ where: { id: r5.id } })).active, r5status);

  // R3. No setup link for someone who already has a password; a replaced password is told by email.
  const r3op = await prisma.courseOperator.create({ data: { name: 'Back Owner', email: MAIL('back'), password: 'x', lastLoginAt: new Date() } });
  const r3c = await prisma.course.create({ data: { name: 'Back GC', slug: `${TAG}-back`, operatorId: r3op.id, setup: { create: {} } } });
  sent.length = 0;
  const r3 = await post({ action: 'resend', courseId: r3c.id });
  const r3j = await r3.json();
  ok('R3: Send again to an owner who already signs in mints no link and emails a sign-in note', r3.status === 200 && r3j.alreadySetUp === true && (await prisma.setupLink.count({ where: { courseId: r3c.id } })) === 0 && sent.length === 1 && !tokenIn(sent[0]) && sent[0].text.includes('/dashboard/login'), { r3j, text: sent[0]?.text });
  const r3staff = await prisma.courseStaff.create({ data: { courseId: r3c.id, email: MAIL('mgr2'), password: 'x', name: 'Max Mgr', passwordSetAt: new Date() } });
  sent.length = 0;
  const r3s = await post({ action: 'resend', courseId: r3c.id, staffId: r3staff.id });
  ok('R3: …and to a manager who already set theirs', r3s.status === 200 && (await r3s.json()).alreadySetUp === true && (await prisma.setupLink.count({ where: { staffId: r3staff.id } })) === 0 && !tokenIn(sent[0]));
  // A link minted before they had a password (an old one), used afterwards: it is a change, so they are told.
  sent.length = 0;
  const oldTok = new URL((await issueSetupLinkV2(r3c.id, { operatorId: r3op.id })).url).searchParams.get('t')!;
  const u3 = await useSetupLink(await vreq(oldTok), oldTok, PW);
  await tick();
  ok('R3: using a link over an existing password is not a first password, and sends “password changed”', u3.ok && u3.firstPassword === false && sent.filter(s => s.to === MAIL('back') && /password was changed/.test(s.subject)).length === 1, { u3, sent: sent.map(s => s.subject) });
  sent.length = 0;
  const sTok = new URL((await issueSetupLinkV2(r3c.id, { staffId: r3staff.id })).url).searchParams.get('t')!;
  const u3s = await useSetupLink(await vreq(sTok), sTok, PW);
  await tick();
  ok('R3: …a manager’s too', u3s.ok && u3s.firstPassword === false && sent.filter(s => s.to === MAIL('mgr2') && /password was changed/.test(s.subject)).length === 1);
  const r3new = await prisma.courseOperator.create({ data: { name: 'New Owner', email: MAIL('newb'), password: 'x' } });
  const r3nc = await prisma.course.create({ data: { name: 'New GC', slug: `${TAG}-newb`, operatorId: r3new.id, setup: { create: {} } } });
  sent.length = 0;
  const u3nTok = new URL((await issueSetupLinkV2(r3nc.id, { operatorId: r3new.id })).url).searchParams.get('t')!;
  const u3n = await useSetupLink(await vreq(u3nTok), u3nTok, PW);
  await tick();
  ok('R3: a first password sends no “password changed”', u3n.ok && u3n.firstPassword === true && sent.length === 0);

  // R10 (re-review). Staff "first password" is reset-password's rule: invited and not yet set.
  const legacy = await prisma.courseStaff.create({ data: { courseId: r3c.id, email: MAIL('legacy'), password: 'x', name: 'Lee Legacy' } });
  sent.length = 0;
  const r10a = await post({ action: 'resend', courseId: r3c.id, staffId: legacy.id });
  ok('R10: a staff login made before invites (no invitedAt) already has a password: no link', r10a.status === 200 && (await r10a.json()).alreadySetUp === true && (await prisma.setupLink.count({ where: { staffId: legacy.id } })) === 0);
  sent.length = 0;
  const u10aTok = new URL((await issueSetupLinkV2(r3c.id, { staffId: legacy.id })).url).searchParams.get('t')!;
  const u10a = await useSetupLink(await vreq(u10aTok), u10aTok, PW);
  await tick();
  ok('R10: …and a link used over it is a change, with the notice', u10a.ok && u10a.firstPassword === false && sent.filter(s => s.to === MAIL('legacy') && /password was changed/.test(s.subject)).length === 1);
  const invited = await prisma.courseStaff.create({ data: { courseId: r3c.id, email: MAIL('invited'), password: 'x', name: 'Ivy Invited', invitedAt: new Date() } });
  sent.length = 0;
  const r10b = await post({ action: 'resend', courseId: r3c.id, staffId: invited.id });
  const t10 = tokenIn(sent[0]);
  ok('R10: an invited manager who never set one gets a link', r10b.status === 200 && (await r10b.json()).alreadySetUp === false && !!t10);
  sent.length = 0;
  const u10b = await useSetupLink(await vreq(t10), t10, PW);
  await tick();
  ok('R10: …and using it is a first password, no notice', u10b.ok && u10b.firstPassword === true && sent.length === 0);

  // R7. A password changed anywhere else revokes the person's unused links.
  const r7op = await prisma.courseOperator.create({ data: { name: 'Reset Owner', email: MAIL('reset'), password: await bcrypt.hash(PW, 4) } });
  const r7c = await prisma.course.create({ data: { name: 'Reset GC', slug: `${TAG}-reset`, operatorId: r7op.id, setup: { create: {} } } });
  const resetPost = (b: unknown) => resetPOST(new NextRequest('http://localhost/api/auth/reset-password', { method: 'POST', body: JSON.stringify(b), headers: { 'content-type': 'application/json', 'x-real-ip': freshIp() } }));
  const r7tok = await tokOf(r7c.id, { operatorId: r7op.id });
  await prisma.courseOperator.update({ where: { id: r7op.id }, data: { resetToken: hashToken('e'.repeat(64)), resetTokenExpiry: new Date(Date.now() + 3_600_000) } });
  const rr = await resetPost({ token: 'e'.repeat(64), password: PW });
  ok('R7: an owner’s reset-password revokes their unused setup link', rr.status === 200 && !(await redeemSetupLink(req(), r7tok)).ok, rr.status);
  const r7tok2 = await tokOf(r7c.id, { operatorId: r7op.id });
  const r7live = await prisma.courseOperator.findUniqueOrThrow({ where: { id: r7op.id } });
  jar = { gr_operator: await signToken({ operatorId: r7op.id, email: r7op.email, sv: r7live.sessionVersion }) };
  const cp = await changePwPOST(new NextRequest('http://localhost/api/operator/change-password', { method: 'POST', body: JSON.stringify({ currentPassword: PW, newPassword: 'Another-Good-Pass-7' }), headers: { 'content-type': 'application/json' } }));
  ok('R7: changing it in Settings revokes it too', cp.status === 200 && !(await redeemSetupLink(req(), r7tok2)).ok, cp.status);
  const r7staff = await prisma.courseStaff.create({ data: { courseId: r7c.id, email: MAIL('rstaff'), password: await bcrypt.hash('x', 4), name: 'Rae Staff' } });
  const r7stok = await tokOf(r7c.id, { staffId: r7staff.id });
  const staffReset = await signStaffResetToken({ id: r7staff.id, password: r7staff.password, sessionVersion: r7staff.sessionVersion });
  const sr = await resetPost({ token: staffReset, password: PW });
  ok('R7: a staff reset-password revokes their unused setup link', sr.status === 200 && !(await redeemSetupLink(req(), r7stok)).ok, sr.status);
  jar = { admin_session: await signAdminToken({ adminId: admin.id, email: admin.email, name: admin.name, role: 'manager', mfa: true, sv: 0 }) };

  // R8. Create from an inquiry only once it said yes, or when it came to us.
  const mkInq = (n: string, status: string, source: string | null) => prisma.courseInquiry.create({ data: { contactName: 'In Q', email: MAIL(n), courseName: `${TAG} ${n}`, ...INQ, city: 'Q', state: 'NY', status, source } });
  const cold = await mkInq('cold', 'lead', 'Cold outreach');
  const coldRes = await post({ action: 'create_and_send', inquiryId: cold.id, ownerEmail: MAIL('coldowner') });
  ok('R8: a lead still in outreach is refused (409), nothing made', coldRes.status === 409 && (await prisma.courseOperator.count({ where: { email: MAIL('coldowner') } })) === 0);
  const rej = await mkInq('rej', 'rejected', null);
  ok('R8: a rejected inquiry is refused', (await post({ action: 'create_and_send', inquiryId: rej.id, ownerEmail: MAIL('rejowner') })).status === 409);
  const inb = await mkInq('inb', 'lead', 'Inbound form');
  ok('R8: a lead row that came in through the form is accepted', (await post({ action: 'create_and_send', inquiryId: inb.id, ownerEmail: MAIL('inbowner') })).status === 200);
  const pend = await mkInq('pend', 'pending', null);
  ok('R8: a new inbound inquiry (pending) is accepted', (await post({ action: 'create_and_send', inquiryId: pend.id, ownerEmail: MAIL('pendowner') })).status === 200);

  // Gate: a viewer can read the status, but not act.
  jar = { admin_session: await signAdminToken({ adminId: admin.id, email: admin.email, name: admin.name, role: 'viewer', mfa: true, sv: 0 }) };
  await prisma.adminUser.update({ where: { id: admin.id }, data: { role: 'viewer' } });
  const vGet = await getStatus(c2.id);
  const vj = await vGet.json();
  ok('a viewer reads the status without the recipient’s email', vGet.status === 200 && vj.links.every((l: { email: string | null }) => l.email === null));
  ok('…and cannot act (403)', (await post({ action: 'revoke', courseId: c2.id })).status === 403);
  jar = {};
  ok('no session: 401', (await post({ action: 'revoke', courseId: c2.id })).status === 401 && (await getStatus(c2.id)).status === 401);

  await cleanup();
  await prisma.$disconnect();
  if (failed) { console.error(`setup-link-db: ${failed} failed`); process.exit(1); }
  console.log('setup-link-db: all passed');
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
