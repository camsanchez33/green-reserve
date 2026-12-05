// Race review of PR 635 (owner email change, Cam 2026-12-05): two sign-in writes that ran on a row read before an
// admin's sign-in email change (lib/owner-email-change), which ends every session and clears any sign-in code.
//  1. Settings -> change password (POST /api/operator/change-password) writes only while the row still carries the
//     sessionVersion its session was checked against. Racing a held live email change (or a held write that ends every
//     session) it answers 401 with no cookie, the password is unchanged, the old cookie is dead, a securityEvent is
//     written; on its own it still works (fresh cookie lives, old one dies).
//  2. A sign-in code (lib/two-factor issueTwoFactorCode) is written only while the row still carries the email the
//     caller read, and sent only when that write landed: issued from a stale row it throws AccountChangedError, stores
//     nothing and emails nothing. Through the real routes, a password sign-in (POST /api/auth/login) or a resend
//     (POST /api/auth/2fa/resend) racing a held change answers 401 with nothing sent and a securityEvent written; the
//     login answer is the same "Invalid credentials" an unknown email gets. On their own both still send the code.
// Held-transaction style (scripts/owner-email-change-db-test.ts): the change is paused mid-transaction by holding the
// inquiry row it writes after the owner and the links. Real database; Resend is stubbed (every email is captured).
// Run: npx tsx scripts/signin-races-db-test.ts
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
type Sent = { to: string | string[]; subject: string; text: string };
const sent: Sent[] = [];
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('resend').Resend = class { emails = { send: async (o: Sent) => { sent.push(o); return { data: { id: 'stub' }, error: null }; } }; };

import bcrypt from 'bcryptjs';
import { NextRequest } from 'next/server';
import { prisma } from '../src/lib/prisma';
import { signToken, signPendingTwoFactorToken } from '../src/lib/auth';
import { resolveDashboardSession } from '../src/lib/session';
import { recipientHasPassword } from '../src/lib/setup-link';
import { changeOwnerEmail } from '../src/lib/owner-email-change';
import { issueTwoFactorCode, AccountChangedError } from '../src/lib/two-factor';
import { POST as changePw } from '../src/app/api/operator/change-password/route';
import { POST as loginPOST } from '../src/app/api/auth/login/route';
import { POST as resendPOST } from '../src/app/api/auth/2fa/resend/route';

const TAG = 'signinraces';
const OLD_PW = 'Old-Horse-9-Battery';
const NEW_PW = 'Correct-Horse-9-Battery';
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
let n = 0;
const ip = () => `198.51.91.${(n % 250) + 1}`;
const post = (url: string, body: unknown, cookie?: string) => new NextRequest(url, { method: 'POST', body: JSON.stringify(body),
  headers: { 'content-type': 'application/json', 'user-agent': 'test-browser', 'x-real-ip': ip(), ...(cookie ? { cookie } : {}) } });
// lib/email strips `meta` before Resend; the code email is the only one these paths send to the owner.
const codeMails = (to: string) => sent.filter(s => (Array.isArray(s.to) ? s.to.includes(to) : s.to === to));

async function cleanup() {
  const inqs = await prisma.courseInquiry.findMany({ where: { courseName: { startsWith: TAG } }, select: { id: true } });
  await prisma.inquiryStatusEvent.deleteMany({ where: { inquiryId: { in: inqs.map(i => i.id) } } });
  await prisma.courseContact.deleteMany({ where: { inquiryId: { in: inqs.map(i => i.id) } } });
  await prisma.courseInquiry.deleteMany({ where: { id: { in: inqs.map(i => i.id) } } });
  const courses = await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } });
  await prisma.sentMessage.deleteMany({ where: { OR: [{ courseId: { in: courses.map(c => c.id) } }, { to: { startsWith: TAG } }] } }).catch(() => {});
  await prisma.course.deleteMany({ where: { id: { in: courses.map(c => c.id) } } });
  await prisma.securityEvent.deleteMany({ where: { OR: [{ email: { startsWith: TAG } }, { userAgent: 'test-browser' }] } }).catch(() => {});
  await prisma.rateLimit.deleteMany({ where: { OR: [{ key: { startsWith: 'change-pw:' } }, { key: { startsWith: '2fa-' } }, { key: { startsWith: 'login:' } }, { key: { startsWith: 'secev:' } }] } }).catch(() => {});
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

/** An owner with a password, a course and the inquiry it was built from. `signedIn` = they have signed in before (a (b) change). */
async function mk(signedIn: boolean) {
  n++;
  const email = `${TAG}+old${n}-${Date.now()}@t.local`;
  const op = await prisma.courseOperator.create({ data: { email, password: await bcrypt.hash(OLD_PW, 4), name: 'Race Owner', emailVerified: false,
    onboardingStep: signedIn ? 3 : 0, lastLoginAt: signedIn ? new Date() : null, twoFactorMethod: 'email',
    course: { create: { slug: `${TAG}-${n}-${Date.now()}`, name: `${TAG} course ${n}`, city: 'T', state: 'VT', active: false, liveStatus: 'draft', setup: { create: {} } } } },
    include: { course: { select: { id: true } } } });
  const courseId = op.course[0].id;
  const inq = await prisma.courseInquiry.create({ data: { contactName: 'R', email, courseName: `${TAG} course ${n}`, contactTitle: 'Owner', phone: '', address: '', zipCode: '', courseType: 'public', city: 'T', state: 'VT', status: 'building', builtCourseId: courseId } });
  return { op, courseId, inqId: inq.id, newEmail: `${TAG}+new${n}-${Date.now()}@t.local` };
}

/** The email change, paused mid-transaction (after its link and owner locks and its owner write, before commit). */
async function heldChange(o: Awaited<ReturnType<typeof mk>>) {
  let release!: () => void; const hold = new Promise<void>(r => { release = r; });
  let locked!: () => void; const got = new Promise<void>(r => { locked = r; });
  const holder = prisma.$transaction(async tx => { await tx.$queryRaw`SELECT 1 FROM "CourseInquiry" WHERE "id" = ${o.inqId} FOR UPDATE`; locked(); await hold; }, { timeout: 30_000 });
  await got;
  const live = await recipientHasPassword(o.courseId, { operatorId: o.op.id });
  const change = changeOwnerEmail({ courseId: o.courseId, operatorId: o.op.id, email: o.newEmail, live, actorName: `${TAG} test` });
  await sleep(400);
  return { change, release: async () => { release(); await holder; return change; } };
}

async function eventWith(detail: string) {
  return prisma.securityEvent.count({ where: { detail, userAgent: 'test-browser' } });
}

(async () => {
  await cleanup();

  // ---------- 1. change password ----------
  {
    // Baseline: on its own it still works.
    const o = await mk(true);
    const oldCookie = await signToken({ operatorId: o.op.id, email: o.op.email, sv: 0 });
    jar = { gr_operator: oldCookie };
    const res = await changePw(post('http://localhost/api/operator/change-password', { currentPassword: OLD_PW, newPassword: NEW_PW }));
    const fresh = res.cookies.get('gr_operator')?.value ?? '';
    jar = { gr_operator: oldCookie }; const oldLives = (await resolveDashboardSession()) !== null;
    jar = { gr_operator: fresh }; const freshLives = !!fresh && (await resolveDashboardSession()) !== null;
    const row = await prisma.courseOperator.findUniqueOrThrow({ where: { id: o.op.id } });
    ok('1a change password alone: 200, fresh cookie lives, old cookie dies, sessionVersion 1, new password set',
      res.status === 200 && freshLives && !oldLives && row.sessionVersion === 1 && await bcrypt.compare(NEW_PW, row.password), { status: res.status, freshLives, oldLives, sv: row.sessionVersion });
  }
  {
    // Racing a held live (b) email change.
    const o = await mk(true);
    const oldCookie = await signToken({ operatorId: o.op.id, email: o.op.email, sv: 0 });
    jar = { gr_operator: oldCookie };
    const h = await heldChange(o);
    const pwP = changePw(post('http://localhost/api/operator/change-password', { currentPassword: OLD_PW, newPassword: NEW_PW }));
    await sleep(1200);
    const r = await h.release(); const res = await pwP;
    const body = await res.json().catch(() => ({}));
    const fresh = res.cookies.get('gr_operator')?.value ?? '';
    jar = { gr_operator: oldCookie }; const oldLives = (await resolveDashboardSession()) !== null;
    const row = await prisma.courseOperator.findUniqueOrThrow({ where: { id: o.op.id } });
    ok('1b racing a held email change: the change lands (sessionVersion 1, new email)', r.ok && row.email === o.newEmail && row.sessionVersion === 1, { r, sv: row.sessionVersion });
    ok('1b ...and change password answers 401 with no cookie, the password unchanged, the old cookie dead',
      res.status === 401 && !fresh && await bcrypt.compare(OLD_PW, row.password) && !oldLives, { status: res.status, body, fresh: !!fresh, oldLives });
    ok('1b ...and a securityEvent says so', await eventWith('change password, session ended meanwhile') === 1);
  }
  {
    // Racing a held write that ends every session (a reset, another device's password change): the conditional write
    // re-reads the committed row and misses.
    const o = await mk(true);
    const oldCookie = await signToken({ operatorId: o.op.id, email: o.op.email, sv: 0 });
    jar = { gr_operator: oldCookie };
    let release!: () => void; const hold = new Promise<void>(r => { release = r; });
    let locked!: () => void; const got = new Promise<void>(r => { locked = r; });
    const holder = prisma.$transaction(async tx => {
      await tx.courseOperator.update({ where: { id: o.op.id }, data: { sessionVersion: { increment: 1 } } }); locked(); await hold;
    }, { timeout: 30_000 });
    await got;
    const pwP = changePw(post('http://localhost/api/operator/change-password', { currentPassword: OLD_PW, newPassword: NEW_PW }));
    await sleep(1200); release(); await holder;
    const res = await pwP;
    const row = await prisma.courseOperator.findUniqueOrThrow({ where: { id: o.op.id } });
    ok('1c racing a held session-ending write: 401, no cookie, password unchanged, sessionVersion 1 (not 2)',
      res.status === 401 && !res.cookies.get('gr_operator')?.value && await bcrypt.compare(OLD_PW, row.password) && row.sessionVersion === 1, { status: res.status, sv: row.sessionVersion });
  }

  // ---------- 2. sign-in codes ----------
  {
    // Baseline: issued from a current row, the code is stored and emailed.
    const o = await mk(false);
    const before = codeMails(o.op.email).length;
    const r = await issueTwoFactorCode(o.op);
    const row = await prisma.courseOperator.findUniqueOrThrow({ where: { id: o.op.id } });
    ok('2a a code from a current row is stored (email:) and emailed once', r.method === 'email' && !!row.twoFactorCode?.startsWith('email:') && codeMails(o.op.email).length === before + 1);
  }
  {
    // A row read before a committed change.
    const o = await mk(false);
    const r = await changeOwnerEmail({ courseId: o.courseId, operatorId: o.op.id, email: o.newEmail, live: false, actorName: `${TAG} test` });
    const before = sent.length;
    let threw: unknown = null;
    try { await issueTwoFactorCode(o.op); } catch (e) { threw = e; }
    const row = await prisma.courseOperator.findUniqueOrThrow({ where: { id: o.op.id } });
    ok('2b issued from a row read before the change: AccountChangedError, nothing stored, nothing sent',
      r.ok && threw instanceof AccountChangedError && row.twoFactorCode === null && sent.length === before, { r, threw: String(threw), code: row.twoFactorCode, sent: sent.length - before });
  }
  {
    // Racing a held change: the code write waits on the owner row, then misses.
    const o = await mk(false);
    const before = sent.length;
    const h = await heldChange(o);
    const p = issueTwoFactorCode(o.op).then(() => null, (e: unknown) => e);
    await sleep(800);
    const r = await h.release(); const threw = await p;
    const row = await prisma.courseOperator.findUniqueOrThrow({ where: { id: o.op.id } });
    ok('2c racing a held change: the change lands, the code write misses (AccountChangedError), nothing stored or sent, the new email unconfirmed',
      r.ok && threw instanceof AccountChangedError && row.twoFactorCode === null && sent.length === before && row.emailVerified === false, { r, threw: String(threw), code: row.twoFactorCode, sent: sent.length - before });
  }
  {
    // The real login route: on its own it sends the code ...
    const o = await mk(true);
    const res = await loginPOST(post('http://localhost/api/auth/login', { email: o.op.email, password: OLD_PW }));
    ok('2d login alone: 200 to the 2FA page, the code emailed to the account address', res.status === 200 && codeMails(o.op.email).length === 1, { status: res.status });
  }
  {
    // ... and racing a held change it answers as an unknown email would, with nothing sent.
    const o = await mk(true);
    const before = sent.length;
    const h = await heldChange(o);
    const p = loginPOST(post('http://localhost/api/auth/login', { email: o.op.email, password: OLD_PW }));
    await sleep(1500);
    const r = await h.release(); const res = await p;
    const body = await res.json().catch(() => ({})) as { error?: string };
    const unknown = await loginPOST(post('http://localhost/api/auth/login', { email: `${TAG}+nobody${n}@t.local`, password: OLD_PW }));
    const unknownBody = await unknown.json().catch(() => ({})) as { error?: string };
    const row = await prisma.courseOperator.findUniqueOrThrow({ where: { id: o.op.id } });
    ok('2e login racing a held change: the change lands; login 401 "Invalid credentials", no pending cookie, no code stored or sent',
      r.ok && res.status === 401 && body.error === 'Invalid credentials' && !res.cookies.get('gr_2fa_pending')?.value && row.twoFactorCode === null && sent.length === before,
      { r, status: res.status, body, code: row.twoFactorCode, sent: sent.length - before });
    ok('2e ...the same answer an unknown email gets', unknown.status === res.status && unknownBody.error === body.error, { unknown: unknown.status, unknownBody });
    ok('2e ...and a securityEvent says so', await eventWith('owner login, sign-in email changed meanwhile') === 1);
  }
  {
    // The resend route: on its own it sends; racing a held change it sends nothing and asks for a fresh sign-in.
    const o = await mk(true);
    const pending = await signPendingTwoFactorToken({ operatorId: o.op.id });
    const ok1 = await resendPOST(post('http://localhost/api/auth/2fa/resend?method=email', {}, `gr_2fa_pending=${pending}`));
    ok('2f resend alone: 200, the code emailed to the account address', ok1.status === 200 && codeMails(o.op.email).length === 1, { status: ok1.status });
    const before = sent.length;
    const h = await heldChange(o);
    const p = resendPOST(post('http://localhost/api/auth/2fa/resend?method=email', {}, `gr_2fa_pending=${pending}`));
    await sleep(1200);
    const r = await h.release(); const res = await p;
    const row = await prisma.courseOperator.findUniqueOrThrow({ where: { id: o.op.id } });
    ok('2f resend racing a held change: 401, no code stored or sent', r.ok && res.status === 401 && row.twoFactorCode === null && sent.length === before, { r, status: res.status, sent: sent.length - before });
    ok('2f ...and a securityEvent says so', await eventWith('resend sign-in code, sign-in email changed meanwhile') === 1);
  }

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); await prisma.$disconnect(); process.exit(1); });
