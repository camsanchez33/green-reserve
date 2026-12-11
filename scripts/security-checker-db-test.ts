// SECURITY-CHECKER (Cam 2026-11-17, lanes/admin.md "Security"; built 2026-12-11) — against a database:
//   - the allowlist: only block_address, lock_account and open_bug_report can run; anything else is refused before
//     any write, and the checker's code writes nothing but its own tables and a login's lockoutUntil;
//   - the rules: 20 failures from one address blocks it (19 doesn't; an address that signs in fine is never
//     blocked); a password that works with a failing second step locks that login and asks about signing out; the
//     owner is never locked; a new owner device and a new error become incidents; test courses are never named;
//   - Undo: lifts a block, puts a lock back as it was (and leaves a lock that changed since), closes a bug report,
//     once only; an expired step can't be undone;
//   - Approve / Not now: recorded once, nothing else changes;
//   - gating and step-up: owner only with the sign-in's second factor; Undo, Approve and Not now ask for a FRESH one,
//     checked after the cheap refusals so a refused action never spends it;
//   - the cron route: refuses without the secret and writes nothing; runs with it; vercel.json runs it hourly;
//     7 AM / 7 PM Eastern slots run once each; the model is optional (none, failing, or inventing a number).
// Needs a database. Run: npx tsx scripts/security-checker-db-test.ts
process.env.CRON_SECRET = process.env.CRON_SECRET || 'test-cron-secret-security-checker';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.SENTRY_READ_TOKEN;
import { readFileSync } from 'fs';
import { NextRequest } from 'next/server';
import { prisma } from '../src/lib/prisma';
import { freshStepUpRequired, type AdminSession } from '../src/lib/admin-session';
import { securityEvent } from '../src/lib/security-events';
import {
  ACTION_ALLOWLIST, takeAction, addressBlocked, undoAction, undoRefusal, decideIncident, decisionRefusal, runSecurityChecker,
  checkerGate, checkerStatus, checkerCourses, checkerIncidents, checkerIncident, nextRunAt, slotOf, undoable, writeSummary, checkerFacts,
  BLOCK_HOURS, LOCK_MS, type ActionPlan,
} from '../src/lib/security-checker';
import type { SentryIssuesResult } from '../src/lib/sentry-issues';

const TAG = 'secchk';
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  if (!ok) failed++;
};
// Far from any other test's clock (other DB tests use 2031).
const T0 = new Date('2033-03-10T15:00:00Z'); // 11 AM Eastern (EDT): not a scheduled slot
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
const NO_SENTRY: SentryIssuesResult = { ok: false, reason: 'not_set_up', message: '' };
const IP = { attacker: '198.51.100.7', near: '198.51.100.8', good: '198.51.100.9' };

async function cleanup() {
  await prisma.securityIncident.deleteMany({ where: { OR: [{ detectedAt: { gte: new Date('2033-01-01T00:00:00Z') } }, { key: { contains: '198.51.100.' } }, { key: { startsWith: `error:${TAG}` } }] } });
  await prisma.securityAction.deleteMany({ where: { OR: [{ target: { startsWith: '198.51.100.' } }, { target: { startsWith: TAG } }] } });
  await prisma.securityCheckRun.deleteMany({ where: { startedAt: { gte: new Date('2033-01-01T00:00:00Z') } } });
  await prisma.securityEvent.deleteMany({ where: { OR: [{ ip: { startsWith: '198.51.100.' } }, { email: { startsWith: TAG } }, { createdAt: { gte: new Date('2033-01-01T00:00:00Z') } }] } });
  await prisma.course.deleteMany({ where: { slug: { startsWith: TAG } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.ownerSession.deleteMany({ where: { admin: { email: { startsWith: TAG } } } });
  await prisma.adminAuditLog.deleteMany({ where: { admin: { email: { startsWith: TAG } } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
}
const ev = (kind: string, surface: string, ip: string, when: Date, extra: Record<string, unknown> = {}) =>
  prisma.securityEvent.create({ data: { kind, surface, ip, email: `${TAG}@x.test`, createdAt: when, ...extra } });
const many = async (n: number, kind: string, surface: string, ip: string, when: Date, extra: Record<string, unknown> = {}) => {
  for (let i = 0; i < n; i++) await ev(kind, surface, ip, new Date(when.getTime() - i * 1000), extra);
};
const watch = (now: Date, sentry: SentryIssuesResult = NO_SENTRY) => runSecurityChecker({ now, mode: 'watch', sentry, summarize: null });

async function main() {
  await cleanup();
  const src = (f: string) => readFileSync(f, 'utf8');

  // ── The allowlist ──────────────────────────────────────────────────────────────────────────────────────────
  check('the allowlist is exactly block an address, lock a login, open a bug report', JSON.stringify([...ACTION_ALLOWLIST].sort()) === JSON.stringify(['block_address', 'lock_account', 'open_bug_report']));
  const holder = await prisma.securityIncident.create({ data: { key: `${TAG}:holder`, kind: 'test', title: 'holder', detectedAt: at(0) } });
  const before = await prisma.securityAction.count();
  for (const bad of ['sign_out', 'revoke_session', 'refund', 'change_setting', 'delete_account', 'deploy', '', undefined, null]) {
    let threw = false;
    try { await takeAction(holder.id, { type: bad, ip: IP.attacker } as unknown as ActionPlan, at(0)); } catch { threw = true; }
    check(`takeAction refuses "${String(bad)}"`, threw);
  }
  check('…and wrote nothing', (await prisma.securityAction.count()) === before);
  const lib = src('src/lib/security-checker.ts');
  const writes = [...lib.matchAll(/\b(?:prisma|tx|db)\.(\w+)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/g)].map(m => m[1]);
  const allowedWrites = new Set(['securityAction', 'securityIncident', 'securityIncidentStep', 'securityCheckRun', 'adminUser', 'courseOperator', 'courseStaff']);
  check('the checker writes only its own tables and the three login tables', writes.length > 0 && writes.every(w => allowedWrites.has(w)), [...new Set(writes)]);
  const loginWrites = [...lib.matchAll(/\b(?:db|tx|prisma)\.(adminUser|courseOperator|courseStaff)\.update(?:Many)?\(\{[^}]*\}, data: \{([^}]*)\}/g)].map(m => m[2].trim());
  check('…and on a login it changes only lockoutUntil', loginWrites.length === 6 && loginWrites.every(d => d === 'lockoutUntil: until'), loginWrites);
  check('…and it never touches money, email, texts, Stripe or sessions', !/recordMove|getResend|sendSms|stripe|sessionVersion|ownerSession\.|revokedAt/i.test(lib.replace(/\/\/.*$/gm, '').replace(/`[^`]*`/g, '').replace(/'[^']*'/g, '')));

  // ── Rules: an address guessing passwords ─────────────────────────────────────────────────────────────────────
  await many(19, 'signin_failed', 'course', IP.near, at(-5));
  check('19 failures from one address in an hour is not an incident', (await watch(at(0))).newIncidents === 0);
  await many(20, 'signin_failed', 'course', IP.attacker, at(-5));
  await many(25, 'signin_failed', 'admin', IP.good, at(-5));
  await ev('signin_ok', 'admin', IP.good, at(-60 * 24 * 3));
  const r1 = await watch(at(0));
  check('20 failures from one address is a spike run with new incidents', r1.ran && r1.trigger === 'spike:signins' && r1.newIncidents === 2, r1);
  check('…the guessing address is blocked', await addressBlocked(IP.attacker, at(1)));
  // Audit 2026-12-11: golfers' and members' wrong codes (e.g. a course's shared Wi-Fi) never block the staff doors.
  await many(30, 'signin_failed', 'member', IP.near, at(-4));
  await many(30, 'signin_failed', 'golfer', IP.near, at(-4));
  await watch(at(2));
  check('member and golfer failures never get an address blocked', !(await addressBlocked(IP.near, at(3))) && !(await prisma.securityIncident.findUnique({ where: { key: `address:${IP.near}:2033-03-10` } })));
  check('…for 24 hours, then it lapses on its own', BLOCK_HOURS === 24 && !(await addressBlocked(IP.attacker, at(24 * 60 + 1))));
  check('an address that signed in fine in the last 30 days is never blocked', !(await addressBlocked(IP.good, at(1))));
  const goodInc = await prisma.securityIncident.findUnique({ where: { key: `address:${IP.good}:2033-03-10` } });
  check('…but it is still an incident, watched', goodInc?.status === 'watching' && goodInc.kind === 'address_attack', goodInc);
  const r2 = await watch(at(5));
  check('the same finding later is the same incident: no new run, no second block', !r2.ran && r2.newIncidents === 0 && (await prisma.securityAction.count({ where: { target: IP.attacker } })) === 1, r2);
  check('the blocked address never reaches the model: titles and affected words name no address', !(await prisma.securityIncident.findMany({ where: { key: { contains: '198.51.100.' } } })).some(i => `${i.title} ${i.affected}`.includes('198.51.100.')));
  const blockAct = await prisma.securityAction.findFirstOrThrow({ where: { type: 'block_address', target: IP.attacker } });
  const blockInc = await prisma.securityIncident.findUniqueOrThrow({ where: { id: blockAct.incidentId } });
  check('…and it reads as fixed by the checker on its own', blockInc.status === 'fixed' && blockInc.fixed === 'auto', blockInc);

  // ── Rules: a known password with a failing second step ────────────────────────────────────────────────────────
  const employee = await prisma.adminUser.create({ data: { email: `${TAG}-emp@x.test`, name: 'Sam Support', passwordHash: 'x', role: 'support' } });
  const owner = await prisma.adminUser.create({ data: { email: `${TAG}-owner@x.test`, name: 'Owner Person', passwordHash: 'x', role: 'owner' } });
  await many(3, 'second_factor_failed', 'admin', '198.51.100.20', at(10), { accountId: employee.id });
  await many(3, 'second_factor_failed', 'owner', '198.51.100.21', at(10), { accountId: owner.id });
  const r3 = await watch(at(11));
  check('three wrong second factors on a login is a spike', r3.ran && r3.newIncidents === 2, r3);
  const empRow = await prisma.adminUser.findUniqueOrThrow({ where: { id: employee.id } });
  check('…the employee login is locked for the usual 15 minutes', !!empRow.lockoutUntil && empRow.lockoutUntil.getTime() === at(11).getTime() + LOCK_MS, empRow.lockoutUntil);
  const ownRow = await prisma.adminUser.findUniqueOrThrow({ where: { id: owner.id } });
  check('…the owner login is never locked', ownRow.lockoutUntil === null);
  const empInc = await prisma.securityIncident.findUniqueOrThrow({ where: { key: `account:admin:${employee.id}:2033-03-10` } });
  check('…signing out waits for an OK (it can’t be undone): needs you', empInc.status === 'needs_you' && !!empInc.proposalText && /Sign that login out/.test(empInc.proposalText), empInc);
  const status1 = await checkerStatus(at(12));
  check('the status box says Needs you and lists both items to approve', status1.state === 'needs_you' && status1.proposals.length >= 2 && status1.proposals.every(p => p.incidentId && p.text && p.button), status1.proposals);
  check('…and what the checker did, each with Undo', status1.done.length >= 2 && status1.done.every(d => d.id && d.at && d.text && d.undoable), status1.done);
  check('…and when it last ran and runs next, with what set it off', status1.lastTrigger === 'spike:signins' && !!status1.lastRunAt && !!status1.nextRunAt, status1);
  check('…with no key the AI summary is unavailable, the rules still ran', status1.aiAvailable === false && status1.summary === '');

  // ── Courses: a real course is named, a test course never is ────────────────────────────────────────────────────
  const realOp = await prisma.courseOperator.create({ data: { name: 'Real Owner', email: `${TAG}-real@x.test`, password: 'x' } });
  const testOp = await prisma.courseOperator.create({ data: { name: 'Test Owner', email: `${TAG}-test@x.test`, password: 'x' } });
  const mkCourse = (slug: string, operatorId: string, isTest: boolean) => prisma.course.create({ data: {
    name: `${TAG} ${slug}`, slug: `${TAG}-${slug}`, operatorId, address: '1 Test Dr', city: 'T', state: 'NY', zipCode: '10001', holes: 18,
    liveStatus: 'live', active: true, timezone: 'America/New_York', cancellationHours: 24, stripeAccountActive: false, isTest,
  } });
  const real = await mkCourse('real', realOp.id, false);
  const fake = await mkCourse('fake', testOp.id, true);
  await many(3, 'second_factor_failed', 'course', '198.51.100.30', at(20), { accountId: realOp.id });
  await many(3, 'second_factor_failed', 'course', '198.51.100.31', at(20), { accountId: testOp.id });
  await watch(at(21));
  const realInc = await prisma.securityIncident.findUniqueOrThrow({ where: { key: `account:operator:${realOp.id}:2033-03-10` } });
  const fakeInc = await prisma.securityIncident.findUniqueOrThrow({ where: { key: `account:operator:${testOp.id}:2033-03-10` } });
  check('an incident on a real course’s login is filed under that course', realInc.courseId === real.id);
  check('…one on a test course’s login names no course', fakeInc.courseId === null);
  check('…and both course owner logins are locked', !!(await prisma.courseOperator.findUniqueOrThrow({ where: { id: realOp.id } })).lockoutUntil);
  const courses = await checkerCourses(at(22));
  const realRow = courses.find(c => c.courseId === real.id);
  check('Your courses: the real course shows what happened, linked to its incident', realRow?.state === 'bad' && realRow.incidentId === realInc.id && !!realRow.note, realRow);
  check('…the test course is never listed', !courses.some(c => c.courseId === fake.id));
  const list = await checkerIncidents(at(22));
  check('the incident log is newest first with course names only for real courses', list.length >= 6 && list.find(i => i.id === realInc.id)?.course === real.name && list.find(i => i.id === fakeInc.id)?.course === null, list.slice(0, 3));
  const detail = await checkerIncident(realInc.id, at(22));
  check('an incident opens to its timeline, what the checker did, who, fixed? and the OK it waits for',
    !!detail && detail.timeline.length >= 3 && detail.actions.length === 1 && detail.actions[0].undoable && !!detail.affected && detail.fixed === 'open' && !!detail.proposal, detail);

  // ── Undo ───────────────────────────────────────────────────────────────────────────────────────────────────
  const actor = { adminId: owner.id, name: 'Owner Person' };
  check('before step-up: an unknown step is a 404', (await undoRefusal('nope'))?.status === 404);
  check('before step-up: a live block can be undone', (await undoRefusal(blockAct.id, at(30))) === null);
  const u1 = await undoAction(blockAct.id, actor, at(30));
  check('Undo lifts the block', u1.ok && !(await addressBlocked(IP.attacker, at(31))), u1);
  check('…once only', !(await undoAction(blockAct.id, actor, at(31))).ok && (await undoRefusal(blockAct.id, at(31)))?.status === 409);
  const afterUndo = await prisma.securityIncident.findUniqueOrThrow({ where: { id: blockInc.id }, include: { steps: true } });
  check('…the incident is no longer "fixed on its own" and its timeline says who undid it', afterUndo.fixed === 'open' && afterUndo.steps.some(s => s.step === 'Undone' && s.text.includes('Owner Person')), afterUndo);
  check('…and an undone address is not blocked again the same day', !(await watch(at(40))).newIncidents && !(await addressBlocked(IP.attacker, at(41))));
  const lockAct = await prisma.securityAction.findFirstOrThrow({ where: { type: 'lock_account', target: `admin:${employee.id}` } });
  const u2 = await undoAction(lockAct.id, actor, at(12));
  check('Undo puts a lock back as it was (none)', u2.ok && (await prisma.adminUser.findUniqueOrThrow({ where: { id: employee.id } })).lockoutUntil === null, u2);
  const opLock = await prisma.securityAction.findFirstOrThrow({ where: { type: 'lock_account', target: `operator:${realOp.id}` } });
  const personLock = at(50);
  await prisma.courseOperator.update({ where: { id: realOp.id }, data: { lockoutUntil: personLock } });
  const u3 = await undoAction(opLock.id, actor, at(22));
  check('…but a lock that changed since (wrong tries of their own) is left as it is', u3.ok && (await prisma.courseOperator.findUniqueOrThrow({ where: { id: realOp.id } })).lockoutUntil?.getTime() === personLock.getTime(), u3);
  const testLock = await prisma.securityAction.findFirstOrThrow({ where: { type: 'lock_account', target: `operator:${testOp.id}` } });
  check('a lock that already ran out can’t be undone', !undoable(testLock, at(60)) && (await undoRefusal(testLock.id, at(60)))?.status === 409);

  // ── Approve / Not now ────────────────────────────────────────────────────────────────────────────────────────
  check('before step-up: an incident with an open item can be decided', (await decisionRefusal(empInc.id)) === null);
  check('before step-up: one with nothing to approve is refused', (await decisionRefusal(blockInc.id))?.status === 409);
  const empBefore = await prisma.adminUser.findUniqueOrThrow({ where: { id: employee.id } });
  const d1 = await decideIncident(empInc.id, 'approved', actor, at(13));
  const empAfter = await prisma.adminUser.findUniqueOrThrow({ where: { id: employee.id } });
  check('Approve is recorded…', d1.ok && (await prisma.securityIncident.findUniqueOrThrow({ where: { id: empInc.id } })).decision === 'approved');
  check('…and nothing changes on its own (the login is not signed out or touched)', empAfter.sessionVersion === empBefore.sessionVersion && empAfter.active && empAfter.lockoutUntil?.getTime() === empBefore.lockoutUntil?.getTime());
  check('…once only', !(await decideIncident(empInc.id, 'declined', actor, at(14))).ok && (await decisionRefusal(empInc.id))?.status === 409);
  const ownInc = await prisma.securityIncident.findUniqueOrThrow({ where: { key: `account:admin:${owner.id}:2033-03-10` } });
  check('Not now is recorded', (await decideIncident(ownInc.id, 'declined', actor, at(15))).ok && (await prisma.securityIncident.findUniqueOrThrow({ where: { id: ownInc.id } })).decision === 'declined');
  check('a made-up decision is refused', !(await decideIncident(realInc.id, 'merge' as 'approved', actor, at(15))).ok);

  // ── Owner device and errors ──────────────────────────────────────────────────────────────────────────────────
  await ev('new_device', 'owner', '198.51.100.40', at(60), { accountId: owner.id });
  const r4 = await runSecurityChecker({ now: at(61), mode: 'watch', sources: ['owner_device'], summarize: null });
  check('a new owner device is a spike that waits for the owner', r4.trigger === 'spike:owner_device' && r4.newIncidents === 1, r4);
  const sentry: SentryIssuesResult = { ok: true, project: 'p', issues: [
    { id: `${TAG}-1`, shortId: 'GR-1', title: 'TypeError in checkout', where: '/x', level: 'error', events: 12, users: 2, firstSeen: at(30).toISOString(), lastSeen: at(60).toISOString(), link: '' },
    { id: `${TAG}-2`, shortId: 'GR-2', title: 'Old error', where: '/y', level: 'error', events: 500, users: 50, firstSeen: at(-3 * 24 * 60).toISOString(), lastSeen: at(60).toISOString(), link: '' },
    { id: `${TAG}-3`, shortId: 'GR-3', title: 'Rare error', where: '/z', level: 'error', events: 2, users: 1, firstSeen: at(30).toISOString(), lastSeen: at(60).toISOString(), link: '' },
  ] };
  const r5 = await runSecurityChecker({ now: at(62), mode: 'watch', sources: ['errors'], sentry, summarize: null });
  check('a new error hitting people is a spike with a bug report and an Approve fix item', r5.trigger === 'spike:errors' && r5.newIncidents === 1, r5);
  const bug = await prisma.securityAction.findFirst({ where: { type: 'open_bug_report', target: `${TAG}-1` } });
  const bugInc = bug && await prisma.securityIncident.findUnique({ where: { id: bug.incidentId } });
  check('…the bug report names the error; the fix waits for "Approve fix"', !!bug && bug.text.includes('TypeError in checkout') && bugInc?.proposalButton === 'Approve fix' && bugInc.status === 'needs_you', { bug, bugInc });
  check('…old and rare errors are left alone', !(await prisma.securityAction.findFirst({ where: { target: { in: [`${TAG}-2`, `${TAG}-3`] } } })));
  check('Undo closes a bug report', bug ? (await undoAction(bug.id, actor, at(63))).ok : false);

  // ── Gating and step-up ───────────────────────────────────────────────────────────────────────────────────────
  const base: AdminSession = { adminId: owner.id, email: owner.email, name: owner.name, role: 'owner' };
  check('no session: 401', checkerGate(null)?.status === 401);
  check('an employee (even a manager): 403', checkerGate({ ...base, role: 'manager' })?.status === 403 && checkerGate({ ...base, role: 'support' })?.status === 403);
  check('an owner session without the sign-in’s second factor: 403', checkerGate({ ...base, mfa: false })?.status === 403);
  check('the owner signed in at /admin/cam: allowed', checkerGate({ ...base, mfa: true }) === null);
  const signedIn = new Date(Date.now() - 60_000);
  const s = await prisma.ownerSession.create({ data: { adminId: owner.id, method: 'totp', createdAt: signedIn, stepUpAt: signedIn, expiresAt: new Date(Date.now() + 3600_000) } });
  const live = async () => { const r = await prisma.ownerSession.findUniqueOrThrow({ where: { id: s.id } }); return { ...base, mfa: true, ownerSessionId: s.id, stepUpAt: r.stepUpAt, stepUpFresh: r.stepUpFresh }; };
  const refusal = await freshStepUpRequired(await live());
  check('Undo/Approve/Not now without a fresh confirm: 403 step_up (stepUpFetch asks "Confirm it’s you")', refusal?.status === 403 && (await refusal!.json()).code === 'step_up');
  await prisma.ownerSession.update({ where: { id: s.id }, data: { stepUpAt: new Date(), stepUpFresh: true } });
  check('…with one: allowed, and used up', (await freshStepUpRequired(await live())) === null && (await freshStepUpRequired(await live())) !== null);
  for (const [f, refuse, act] of [
    ['src/app/api/admin/security/actions/[id]/undo/route.ts', 'undoRefusal(', 'undoAction('],
    ['src/app/api/admin/security/incidents/[id]/approve/route.ts', 'decisionRefusal(', "decideIncident(id, 'approved'"],
    ['src/app/api/admin/security/incidents/[id]/decline/route.ts', 'decisionRefusal(', "decideIncident(id, 'declined'"],
  ] as const) {
    const t = src(f);
    const [g, r, st, a] = [t.indexOf('checkerSession()'), t.indexOf(refuse), t.indexOf('freshStepUpRequired(session)'), t.indexOf(act)];
    check(`${f.split('/security/')[1]}: owner gate → refusal → fresh step-up → action, in that order`, g > 0 && g < r && r < st && st < a, { g, r, st, a });
    check('…writes the audit row and the security event, and does not log the normal confirm prompt as a failed sign-in', !t.includes("'step_up_failed'") && t.includes('auditAdmin(session') && /kind: 'checker_(undo|decision)'/.test(t));
  }
  for (const f of ['checker/route.ts', 'courses/route.ts', 'incidents/route.ts', 'incidents/[id]/route.ts', 'ask/route.ts']) {
    check(`${f}: owner gate first`, src(`src/app/api/admin/security/${f}`).includes('await checkerSession()'));
  }
  check('the owner door (/admin/cam) is never blocked: it has approved devices and a second factor, and the owner could not sign in to Undo', !src('src/app/api/cam/login/route.ts').includes('addressBlocked'));
  for (const f of ['src/app/api/admin/login/route.ts', 'src/app/api/auth/login/route.ts']) {
    const t = src(f);
    check(`${f.split('/api/')[1]}: a blocked address is refused before the password is looked at`, t.includes('await addressBlocked(evidentiaryIp(req))') && t.indexOf('addressBlocked(') < t.indexOf("rateLimit(`login:"));
  }
  let threw = false;
  try { await securityEvent(null, { kind: 'signin_failed', surface: 'admin', email: `${TAG}-probe@x.test` }); } catch { threw = true; }
  check('a failed sign-in outside a request records and never throws (the instant probe needs a request)', !threw);
  check('the instant probe runs through after(), never fire-and-forget', /after\(async \(\) => \{[\s\S]*await probeSpike\(/.test(src('src/lib/security-events.ts')));

  // ── Retention ────────────────────────────────────────────────────────────────────────────────────────────────
  const oldInc = await prisma.securityIncident.create({ data: { key: 'address:198.51.100.77:2033-01-01', kind: 'address_attack', title: 'old', detectedAt: at(-100 * 24 * 60), lastSeenAt: at(-100 * 24 * 60) } });
  await prisma.securityAction.create({ data: { incidentId: oldInc.id, type: 'block_address', target: '198.51.100.77', text: 'Blocked 198.51.100.77 from signing in for 24 hours.', until: at(-99 * 24 * 60), createdAt: at(-100 * 24 * 60) } });
  await prisma.securityIncidentStep.create({ data: { incidentId: oldInc.id, at: at(-100 * 24 * 60), step: 'What the checker did', text: 'Blocked 198.51.100.77 from signing in for 24 hours.' } });
  const { purgeOld } = await import('../src/lib/security-checker');
  await purgeOld(at(0));
  const scrubbed = await prisma.securityIncident.findUniqueOrThrow({ where: { id: oldInc.id }, include: { actions: true, steps: true } });
  check('after 90 days the address is gone from the incident, its action and its timeline (SEC-3 keeps addresses 90 days)', !JSON.stringify(scrubbed).includes('198.51.100.77'), scrubbed);
  check('a spike run’s model calls are capped and the cap fails closed', src('src/lib/security-checker.ts').includes("rateLimit('secsum:spike'") && src('src/lib/rate-limit.ts').includes("key.startsWith('secsum:')"));

  // ── Schedule, slots and the optional model ───────────────────────────────────────────────────────────────────
  check('7 AM and 7 PM Eastern are the slots, in winter and summer', slotOf(new Date('2033-01-15T12:02:00Z')) === '2033-01-15 07' && slotOf(new Date('2033-07-15T23:02:00Z')) === '2033-07-15 19' && slotOf(new Date('2033-07-15T12:02:00Z')) === null);
  check('next run after 8 AM EST is 7:02 PM EST', nextRunAt(new Date('2033-01-15T13:00:00Z')).toISOString() === '2033-01-16T00:02:00.000Z');
  check('next run after 8 PM EDT is 7:02 AM EDT', nextRunAt(new Date('2033-07-16T00:30:00Z')).toISOString() === '2033-07-16T11:02:00.000Z');
  const slotNow = new Date('2033-03-11T12:02:00Z'); // 7:02 AM EST (DST starts March 13 in 2033)
  const sched = await runSecurityChecker({ now: slotNow, mode: 'scheduled', sentry: NO_SENTRY, summarize: async () => 'All quiet overnight. Nothing needs you.' });
  check('the 7 AM run is a scheduled run with the model’s summary', sched.ran && sched.trigger === 'scheduled' && sched.slot === '2033-03-11 07' && sched.aiAvailable, sched);
  const again = await runSecurityChecker({ now: new Date(slotNow.getTime() + 60_000), mode: 'scheduled', sentry: NO_SENTRY, summarize: async () => 'x' });
  check('…the same slot never runs twice', !again.ran && (await prisma.securityCheckRun.count({ where: { slot: '2033-03-11 07' } })) === 1, again);
  const st2 = await checkerStatus(new Date(slotNow.getTime() + 120_000));
  check('…the status shows its summary', st2.aiAvailable && st2.summary.startsWith('All quiet') && st2.lastTrigger === 'scheduled');
  const facts = await checkerFacts(slotNow);
  check('the model gets counts and titles only: no address, email or name', !/198\.51\.100|@x\.test|Owner Person|Sam Support|Real Owner/.test(JSON.stringify(facts)), facts);
  check('a summary with a number the facts don’t have is dropped (AI unavailable)', !(await writeSummary(facts, async () => 'There were 987654 attacks.')).aiAvailable);
  check('a summary using the policy’s own numbers (24 hours, 15 minutes) is kept', (await writeSummary(facts, async () => 'Blocked addresses stay out for 24 hours and locked logins for 15 minutes.')).aiAvailable);
  check('a failing model is AI unavailable, never a failed run', !(await writeSummary(facts, async () => { throw new Error('down'); })).aiAvailable);
  const evening = await runSecurityChecker({ now: new Date('2033-03-12T00:02:00Z'), mode: 'scheduled', sentry: NO_SENTRY, summarize: async () => { throw new Error('down'); } });
  check('…the 7 PM run still runs with the model down', evening.ran && evening.trigger === 'scheduled' && !evening.aiAvailable, evening);

  // ── The cron route ───────────────────────────────────────────────────────────────────────────────────────────
  const crons = (JSON.parse(src('vercel.json')) as { crons: { path: string; schedule: string }[] }).crons;
  const mine = crons.filter(c => c.path === '/api/cron/security-checker');
  check('vercel.json runs /api/cron/security-checker hourly at 2 past, as one entry', mine.length === 1 && mine[0].schedule === '2 * * * *', mine);
  const routeSrc = src('src/app/api/cron/security-checker/route.ts');
  check('the cron route is a cronRoute with its own secret check', routeSrc.includes("cronRoute('security-checker'") && routeSrc.includes('cronAuthFailure(req)'));
  const { GET } = await import('../src/app/api/cron/security-checker/route');
  const logsBefore = await prisma.cronRunLog.count({ where: { job: 'security-checker' } });
  const noAuth = await GET(new NextRequest('http://localhost/api/cron/security-checker'));
  const wrong = await GET(new NextRequest('http://localhost/api/cron/security-checker', { headers: { authorization: 'Bearer nope' } }));
  check('without the cron secret: 401, and nothing is logged or run', noAuth.status === 401 && wrong.status === 401 && (await prisma.cronRunLog.count({ where: { job: 'security-checker' } })) === logsBefore);
  const ok = await GET(new NextRequest('http://localhost/api/cron/security-checker', { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }));
  const body = await ok.json();
  check('with it: it runs and is logged', ok.status === 200 && body.ok === true && (await prisma.cronRunLog.count({ where: { job: 'security-checker' } })) === logsBefore + 1, body);
  await prisma.cronRunLog.deleteMany({ where: { job: 'security-checker', startedAt: { gte: new Date(Date.now() - 600_000) } } });

  // Spread rule (audit 2026-12-11, after member failures stopped counting toward a block): one address hammering a
  // member door is still one address, never "spread across many addresses"; failures truly spread are.
  await cleanup();
  const S0 = 10 * 24 * 60; // ten days on, clear of everything above
  await many(100, 'signin_failed', 'member', '198.51.100.201', at(S0 - 5));
  const one = await watch(at(S0));
  check('100 member-door failures from one address is not a spread attack', !(await prisma.securityIncident.findFirst({ where: { key: { startsWith: 'spread:' }, detectedAt: { gte: at(S0 - 60) } } })), one);
  await cleanup();
  for (let i = 0; i < 100; i++) await ev('signin_failed', 'course', `198.51.100.${(i % 100) + 100}`, new Date(at(S0 - 5).getTime() - i * 1000), { email: `${TAG}${i}@x.test` });
  await watch(at(S0 + 1));
  check('100 failures from 100 addresses is a spread attack', !!(await prisma.securityIncident.findFirst({ where: { key: { startsWith: 'spread:' }, detectedAt: { gte: at(S0 - 60) } } })));
  // …and one busy member-door address alongside never hides it (review: it used to switch the rule off).
  await cleanup();
  await many(20, 'signin_failed', 'member', '198.51.100.201', at(S0 - 5));
  for (let i = 0; i < 100; i++) await ev('signin_failed', 'course', `198.51.100.${(i % 100) + 100}`, new Date(at(S0 - 5).getTime() - i * 1000), { email: `${TAG}${i}@x.test` });
  await watch(at(S0 + 2));
  const mixed = await prisma.securityIncident.findFirst({ where: { key: { startsWith: 'spread:' }, detectedAt: { gte: at(S0 - 60) } } });
  check('…even with one busy member-door address alongside', !!mixed, mixed);
  // …and one junk member-door request per address never hides that address's staff-door guesses (review).
  await cleanup();
  for (let a = 0; a < 20; a++) {
    await many(19, 'signin_failed', 'course', `198.51.100.${a + 120}`, at(S0 - 5));
    await ev('signin_failed', 'member', `198.51.100.${a + 120}`, at(S0 - 6));
  }
  await watch(at(S0 + 3));
  check('…nor 20 addresses each padding 19 staff-door guesses with one member failure', !!(await prisma.securityIncident.findFirst({ where: { key: { startsWith: 'spread:' }, detectedAt: { gte: at(S0 - 60) } } })));

  await cleanup();
  await prisma.$disconnect();
  if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
  console.log('\nAll security checker checks passed.');
}

main().catch(async err => { console.error(err); await cleanup().catch(() => {}); await prisma.$disconnect(); process.exit(1); });
