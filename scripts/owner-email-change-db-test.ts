// Cam 2026-12-05: admin changes a course owner's email from the onboarding card (POST /api/admin/course-setup
// { action: 'change_owner_email' }, lib/owner-email-change).
//  (a) before they have a password: manager and up; a support login is refused; a bad, unchanged or taken address
//      (another owner, a staff login, an admin) is refused with plain words; on success the email (trimmed, lower
//      case) changes, every unused setup link stops working, the inquiry's contact email and its contact row follow,
//      a timeline row, securityEvent('account_email_changed') and an audit row are written, nothing is emailed and
//      no session is touched; the resend then sends the setup link to the new address.
//  (b) once they sign in: a manager is refused (owner only), the owner without a recent step-up gets step_up, without
//      a reason gets reason_required, an address in use is refused; on success every session ends (their old
//      dashboard cookie stops working), unused links stop working, both addresses are emailed the notice, and the
//      security event and an audit row with the reason are written.
//  Races (final review 2026-12-05): a setup link being used while a manager-level (a) change runs never lets the
//  change land on a now-live owner whose session survives. A held transaction doing useSetupLink's writes makes the
//  change wait and then answer 409 with nothing changed; 50 rounds of the real useSetupLink against the change, at
//  swept offsets, slip 0 times.
// Real database; Resend is stubbed (every email is captured, nothing is sent).
// Run: npx tsx scripts/owner-email-change-db-test.ts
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
type Sent = { to: string; subject: string; html: string; text: string; from: string };
const sent: Sent[] = [];
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('resend').Resend = class { emails = { send: async (o: Sent) => { sent.push(o); return { data: { id: 'stub' }, error: null }; } }; };

import { prisma } from '../src/lib/prisma';
import { signAdminToken } from '../src/lib/admin-session';
import { signOwnerToken } from '../src/lib/owner-session';
import { signToken } from '../src/lib/auth';
import { resolveDashboardSession } from '../src/lib/session';
import { setupV2Switch } from '../src/lib/onboarding-switch';
import { redeemSetupLink, useSetupLink, issueSetupLinkV2 } from '../src/lib/setup-link';
import { codeVerifiedCookie } from './setup-code-helper';
import { ADMIN_EMAIL } from '../src/lib/contact';
import { POST as setupPOST } from '../src/app/api/admin/course-setup/route';
import { changeOwnerEmail, OWNER_EMAIL_WORDS } from '../src/lib/owner-email-change';

const TAG = 'owneremailchg';
const MAIL = (n: string) => `${TAG}+${n}@t.local`;
const PW = 'Correct-Horse-9-Battery';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
let ipN = 0;
const req = () => new Request('http://localhost/setup', { headers: { 'x-real-ip': `198.51.77.${(ipN++ % 250) + 1}`, 'user-agent': 'test-browser' } });
// SETUP-LINK-CODE (2026-12-07): from the browser that already typed the link's emailed code.
const vreq = async (token: string) => new Request('http://localhost/setup', { headers: { 'x-real-ip': `198.51.77.${(ipN++ % 250) + 1}`, 'user-agent': 'test-browser', cookie: await codeVerifiedCookie(token) } });
const post = (body: unknown) => setupPOST(new NextRequest('http://localhost/api/admin/course-setup', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'user-agent': 'test-browser' } }), undefined as never);
const call = async (body: unknown) => { const r = await post(body); return { status: r.status, j: await r.json().catch(() => ({})) as Record<string, unknown> }; };
const tokenIn = (s: Sent | undefined) => (s?.text.match(/setup\?t=([A-Za-z0-9_-]{43})/) ?? [])[1] ?? '';

async function cleanup() {
  const courses = await prisma.course.findMany({ where: { OR: [{ name: { startsWith: TAG } }, { slug: { startsWith: TAG } }] }, select: { id: true } });
  const ids = courses.map(c => c.id);
  const inqs = await prisma.courseInquiry.findMany({ where: { courseName: { startsWith: TAG } }, select: { id: true } });
  await prisma.inquiryStatusEvent.deleteMany({ where: { inquiryId: { in: inqs.map(i => i.id) } } });
  await prisma.courseContact.deleteMany({ where: { inquiryId: { in: inqs.map(i => i.id) } } });
  await prisma.courseInquiry.deleteMany({ where: { id: { in: inqs.map(i => i.id) } } });
  await prisma.securityEvent.deleteMany({ where: { OR: [{ email: { startsWith: TAG } }, { userAgent: 'test-browser' }] } }).catch(() => {});
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'setup-link:' } } }).catch(() => {});
  await prisma.sentMessage.deleteMany({ where: { OR: [{ courseId: { in: ids } }, { to: { startsWith: TAG } }] } }).catch(() => {});
  await prisma.adminAuditLog.deleteMany({ where: { actorName: { startsWith: TAG } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.ownerSession.deleteMany({ where: { admin: { email: { startsWith: TAG } } } });
  await prisma.ownerDevice.deleteMany({ where: { admin: { email: { startsWith: TAG } } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
}

(async () => {
  await cleanup();
  setupV2Switch.isOn = () => true;
  const mk = (role: string) => prisma.adminUser.create({ data: { name: `${TAG} ${role}`, email: MAIL(`admin-${role}`), passwordHash: 'x', role, active: true } });
  const [manager, support, owner] = [await mk('manager'), await mk('support'), await mk('owner')];
  const asManager = async () => { jar = { admin_session: await signAdminToken({ adminId: manager.id, email: manager.email, name: manager.name, role: 'manager', mfa: true, sv: 0 }) }; };
  const asSupport = async () => { jar = { admin_session: await signAdminToken({ adminId: support.id, email: support.email, name: support.name, role: 'support', mfa: true, sv: 0 }) }; };
  const device = await prisma.ownerDevice.create({ data: { adminId: owner.id, tokenHash: `${TAG}-dev`, approvedAt: new Date() } });
  const asOwner = async (stepUpAt: Date | null) => {
    const s = await prisma.ownerSession.create({ data: { adminId: owner.id, deviceId: device.id, method: 'passkey', expiresAt: new Date(Date.now() + 3600_000), stepUpAt } });
    jar = { gr_owner: await signOwnerToken(s.id, owner.id, s.expiresAt) };
  };

  // A course from an inquiry, its owner at the inquiry's email, a contact row with the same email.
  await asManager();
  const inquiry = await prisma.courseInquiry.create({ data: { contactName: 'Jo Park', email: MAIL('owner'), courseName: `${TAG} Pine Hollow`, contactTitle: 'Owner', phone: '', address: '', zipCode: '', courseType: 'public', city: 'Hollow', state: 'VT', status: 'in_review' } });
  await prisma.courseContact.create({ data: { inquiryId: inquiry.id, name: 'Jo Park', role: 'Owner', email: MAIL('owner'), sortOrder: 0 } });
  sent.length = 0;
  const made = await call({ action: 'create_and_send', inquiryId: inquiry.id });
  const courseId = String(made.j.courseId);
  const firstToken = tokenIn(sent[0]);
  ok('setup: the course is made and the first link emailed to the old address', made.status === 200 && sent.length === 1 && sent[0].to === MAIL('owner') && !!firstToken, made);
  const other = await call({ action: 'create_and_send', courseName: `${TAG} Other`, city: 'Town', state: 'NY', ownerName: 'Other Owner', ownerEmail: MAIL('other') });
  await prisma.courseStaff.create({ data: { courseId: String(other.j.courseId), email: MAIL('staffer'), password: 'x', name: 'Sam Staff' } });
  const op0 = await prisma.courseOperator.findFirstOrThrow({ where: { email: MAIL('owner') } });

  // ---------- (a) before a password ----------
  jar = {};
  ok('(a) signed out: 401', (await call({ action: 'change_owner_email', courseId, email: MAIL('new') })).status === 401);
  await asSupport();
  ok('(a) a support login is refused (manager and up)', (await call({ action: 'change_owner_email', courseId, email: MAIL('new') })).status === 403);
  await asManager();
  const bad = await call({ action: 'change_owner_email', courseId, email: 'not-an-email' });
  ok('(a) a bad address: 400 in plain words', bad.status === 400 && bad.j.error === 'That email doesn’t look right.', bad);
  const same = await call({ action: 'change_owner_email', courseId, email: ` ${MAIL('owner').toUpperCase()} ` });
  ok('(a) the same address (any case): 400', same.status === 400 && /already the owner’s email/.test(String(same.j.error)), same);
  const takenOp = await call({ action: 'change_owner_email', courseId, email: MAIL('other').toUpperCase() });
  ok('(a) another owner’s address: 409, says so', takenOp.status === 409 && /another course owner/.test(String(takenOp.j.error)), takenOp);
  const takenStaff = await call({ action: 'change_owner_email', courseId, email: MAIL('staffer') });
  ok('(a) a staff login’s address: 409, says so', takenStaff.status === 409 && /as staff/.test(String(takenStaff.j.error)), takenStaff);
  const takenAdmin = await call({ action: 'change_owner_email', courseId, email: MAIL('admin-support') });
  ok('(a) an admin’s address: 409, says so', takenAdmin.status === 409 && /admin login/.test(String(takenAdmin.j.error)), takenAdmin);
  ok('(a) …none of the refusals changed anything', (await prisma.courseOperator.findUniqueOrThrow({ where: { id: op0.id } })).email === MAIL('owner'));

  sent.length = 0;
  const a = await call({ action: 'change_owner_email', courseId, email: `  ${MAIL('New')}  ` });
  const opA = await prisma.courseOperator.findUniqueOrThrow({ where: { id: op0.id } });
  ok('(a) changes it: trimmed and lower case, not live, offers the link', a.status === 200 && a.j.email === MAIL('new') && a.j.live === false && a.j.canSendLink === true && opA.email === MAIL('new'), a);
  ok('(a) …the unused setup link stopped working', a.j.revoked === 1 && (await prisma.setupLink.count({ where: { operatorId: op0.id, usedAt: null, revokedAt: null } })) === 0);
  ok('(a) …the old link is refused when opened', !(await redeemSetupLink(req(), firstToken)).ok);
  ok('(a) …every session ended anyway (sessionVersion bumped), the new address unconfirmed', opA.sessionVersion === op0.sessionVersion + 1 && !opA.emailVerified);
  ok('(a) …nothing was emailed', sent.length === 0, sent.map(s => s.to));
  const inqA = await prisma.courseInquiry.findUniqueOrThrow({ where: { id: inquiry.id }, include: { contacts: true, events: true } });
  ok('(a) …the inquiry’s contact email and its contact row follow', inqA.email === MAIL('new') && inqA.contacts.every(c => c.email === MAIL('new')));
  ok('(a) …a timeline row with no address in it', inqA.events.some(e => e.actorName === `Owner’s email corrected by ${TAG} manager` && e.fromStatus === e.toStatus));
  ok('(a) …securityEvent account_email_changed', (await prisma.securityEvent.count({ where: { kind: 'account_email_changed', accountId: op0.id, surface: 'course', email: MAIL('new') } })) === 1);
  const auditA = await prisma.adminAuditLog.findFirst({ where: { action: 'setup_owner_email', courseId, adminId: manager.id } });
  ok('(a) …an audit row, old and new email', !!auditA && (auditA.before as { email?: string })?.email === MAIL('owner') && (auditA.after as { email?: string })?.email === MAIL('new'), auditA);

  sent.length = 0;
  const rs = await call({ action: 'resend', courseId });
  const newToken = tokenIn(sent[0]);
  ok('(a) Send a setup link to the new address: it goes to the new address', rs.status === 200 && rs.j.sentTo === MAIL('new') && sent.length === 1 && sent[0].to === MAIL('new') && !!newToken, rs);

  // ---------- (b) a live login ----------
  const used = await useSetupLink(await vreq(newToken), newToken, PW);
  ok('(b) setup: the owner sets a password with the new link and is signed in', used.ok && used.signedIn, used);
  const opB0 = await prisma.courseOperator.findUniqueOrThrow({ where: { id: op0.id } });
  jar = { gr_operator: await signToken({ operatorId: op0.id, email: opB0.email, sv: opB0.sessionVersion }) };
  ok('(b) setup: their dashboard cookie works', (await resolveDashboardSession()) !== null);
  const dashCookie = jar.gr_operator;
  // An unused link (as if a resend raced the change), so the change has one to stop.
  await issueSetupLinkV2(courseId, { operatorId: op0.id }, { sentBy: manager.id });

  await asManager();
  const mgr = await call({ action: 'change_owner_email', courseId, email: MAIL('newer'), reason: 'typo fix' });
  ok('(b) a manager is refused: owner only, in words', mgr.status === 403 && mgr.j.code === 'owner_only' && /Only the owner/.test(String(mgr.j.error)), mgr);
  await asOwner(new Date(Date.now() - 10 * 60_000));
  const stale = await call({ action: 'change_owner_email', courseId, email: MAIL('newer'), reason: 'they lost the inbox' });
  ok('(b) the owner with no recent step-up: 403 step_up', stale.status === 403 && stale.j.code === 'step_up', stale);
  await asOwner(new Date());
  const noWhy = await call({ action: 'change_owner_email', courseId, email: MAIL('newer') });
  ok('(b) no reason: 400 reason_required', noWhy.status === 400 && noWhy.j.code === 'reason_required', noWhy);
  const takenB = await call({ action: 'change_owner_email', courseId, email: MAIL('staffer'), reason: 'they lost the inbox' });
  ok('(b) an address in use: 409', takenB.status === 409, takenB);
  ok('(b) …nothing changed by any refusal', (await prisma.courseOperator.findUniqueOrThrow({ where: { id: op0.id } })).sessionVersion === opB0.sessionVersion && (await prisma.courseOperator.findUniqueOrThrow({ where: { id: op0.id } })).email === MAIL('new'));

  sent.length = 0;
  const b = await call({ action: 'change_owner_email', courseId, email: MAIL('newer'), reason: 'they lost the inbox' });
  const opB = await prisma.courseOperator.findUniqueOrThrow({ where: { id: op0.id } });
  ok('(b) the owner with step-up and a reason changes it', b.status === 200 && b.j.live === true && b.j.canSendLink === false && opB.email === MAIL('newer'), b);
  ok('(b) …every session ended (sessionVersion bumped)', opB.sessionVersion === opB0.sessionVersion + 1);
  jar = { gr_operator: dashCookie };
  ok('(b) …their old dashboard cookie no longer works', (await resolveDashboardSession()) === null);
  ok('(b) …unused setup links stopped working', b.j.revoked === 1 && (await prisma.setupLink.count({ where: { operatorId: op0.id, usedAt: null, revokedAt: null } })) === 0);
  const notice = (to: string) => sent.find(s => s.to === to);
  ok('(b) …both the old and the new address got the notice', !!notice(MAIL('new')) && !!notice(MAIL('newer')) && sent.length === 2 && JSON.stringify(b.j.notified) === JSON.stringify({ old: true, new: true }), sent.map(s => s.to));
  ok('(b) …from admin@ (a reply reaches Cam), naming the course and GreenReserve', sent.every(s => s.from.includes(ADMIN_EMAIL) && s.text.includes(`The sign-in email for ${TAG} Pine Hollow was changed by GreenReserve on`) && s.text.includes('If this wasn’t expected, reply to this email.')));
  ok('(b) …securityEvent account_email_changed', (await prisma.securityEvent.count({ where: { kind: 'account_email_changed', accountId: op0.id, email: MAIL('newer') } })) === 1);
  const auditB = await prisma.adminAuditLog.findFirst({ where: { action: 'owner_sign_in_email', courseId, adminId: owner.id } });
  ok('(b) …an audit row with the reason', !!auditB && auditB.reason === 'they lost the inbox' && (auditB.after as { sessionsEnded?: boolean })?.sessionsEnded === true, auditB);
  const inqB = await prisma.courseInquiry.findUniqueOrThrow({ where: { id: inquiry.id }, include: { contacts: true } });
  ok('(b) …the inquiry contact follows again', inqB.email === MAIL('newer') && inqB.contacts.every(c => c.email === MAIL('newer')));

  // ---------- Races: a setup link used at the same moment as an (a) change ----------
  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
  let rn = 0;
  const fresh = async () => {
    rn++;
    const op = await prisma.courseOperator.create({ data: { email: MAIL(`race${rn}`), password: 'x', name: 'Race Owner', emailVerified: false, onboardingStep: 0,
      course: { create: { slug: `${TAG}-race-${rn}-${Date.now()}`, name: `${TAG} race ${rn}`, city: 'T', state: 'VT', active: false, liveStatus: 'draft', setup: { create: {} } } } }, include: { course: { select: { id: true } } } });
    const link = await issueSetupLinkV2(op.course[0].id, { operatorId: op.id });
    return { op, courseId: op.course[0].id, linkId: link.linkId, token: new URL(link.url).searchParams.get('t')! };
  };
  {
    // Deterministic: useSetupLink's two writes are made and held open while the change starts.
    const { op, courseId, linkId } = await fresh();
    const now = new Date();
    let release!: () => void; const hold = new Promise<void>(r => { release = r; });
    let started!: () => void; const wrote = new Promise<void>(r => { started = r; });
    const useTx = prisma.$transaction(async tx => {
      const claim = await tx.setupLink.updateMany({ where: { id: linkId, usedAt: null, revokedAt: null, expiresAt: { gt: now } }, data: { usedAt: now, openedAt: now } });
      if (claim.count !== 1) throw new Error('claim failed');
      await tx.courseOperator.update({ where: { id: op.id }, data: { password: 'owners-own-hash', sessionVersion: { increment: 1 }, emailVerified: true, lastLoginAt: now } });
      started();
      await hold;
    }, { timeout: 20_000 });
    await wrote;
    const changeP = changeOwnerEmail({ courseId, operatorId: op.id, email: MAIL(`race-new${rn}`), live: false, actorName: `${TAG} manager` });
    await sleep(500);
    release(); await useTx;
    const r = await changeP;
    const after = await prisma.courseOperator.findUniqueOrThrow({ where: { id: op.id } });
    ok('race: a held link use makes the (a) change answer 409 reload', !r.ok && r.status === 409 && r.error === OWNER_EMAIL_WORDS.raced, r);
    ok('race: …and nothing changed (email, session, the used link)', after.email === op.email && after.sessionVersion === op.sessionVersion + 1 && !!(await prisma.setupLink.findUniqueOrThrow({ where: { id: linkId } })).usedAt);
  }
  {
    // 50 rounds of the real useSetupLink against the change, the change starting at swept offsets.
    let slips = 0, deadlocks = 0; const outcomes: Record<string, number> = {};
    for (let i = 0; i < 50; i++) {
      const { op, courseId, token } = await fresh();
      const d = (i % 25) * 20;
      const verified = await vreq(token);
      const [u, c] = await Promise.all([
        useSetupLink(verified, token, PW).catch(e => ({ ok: false as const, threw: String((e as { code?: string })?.code ?? e) })),
        sleep(d).then(() => changeOwnerEmail({ courseId, operatorId: op.id, email: MAIL(`loop-new${i}-${rn}`), live: false, actorName: `${TAG} manager` })).catch(e => ({ ok: false as const, threw: String((e as { code?: string })?.code ?? e) })),
      ]);
      const after = await prisma.courseOperator.findUniqueOrThrow({ where: { id: op.id } });
      const session = u.ok && 'session' in u && u.session;
      jar = session ? { gr_operator: session } : {};
      const sessionLives = !!session && (await resolveDashboardSession()) !== null;
      if (after.email !== op.email && !!after.lastLoginAt && sessionLives) slips++;
      if ('threw' in u || 'threw' in c) deadlocks++;
      const key = `use:${u.ok ? 'ok' : 'no'} change:${c.ok ? 'ok' : 'threw' in c ? 'threw' : c.status}`;
      outcomes[key] = (outcomes[key] ?? 0) + 1;
    }
    console.log('race loop outcomes:', JSON.stringify(outcomes));
    ok('race: 50 rounds, 0 slips (a manager-level change never lands on a signed-in owner whose session survives)', slips === 0, { slips });
    ok('race: …and never both: the link use and the (a) change never both succeed', !outcomes['use:ok change:ok'], outcomes);
    ok('race: …and nothing threw (no deadlock between the change and the link use)', deadlocks === 0, { deadlocks, outcomes });
    // Which side wins each round depends on CPU speed (one bcrypt hash), so the mix is logged above, not asserted.
  }

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
