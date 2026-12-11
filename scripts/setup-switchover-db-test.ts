// Onboarding v2 PR 7 (Build 2026-12-03, lanes/build.md "Onboarding v2 — build plan"): the switch-over.
//  1. Landing, with SETUP_V2_ON injected on and off (setupV2Switch.isOn, never the constant): after the 2FA verify
//     route, reset-password's set-your-password sign-in, a manager's login, and /api/operator/profile (which the
//     dashboard home, Support, Verify and the old onboarding page read). Old course → /dashboard/onboarding;
//     v2 course not live → /dashboard/setup; v2 course live (or once live) → /dashboard. Switch off: exactly today.
//  2. The chase cron: a due v2 course gets one reminder through lib/setup-remind (the step named, a fresh link for
//     an owner who never used one); a second run within 24 hours sends none; a paused course gets none; switch off,
//     a v2 course is chased the old way and its CourseSetup is untouched.
//     A v2 course with no linked inquiry, or one that has been live before, is not chased; one course failing
//     doesn't stop the run.
//  3. /api/admin/course-setup lets in a 'courses'-only admin (GET, remind) but not to create_and_send, and refuses
//     an admin with neither area; ?probe=1 answers {on:true} only while on; ?list=1 is the onboarding index.
// Also: an archived v2 course lands on /dashboard; a failed landing lookup never fails a sign-in; with the switch
// off the profile answer carries no setupLanding at all.
// Real database; Resend is stubbed (every email captured, nothing sent).
// Run: npx tsx scripts/setup-switchover-db-test.ts
import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';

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
type Sent = { to: string; subject: string; html: string; text: string };
const sent: Sent[] = [];
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('resend').Resend = class { emails = { send: async (o: Sent) => { sent.push(o); return { data: { id: 'stub' }, error: null }; } }; };

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-switchover-0123456789abcdef';
process.env.CRON_SECRET = process.env.CRON_SECRET || 'test-cron-secret-switchover';

import { prisma } from '../src/lib/prisma';
import { setCounterModeForTests } from '../src/lib/counter-mode';
// COUNTER-ON (2026-12-11): written for counter mode off (steps 4-6 as answers); pinned off for this run.
setCounterModeForTests(false);
import { OLD_LINK_OWNER_MESSAGE } from '../src/lib/operator-setup';
import { signPendingTwoFactorToken, signToken, signStaffToken } from '../src/lib/auth';
import { signAdminToken } from '../src/lib/admin-session';
import { hashToken } from '../src/lib/token-hash';
import { setupV2Switch } from '../src/lib/onboarding-switch';
import { setupLandingFor } from '../src/lib/setup-landing';
import { logRemindersPaused } from '../src/lib/course-timeline';
import { currentVersion } from '../src/lib/agreements';
import { POST as verify2fa } from '../src/app/api/auth/2fa/verify/route';
import { POST as resetPOST } from '../src/app/api/auth/reset-password/route';
import { POST as loginPOST } from '../src/app/api/auth/login/route';
import { GET as profileGET } from '../src/app/api/operator/profile/route';
import { GET as chaseGET } from '../src/app/api/cron/chase-onboarding/route';
import { GET as setupGET, POST as setupPOST } from '../src/app/api/admin/course-setup/route';
import { stripe } from '../src/lib/stripe';

const TAG = 'switchover7';
const MAIL = (n: string) => `${TAG}+${n}@t.local`;
const PW = 'Correct-Horse-9-Battery';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
let ipN = 0;
const ip = () => `10.77.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}`;
const on = (v: boolean) => { setupV2Switch.isOn = () => v; };
const DAY = 86_400_000;

async function cleanup() {
  const courses = await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } });
  const ids = courses.map(c => c.id);
  const inqs = await prisma.courseInquiry.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } });
  await prisma.inquiryStatusEvent.deleteMany({ where: { inquiryId: { in: inqs.map(i => i.id) } } });
  await prisma.courseInquiry.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.securityEvent.deleteMany({ where: { email: { startsWith: TAG } } }).catch(() => {});
  await prisma.rateLimit.deleteMany({ where: { OR: [{ key: { startsWith: 'login:op:10.77.' } }, { key: { startsWith: '2fa:op:10.77.' } }] } }).catch(() => {});
  await prisma.sentMessage.deleteMany({ where: { OR: [{ courseId: { in: ids } }, { to: { startsWith: TAG } }] } }).catch(() => {});
  await prisma.adminAuditLog.deleteMany({ where: { actorName: { startsWith: TAG } } }).catch(() => {});
  await prisma.agreementAcceptance.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTimeSchedule.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
}

type Kind = 'old' | 'v2' | 'v2live' | 'v2once' | 'v2archived';
/** An owner and one course: old (no CourseSetup), v2 not live, v2 live, or v2 taken offline after going live. */
async function makeCourse(n: string, kind: Kind, op: Record<string, unknown> = {}, setupStartedDaysAgo = 0) {
  const live = kind === 'v2live';
  const operator = await prisma.courseOperator.create({ data: {
    name: 'Jo Park', email: MAIL(n), password: await bcrypt.hash(PW, 4), emailVerified: true, onboardingStep: 1, ...op,
    course: { create: {
      slug: `${TAG}-${n}`, name: `${TAG} ${n}`, address: '1 Main St', city: 'Town', state: 'VT', zipCode: '05001', active: live, liveStatus: live ? 'live' : 'draft',
      firstWentLiveAt: kind === 'v2live' || kind === 'v2once' ? new Date(Date.now() - 5 * DAY) : null,
      archivedAt: kind === 'v2archived' ? new Date() : null,
      ...(kind === 'old' ? {} : { setup: { create: { startedAt: new Date(Date.now() - setupStartedDaysAgo * DAY) } } }),
    } },
  }, include: { course: { select: { id: true } } } });
  return { operator, courseId: operator.course[0].id };
}

async function via2fa(n: string, kind: Kind) {
  const hash = await bcrypt.hash('246810', 4);
  const { operator } = await makeCourse(n, kind, { twoFactorCode: `email:${hash}`, twoFactorCodeExpiry: new Date(Date.now() + 600_000) });
  const pending = await signPendingTwoFactorToken({ operatorId: operator.id });
  const res = await verify2fa(new NextRequest('http://localhost/api/auth/2fa/verify', {
    method: 'POST', body: JSON.stringify({ code: '246810' }),
    headers: { 'content-type': 'application/json', cookie: `gr_2fa_pending=${pending}`, 'x-forwarded-for': ip() },
  }));
  return { status: res.status, body: await res.json() };
}

async function viaReset(n: string, kind: Kind) {
  const token = randomBytes(32).toString('hex');
  // A set-your-password link (7 days), first setup, codes by email: it signs the owner in.
  await makeCourse(n, kind, { emailVerified: false, resetToken: hashToken(token), resetTokenExpiry: new Date(Date.now() + 7 * DAY) });
  const res = await resetPOST(new NextRequest('http://localhost/api/auth/reset-password', {
    method: 'POST', body: JSON.stringify({ token, password: PW, setup: true }), headers: { 'content-type': 'application/json', 'x-forwarded-for': ip() },
  }));
  return { status: res.status, body: await res.json() };
}

async function viaStaffLogin(n: string, kind: Kind, keys: string[]) {
  const { courseId } = await makeCourse(`${n}-own`, kind);
  await prisma.courseStaff.create({ data: { courseId, email: MAIL(n), password: await bcrypt.hash(PW, 4), name: 'Sam Manager', permissions: keys, permissionsSetAt: new Date() } });
  const res = await loginPOST(new NextRequest('http://localhost/api/auth/login', {
    method: 'POST', body: JSON.stringify({ email: MAIL(n), password: PW }), headers: { 'content-type': 'application/json', 'x-forwarded-for': ip() },
  }));
  return { status: res.status, body: await res.json() };
}

async function viaProfile(n: string, kind: Kind) {
  const { operator } = await makeCourse(n, kind);
  jar = { gr_operator: await signToken({ operatorId: operator.id, email: operator.email, sv: operator.sessionVersion }) };
  const res = await profileGET();
  return { status: res.status, body: await res.json() };
}

const chase = async () => {
  const res = await chaseGET(new NextRequest('http://localhost/api/cron/chase-onboarding', { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }));
  return (await res.json()) as { results: { courseId: string; sent: boolean; reason: string }[] };
};
const resultFor = (r: { results: { courseId: string; sent: boolean; reason: string }[] }, id: string) => r.results.find(x => x.courseId === id);

(async () => {
  await cleanup();

  // ---------- 0. The pure rule ----------
  ok('pure: switch off or no CourseSetup → no opinion', setupLandingFor(false, { active: false, firstWentLiveAt: null, setup: {} }) === null && setupLandingFor(true, { active: false, firstWentLiveAt: null, setup: null }) === null);
  ok('pure: v2 never live → setup; live → dashboard; once live, now offline → dashboard',
    setupLandingFor(true, { active: false, firstWentLiveAt: null, setup: {} }) === 'setup'
    && setupLandingFor(true, { active: true, firstWentLiveAt: new Date(), setup: {} }) === 'dashboard'
    && setupLandingFor(true, { active: false, firstWentLiveAt: new Date(), setup: {} }) === 'dashboard'
    && setupLandingFor(true, { active: false, firstWentLiveAt: null, archivedAt: new Date(), setup: {} }) === 'dashboard');

  // ---------- 1. Landing ----------
  for (const sw of [false, true]) {
    on(sw);
    const label = sw ? 'switch on' : 'switch off';
    const [a, b, c] = [await via2fa(`2fa-old-${sw}`, 'old'), await via2fa(`2fa-v2-${sw}`, 'v2'), await via2fa(`2fa-live-${sw}`, 'v2live')];
    ok(`2FA verify, ${label}: old course → /dashboard/onboarding`, a.status === 200 && a.body.redirect === '/dashboard/onboarding', a);
    ok(`2FA verify, ${label}: v2 not live → ${sw ? '/dashboard/setup' : '/dashboard/onboarding'}`, b.status === 200 && b.body.redirect === (sw ? '/dashboard/setup' : '/dashboard/onboarding'), b);
    ok(`2FA verify, ${label}: v2 live → ${sw ? '/dashboard' : '/dashboard/onboarding'}`, c.status === 200 && c.body.redirect === (sw ? '/dashboard' : '/dashboard/onboarding'), c);

    const [ra, rb, rc] = [await viaReset(`rs-old-${sw}`, 'old'), await viaReset(`rs-v2-${sw}`, 'v2'), await viaReset(`rs-live-${sw}`, 'v2live')];
    ok(`reset-password sign-in, ${label}: old course → /dashboard/onboarding`, ra.status === 200 && ra.body.signedIn && ra.body.redirect === '/dashboard/onboarding', ra);
    // SETUP-LINK-CODE (Cam 2026-12-07, final review): with the new setup on, the older set-your-password link is not
    // honoured for an owner of a new-setup course (their setup link asks for an emailed code first). Off, as before.
    if (sw) {
      ok(`reset-password sign-in, ${label}: v2 not live → refused, use the setup link`, rb.status === 400 && rb.body.error === OLD_LINK_OWNER_MESSAGE && !rb.body.signedIn, rb);
      ok(`reset-password sign-in, ${label}: v2 live → refused, use the setup link`, rc.status === 400 && rc.body.error === OLD_LINK_OWNER_MESSAGE && !rc.body.signedIn, rc);
    } else {
      ok(`reset-password sign-in, ${label}: v2 not live → /dashboard/onboarding`, rb.status === 200 && rb.body.signedIn && rb.body.redirect === '/dashboard/onboarding', rb);
      ok(`reset-password sign-in, ${label}: v2 live → /dashboard/onboarding`, rc.status === 200 && rc.body.signedIn && rc.body.redirect === '/dashboard/onboarding', rc);
    }

    const [la, lb, lc, ld] = [
      await viaStaffLogin(`lg-old-${sw}`, 'old', ['settings.edit']),
      await viaStaffLogin(`lg-v2-${sw}`, 'v2', ['settings.edit']),
      await viaStaffLogin(`lg-live-${sw}`, 'v2live', ['settings.edit']),
      await viaStaffLogin(`lg-staff-${sw}`, 'v2', ['teesheet.view']),
    ];
    ok(`manager login, ${label}: old course → /dashboard`, la.status === 200 && la.body.redirect === '/dashboard', la);
    ok(`manager login, ${label}: v2 not live → ${sw ? '/dashboard/setup' : '/dashboard'}`, lb.status === 200 && lb.body.redirect === (sw ? '/dashboard/setup' : '/dashboard'), lb);
    ok(`manager login, ${label}: v2 live → /dashboard`, lc.status === 200 && lc.body.redirect === '/dashboard', lc);
    ok(`staff login without settings.edit, ${label}: v2 not live → /dashboard`, ld.status === 200 && ld.body.redirect === '/dashboard', ld);

    const [pa, pb, pc, pd] = [await viaProfile(`pf-old-${sw}`, 'old'), await viaProfile(`pf-v2-${sw}`, 'v2'), await viaProfile(`pf-live-${sw}`, 'v2live'), await viaProfile(`pf-once-${sw}`, 'v2once')];
    const absent = (b: Record<string, unknown>) => !('setupLanding' in b);
    const PROFILE_KEYS = 'email,emailVerified,id,name,onboardingStep';
    ok(`profile (dashboard pages), ${label}: old course → no setupLanding key at all (old rule: onboarding)`, pa.status === 200 && absent(pa.body) && Object.keys(pa.body).sort().join() === PROFILE_KEYS && pa.body.onboardingStep === 1, pa);
    ok(`profile, ${label}: v2 not live → ${sw ? "'setup'" : 'absent, the answer exactly as before'}`, pb.status === 200 && (sw ? pb.body.setupLanding === 'setup' : absent(pb.body) && Object.keys(pb.body).sort().join() === PROFILE_KEYS), pb);
    ok(`profile, ${label}: v2 live → ${sw ? "'dashboard'" : 'absent'}`, pc.status === 200 && (sw ? pc.body.setupLanding === 'dashboard' : absent(pc.body)), pc);
    ok(`profile, ${label}: v2 once live, now offline → ${sw ? "'dashboard'" : 'absent'}`, pd.status === 200 && (sw ? pd.body.setupLanding === 'dashboard' : absent(pd.body)), pd);
    const pe = await viaProfile(`pf-arch-${sw}`, 'v2archived');
    ok(`profile, ${label}: v2 archived, never live → ${sw ? "'dashboard'" : 'absent'}`, pe.status === 200 && (sw ? pe.body.setupLanding === 'dashboard' : absent(pe.body)), pe);
  }
  on(true);
  // A manager's dashboard session reads the same rule through the profile.
  {
    const { courseId } = await makeCourse('pf-mgr-own', 'v2');
    const st = await prisma.courseStaff.create({ data: { courseId, email: MAIL('pf-mgr'), password: 'x', name: 'Sam', permissions: ['settings.edit'], permissionsSetAt: new Date() } });
    jar = { gr_operator: await signStaffToken({ staffId: st.id, courseId, email: st.email, sv: 0 }) };
    const r = await (await profileGET()).json();
    ok('profile, manager session of a v2 course not live → setup', r.setupLanding === 'setup' && r.onboardingStep === 3, r);
  }

  // A landing lookup that fails after the code was spent: the sign-in still succeeds, on the old rule.
  {
    const c = prisma.course as unknown as { findMany: (a: unknown) => Promise<unknown> };
    const orig = c.findMany;
    c.findMany = () => Promise.reject(new Error('db down (test)'));
    const r = await via2fa('2fa-dberr', 'v2').finally(() => { c.findMany = orig; });
    ok('2FA verify: a failed landing lookup still signs in, on the old rule', r.status === 200 && r.body.redirect === '/dashboard/onboarding', r);
  }

  // ---------- 2. The chase cron ----------
  const linkInquiry = (n: string, courseId: string) => prisma.courseInquiry.create({ data: { contactName: 'Jo', contactTitle: 'Owner', email: MAIL(`inq-${n}`), phone: '', courseName: 'x', address: '', city: 'T', state: 'VT', zipCode: '', courseType: 'public', status: 'building', builtCourseId: courseId } });
  const due = await makeCourse('chase-due', 'v2', { lastLoginAt: null }, 4);
  await linkInquiry('due', due.courseId);
  const paused = await makeCourse('chase-paused', 'v2', {}, 4);
  await linkInquiry('paused', paused.courseId);
  await logRemindersPaused(paused.courseId, `${TAG} admin`, true);
  const young = await makeCourse('chase-young', 'v2', {}, 1);
  await linkInquiry('young', young.courseId);
  const byHand = await makeCourse('chase-byhand', 'v2', {}, 4); // no inquiry
  const wasLive = await makeCourse('chase-waslive', 'v2once', {}, 10);
  await linkInquiry('waslive', wasLive.courseId);
  const boom = await makeCourse('chase-boom', 'v2', {}, 4);
  await linkInquiry('boom', boom.courseId);
  const readyC = await makeCourse('chase-ready', 'v2', {}, 4);
  await linkInquiry('ready', readyC.courseId);
  await prisma.courseSetup.update({ where: { courseId: readyC.courseId }, data: { readyAt: new Date() } });
  const offV2 = await makeCourse('chase-off', 'v2', {}, 4);
  const oldC = await makeCourse('chase-old', 'old');

  on(false);
  sent.length = 0;
  const off = await chase();
  const offSetup = await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: offV2.courseId } });
  ok('cron, switch off: a v2 course is chased the old way (no linked inquiry → not due) and its setup untouched',
    resultFor(off, offV2.courseId)?.reason === 'no linked inquiry' && offSetup.reminderCount === 0 && !offSetup.lastReminderAt && !sent.some(s => s.to === MAIL('chase-off')), resultFor(off, offV2.courseId));

  on(true);
  sent.length = 0;
  // One course whose timeline read throws: logged, and the run goes on to the others.
  const inq = prisma.courseInquiry as unknown as { findFirst: (a: { where?: { builtCourseId?: string } }) => Promise<unknown> };
  const origFind = inq.findFirst;
  inq.findFirst = (a) => (a?.where?.builtCourseId === boom.courseId ? Promise.reject(new Error('boom (test)')) : origFind.call(prisma.courseInquiry, a));
  const run1 = await chase().finally(() => { inq.findFirst = origFind; });
  const r1 = resultFor(run1, due.courseId);
  const mine = sent.filter(s => s.to === MAIL('chase-due'));
  const dueSetup = await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: due.courseId } });
  const links = await prisma.setupLink.findMany({ where: { courseId: due.courseId } });
  ok('cron, switch on: a due v2 course gets one reminder naming its next step', !!r1?.sent && mine.length === 1 && mine[0].subject === `${TAG} chase-due: next, Agreements`, { r1, subjects: mine.map(s => s.subject) });
  ok('…through the shared path: reminderCount and lastReminderAt set, one fresh link (never used one), sent by the system', dueSetup.reminderCount === 1 && !!dueSetup.lastReminderAt && links.length === 1 && links[0].sentBy === null && /setup\?t=[A-Za-z0-9_-]{43}/.test(mine[0].text), { dueSetup, links: links.length });
  ok('cron: a paused v2 course gets none', resultFor(run1, paused.courseId)?.reason === 'paused' && !sent.some(s => s.to === MAIL('chase-paused')), resultFor(run1, paused.courseId));
  ok('cron: a v2 course before its first threshold (day 2) gets none', resultFor(run1, young.courseId)?.sent === false && /^not due/.test(resultFor(run1, young.courseId)?.reason ?? ''), resultFor(run1, young.courseId));
  ok('cron: a v2 course with no linked inquiry is not chased (the old rule)', resultFor(run1, byHand.courseId)?.reason === 'no linked inquiry' && !sent.some(s => s.to === MAIL('chase-byhand')), resultFor(run1, byHand.courseId));
  ok('cron: a v2 course that has been live before is not chased', resultFor(run1, wasLive.courseId)?.reason === 'was live' && !sent.some(s => s.to === MAIL('chase-waslive')), resultFor(run1, wasLive.courseId));
  // readyC pressed ready but its setup is not finished (something blocks), so it is chased like any other (review);
  // a ready course with nothing blocking is refused in sendSetupReminder (setup-owner-db-test).
  ok('cron: a v2 course that asked to go live but has something blocking is still chased', resultFor(run1, readyC.courseId)?.sent === true && sent.some(s => s.to === MAIL('chase-ready')), resultFor(run1, readyC.courseId));
  ok('cron: one course failing is recorded and the rest of the run still ran', resultFor(run1, boom.courseId)?.reason === 'failed' && !!r1?.sent, resultFor(run1, boom.courseId));
  ok('cron, switch on: an old course (no CourseSetup) is chased the old way (no linked inquiry → not due)', resultFor(run1, oldC.courseId)?.reason === 'no linked inquiry' && !sent.some(s => s.to === MAIL('chase-old')), resultFor(run1, oldC.courseId));

  sent.length = 0;
  const run2 = await chase();
  ok('cron: a second run within 24 hours sends nothing', resultFor(run2, due.courseId)?.sent === false && resultFor(run2, due.courseId)?.reason === 'sent today' && !sent.some(s => s.to === MAIL('chase-due')) && (await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: due.courseId } })).reminderCount === 1, resultFor(run2, due.courseId));
  // Admin's own press shares the same 24-hour slot.
  await prisma.courseSetup.update({ where: { courseId: due.courseId }, data: { lastReminderAt: new Date(Date.now() - 2 * DAY), startedAt: new Date(Date.now() - 3 * DAY) } });
  const run3 = await chase();
  ok('cron: past 24 hours but before the next threshold (day 4) still waits', resultFor(run3, due.courseId)?.sent === false && /^not due/.test(resultFor(run3, due.courseId)?.reason ?? ''), resultFor(run3, due.courseId));

  // ---------- 3. Admin route areas ----------
  const mkAdmin = async (n: string, areas: string[]) => {
    const a = await prisma.adminUser.create({ data: { name: `${TAG} ${n}`, email: MAIL(n), passwordHash: 'x', role: 'viewer', active: true, areas, areasSetAt: new Date() } });
    return signAdminToken({ adminId: a.id, email: a.email, name: a.name, role: 'viewer', mfa: true, sv: 0, areas });
  };
  const get = () => setupGET(new NextRequest(`http://localhost/api/admin/course-setup?courseId=${due.courseId}`));
  jar = { admin_session: await mkAdmin('courses-only', ['courses']) };
  const g1 = await get();
  ok('admin course-setup: a Courses-only admin is let in', g1.status === 200, g1.status);
  jar = { admin_session: await mkAdmin('pipeline-only', ['pipeline']) };
  const g2 = await get();
  ok('admin course-setup: a Pipeline-only admin is let in', g2.status === 200, g2.status);
  jar = { admin_session: await mkAdmin('neither', ['money']) };
  const g3 = await get();
  const j3 = await g3.json();
  ok('admin course-setup: an admin with neither area gets the area refusal', g3.status === 403 && j3.code === 'area' && j3.area === 'pipeline', j3);

  const mkManager = async (n: string, areas: string[], role = 'manager') => {
    const a = await prisma.adminUser.create({ data: { name: `${TAG} ${n}`, email: MAIL(n), passwordHash: 'x', role, active: true, areas, areasSetAt: new Date() } });
    return signAdminToken({ adminId: a.id, email: a.email, name: a.name, role, mfa: true, sv: 0, areas });
  };
  const post = (b: unknown) => setupPOST(new NextRequest('http://localhost/api/admin/course-setup', { method: 'POST', body: JSON.stringify(b), headers: { 'content-type': 'application/json' } }), undefined as never);
  jar = { admin_session: await mkManager('mgr-courses', ['courses']) };
  const cs = await post({ action: 'create_and_send', courseName: `${TAG} Nope`, city: 'T', state: 'VT', ownerName: 'No One', ownerEmail: MAIL('nope') });
  const csj = await cs.json();
  ok('admin: a Courses-only manager cannot create_and_send (Pipeline refusal), nothing made', cs.status === 403 && csj.code === 'area' && csj.area === 'pipeline' && (await prisma.courseOperator.count({ where: { email: MAIL('nope') } })) === 0, csj);
  sent.length = 0;
  const rm = await post({ action: 'remind', courseId: byHand.courseId });
  ok('admin: a Courses-only manager can remind, also for a course the cron skips (no inquiry)', rm.status === 200 && sent.some(s => s.to === MAIL('chase-byhand')), rm.status);
  jar = { admin_session: await mkManager('mgr-pipeline', ['pipeline']) };
  const cs2 = await post({ action: 'create_and_send', courseName: `${TAG} Made`, city: 'T', state: 'VT', ownerName: 'Made Owner', ownerEmail: MAIL('made') });
  ok('admin: a Pipeline manager still can create_and_send', cs2.status === 200, cs2.status);
  await prisma.course.updateMany({ where: { name: `${TAG} Made` }, data: { slug: `${TAG}-made` } });

  jar = { admin_session: await mkAdmin('probe', ['courses']) };
  const probe = await setupGET(new NextRequest('http://localhost/api/admin/course-setup?probe=1'));
  ok('admin: ?probe=1 with the switch on -> 200 {on:true}', probe.status === 200 && (await probe.json()).on === true);
  on(false);
  const probeOff = await setupGET(new NextRequest('http://localhost/api/admin/course-setup?probe=1'));
  ok('admin: ?probe=1 with the switch off -> 404, never {on:false}', probeOff.status === 404 && (await probeOff.json()).on === undefined);
  const listOff = await setupGET(new NextRequest('http://localhost/api/admin/course-setup?list=1'));
  ok('admin: ?list=1 with the switch off -> 404', listOff.status === 404);
  on(true);
  jar = { admin_session: await mkAdmin('probe-none', ['money']) };
  ok('admin: ?probe=1 for an admin with neither area -> 403', (await setupGET(new NextRequest('http://localhost/api/admin/course-setup?probe=1'))).status === 403);

  const sAcc = stripe as unknown as { accounts: { retrieve: (id: string) => Promise<unknown> } };
  let stripeCalls = 0;
  sAcc.accounts.retrieve = async () => { stripeCalls++; return { details_submitted: true, charges_enabled: false }; };
  // A course on Get paid with its details at Stripe: agreements signed, account connected, not active.
  const atStripe = await makeCourse('list-stripe', 'v2');
  await prisma.agreementAcceptance.create({ data: { courseId: atStripe.courseId, document: 'operator_agreement', version: currentVersion('operator_agreement'), textHash: 'x', signerName: 'Jo', signerTitle: 'Owner', signerEmail: MAIL('sig') } });
  await prisma.course.update({ where: { id: atStripe.courseId }, data: { stripeAccountId: `acct_${TAG}` } });
  await prisma.courseSetup.update({ where: { courseId: atStripe.courseId }, data: { basicsDoneAt: new Date(), ratesDoneAt: new Date(), cancelDoneAt: new Date(), lookDoneAt: new Date(), extrasDoneAt: new Date() } });
  await prisma.teeTimeSchedule.create({ data: { courseId: atStripe.courseId, tierName: 'standard', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTime: '07:00', endTime: '17:00', intervalMinutes: 10, greenFeeWeekdayCents: 4000, greenFeeWeekendCents: 5000 } });
  const listAs = async (token: string) => { jar = { admin_session: token }; const r = await setupGET(new NextRequest('http://localhost/api/admin/course-setup?list=1')); return { status: r.status, body: await r.json() }; };
  type Row = { courseId: string; courseName: string; done: number; total: number; nextStep: string | null; waitingOn: string | null; startedAt: string; live: boolean };
  const viewer = await listAs(await mkAdmin('list-viewer', ['courses']));
  const vRows = viewer.body.courses as Row[];
  const vDue = vRows.find(r => r.courseId === due.courseId);
  ok('list: every v2 course, with name, x of 7, next step, startedAt, live', viewer.status === 200 && vRows.some(r => r.courseId === paused.courseId) && !vRows.some(r => r.courseId === oldC.courseId)
    && vDue?.courseName === `${TAG} chase-due` && vDue.done === 0 && vDue.total === 7 && vDue.nextStep === 'Agreements' && !!vDue.startedAt && vDue.live === false, vDue);
  ok('list: a viewer sees "Owner", not the name', vDue?.waitingOn === 'Owner', vDue);
  const vStripe = vRows.find(r => r.courseId === atStripe.courseId);
  ok('list: a course whose details are with Stripe waits on Stripe (Stripe asked once, only for it)', vStripe?.waitingOn === 'Stripe' && vStripe.nextStep === 'Get paid' && vStripe.done === 2 && stripeCalls === 1, { vStripe, stripeCalls });
  const support = await listAs(await mkManager('list-support', ['courses'], 'support'));
  const sDue = (support.body.courses as Row[]).find(r => r.courseId === due.courseId);
  ok('list: support+ sees the owner\'s first name', support.status === 200 && sDue?.waitingOn === 'Jo', sDue);

  await cleanup();
  await prisma.$disconnect();
  if (failed) { console.error(`\n${failed} FAILED`); process.exit(1); }
  console.log('\nAll passed');
})().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });
