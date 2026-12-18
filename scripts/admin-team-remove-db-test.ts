// Admin Team Remove (#779, Cam 2026-12-17: "need to be able to delete the employees on admin"). Removing someone
// takes them off Team for good and frees their address, while the row stays so the audit log still names them:
// not listed or counted anywhere, can't sign in, every old link and session dead, and every door answers for them
// exactly as for a login that never existed. The same address can be added afresh as a NEW person; the removed row
// is never turned back on. Owner only, step-up, with a reason; never the owner role, never yourself.
// Also here: a role change (PATCH) gives only Manager, Support or Viewer, as Add someone does.
// Real database; the routes are called directly. NO email is ever sent: Resend is stubbed at fetch, with a fake key.
// Run: npx tsx scripts/admin-team-remove-db-test.ts
import bcrypt from 'bcryptjs';
import { NextRequest } from 'next/server';

process.env.RESEND_API_KEY = 're_test_fake';
process.env.NEXT_PUBLIC_URL = 'https://greenreserve.test';

// Email stub: capture what would go to Resend. Nothing leaves this machine.
type Mail = { to: string; from: string; subject: string; html: string; text: string };
const sent: Mail[] = [];
globalThis.fetch = (async (_u: unknown, init?: { body?: unknown }) => {
  const b = JSON.parse(String(init?.body ?? '{}'));
  sent.push({ to: Array.isArray(b.to) ? b.to[0] : b.to, from: b.from, subject: b.subject, html: b.html, text: b.text });
  return new Response(JSON.stringify({ id: `em_${sent.length}` }), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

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
// after() needs a request scope too: here its work is queued and run by the test.
const queued: (() => unknown)[] = [];
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextServer = require('next/server');
nextServer.after = (task: unknown) => { queued.push(typeof task === 'function' ? (task as () => unknown) : () => task); };
const runAfter = async () => { while (queued.length) await Promise.resolve(queued.shift()!()).catch(() => {}); };

import { prisma } from '../src/lib/prisma';
import { hashToken } from '../src/lib/token-hash';
import { signAdminToken, signAdminSetPasswordToken, resolveAdminSession } from '../src/lib/admin-session';
import { signOwnerToken, STEP_UP_MINUTES } from '../src/lib/owner-session';
import { auditAdmin, REASON_ACTIONS, ACTION_LABELS } from '../src/lib/admin-audit';
import { statusOf, TEAM_WORDS, type Admin } from '../src/app/admin/employees/logic';
import { removeLogin, readNewPerson, isGivenRole, PICK_A_ROLE } from '../src/lib/admin-team';
import { removedAdminEmail, isRemovedAdmin } from '../src/lib/admin-removed';
import { securityChecklist } from '../src/lib/security-checklist';
import { lockedAccountsNow } from '../src/lib/security-events';
import { GET as employeesGet, POST as employeesPost, PATCH as employeesPatch, DELETE as employeesDelete } from '../src/app/api/admin/employees/route';
import { POST as previewPost } from '../src/app/api/admin/employees/preview/route';
import { POST as setPassword } from '../src/app/api/admin/set-password/route';
import { POST as checkLink } from '../src/app/api/admin/set-password/check/route';
import { POST as adminLogin } from '../src/app/api/admin/login/route';
import { POST as adminForgot } from '../src/app/api/admin/forgot-password/route';
import { GET as auditGet } from '../src/app/api/admin/audit/route';
import { GET as searchGet } from '../src/app/api/admin/search/route';
import { POST as adminChangePassword } from '../src/app/api/admin/change-password/route';

// Runs once, right after the NEXT password compare resolves (as in scripts/admin-team-db-test.ts): it lands the
// owner's Remove between a door's read of the row and that door's own write.
let afterCompare: (() => Promise<unknown>) | null = null;
const realCompare = bcrypt.compare.bind(bcrypt) as (s: string, hash: string) => Promise<boolean>;
(bcrypt as unknown as { compare: typeof realCompare }).compare = async (s, hash) => {
  const r = await realCompare(s, hash);
  const h = afterCompare; afterCompare = null;
  if (h) await h();
  return r;
};

const TAG = 'adminremovetest';
const PW = 'A-strong-password-42!';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };

const CAP_KEYS = [{ key: { startsWith: 'send:admin-setup:' } }, { key: { startsWith: 'send:admin-reset:' } }, { key: { startsWith: 'send:admin-add:' } }];

async function cleanup() {
  const admins = (await prisma.adminUser.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } })).map(a => a.id);
  await prisma.rateLimit.deleteMany({ where: { OR: [...CAP_KEYS, { key: { contains: '198.51.100.' } }, { key: { contains: TAG } }, { key: { in: admins.map(id => `change-pw:admin:${id}`) } }] } });
  await prisma.securityEvent.deleteMany({ where: { OR: [{ email: { startsWith: TAG } }, { ip: { startsWith: '198.51.100.' } }, { accountId: { in: admins } }] } }).catch(() => {});
  await prisma.sentMessage.deleteMany({ where: { to: { startsWith: TAG } } }).catch(() => {});
  await prisma.adminAuditLog.deleteMany({ where: { OR: [{ adminId: { in: admins } }, { targetType: 'admin', targetId: { in: admins } }] } });
  await prisma.ownerSession.deleteMany({ where: { adminId: { in: admins } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
}

let ipN = 0;
const req = (method: string, url: string, body?: unknown) => new NextRequest(`http://localhost${url}`, {
  method, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  headers: { 'content-type': 'application/json', 'x-forwarded-for': `198.51.100.${(ipN++ % 250) + 1}` },
});
const call = async (h: (r: NextRequest) => Promise<Response>, method: string, url: string, body?: unknown) => {
  const r = await h(req(method, url, body));
  const text = await r.text();
  let json: Record<string, unknown> = {};
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text, res: r };
};
const post = (body: unknown) => call(employeesPost, 'POST', '/api/admin/employees', body);
const patch = (body: unknown) => call(employeesPatch, 'PATCH', '/api/admin/employees', body);
const remove = (body: unknown) => call(employeesDelete, 'DELETE', '/api/admin/employees', body);
const preview = (body: unknown) => call(previewPost, 'POST', '/api/admin/employees/preview', body);
const setPw = (token: string, password = PW) => call(setPassword, 'POST', '/api/admin/set-password', { token, password });
const check = (token: string) => call(checkLink, 'POST', '/api/admin/set-password/check', { token });
const login = (email: string, password: string) => call(adminLogin, 'POST', '/api/admin/login', { email, password });
const forgot = (email: string) => call(adminForgot, 'POST', '/api/admin/forgot-password', { email });
const linkIn = (m: Mail) => (m.text.match(/https:\/\/greenreserve\.test\/admin\/set-password\?token=([A-Za-z0-9._-]+)/) ?? [])[1] ?? '';
const row = (id: string) => prisma.adminUser.findUniqueOrThrow({ where: { id } });
const events = (where: object) => prisma.securityEvent.count({ where });
const cookieOut = (res: Response, name: string) => ((res.headers.get('set-cookie') ?? '').match(new RegExp(`${name}=([^;]*)`)) ?? [])[1] ?? null;
const roster = async () => {
  const r = await employeesGet();
  const text = await r.text();
  return { status: r.status, text, list: (r.status === 200 ? JSON.parse(text) : []) as Admin[] };
};
const employeeLogins = async () => (await securityChecklist(process.env, (async () => { throw new Error('offline'); }) as unknown as typeof fetch)).find(c => c.key === 'employees')!.text;

(async () => {
  if (!/localhost|127\.0\.0\.1|host=\/tmp/.test(process.env.DATABASE_URL ?? '')) { console.log('Refusing to run: DATABASE_URL is not a local database.'); process.exit(1); }
  await cleanup();
  const hash = await bcrypt.hash('owner-password-1', 4);

  // ── The words and the rules that need no database ──
  ok('Remove asks by name, in the issue’s words', JSON.stringify(TEAM_WORDS.removeAsk('Pat Quinn')) === JSON.stringify({ title: 'Remove Pat Quinn?', body: 'They can’t sign in and leave the list. What they did stays in the audit log.', ok: 'Remove' })
    && TEAM_WORDS.removed('Pat Quinn') === 'Pat Quinn was removed.');
  ok('removing someone needs a reason, and the Audit page has words for it', REASON_ACTIONS.has('employee_remove') && ACTION_LABELS.employee_remove === 'Remove an employee');
  ok('a removed address is the course Team’s shape, and is told apart from a real one', removedAdminEmail('pat@t.local', 'abc123') === 'pat@t.local#removed:abc123' && isRemovedAdmin({ email: 'pat@t.local#removed:abc123' }) && !isRemovedAdmin({ email: 'pat@t.local' }));
  const marked = readNewPerson({ name: 'Mark Er', email: 'pat@t.local#removed:abc123', role: 'support', areas: ['messages'] });
  ok('Add someone never takes an address that carries the removed mark', !marked.ok && marked.error === 'That email doesn’t look right.', marked);
  ok('the roles Team gives: the three tiles only', isGivenRole('manager') && isGivenRole('support') && isGivenRole('viewer') && !isGivenRole('owner') && !isGivenRole('admin') && !isGivenRole('') && !isGivenRole(undefined) && !isGivenRole(null) && !isGivenRole(['manager']));

  const owner = await prisma.adminUser.create({ data: { name: 'Riley Owner', email: `${TAG}+owner@t.local`, passwordHash: hash, passwordChangedAt: new Date(), role: 'owner', active: true } });
  const owner2 = await prisma.adminUser.create({ data: { name: 'Other Owner', email: `${TAG}+owner2@t.local`, passwordHash: hash, passwordChangedAt: new Date(), role: 'owner', active: true } });
  const ownerCookie = async (stepUpAt: Date) => {
    const s = await prisma.ownerSession.create({ data: { adminId: owner.id, method: 'totp', expiresAt: new Date(Date.now() + 3600_000), stepUpAt } });
    return { gr_owner: await signOwnerToken(s.id, owner.id, s.expiresAt) };
  };
  const OWNER = await ownerCookie(new Date());
  const STALE = await ownerCookie(new Date(Date.now() - (STEP_UP_MINUTES + 1) * 60_000));
  const mgr = await prisma.adminUser.create({ data: { name: 'Morgan Manager', email: `${TAG}+mgr@t.local`, passwordHash: hash, passwordChangedAt: new Date(), role: 'manager', active: true } });
  const MANAGER = { admin_session: await signAdminToken({ adminId: mgr.id, email: mgr.email, name: mgr.name, role: 'manager', sv: 0 }) };

  // Pat: a support login with their own password, two areas, signed in, who did something that was audited.
  const patPw = 'Pat-own-password-55!';
  const patEmail = `${TAG}+pat@t.local`;
  const pat = await prisma.adminUser.create({ data: { name: 'Pat Quinnremove', email: patEmail, passwordHash: await bcrypt.hash(patPw, 4), passwordChangedAt: new Date(Date.now() - 86_400_000), role: 'support', active: true, areas: ['messages', 'problems'], areasSetAt: new Date() } });
  jar = {};
  const patIn = await login(patEmail, patPw);
  const patCookie = cookieOut(patIn.res, 'admin_session');
  ok('(set-up) Pat signs in with their own password', patIn.status === 200 && !!patCookie);
  jar = { admin_session: patCookie! };
  ok('(set-up) Pat’s session is live', (await resolveAdminSession())?.adminId === pat.id);
  await auditAdmin({ adminId: pat.id, name: pat.name }, { action: 'note_add', targetType: 'course', targetId: 'course-' + TAG, detail: 'a note Pat wrote' });
  // A Forgot password link Pat still holds, and a lockout, both on the row when they are removed.
  const patLink = await signAdminSetPasswordToken({ adminId: pat.id, email: patEmail });
  await prisma.adminUser.update({ where: { id: pat.id }, data: { setPasswordToken: hashToken(patLink), setPasswordTokenExpiry: new Date(Date.now() + 3_600_000), failedLoginAttempts: 4, lockoutUntil: new Date(Date.now() + 600_000) } });
  jar = {};
  ok('(set-up) the link works before the removal', (await check(patLink)).json.ok === true);
  const loginsBefore = await employeeLogins();
  // Counted relative to what this database already holds, so other rows never matter.
  const countIn = (text: string) => Number((text.match(/^(\d+) employee login/) ?? [])[1] ?? 0);
  ok('(set-up) the security checklist counts Pat and Morgan', countIn(loginsBefore) >= 2, loginsBefore);
  ok('(set-up) Pat is in the locked-now list while locked', (await lockedAccountsNow()).some(a => a.email === patEmail));

  // ── Who may remove, and whom ──
  jar = {};
  ok('remove: no session → 401', (await remove({ id: pat.id, reason: 'left the company' })).status === 401);
  jar = MANAGER;
  ok('remove: a manager → 403', (await remove({ id: pat.id, reason: 'left the company' })).status === 403);
  jar = { admin_session: patCookie! };
  ok('remove: a support login → 403', (await remove({ id: mgr.id, reason: 'left the company' })).status === 403);
  jar = STALE;
  const stale = await remove({ id: pat.id, reason: 'left the company' });
  ok('remove: an owner who hasn’t confirmed recently → step-up', stale.status === 403 && stale.json.code === 'step_up', stale.json);
  jar = OWNER;
  const noWhy = await remove({ id: pat.id });
  ok('remove: no reason → asked for one', noWhy.status === 400 && noWhy.json.code === 'reason_required' && noWhy.json.label === 'Remove an employee', noWhy.json);
  ok('remove: no id → 400', (await remove({ reason: 'left the company' })).status === 400);
  const self = await remove({ id: owner.id, reason: 'testing self' });
  ok('remove: yourself → refused, before any reason is asked', self.status === 400 && self.json.error === 'You can’t remove your own login.' && (await remove({ id: owner.id })).json.error === 'You can’t remove your own login.', self.json);
  const anOwner = await remove({ id: owner2.id, reason: 'testing owner' });
  ok('remove: the owner role → refused, before any reason is asked', anOwner.status === 403 && anOwner.json.error === 'The owner can’t be removed.' && (await remove({ id: owner2.id })).status === 403, anOwner.json);
  ok('remove: someone who never existed → a plain 404', (await remove({ id: 'no-such-admin-' + TAG, reason: 'testing missing' })).status === 404);
  const untouched = await row(pat.id);
  const mine = [owner.id, owner2.id, mgr.id, pat.id];
  ok('…and none of that changed anyone', untouched.email === patEmail && untouched.active && (await row(owner.id)).active && (await row(owner2.id)).email === owner2.email && (await row(owner2.id)).active
    && (await prisma.adminAuditLog.count({ where: { action: 'employee_remove', targetId: { in: mine } } })) === 0 && (await events({ detail: 'admin login removed by the owner', accountId: { in: mine } })) === 0);
  ok('the lib refuses an owner too, whatever the route did', (await removeLogin(null, { id: owner2.id, email: owner2.email, name: owner2.name, role: 'owner', active: true })) === null && (await row(owner2.id)).email === owner2.email);
  ok('…and a row told to be an employee that is really an owner (the write checks the role)', (await removeLogin(null, { id: owner2.id, email: owner2.email, name: owner2.name, role: 'manager', active: true })) === null && (await row(owner2.id)).email === owner2.email && (await row(owner2.id)).active);

  // ── Remove ──
  const before = await row(pat.id);
  const gone = await remove({ id: pat.id, reason: 'left the company' });
  ok('remove: 200, says who was removed, and carries no secret', gone.status === 200 && gone.json.success === true && gone.json.removed === true && gone.json.name === pat.name && !/pass|token|\$2[aby]\$/i.test(gone.text), gone.text);
  const after = await row(pat.id);
  ok('the row is kept, with its name, role and areas (history)', after.id === pat.id && after.name === pat.name && after.role === 'support' && after.areas.join() === 'messages,problems');
  ok('its address is freed: stored as <email>#removed:<id>, and no row holds the real one', after.email === `${patEmail}#removed:${pat.id}` && isRemovedAdmin(after) && (await prisma.adminUser.findUnique({ where: { email: patEmail } })) === null, after.email);
  ok('the login is turned off', after.active === false);
  ok('the password is one nobody knows, with its date', !(await bcrypt.compare(patPw, after.passwordHash)) && /^\$2[aby]\$12\$/.test(after.passwordHash) && after.passwordChangedAt!.getTime() > before.passwordChangedAt!.getTime());
  ok('the set-password link, the lockout and every session are cleared', after.setPasswordToken === null && after.setPasswordTokenExpiry === null && after.failedLoginAttempts === 0 && after.lockoutUntil === null && after.sessionVersion === before.sessionVersion + 1);

  // ── Recorded ──
  const audit = await prisma.adminAuditLog.findFirst({ where: { action: 'employee_remove', targetId: pat.id } });
  const ab = (audit?.before ?? {}) as Record<string, unknown>;
  ok('audited as employee_remove by the owner, with the reason', !!audit && audit.adminId === owner.id && audit.actorName === 'Riley Owner' && audit.targetType === 'admin' && audit.reason === 'left the company', audit);
  ok('…the audit row names them as they were: name, address, role, areas', ab.name === pat.name && ab.email === patEmail && ab.role === 'support' && JSON.stringify(ab.areas) === '["messages","problems"]' && audit!.detail === `${pat.name} (${patEmail})`, audit);
  ok('…and holds no secret', !/\$2[aby]\$/.test(JSON.stringify(audit)) && !JSON.stringify(audit).includes(before.setPasswordToken!));
  ok('recorded as security events under the address they signed in with', (await events({ accountId: pat.id, email: patEmail, kind: 'access_changed', surface: 'admin', detail: 'admin login removed by the owner' })) === 1
    && (await events({ accountId: pat.id, email: patEmail, kind: 'password_changed', detail: 'made unusable, login removed by the owner' })) === 1);

  // ── Gone from the list, and from everywhere admins are listed or counted ──
  const r1 = await roster();
  ok('Team no longer lists them (the owner’s list)', r1.status === 200 && !r1.list.some(a => a.id === pat.id) && !r1.text.includes(patEmail) && !r1.text.includes('#removed:') && r1.list.some(a => a.id === mgr.id), r1.list.map(a => a.email));
  jar = MANAGER;
  const r1m = await roster();
  ok('…nor a manager’s', r1m.status === 200 && !r1m.list.some(a => a.id === pat.id) && !r1m.text.includes('#removed:'));
  jar = OWNER;
  const loginsAfter = await employeeLogins();
  ok('the security checklist no longer counts them', countIn(loginsAfter) === countIn(loginsBefore) - 1, [loginsBefore, loginsAfter]);
  // Even a lockout put back on the row by hand never lists a removed login.
  await prisma.adminUser.update({ where: { id: pat.id }, data: { lockoutUntil: new Date(Date.now() + 600_000) } });
  const lockedNow = await lockedAccountsNow();
  ok('the locked-now list never shows a removed login', !lockedNow.some(a => a.email.includes(patEmail)), lockedNow);
  await prisma.adminUser.update({ where: { id: pat.id }, data: { lockoutUntil: null } });
  // (The search echoes the words typed in its own "Bookings matching …" row, so the people it found are read by their type.)
  const people = (r: { json: Record<string, unknown> }) => ((r.json.results ?? []) as { type?: string; label?: string }[]).filter(x => x.type === 'employee');
  const found = await call(searchGet, 'GET', '/api/admin/search?q=Quinnremove');
  ok('search no longer finds them', found.status === 200 && people(found).length === 0 && !found.text.includes('#removed:') && !found.text.includes(patEmail), found.text.slice(0, 300));
  const foundMgr = await call(searchGet, 'GET', '/api/admin/search?q=Morgan%20Manager');
  ok('…while it still finds someone on the team', people(foundMgr).length === 1 && people(foundMgr)[0].label === 'Morgan Manager', foundMgr.text.slice(0, 300));

  // ── History is kept: the audit log still names them ──
  const theirs = await call(auditGet, 'GET', `/api/admin/audit?admin=${pat.id}`);
  const entries = (theirs.json.entries ?? []) as { who: string; action: string; detail: string }[];
  ok('What they did still reads, under their name', theirs.status === 200 && entries.length === 1 && entries[0].who === pat.name && entries[0].action === 'note_add', theirs.json.entries);
  const filter = ((theirs.json.admins ?? []) as { id: string; name: string; active: boolean; removed?: boolean; email?: string }[]);
  const inFilter = filter.find(a => a.id === pat.id);
  ok('the Audit page’s person filter keeps them, marked removed, and never carries an address', !!inFilter && inFilter.name === pat.name && inFilter.removed === true && filter.every(a => a.email === undefined)
    && filter.find(a => a.id === mgr.id)?.removed === false && !theirs.text.includes('#removed:'), filter);
  const all = await call(auditGet, 'GET', '/api/admin/audit?action=employee_remove');
  const removal = ((all.json.entries ?? []) as { who: string; label: string; detail: string; reason: string; targetId: string }[]).find(e => e.targetId === pat.id);
  ok('the removal itself reads on the Audit page: who, what, whom and why', !!removal && removal.who === 'Riley Owner' && removal.label === 'Remove an employee' && removal.detail === `${pat.name} (${patEmail})` && removal.reason === 'left the company', removal);

  // ── Fully locked out, and every door answers as for a login that never existed ──
  jar = { admin_session: patCookie! };
  ok('their open session is dead', (await resolveAdminSession()) === null);
  jar = {};
  const nobody = await login(`${TAG}+nobody@t.local`, patPw);
  const patOld = await login(patEmail, patPw);
  ok('sign-in with their address and old password answers exactly like an unknown login', patOld.status === 401 && nobody.status === 401 && patOld.text === nobody.text && cookieOut(patOld.res, 'admin_session') === null, [patOld.text, nobody.text]);
  const patMarked = await login(after.email, patPw);
  ok('…and so does the stored address typed out in full', patMarked.status === 401 && patMarked.text === nobody.text, patMarked.text);
  ok('…both recorded as an unknown account, never tied to the removed row', (await events({ email: patEmail, kind: 'signin_failed', detail: 'unknown account', accountId: null })) === 1
    && (await events({ email: after.email, kind: 'signin_failed', detail: 'unknown account', accountId: null })) === 1 && (await events({ accountId: pat.id, kind: 'signin_failed' })) === 0);

  // A link signed for an id that never existed: what "unknown" looks like at the set-password door.
  const ghost = await signAdminSetPasswordToken({ adminId: 'no-such-admin-' + TAG, email: `${TAG}+ghost@t.local` });
  const ghostSet = await setPw(ghost);
  const ghostCheck = await check(ghost);
  const patSet = await setPw(patLink);
  const patCheck = await check(patLink);
  ok('the link they held is refused exactly like a link for an unknown login', patSet.status === 404 && patSet.status === ghostSet.status && patSet.text === ghostSet.text && patSet.json.error === 'Account not found', [patSet.text, ghostSet.text]);
  ok('…and the set-password page is told the same for both (never “turned off”)', patCheck.text === ghostCheck.text && patCheck.json.ok === false && patCheck.json.why === 'bad', [patCheck.text, ghostCheck.text]);
  // Even with the link's hash put back on the row by hand (it was cleared), the answer does not change.
  await prisma.adminUser.update({ where: { id: pat.id }, data: { setPasswordToken: hashToken(patLink), setPasswordTokenExpiry: new Date(Date.now() + 3_600_000) } });
  const patSet2 = await setPw(patLink);
  ok('…even if the link were still stored on the row', patSet2.status === 404 && patSet2.text === ghostSet.text && (await check(patLink)).text === ghostCheck.text && !(await bcrypt.compare(PW, (await row(pat.id)).passwordHash)), patSet2.text);
  await prisma.adminUser.update({ where: { id: pat.id }, data: { setPasswordToken: null, setPasswordTokenExpiry: null } });

  const nMail = sent.length;
  const fNobody = await forgot(`${TAG}+nobody@t.local`);
  const fPat = await forgot(patEmail);
  const fMarked = await forgot(after.email);
  await runAfter();
  ok('forgot password: the same answer as an unknown address, nothing sent, no link stored', fPat.status === 200 && fPat.text === fNobody.text && fMarked.text === fNobody.text && sent.length === nMail && (await row(pat.id)).setPasswordToken === null, [fPat.text, fNobody.text, sent.length - nMail]);
  ok('…recorded as an unknown account', (await events({ email: patEmail, kind: 'reset_requested', detail: 'forgot password, unknown account (nothing sent)', accountId: null })) === 1
    && (await events({ email: after.email, kind: 'reset_requested', detail: 'forgot password, unknown account (nothing sent)', accountId: null })) === 1);

  // ── A removed login is gone for every Team action: never turned back on, reset, re-sent a link or changed ──
  jar = OWNER;
  const nGone = sent.length;
  const tries = [
    ['turn back on', await patch({ id: pat.id, active: true, reason: 'bring them back' })],
    ['turn off', await patch({ id: pat.id, active: false, reason: 'turn off again' })],
    ['reset password', await patch({ id: pat.id, action: 'reset_password', reason: 'reset them' })],
    ['send setup email', await patch({ id: pat.id, action: 'setup_email' })],
    ['change areas', await patch({ id: pat.id, action: 'areas', areas: ['money'], reason: 'more areas' })],
    ['change role', await patch({ id: pat.id, role: 'manager', reason: 'promote them' })],
    ['remove again', await remove({ id: pat.id, reason: 'remove twice' })],
  ] as const;
  for (const [what, r] of tries) ok(`a removed login can’t be acted on: ${what} → the same 404 as someone who never existed`, r.status === 404 && r.json.error === 'That employee no longer exists — refresh the page.', r.json);
  const still = await row(pat.id);
  ok('…and nothing about the row changed, nothing was sent, nothing more was audited', still.email === after.email && !still.active && still.role === 'support' && still.areas.join() === 'messages,problems' && still.passwordHash === after.passwordHash
    && still.sessionVersion === after.sessionVersion && sent.length === nGone && (await prisma.adminAuditLog.count({ where: { targetType: 'admin', targetId: pat.id } })) === 1);
  ok('a second removal from a stale read writes nothing (the write checks the address it read)', (await removeLogin(null, { id: pat.id, email: patEmail, name: pat.name, role: 'support', active: false })) === null
    && (await removeLogin(null, { id: pat.id, email: after.email, name: pat.name, role: 'support', active: false })) === null
    && (await row(pat.id)).email === after.email && (await row(pat.id)).sessionVersion === after.sessionVersion && (await events({ accountId: pat.id, detail: 'admin login removed by the owner' })) === 1);

  // ── The address is free again: the same email is added afresh, as a NEW person ──
  const again = { name: 'Pat Quinnremove', email: patEmail, role: 'viewer', areas: ['pipeline'] };
  const pv = await preview(again);
  ok('preview: the freed address is not “already taken”', pv.status === 200 && pv.json.to === patEmail, pv.json.error);
  const nAdd = sent.length;
  const added = await post({ ...again, reason: 'came back as a viewer' });
  const newId = String(added.json.id ?? '');
  ok('add: 200, a new person, and their setup email goes to the address', added.status === 200 && !!newId && newId !== pat.id && added.json.emailSent === true && sent.length === nAdd + 1 && sent[nAdd].to === patEmail, added.json);
  const fresh = await row(newId);
  ok('the new row is exactly what was just ticked, with no password of its own yet', fresh.email === patEmail && fresh.role === 'viewer' && fresh.areas.join() === 'pipeline' && fresh.active && fresh.mustChangePassword && fresh.lastLoginAt === null && fresh.sessionVersion === 0);
  const old = await row(pat.id);
  ok('the removed row is never revived: still removed, off, with its old role and areas left as history', old.email === after.email && !old.active && old.role === 'support' && old.areas.join() === 'messages,problems' && old.passwordHash === after.passwordHash);
  const r2 = await roster();
  const listed = r2.list.filter(a => a.email === patEmail);
  ok('Team lists the address once: the new person, Invited', listed.length === 1 && listed[0].id === newId && statusOf(listed[0]).row === 'Invited' && !r2.list.some(a => a.id === pat.id), listed);
  jar = { admin_session: patCookie! };
  ok('the old session does not come back with the new person', (await resolveAdminSession()) === null);
  jar = {};
  ok('…nor does the old password', (await login(patEmail, patPw)).status === 401);
  ok('…nor the old link', (await setPw(patLink)).status === 404);
  const freshLink = linkIn(sent[nAdd]);
  const freshSet = await setPw(freshLink);
  await runAfter();
  const freshIn = await login(patEmail, PW);
  const freshCookie = cookieOut(freshIn.res, 'admin_session');
  jar = { admin_session: freshCookie ?? '' };
  const freshSession = await resolveAdminSession();
  ok('the new person sets their own password from the new setup email and signs in as a Viewer', freshSet.status === 200 && freshIn.status === 200 && freshSession?.adminId === newId && freshSession?.role === 'viewer' && JSON.stringify(freshSession?.areas) === '["pipeline"]', [freshSet.json, freshIn.json]);
  jar = OWNER;
  ok('What the removed person did stays theirs, not the new person’s', ((await call(auditGet, 'GET', `/api/admin/audit?admin=${newId}`)).json.entries as unknown[]).length === 0
    && ((await call(auditGet, 'GET', `/api/admin/audit?admin=${pat.id}`)).json.entries as unknown[]).length === 1);

  // ── Someone turned off, and someone only invited, can be removed too (the duplicate that couldn't be cleared) ──
  const nDup = sent.length;
  const dup = await post({ name: 'Dana Dup', email: `${TAG}+dana@t.local`, role: 'support', areas: ['messages'], reason: 'a mistake to clean up' });
  const dupId = String(dup.json.id ?? '');
  const dupLink = linkIn(sent[nDup]);
  jar = {};
  ok('(set-up) Dana is invited and their setup link works', dup.status === 200 && (await check(dupLink)).json.ok === true);
  jar = OWNER;
  ok('(set-up) Dana is turned off', (await patch({ id: dupId, active: false, reason: 'wrong address' })).status === 200);
  const dupGone = await remove({ id: dupId, reason: 'added by mistake' });
  ok('remove someone turned off who never set a password: 200', dupGone.status === 200 && (await row(dupId)).email === `${TAG}+dana@t.local#removed:${dupId}` && !(await row(dupId)).active, dupGone.json);
  jar = {};
  const dupSet = await setPw(dupLink);
  // The page is told what kind of link it is from the link itself, so the unknown one compared is a setup link too.
  const ghostSetup = await check(await signAdminSetPasswordToken({ adminId: 'no-such-admin-' + TAG, email: `${TAG}+ghost@t.local`, kind: 'setup' }, '48h'));
  const dupCheck = await check(dupLink);
  ok('their setup link is refused exactly like a link for an unknown login', dupSet.status === 404 && dupSet.text === ghostSet.text && dupCheck.text === ghostSetup.text && dupCheck.json.why === 'bad', [dupSet.text, dupCheck.text, ghostSetup.text]);
  jar = OWNER;
  const dup2 = await post({ name: 'Dana Dup', email: `${TAG}+dana@t.local`, role: 'support', areas: ['messages'], reason: 'the right person this time' });
  const dup2Id = String(dup2.json.id ?? '');
  ok('the address is added again, and removed again, and added a third time', dup2.status === 200 && (await remove({ id: dup2Id, reason: 'still wrong' })).status === 200
    && (await post({ name: 'Dana Dup', email: `${TAG}+dana@t.local`, role: 'support', areas: ['messages'], reason: 'third time' })).status === 200
    && (await prisma.adminUser.count({ where: { email: { startsWith: `${TAG}+dana@t.local` } } })) === 3 && (await roster()).list.filter(a => a.name === 'Dana Dup').length === 1);

  // ── Remove wins against a door that has already read the row (the doors' own writes are conditional, #769) ──
  // A temporary-password sign-in: past its password check when the owner removes them, before it stores its link.
  const tempPw = 'Temp-pass-123456';
  const racer = await prisma.adminUser.create({ data: { name: 'Race Temp', email: `${TAG}+racetemp@t.local`, passwordHash: await bcrypt.hash(tempPw, 4), passwordChangedAt: new Date(Date.now() - 86_400_000), role: 'support', active: true, mustChangePassword: true } });
  let racedRemove = 0;
  afterCompare = async () => { jar = OWNER; racedRemove = (await remove({ id: racer.id, reason: 'removed while they were signing in' })).status; jar = {}; };
  jar = {};
  const racedIn = await login(racer.email, tempPw);
  const racerRow = await row(racer.id);
  ok('Remove lands between a temporary-password sign-in’s check and its write', racedRemove === 200 && afterCompare === null && racerRow.email === `${racer.email}#removed:${racer.id}`, racedRemove);
  ok('…the sign-in answers exactly like an unknown login: no link, no cookie', racedIn.status === 401 && racedIn.text === nobody.text && racedIn.json.setPasswordToken === undefined && cookieOut(racedIn.res, 'admin_session') === null, racedIn.text);
  ok('…and nothing was written onto the removed row, and no sign-in was recorded', racerRow.setPasswordToken === null && racerRow.setPasswordTokenExpiry === null && racerRow.lastLoginAt === null && !racerRow.active
    && !(await bcrypt.compare(tempPw, racerRow.passwordHash)) && (await events({ accountId: racer.id, kind: 'signin_ok' })) === 0, { token: racerRow.setPasswordToken, lastLoginAt: racerRow.lastLoginAt });
  ok('…after which their address and password answer as unknown', (await login(racer.email, tempPw)).text === nobody.text);

  // A change of password: past its current-password check when the owner removes them, before it writes the new one.
  const chasePw = 'Chase-own-password-9!';
  const newPw = 'A-new-password-after-all-1!';
  const chase = await prisma.adminUser.create({ data: { name: 'Race Change', email: `${TAG}+racechange@t.local`, passwordHash: await bcrypt.hash(chasePw, 4), passwordChangedAt: new Date(Date.now() - 86_400_000), role: 'support', active: true } });
  const chaseJar = { admin_session: await signAdminToken({ adminId: chase.id, email: chase.email, name: chase.name, role: 'support', sv: 0 }) };
  let chaseRemove = 0;
  afterCompare = async () => { jar = OWNER; chaseRemove = (await remove({ id: chase.id, reason: 'removed while changing their password' })).status; jar = chaseJar; };
  jar = chaseJar;
  const cp = await call(adminChangePassword, 'POST', '/api/admin/change-password', { currentPassword: chasePw, newPassword: newPw });
  const chaseRow = await row(chase.id);
  ok('Remove lands between change password’s check and its write', chaseRemove === 200 && chaseRow.email === `${chase.email}#removed:${chase.id}`, chaseRemove);
  ok('…change password writes nothing and gives no new cookie', cp.status === 401 && cookieOut(cp.res, 'admin_session') === null && !(await bcrypt.compare(newPw, chaseRow.passwordHash)) && !(await bcrypt.compare(chasePw, chaseRow.passwordHash))
    && chaseRow.sessionVersion === 1 && !chaseRow.active && (await events({ accountId: chase.id, kind: 'password_changed', detail: 'changed on My profile' })) === 0, cp.json);
  ok('…and the removal stands: no session, and neither password signs in', (await resolveAdminSession()) === null && (await (async () => { jar = {}; return (await login(chase.email, newPw)).text === nobody.text && (await login(chase.email, chasePw)).text === nobody.text; })()));

  // A sign-in with their own password, past its check when the owner removes them: whatever it answers, nothing it
  // hands back is a way in.
  const ownPw = 'Own-password-race-7!';
  const late = await prisma.adminUser.create({ data: { name: 'Race Own', email: `${TAG}+raceown@t.local`, passwordHash: await bcrypt.hash(ownPw, 4), passwordChangedAt: new Date(Date.now() - 86_400_000), role: 'support', active: true } });
  let lateRemove = 0;
  afterCompare = async () => { jar = OWNER; lateRemove = (await remove({ id: late.id, reason: 'removed while they were signing in' })).status; jar = {}; };
  jar = {};
  const lateIn = await login(late.email, ownPw);
  const lateCookie = cookieOut(lateIn.res, 'admin_session');
  jar = lateCookie ? { admin_session: lateCookie } : {};
  const lateRow = await row(late.id);
  ok('Remove lands between an ordinary sign-in’s check and its answer: no session it hands back works, and the removal stands', lateRemove === 200 && (await resolveAdminSession()) === null
    && lateRow.email === `${late.email}#removed:${late.id}` && !lateRow.active && !(await bcrypt.compare(ownPw, lateRow.passwordHash)), { status: lateIn.status, cookie: !!lateCookie });
  jar = OWNER;
  ok('…and none of the three is on Team', !(await roster()).list.some(a => [racer.id, chase.id, late.id].includes(a.id)));

  // ── A role change gives only the three tiles (it used to take owner, and store anything unknown as manager) ──
  const mgrBefore = await row(mgr.id);
  for (const [what, role] of [['owner', 'owner'], ['a role that does not exist', 'admin'], ['an empty role', ''], ['null', null], ['a number', 5], ['a list', ['manager']]] as const) {
    const r = await patch({ id: mgr.id, role, reason: 'testing roles' });
    const noReason = await patch({ id: mgr.id, role });
    ok(`role change refuses ${what}, with Add someone’s words, before any reason is asked`, r.status === 400 && r.json.error === PICK_A_ROLE && r.json.error === 'Pick a role: Manager, Support or Viewer.' && noReason.status === 400 && noReason.json.error === PICK_A_ROLE, [r.json, noReason.json]);
  }
  ok('…and nobody’s role changed, nothing was audited', (await row(mgr.id)).role === mgrBefore.role && (await prisma.adminAuditLog.count({ where: { action: 'employee_role', targetId: mgr.id } })) === 0
    && (await prisma.adminUser.count({ where: { email: { startsWith: TAG }, role: 'owner' } })) === 2);
  ok('a role change still needs a reason', (await patch({ id: mgr.id, role: 'support' })).json.code === 'reason_required');
  const toSupport = await patch({ id: mgr.id, role: 'support', reason: 'moving to support' });
  const roleAudit = await prisma.adminAuditLog.findFirst({ where: { action: 'employee_role', targetId: mgr.id } });
  ok('one of the three tiles still works, audited with what changed', toSupport.status === 200 && toSupport.json.role === 'support' && (await row(mgr.id)).role === 'support'
    && JSON.stringify(roleAudit?.before) === '{"role":"manager"}' && JSON.stringify(roleAudit?.after) === '{"role":"support"}', [toSupport.json, roleAudit]);
  const off = await patch({ id: mgr.id, active: false, reason: 'testing turn off' });
  const on = await patch({ id: mgr.id, active: true, reason: 'testing turn on' });
  ok('turning someone off and back on works as before', off.status === 200 && off.json.active === false && on.status === 200 && on.json.active === true && (await row(mgr.id)).active
    && (await prisma.adminAuditLog.count({ where: { targetId: mgr.id, action: { in: ['employee_deactivate', 'employee_reactivate'] } } })) === 2, [off.json, on.json]);

  jar = {};
  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
