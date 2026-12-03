// Onboarding v2 PR 7 (Build 2026-12-03, lanes/build.md "Onboarding v2 — build plan"): the switch-over.
//  1. Landing, with SETUP_V2_ON injected on and off (setupV2Switch.isOn, never the constant): after the 2FA verify
//     route, reset-password's set-your-password sign-in, a manager's login, and /api/operator/profile (which the
//     dashboard home, Support, Verify and the old onboarding page read). Old course → /dashboard/onboarding;
//     v2 course not live → /dashboard/setup; v2 course live (or once live) → /dashboard. Switch off: exactly today.
//  2. The chase cron: a due v2 course gets one reminder through lib/setup-remind (the step named, a fresh link for
//     an owner who never used one); a second run within 24 hours sends none; a paused course gets none; switch off,
//     a v2 course is chased the old way and its CourseSetup is untouched.
//  3. /api/admin/course-setup lets in a 'courses'-only admin and refuses an admin with neither area.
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
import { signPendingTwoFactorToken, signToken, signStaffToken } from '../src/lib/auth';
import { signAdminToken } from '../src/lib/admin-session';
import { hashToken } from '../src/lib/token-hash';
import { setupV2Switch } from '../src/lib/onboarding-switch';
import { setupLandingFor } from '../src/lib/setup-landing';
import { logRemindersPaused } from '../src/lib/course-timeline';
import { POST as verify2fa } from '../src/app/api/auth/2fa/verify/route';
import { POST as resetPOST } from '../src/app/api/auth/reset-password/route';
import { POST as loginPOST } from '../src/app/api/auth/login/route';
import { GET as profileGET } from '../src/app/api/operator/profile/route';
import { GET as chaseGET } from '../src/app/api/cron/chase-onboarding/route';
import { GET as setupGET } from '../src/app/api/admin/course-setup/route';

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
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
}

type Kind = 'old' | 'v2' | 'v2live' | 'v2once';
/** An owner and one course: old (no CourseSetup), v2 not live, v2 live, or v2 taken offline after going live. */
async function makeCourse(n: string, kind: Kind, op: Record<string, unknown> = {}, setupStartedDaysAgo = 0) {
  const live = kind === 'v2live';
  const operator = await prisma.courseOperator.create({ data: {
    name: 'Jo Park', email: MAIL(n), password: await bcrypt.hash(PW, 4), emailVerified: true, onboardingStep: 1, ...op,
    course: { create: {
      slug: `${TAG}-${n}`, name: `${TAG} ${n}`, city: 'Town', state: 'VT', active: live, liveStatus: live ? 'live' : 'draft',
      firstWentLiveAt: kind === 'v2live' || kind === 'v2once' ? new Date(Date.now() - 5 * DAY) : null,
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
    && setupLandingFor(true, { active: false, firstWentLiveAt: new Date(), setup: {} }) === 'dashboard');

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
    ok(`reset-password sign-in, ${label}: v2 not live → ${sw ? '/dashboard/setup' : '/dashboard/onboarding'}`, rb.status === 200 && rb.body.signedIn && rb.body.redirect === (sw ? '/dashboard/setup' : '/dashboard/onboarding'), rb);
    ok(`reset-password sign-in, ${label}: v2 live → ${sw ? '/dashboard' : '/dashboard/onboarding'}`, rc.status === 200 && rc.body.signedIn && rc.body.redirect === (sw ? '/dashboard' : '/dashboard/onboarding'), rc);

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
    ok(`profile (dashboard pages), ${label}: old course → no setupLanding (old rule: onboarding)`, pa.status === 200 && pa.body.setupLanding === null && pa.body.onboardingStep === 1, pa);
    ok(`profile, ${label}: v2 not live → ${sw ? "'setup'" : 'null'}`, pb.status === 200 && pb.body.setupLanding === (sw ? 'setup' : null), pb);
    ok(`profile, ${label}: v2 live → ${sw ? "'dashboard'" : 'null'}`, pc.status === 200 && pc.body.setupLanding === (sw ? 'dashboard' : null), pc);
    ok(`profile, ${label}: v2 once live, now offline → ${sw ? "'dashboard'" : 'null'}`, pd.status === 200 && pd.body.setupLanding === (sw ? 'dashboard' : null), pd);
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

  // ---------- 2. The chase cron ----------
  const due = await makeCourse('chase-due', 'v2', { lastLoginAt: null }, 4);
  const paused = await makeCourse('chase-paused', 'v2', {}, 4);
  await prisma.courseInquiry.create({ data: { contactName: 'Jo', contactTitle: 'Owner', email: MAIL('inq-paused'), phone: '', courseName: 'x', address: '', city: 'T', state: 'VT', zipCode: '', courseType: 'public', status: 'building', builtCourseId: paused.courseId } });
  await logRemindersPaused(paused.courseId, `${TAG} admin`, true);
  const young = await makeCourse('chase-young', 'v2', {}, 1);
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
  const run1 = await chase();
  const r1 = resultFor(run1, due.courseId);
  const mine = sent.filter(s => s.to === MAIL('chase-due'));
  const dueSetup = await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: due.courseId } });
  const links = await prisma.setupLink.findMany({ where: { courseId: due.courseId } });
  ok('cron, switch on: a due v2 course gets one reminder naming its next step', !!r1?.sent && mine.length === 1 && mine[0].subject === `${TAG} chase-due: next, Agreements`, { r1, subjects: mine.map(s => s.subject) });
  ok('…through the shared path: reminderCount and lastReminderAt set, one fresh link (never used one), sent by the system', dueSetup.reminderCount === 1 && !!dueSetup.lastReminderAt && links.length === 1 && links[0].sentBy === null && /setup\?t=[A-Za-z0-9_-]{43}/.test(mine[0].text), { dueSetup, links: links.length });
  ok('cron: a paused v2 course gets none', resultFor(run1, paused.courseId)?.reason === 'paused' && !sent.some(s => s.to === MAIL('chase-paused')), resultFor(run1, paused.courseId));
  ok('cron: a v2 course before its first threshold (day 3) gets none', resultFor(run1, young.courseId)?.sent === false && /^not due/.test(resultFor(run1, young.courseId)?.reason ?? ''), resultFor(run1, young.courseId));
  ok('cron, switch on: an old course (no CourseSetup) is chased the old way (no linked inquiry → not due)', resultFor(run1, oldC.courseId)?.reason === 'no linked inquiry' && !sent.some(s => s.to === MAIL('chase-old')), resultFor(run1, oldC.courseId));

  sent.length = 0;
  const run2 = await chase();
  ok('cron: a second run within 24 hours sends nothing', resultFor(run2, due.courseId)?.sent === false && resultFor(run2, due.courseId)?.reason === 'sent today' && !sent.some(s => s.to === MAIL('chase-due')) && (await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: due.courseId } })).reminderCount === 1, resultFor(run2, due.courseId));
  // Admin's own press shares the same 24-hour slot.
  await prisma.courseSetup.update({ where: { courseId: due.courseId }, data: { lastReminderAt: new Date(Date.now() - 2 * DAY), startedAt: new Date(Date.now() - 4 * DAY) } });
  const run3 = await chase();
  ok('cron: past 24 hours but before the next threshold (day 7) still waits', resultFor(run3, due.courseId)?.sent === false && /^not due/.test(resultFor(run3, due.courseId)?.reason ?? ''), resultFor(run3, due.courseId));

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

  await cleanup();
  await prisma.$disconnect();
  if (failed) { console.error(`\n${failed} FAILED`); process.exit(1); }
  console.log('\nAll passed');
})().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });
