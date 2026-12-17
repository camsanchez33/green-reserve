// Admin Team (#769, Cam 2026-12-17: "they need to be sent a setup email"): adding an admin employee sends a setup
// email with a one-use 48-hour link and never shows or returns a password; Send again replaces the link; Reset
// password emails a 1-hour link; expired, used and turned-off links are refused; the Add dialog's preview is the
// email that is sent. The owner can always end a password: Reset password and Send setup email again replace it
// in the write that stores the new link (an old temporary password stops at once), a reset works on someone turned
// off (no email), and the hourly caps hold back the email only. Real database; the routes are called directly.
// NO email is ever sent: Resend is stubbed at fetch, with a fake key. Passes with or without JWT_SECRET set (every
// link is signed by the lib itself). Run: npx tsx scripts/admin-team-db-test.ts
import bcrypt from 'bcryptjs';
import { decodeJwt } from 'jose';
import { NextRequest } from 'next/server';

process.env.RESEND_API_KEY = 're_test_fake';
process.env.NEXT_PUBLIC_URL = 'https://greenreserve.test';

// Email stub: capture what would go to Resend; failMail makes Resend refuse. Nothing leaves this machine.
type Mail = { to: string; from: string; subject: string; html: string; text: string };
const sent: Mail[] = [];
let failMail = false;
globalThis.fetch = (async (_u: unknown, init?: { body?: unknown }) => {
  if (failMail) return new Response(JSON.stringify({ name: 'validation_error', message: 'refused' }), { status: 422, headers: { 'content-type': 'application/json' } });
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
import { statusOf, passwordLine, noPassword, type Admin } from '../src/app/admin/employees/logic';
import { NO_INBOX, ADDS_PER_OWNER_PER_HOUR } from '../src/lib/admin-team';
import { GET as employeesGet, POST as employeesPost, PATCH as employeesPatch } from '../src/app/api/admin/employees/route';
import { POST as previewPost } from '../src/app/api/admin/employees/preview/route';
import { POST as setPassword } from '../src/app/api/admin/set-password/route';
import { POST as checkLink } from '../src/app/api/admin/set-password/check/route';
import { POST as adminLogin } from '../src/app/api/admin/login/route';
import { POST as adminForgot } from '../src/app/api/admin/forgot-password/route';
import { POST as adminChangePassword } from '../src/app/api/admin/change-password/route';

// Runs once, right after the NEXT password compare resolves: it lands a write between a route's read of the row
// and its own write (a sign-in or a change of password that is already past its read when the owner acts).
let afterCompare: (() => Promise<unknown>) | null = null;
const realCompare = bcrypt.compare.bind(bcrypt) as (s: string, hash: string) => Promise<boolean>;
(bcrypt as unknown as { compare: typeof realCompare }).compare = async (s, hash) => {
  const r = await realCompare(s, hash);
  const h = afterCompare; afterCompare = null;
  if (h) await h();
  return r;
};

const TAG = 'adminteamtest';
const PW = 'A-strong-password-42!';
const PW2 = 'Another-strong-pw-77!';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const isSha = (v: string | null) => !!v && /^[a-f0-9]{64}$/.test(v);
const near = (d: Date | null, hours: number) => !!d && Math.abs(d.getTime() - (Date.now() + hours * 3_600_000)) < 120_000;
/** A signed link's own expiry (seconds), about this many hours from now. */
const expNear = (exp: number, hours: number) => near(new Date(exp * 1000), hours);

// The Team caps' own counters (fail-closed 'send:' keys): per person for each kind of link, per owner for adds.
const CAP_KEYS = [{ key: { startsWith: 'send:admin-setup:' } }, { key: { startsWith: 'send:admin-reset:' } }, { key: { startsWith: 'send:admin-add:' } }];
const clearCaps = () => prisma.rateLimit.deleteMany({ where: { OR: CAP_KEYS } });

async function cleanup() {
  const admins = (await prisma.adminUser.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } })).map(a => a.id);
  await prisma.rateLimit.deleteMany({ where: { OR: [...CAP_KEYS, { key: { contains: '198.51.100.' } }, { key: { contains: TAG } }] } });
  await prisma.securityEvent.deleteMany({ where: { OR: [{ email: { startsWith: TAG } }, { ip: { startsWith: '198.51.100.' } }] } }).catch(() => {});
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
const preview = (body: unknown) => call(previewPost, 'POST', '/api/admin/employees/preview', body);
const setPw = (token: string, password = PW) => call(setPassword, 'POST', '/api/admin/set-password', { token, password });
const check = async (token: string) => (await call(checkLink, 'POST', '/api/admin/set-password/check', { token })).json;
const login = (email: string, password: string) => call(adminLogin, 'POST', '/api/admin/login', { email, password });
const linkIn = (m: Mail) => (m.text.match(/https:\/\/greenreserve\.test\/admin\/set-password\?token=([A-Za-z0-9._-]+)/) ?? [])[1] ?? '';
const row = (id: string) => prisma.adminUser.findUniqueOrThrow({ where: { id } });
const events = (where: object) => prisma.securityEvent.count({ where });
const cookieOut = (res: Response, name: string) => ((res.headers.get('set-cookie') ?? '').match(new RegExp(`${name}=([^;]*)`)) ?? [])[1] ?? null;
const roster = async () => {
  const r = await employeesGet();
  const text = await r.text();
  return { text, list: JSON.parse(text) as Admin[] };
};

(async () => {
  if (!/localhost|127\.0\.0\.1|host=\/tmp/.test(process.env.DATABASE_URL ?? '')) { console.log('Refusing to run: DATABASE_URL is not a local database.'); process.exit(1); }
  await cleanup();
  const hash = await bcrypt.hash('owner-password-1', 4);

  const owner = await prisma.adminUser.create({ data: { name: 'Riley Owner', email: `${TAG}+owner@t.local`, passwordHash: hash, passwordChangedAt: new Date(), role: 'owner', active: true } });
  const ownerCookie = async (stepUpAt: Date) => {
    const s = await prisma.ownerSession.create({ data: { adminId: owner.id, method: 'totp', expiresAt: new Date(Date.now() + 3600_000), stepUpAt } });
    return { gr_owner: await signOwnerToken(s.id, owner.id, s.expiresAt) };
  };
  const OWNER = await ownerCookie(new Date());
  const STALE = await ownerCookie(new Date(Date.now() - (STEP_UP_MINUTES + 1) * 60_000));
  const mgr = await prisma.adminUser.create({ data: { name: 'Morgan Manager', email: `${TAG}+mgr@t.local`, passwordHash: hash, passwordChangedAt: new Date(), role: 'manager', active: true } });
  const MANAGER = { admin_session: await signAdminToken({ adminId: mgr.id, email: mgr.email, name: mgr.name, role: 'manager', sv: 0 }) };

  const jo = { name: '  Jo   Park ', email: `  ${TAG}+Jo@T.Local `, role: 'support', areas: ['messages', 'pipeline'] };
  const joEmail = `${TAG}+jo@t.local`;

  // ── Rules kept: owner only, step-up, reason ──
  jar = {};
  ok('add: no session → 401', (await post({ ...jo, reason: 'new support hire' })).status === 401);
  ok('preview: no session → 401', (await preview(jo)).status === 401);
  jar = MANAGER;
  ok('add: a manager → 403', (await post({ ...jo, reason: 'new support hire' })).status === 403);
  ok('preview: a manager → 403', (await preview(jo)).status === 403);
  ok('send setup email again: a manager → 403', (await patch({ id: owner.id, action: 'setup_email' })).status === 403);
  jar = STALE;
  const stale = await post({ ...jo, reason: 'new support hire' });
  ok('add: an owner who hasn’t confirmed recently → step-up', stale.status === 403 && stale.json.code === 'step_up', stale.json);
  ok('send setup email again: step-up too', (await patch({ id: mgr.id, action: 'setup_email' })).json.code === 'step_up');
  jar = OWNER;
  const noWhy = await post(jo);
  ok('add: no reason → asked for one, before anything happens', noWhy.status === 400 && noWhy.json.code === 'reason_required' && (await prisma.adminUser.count({ where: { email: joEmail } })) === 0 && sent.length === 0, noWhy.json);

  // ── Input is checked ──
  for (const [what, body, msg] of [
    ['no name', { ...jo, name: ' ' }, 'Add their name and email.'],
    ['no email', { ...jo, email: '' }, 'Add their name and email.'],
    ['a malformed email', { ...jo, email: 'jo@nowhere' }, 'That email doesn’t look right.'],
    ['no areas ticked', { ...jo, areas: [] }, 'Tick at least one area they can open.'],
    ['an address with no inbox', { ...jo, email: `${TAG}+walkin@noemail.greenreserve.app` }, NO_INBOX],
    ['the owner role', { ...jo, role: 'owner' }, 'Pick a role: Manager, Support or Viewer.'],
    ['a role that does not exist', { ...jo, role: 'admin' }, 'Pick a role: Manager, Support or Viewer.'],
    ['no role at all', { ...jo, role: undefined }, 'Pick a role: Manager, Support or Viewer.'],
  ] as const) {
    const a = await post({ ...body, reason: 'new support hire' });
    const p = await preview(body);
    ok(`add and preview refuse ${what}`, a.status === 400 && a.json.error === msg && p.status === 400 && p.json.error === msg, [a.json, p.json]);
  }
  ok('…and nobody was added (no owner, no default role), nothing sent', (await prisma.adminUser.count({ where: { email: { startsWith: TAG } } })) === 2 && sent.length === 0);
  // A Viewer's email never names an area the role line beside it rules out.
  const pvViewer = await preview({ ...jo, role: 'viewer', areas: ['pipeline', 'money', 'messages'] });
  ok('preview for a Viewer: the role line, and only what a Viewer can open', pvViewer.status === 200 && String(pvViewer.json.html).includes('Read-only, and only Pipeline and the Courses list.')
    && !/Money|Messages/.test(String(pvViewer.json.html)), pvViewer.status);

  // ── A cap on adds per owner per hour (counted only for an add that is good to go) ──
  const addKey = `send:admin-add:${owner.id}`;
  ok('the refused adds above did not count against the owner’s hourly adds', (await prisma.rateLimit.count({ where: { key: addKey } })) === 0);
  await prisma.rateLimit.create({ data: { key: addKey, count: ADDS_PER_OWNER_PER_HOUR, windowStart: new Date() } });
  const tooMany = await post({ ...jo, reason: 'new support hire' });
  ok('add: over the owner’s hourly cap → 429, nobody added, nothing sent, recorded', tooMany.status === 429 && tooMany.json.error === `You’ve added ${ADDS_PER_OWNER_PER_HOUR} people this hour. Try again later.`
    && (await prisma.adminUser.count({ where: { email: joEmail } })) === 0 && sent.length === 0
    && (await events({ accountId: owner.id, kind: 'rate_limited', detail: 'adding admin employees, too many this hour' })) === 1, tooMany.json);
  await clearCaps();

  // ── The owner sees the email before it goes ──
  const pv = await preview(jo);
  ok('preview: the email, to whom and from where, with nothing saved or sent', pv.status === 200 && pv.json.to === joEmail && pv.json.toName === 'Jo Park' && pv.json.from === 'admin@greenreserve.app'
    && pv.json.subject === 'Riley added you to the GreenReserve admin' && typeof pv.json.html === 'string' && sent.length === 0 && (await prisma.adminUser.count({ where: { email: joEmail } })) === 0, { ...pv.json, html: undefined });
  ok('preview: its link is dead (no token is made for a preview)', !String(pv.json.html).includes('set-password') && String(pv.json.html).includes('href="#"'));

  // ── Add someone sends a setup email; no password anywhere ──
  const added = await post({ ...jo, reason: 'new support hire' });
  const joId = String(added.json.id ?? '');
  ok('add: 200, says the email went', added.status === 200 && added.json.success === true && added.json.emailSent === true && added.json.email === joEmail && added.json.name === 'Jo Park', added.json);
  ok('add: the answer carries no password and no link', !/pass|token|\$2[aby]\$/i.test(added.text), added.text);
  const r1 = await row(joId);
  ok('add: name tidied, email trimmed and lowercased, role and areas as ticked', r1.name === 'Jo Park' && r1.email === joEmail && r1.role === 'support' && r1.areas.join() === 'pipeline,messages' && !!r1.areasSetAt && r1.active);
  ok('add: a password nobody knows, with its date, and they must set their own', /^\$2[aby]\$12\$/.test(r1.passwordHash) && !!r1.passwordChangedAt && r1.mustChangePassword);
  ok('add: exactly one email, to them, from admin@', sent.length === 1 && sent[0].to === joEmail && sent[0].from === 'GreenReserve <admin@greenreserve.app>', sent.map(m => [m.to, m.from]));
  const t1 = linkIn(sent[0]);
  const c1 = decodeJwt(t1) as { kind?: string; exp: number; adminId?: string };
  ok('add: the link is to /admin/set-password, signed for them, 48 hours', !!t1 && c1.adminId === joId && c1.kind === 'setup' && expNear(c1.exp, 48), c1);
  ok('add: only the link’s hash is stored, good for 48 hours', isSha(r1.setPasswordToken) && r1.setPasswordToken === hashToken(t1) && near(r1.setPasswordTokenExpiry, 48));
  const all1 = sent[0].html + sent[0].text;
  ok('the email says who added them, the role in plain words, the areas, where to sign in and how long the link works',
    ['Riley Owner added you to the GreenReserve admin as Support', 'Reads everything in their areas, answers messages, takes problems. No settings or deletes.', 'Pipeline and Messages', 'greenreserve.test/admin', '48 hours'].every(x => all1.includes(x)) && !/temporary/i.test(all1));
  ok('the preview equals the sent email (only the link differs)', sent[0].subject === pv.json.subject && sent[0].html.split(`https://greenreserve.test/admin/set-password?token=${t1}`).join('#') === pv.json.html);
  const createAudit = await prisma.adminAuditLog.findFirst({ where: { action: 'employee_create', targetId: joId } });
  ok('add: audited, with the reason and how the email went, and no secret', !!createAudit && createAudit.reason === 'new support hire' && (createAudit.after as { setupEmail?: string }).setupEmail === 'sent' && !/token|\$2[aby]\$/.test(JSON.stringify(createAudit.after)), createAudit?.after);
  ok('add: the link sent is a security event, and so is the account’s first (unusable) password',
    (await events({ accountId: joId, kind: 'access_changed', surface: 'admin', detail: 'admin setup email sent by the owner (48-hour link)' })) === 1
    && (await events({ accountId: joId, kind: 'password_changed', detail: 'new account with no usable password yet (setup email)' })) === 1);

  const dup = await post({ ...jo, reason: 'again' });
  ok('an address that already has a login gets a clear message (add and preview)', dup.status === 409 && dup.json.error === `${joEmail} already has an admin login. Find them on Team, or use another address.`
    && (await preview(jo)).status === 409 && sent.length === 1, dup.json);

  // ── No sign-in answer changes; nobody can sign in as them yet ──
  jar = {};
  const unknownLogin = await login(`${TAG}+nobody@t.local`, 'whatever-password-1');
  const invitedLogin = await login(joEmail, 'whatever-password-1');
  ok('sign-in: an invited login answers exactly like an unknown one', invitedLogin.status === 401 && unknownLogin.status === 401 && invitedLogin.text === unknownLogin.text, [invitedLogin.text, unknownLogin.text]);

  // ── Invited is a real status ──
  jar = OWNER;
  const g1 = await roster();
  const j1 = g1.list.find(a => a.id === joId)!;
  ok('roster: Invited, with when the email went and until when the link works', statusOf(j1).row === 'Invited' && statusOf(j1).tone === 'warn' && j1.setupEmail?.state === 'sent' && near(new Date(j1.linkExpiresAt!), 48), j1);
  ok('roster: never the link’s hash or a password', !g1.text.includes(r1.setPasswordToken!) && !/setPasswordToken|passwordHash/.test(g1.text));
  jar = MANAGER;
  ok('roster: a manager still reads it', (await employeesGet()).status === 200);
  jar = OWNER;

  // ── The set-password page's question ──
  jar = {};
  const ck1 = await check(t1);
  ok('check: a setup link greets by name and says where they sign in', ck1.ok === true && ck1.kind === 'setup' && ck1.firstName === 'Jo' && ck1.email === joEmail && ck1.signInPath === '/admin', ck1);
  ok('check: changes nothing (the link still works after)', (await row(joId)).setPasswordToken === hashToken(t1));
  const junk = await check('not.a.link');
  ok('check: a link we never signed → bad, and recorded', junk.ok === false && junk.why === 'bad' && (await events({ kind: 'signin_failed', surface: 'admin', detail: 'set password page opened, bad link' })) === 1, junk);

  // ── Send again: a new link replaces the old one ──
  jar = OWNER;
  const again = await patch({ id: joId, action: 'setup_email' });
  const t2 = linkIn(sent[1] ?? sent[0]);
  ok('send again: 200 with no reason asked, a second email, a new link', again.status === 200 && again.json.sent === 'setup' && sent.length === 2 && sent[1].to === joEmail && !!t2 && t2 !== t1 && (await row(joId)).setPasswordToken === hashToken(t2), again.json);
  const againAudit = await prisma.adminAuditLog.findFirst({ where: { action: 'employee_setup_email', targetId: joId } });
  ok('send again: audited with a fixed reason', !!againAudit && againAudit.reason === 'Sent the setup email again' && (againAudit.after as { setupEmail?: string }).setupEmail === 'sent', againAudit);
  jar = {};
  const old = await setPw(t1);
  ok('the older link stops working, and the refusal is recorded', old.status === 400 && old.json.error === 'Token already used or invalid' && (await row(joId)).mustChangePassword
    && (await events({ accountId: joId, kind: 'signin_failed', detail: 'set password, link already used or replaced' })) === 1, old.json);
  const ckOld = await check(t1);
  ok('check: the older link reads as used (ask for it again)', ckOld.ok === false && ckOld.why === 'used' && ckOld.kind === 'setup', ckOld);

  // A cap on resends per person per hour.
  jar = OWNER;
  const codes: number[] = [];
  for (let i = 0; i < 5; i++) codes.push((await patch({ id: joId, action: 'setup_email' })).status);
  ok('send again: capped at 5 an hour per person; the sixth sends nothing', codes.join() === '200,200,200,200,429' && sent.length === 6, codes);
  // The cap only ever holds back the email: the password and the link still end, and Team says no link is out.
  const jCapped = (await roster()).list.find(a => a.id === joId)!;
  ok('…but still ends the link (and the password), and Team says no link is out, never "expired"', (await row(joId)).setPasswordToken === null && (await check(linkIn(sent[5]))).ok === false
    && statusOf(jCapped).row === 'No link out' && !/expired/i.test(statusOf(jCapped).detail + passwordLine(jCapped)) && passwordLine(jCapped) === 'Not set yet · no link is out. Send the setup email again.', [statusOf(jCapped), passwordLine(jCapped)]);
  ok('…and the cap is recorded', (await events({ accountId: joId, kind: 'rate_limited', detail: 'setup email, too many for this person this hour' })) === 1);
  await clearCaps();

  // The email fails: said, recorded, shown, and sendable again.
  failMail = true;
  const bad = await patch({ id: joId, action: 'setup_email' });
  failMail = false;
  ok('send again: an email that did not send is a 502 that says so', bad.status === 502 && bad.json.error === `The setup email to ${joEmail} did not send, and any older link or temporary password of theirs no longer works. Check the address and send it again.`, bad.json);
  ok('…recorded', (await events({ accountId: joId, kind: 'access_changed', detail: 'admin setup link made by the owner, the email did not send' })) === 1
    && ((await prisma.adminAuditLog.findFirst({ where: { action: 'employee_setup_email', targetId: joId }, orderBy: { createdAt: 'desc' } }))!.after as { setupEmail?: string }).setupEmail === 'failed');
  ok('…and the roster says the email did not send (red), not Invited', statusOf((await roster()).list.find(a => a.id === joId)!).row === 'Setup email did not send');
  const n0 = sent.length;
  ok('send again then works', (await patch({ id: joId, action: 'setup_email' })).status === 200 && sent.length === n0 + 1 && statusOf((await roster()).list.find(a => a.id === joId)!).row === 'Invited');
  const t3 = linkIn(sent[sent.length - 1]);

  // ── Expired links ──
  await prisma.adminUser.update({ where: { id: joId }, data: { setPasswordTokenExpiry: new Date(Date.now() - 60_000) } });
  jar = {};
  const late = await setPw(t3);
  ok('an expired link is refused', late.status === 400 && late.json.error === 'Token expired' && (await row(joId)).mustChangePassword, late.json);
  const ckLate = await check(t3);
  ok('check: an expired setup link says expired', ckLate.ok === false && ckLate.why === 'expired' && ckLate.kind === 'setup', ckLate);
  jar = OWNER;
  const jExp = (await roster()).list.find(a => a.id === joId)!;
  ok('roster: Invite expired once the link has run out', statusOf(jExp).row === 'Invite expired' && statusOf(jExp).tone === 'bad', statusOf(jExp));
  // A link whose own 48 hours are up (whatever the row says).
  // Signed by the lib itself (whatever secret it loaded), with an expiry already an hour behind.
  const lapsed = await signAdminSetPasswordToken({ adminId: joId, email: joEmail, kind: 'setup' }, '1 hour ago');
  await prisma.adminUser.update({ where: { id: joId }, data: { setPasswordToken: hashToken(lapsed), setPasswordTokenExpiry: new Date(Date.now() + 3_600_000) } });
  jar = {};
  const lapsedSet = await setPw(lapsed);
  const ckLapsed = await check(lapsed);
  ok('a link past its own 48 hours is refused, and the page is told it expired', lapsedSet.status === 400 && lapsedSet.json.error === 'Invalid or expired token' && ckLapsed.ok === false && ckLapsed.why === 'expired' && ckLapsed.kind === 'setup', [lapsedSet.json, ckLapsed]);
  ok('…recorded', (await events({ accountId: joId, kind: 'signin_failed', detail: 'set password page opened, link expired' })) === 2);

  // ── Turning the person off kills the link for good ──
  jar = OWNER;
  ok('(set-up) a fresh link', (await patch({ id: joId, action: 'setup_email' })).status === 200);
  const t4 = linkIn(sent[sent.length - 1]);
  ok('turn off: 200', (await patch({ id: joId, active: false, reason: 'testing turn off' })).status === 200);
  const offRow = await row(joId);
  ok('turn off: the stored link is cleared', offRow.setPasswordToken === null && offRow.setPasswordTokenExpiry === null && !offRow.active);
  jar = {};
  const offSet = await setPw(t4);
  const ckOff = await check(t4);
  ok('a link for a turned-off login is refused', offSet.status === 403 && (await row(joId)).mustChangePassword && ckOff.ok === false && ckOff.why === 'off', [offSet.json, ckOff]);
  jar = OWNER;
  const offAgain = await patch({ id: joId, action: 'setup_email' });
  ok('send again while turned off → said plainly, nothing sent', offAgain.status === 409 && offAgain.json.error === 'Jo Park is turned off. Turn them back on first.', offAgain.json);
  // A reset still works on someone turned off (as before #769): the password ends, nothing is emailed.
  const nOff = sent.length;
  const offHash = (await row(joId)).passwordHash;
  const offReset = await patch({ id: joId, action: 'reset_password', reason: 'testing reset off' });
  ok('reset while turned off (never set a password): 200, the password is replaced, no email', offReset.status === 200 && offReset.json.sent === 'off' && sent.length === nOff
    && (await row(joId)).passwordHash !== offHash && (await row(joId)).setPasswordToken === null, offReset.json);
  ok('turn back on: 200', (await patch({ id: joId, active: true, reason: 'testing turn on' })).status === 200);
  jar = {};
  const backOn = await setPw(t4);
  ok('turned back on, the old link is still dead', backOn.status === 400 && backOn.json.error === 'Token already used or invalid' && (await row(joId)).mustChangePassword, backOn.json);
  jar = OWNER;
  const jBack = (await roster()).list.find(a => a.id === joId)!;
  ok('roster: no link is out until a new email is sent (a link ended by turning off never reads "expired")', statusOf(jBack).row === 'No link out' && statusOf(jBack).tone === 'bad' && !/expired/i.test(statusOf(jBack).detail + passwordLine(jBack)), [statusOf(jBack), passwordLine(jBack)]);

  // ── Using the link ──
  ok('(set-up) a fresh link', (await patch({ id: joId, action: 'setup_email' })).status === 200);
  const t5 = linkIn(sent[sent.length - 1]);
  jar = {};
  const svBefore = (await row(joId)).sessionVersion;
  const used = await setPw(t5);
  const r5 = await row(joId);
  ok('the link sets their password, once', used.status === 200 && used.json.role === 'support' && !r5.mustChangePassword && r5.setPasswordToken === null && r5.sessionVersion === svBefore + 1 && await bcrypt.compare(PW, r5.passwordHash), used.json);
  ok('…recorded as set from the setup email', (await events({ accountId: joId, kind: 'password_changed', detail: 'set from the setup email' })) === 1);
  const twice = await setPw(t5, PW2);
  ok('a used link is refused, and the page is told it was used', twice.status === 400 && twice.json.error === 'Token already used or invalid' && (await check(t5)).why === 'used' && await bcrypt.compare(PW, (await row(joId)).passwordHash), twice.json);
  await runAfter();
  const signIn = await login(joEmail, PW);
  const joCookie = cookieOut(signIn.res, 'admin_session');
  ok('they then sign in at the employee sign-in with their own password', signIn.status === 200 && !!joCookie && signIn.json.mustChangePassword === undefined, signIn.json);
  jar = OWNER;
  const jIn = (await roster()).list.find(a => a.id === joId)!;
  ok('roster: no longer Invited', statusOf(jIn).tone === 'ok' && jIn.setupEmail === null && jIn.linkExpiresAt === null, jIn);
  const noSetup = await patch({ id: joId, action: 'setup_email' });
  ok('send setup email to someone who set a password → pointed at Reset password', noSetup.status === 409 && noSetup.json.error === 'Jo Park has already set a password. Use Reset password instead.', noSetup.json);

  // ── Reset password is a link too ──
  await prisma.adminUser.update({ where: { id: joId }, data: { failedLoginAttempts: 5, lockoutUntil: new Date(Date.now() + 600_000) } });
  jar = { admin_session: joCookie! };
  ok('(set-up) their session is live', !!(await resolveAdminSession()));
  jar = OWNER;
  const resetNoWhy = await patch({ id: joId, action: 'reset_password' });
  ok('reset: a reason is still required', resetNoWhy.status === 400 && resetNoWhy.json.code === 'reason_required');
  const nR = sent.length;
  const reset = await patch({ id: joId, action: 'reset_password', reason: 'locked out of their account' });
  ok('reset: 200, a reset link went, and no password comes back', reset.status === 200 && reset.json.sent === 'reset' && sent.length === nR + 1 && !/pass|token|\$2[aby]\$/i.test(reset.text), reset.text);
  const rm = sent[sent.length - 1];
  const tR = linkIn(rm);
  const cR = decodeJwt(tR) as { kind?: string; exp: number };
  const rR = await row(joId);
  ok('reset: the email is to them, from noreply@, with a one-use 1-hour link', rm.to === joEmail && rm.from === 'GreenReserve <noreply@greenreserve.app>' && rm.subject === 'Set a new GreenReserve admin password'
    && cR.kind === 'owner_reset' && expNear(cR.exp, 1) && rR.setPasswordToken === hashToken(tR) && near(rR.setPasswordTokenExpiry, 1) && /1 hour/.test(rm.text) && !/temporary/i.test(rm.text), [rm.subject, cR]);
  ok('reset: the lockout clears and the old password stops working, as before', rR.failedLoginAttempts === 0 && rR.lockoutUntil === null && !(await bcrypt.compare(PW, rR.passwordHash)) && !!rR.passwordChangedAt && !rR.mustChangePassword);
  jar = { admin_session: joCookie! };
  ok('reset: their open sessions end', (await resolveAdminSession()) === null);
  jar = {};
  ok('reset: the old password no longer signs in', (await login(joEmail, PW)).status === 401);
  ok('reset: audited and recorded', ((await prisma.adminAuditLog.findFirst({ where: { action: 'employee_reset_password', targetId: joId }, orderBy: { createdAt: 'desc' } }))?.after as { resetEmail?: string })?.resetEmail === 'sent'
    && (await events({ accountId: joId, kind: 'password_changed', detail: 'made unusable, reset by the owner' })) === 1
    && (await events({ accountId: joId, kind: 'access_changed', detail: 'admin password reset link sent by the owner (1-hour link)' })) === 1);
  jar = OWNER;
  const jReset = (await roster()).list.find(a => a.id === joId)!;
  ok('roster (owner): reset, with until when the reset link works; never a link time on someone who has set a password', jReset.linkExpiresAt === null && jReset.passwordReset?.email === 'sent'
    && near(new Date(jReset.passwordReset.linkUntil!), 1) && noPassword(jReset) && passwordLine(jReset).startsWith('Reset · their link works until '), jReset);
  jar = MANAGER;
  const jMgr = (await roster()).list.find(a => a.id === joId)!;
  ok('roster (manager): none of that', jMgr.linkExpiresAt === null && !jMgr.passwordReset, jMgr);
  jar = {};
  const ckR = await check(tR);
  ok('check: a reset link is not greeted as a new person', ckR.ok === true && ckR.kind === 'owner_reset', ckR);
  const usedR = await setPw(tR, PW2);
  await runAfter();
  ok('the reset link sets a new password, once', usedR.status === 200 && (await login(joEmail, PW2)).status === 200 && (await setPw(tR, PW)).status === 400
    && (await events({ accountId: joId, kind: 'password_changed', detail: 'set from the owner’s reset link' })) === 1, usedR.json);

  jar = OWNER;
  ok('roster: once they set a password the reset no longer stands', !(await roster()).list.find(a => a.id === joId)!.passwordReset);
  failMail = true;
  const resetBad = await patch({ id: joId, action: 'reset_password', reason: 'testing a failed reset email' });
  failMail = false;
  ok('reset: an email that did not send is said, with what did happen', resetBad.status === 502 && /password was reset and they’re signed out, but the email to .* did not send/.test(String(resetBad.json.error)), resetBad.json);
  ok('…and recorded', (await events({ accountId: joId, kind: 'access_changed', detail: 'admin password reset by the owner, the reset email did not send' })) === 1);
  // The hourly cap holds back the email, never the reset.
  const rc: number[] = [];
  for (let i = 0; i < 3; i++) rc.push((await patch({ id: joId, action: 'reset_password', reason: 'testing the reset cap' })).status);
  jar = {};
  ok('(set-up) five resets this hour; they set a password from the fifth link and sign in', rc.join() === '200,200,200' && (await setPw(linkIn(sent[sent.length - 1]), PW)).status === 200);
  await runAfter();
  const capLogin = await login(joEmail, PW);
  const capCookie = cookieOut(capLogin.res, 'admin_session');
  await prisma.adminUser.update({ where: { id: joId }, data: { failedLoginAttempts: 3, lockoutUntil: new Date(Date.now() + 600_000) } });
  jar = OWNER;
  const nCap = sent.length;
  const capped = await patch({ id: joId, action: 'reset_password', reason: 'testing the reset cap' });
  const rCap = await row(joId);
  ok('reset over the cap: no email, and the answer says the reset happened without one', capped.status === 429 && capped.json.reset === true && sent.length === nCap
    && /password was reset and they’re signed out, but no email was sent/.test(String(capped.json.error)), capped.json);
  ok('…the password, the lockout and any stored link still end', !(await bcrypt.compare(PW, rCap.passwordHash)) && rCap.failedLoginAttempts === 0 && rCap.lockoutUntil === null && rCap.setPasswordToken === null && rCap.setPasswordTokenExpiry === null && !rCap.mustChangePassword);
  jar = { admin_session: capCookie! };
  ok('…and their sessions', !!capCookie && (await resolveAdminSession()) === null);
  jar = {};
  const capOld = await login(joEmail, PW);
  const capNobody = await login(`${TAG}+nobody2@t.local`, PW);
  ok('…the old password answers exactly like an unknown login', capOld.status === 401 && capOld.text === capNobody.text, [capOld.text, capNobody.text]);
  jar = OWNER;
  const jCap = (await roster()).list.find(a => a.id === joId)!;
  ok('…audited, recorded, and Team says no link has reached them', ((await prisma.adminAuditLog.findFirst({ where: { action: 'employee_reset_password', targetId: joId }, orderBy: { createdAt: 'desc' } }))!.after as { resetEmail?: string }).resetEmail === 'capped'
    && (await events({ accountId: joId, kind: 'password_changed', detail: 'made unusable, reset by the owner (no email: hourly cap)' })) === 1
    && (await events({ accountId: joId, kind: 'rate_limited', detail: 'owner reset link, too many for this person this hour' })) === 1
    && jCap.passwordReset?.email === 'capped' && passwordLine(jCap) === 'Reset · no link has reached them. Reset password sends one.', jCap);
  await clearCaps();

  // ── A reset works on someone turned off: the password ends, no email; a link goes once they are back on ──
  const patPw = 'Pat-own-password-55!';
  const pat = await prisma.adminUser.create({ data: { name: 'Pat Quinn', email: `${TAG}+pat@t.local`, passwordHash: await bcrypt.hash(patPw, 4), passwordChangedAt: new Date(Date.now() - 86_400_000), role: 'support', active: true, areas: ['messages'], areasSetAt: new Date() } });
  jar = {};
  const patIn = await login(pat.email, patPw);
  const patCookie = cookieOut(patIn.res, 'admin_session');
  ok('(set-up) Pat signs in with their own password', patIn.status === 200 && !!patCookie);
  jar = OWNER;
  ok('turn Pat off: 200', (await patch({ id: pat.id, active: false, reason: 'left the team' })).status === 200);
  // A lockout and a stored link still on the row (put there directly: turning off already cleared any link).
  await prisma.adminUser.update({ where: { id: pat.id }, data: { failedLoginAttempts: 4, lockoutUntil: new Date(Date.now() + 600_000), setPasswordToken: hashToken('a-link-from-before'), setPasswordTokenExpiry: new Date(Date.now() + 3_600_000) } });
  const patBefore = await row(pat.id);
  const nPat = sent.length;
  const patReset = await patch({ id: pat.id, action: 'reset_password', reason: 'left the team, end their password' });
  const patAfter = await row(pat.id);
  ok('reset while turned off: 200, and NO email', patReset.status === 200 && patReset.json.sent === 'off' && sent.length === nPat && !/pass|token|\$2[aby]\$/i.test(patReset.text), patReset.text);
  ok('…the password is replaced by one nobody knows, sessions end, the lockout and any stored link clear', !(await bcrypt.compare(patPw, patAfter.passwordHash)) && /^\$2[aby]\$12\$/.test(patAfter.passwordHash)
    && patAfter.sessionVersion === patBefore.sessionVersion + 1 && patAfter.failedLoginAttempts === 0 && patAfter.lockoutUntil === null && patAfter.setPasswordToken === null && patAfter.setPasswordTokenExpiry === null
    && patAfter.passwordChangedAt!.getTime() > patBefore.passwordChangedAt!.getTime() && !patAfter.active && !patAfter.mustChangePassword);
  ok('…audited with the reason, and recorded as a password change', ((await prisma.adminAuditLog.findFirst({ where: { action: 'employee_reset_password', targetId: pat.id } }))?.after as { resetEmail?: string })?.resetEmail === 'off'
    && (await events({ accountId: pat.id, kind: 'password_changed', detail: 'made unusable, reset by the owner while turned off (no email)' })) === 1);
  const patOff = (await roster()).list.find(a => a.id === pat.id)!;
  ok('…Team says no link is out and how they get one', patOff.passwordReset?.email === 'off' && passwordLine(patOff) === 'Reset · no link is out. After you turn them back on, Reset password sends one.', patOff);
  ok('turn Pat back on: 200', (await patch({ id: pat.id, active: true, reason: 'back on the team' })).status === 200);
  jar = {};
  const patOld = await login(pat.email, patPw);
  const patNobody = await login(`${TAG}+nobody3@t.local`, patPw);
  ok('turned back on, the old password is refused, exactly like an unknown login', patOld.status === 401 && patOld.text === patNobody.text, [patOld.text, patNobody.text]);
  jar = { admin_session: patCookie! };
  ok('…and the session from before is dead', (await resolveAdminSession()) === null);
  jar = OWNER;
  const patOn = (await roster()).list.find(a => a.id === pat.id)!;
  ok('…Team still says they have no password, and that Reset password sends a link', noPassword(patOn) && passwordLine(patOn) === 'Reset · no link has reached them. Reset password sends one.', patOn);
  const patLink = await patch({ id: pat.id, action: 'reset_password', reason: 'send them a link now they are back' });
  const patT = linkIn(sent[sent.length - 1]);
  jar = {};
  ok('Reset password then emails them a working link', patLink.status === 200 && patLink.json.sent === 'reset' && sent.length === nPat + 1 && sent[nPat].to === pat.email && (await check(patT)).ok === true
    && (await setPw(patT, PW2)).status === 200 && (await login(pat.email, PW2)).status === 200);
  await runAfter();
  jar = OWNER;
  ok('…after which Team says nothing more about their password', !noPassword((await roster()).list.find(a => a.id === pat.id)!));

  const ownerReset = await patch({ id: (await prisma.adminUser.create({ data: { name: 'Other Owner', email: `${TAG}+owner2@t.local`, passwordHash: hash, passwordChangedAt: new Date(), role: 'owner', active: true } })).id, action: 'reset_password', reason: 'testing owner reset' });
  ok('owners still can’t be reset from here', ownerReset.status === 403);
  ok('…nor set up from here', (await patch({ id: (await prisma.adminUser.findUniqueOrThrow({ where: { email: `${TAG}+owner2@t.local` } })).id, action: 'setup_email' })).status === 403);
  ok('reset of someone who no longer exists → a plain 404', (await patch({ id: 'no-such-admin-' + TAG, action: 'reset_password', reason: 'testing missing' })).status === 404);

  // ── An add whose email fails: still added, said, and sendable again ──
  failMail = true;
  const sam = await post({ name: 'Sam Lee', email: `${TAG}+sam@t.local`, role: 'viewer', areas: ['pipeline'], reason: 'new viewer' });
  failMail = false;
  const samId = String(sam.json.id ?? '');
  ok('add with a failed email: the person is still added, and the answer says the email did not send', sam.status === 200 && sam.json.emailSent === false && !!samId && (await row(samId)).mustChangePassword, sam.json);
  ok('…audited as not sent, and the roster says so', ((await prisma.adminAuditLog.findFirst({ where: { action: 'employee_create', targetId: samId } }))!.after as { setupEmail?: string }).setupEmail === 'failed'
    && statusOf((await roster()).list.find(a => a.id === samId)!).row === 'Setup email did not send');
  const nS = sent.length;
  const samAgain = await patch({ id: samId, action: 'setup_email' });
  ok('Send again then delivers a working link', samAgain.status === 200 && sent.length === nS + 1 && sent[nS].to === `${TAG}+sam@t.local` && (await check(linkIn(sent[nS]))).ok === true);
  // Reset on someone still invited sends their setup email again instead (48 hours), as the course Team does.
  const nI = sent.length;
  const invitedReset = await patch({ id: samId, action: 'reset_password', reason: 'they lost the email' });
  ok('reset on someone who never set a password sends the setup email again instead', invitedReset.status === 200 && invitedReset.json.sent === 'setup' && sent.length === nI + 1 && (decodeJwt(linkIn(sent[nI])) as { kind?: string }).kind === 'setup', invitedReset.json);
  // Over the cap, Send again changes nothing; a Reset still ends the password and the link, without an email.
  for (let i = 0; i < 3; i++) await patch({ id: samId, action: 'setup_email' });
  const samLink = (await row(samId)).setPasswordToken;
  const samHash = (await row(samId)).passwordHash;
  const nC = sent.length;
  const samCapSend = await patch({ id: samId, action: 'setup_email' });
  const samMid = await row(samId);
  ok('send again over the cap: no email, said so, and the password and the link still end', samCapSend.status === 429 && samCapSend.json.reset === true && /was not sent/.test(String(samCapSend.json.error)) && sent.length === nC
    && !!samLink && samMid.setPasswordToken === null && samMid.setPasswordTokenExpiry === null && samMid.passwordHash !== samHash && samMid.mustChangePassword
    && (await events({ accountId: samId, kind: 'password_changed', detail: 'made unusable by the owner (setup email held back: hourly cap)' })) === 1, samCapSend.json);
  const samCapReset = await patch({ id: samId, action: 'reset_password', reason: 'the wrong person has their email' });
  ok('reset over the cap on someone who never set a password: no email, but the password and the link end', samCapReset.status === 429 && samCapReset.json.reset === true && sent.length === nC
    && (await row(samId)).setPasswordToken === null && (await row(samId)).passwordHash !== samMid.passwordHash && (await row(samId)).mustChangePassword
    && (await events({ accountId: samId, kind: 'password_changed', detail: 'made unusable, reset by the owner (no email: hourly cap)' })) === 1, samCapReset.json);
  await clearCaps();

  // ── An old temporary password: the sign-in path keeps working until the owner ends it ──
  const tempPw = 'Temp-pass-123456';
  const tempUser = async (who: string) => prisma.adminUser.create({ data: { name: `Old ${who}`, email: `${TAG}+${who.toLowerCase()}@t.local`, passwordHash: await bcrypt.hash(tempPw, 4), passwordChangedAt: new Date(Date.now() - 86_400_000), role: 'support', active: true, mustChangePassword: true } });
  const temp = await tempUser('Temp');
  const tRow = (await roster()).list.find(a => a.id === temp.id)!;
  ok('an older login with a temporary password reads as before (not Invited)', statusOf(tRow).row === 'Never signed in' && tRow.setupEmail === null);
  jar = {};
  const tempLogin = await login(temp.email, tempPw);
  ok('…and still signs in to be sent to set their own', tempLogin.status === 200 && tempLogin.json.mustChangePassword === true && typeof tempLogin.json.setPasswordToken === 'string' && cookieOut(tempLogin.res, 'admin_session') === null, tempLogin.json);
  const tempCheck = await check(String(tempLogin.json.setPasswordToken));
  const tempSet = await setPw(String(tempLogin.json.setPasswordToken));
  ok('…which works as before', tempCheck.ok === true && tempCheck.kind === null && tempSet.status === 200 && (await login(temp.email, PW)).status === 200
    && (await events({ accountId: temp.id, kind: 'password_changed', detail: 'set in place of a temporary password' })) === 1, [tempCheck, tempSet.json]);
  await runAfter();

  // The owner can end it. Send setup email: the temporary password stops in the write that stores the new link.
  const nobody = await login(`${TAG}+nobody4@t.local`, tempPw);
  for (const [who, body, how] of [
    ['Viasetup', { action: 'setup_email' }, 'Send setup email'],
    ['Viareset', { action: 'reset_password', reason: 'their temporary password was passed around' }, 'Reset password'],
  ] as const) {
    const t = await tempUser(who);
    // A link they got by signing in with the temporary password a moment ago, and a lockout.
    const mid = await login(t.email, tempPw);
    await prisma.adminUser.update({ where: { id: t.id }, data: { failedLoginAttempts: 4, lockoutUntil: new Date(Date.now() + 600_000) } });
    const before = await row(t.id);
    jar = OWNER;
    const n = sent.length;
    const r = await patch({ id: t.id, ...body });
    const after = await row(t.id);
    const tok = linkIn(sent[sent.length - 1]);
    ok(`${how} on an old temporary password: 200, the setup email goes`, r.status === 200 && r.json.sent === 'setup' && sent.length === n + 1 && sent[n].to === t.email, r.json);
    ok('…the same write ends the temporary password, with its date, the lockout and their sessions, and stores the new link', !(await bcrypt.compare(tempPw, after.passwordHash)) && /^\$2[aby]\$12\$/.test(after.passwordHash)
      && after.passwordChangedAt!.getTime() > before.passwordChangedAt!.getTime() && after.failedLoginAttempts === 0 && after.lockoutUntil === null && after.sessionVersion === before.sessionVersion + 1
      && after.setPasswordToken === hashToken(tok) && near(after.setPasswordTokenExpiry, 48) && after.mustChangePassword);
    ok('…recorded as a password change', (await events({ accountId: t.id, kind: 'password_changed', detail: 'made unusable by the owner (new setup link)' })) === 1);
    jar = {};
    const old = await login(t.email, tempPw);
    ok('…the temporary password now answers exactly like an unknown login', old.status === 401 && old.text === nobody.text && old.json.mustChangePassword === undefined && old.json.setPasswordToken === undefined, [old.text, nobody.text]);
    ok('…the link they got by signing in with it is dead; the emailed one works', (await setPw(String(mid.json.setPasswordToken), PW2)).status === 400 && (await check(tok)).ok === true && (await setPw(tok, PW2)).status === 200 && (await login(t.email, PW2)).status === 200);
    await runAfter();
    jar = OWNER;
  }

  // ── The owner's kill wins against a temporary-password sign-in that has already read the row ──
  for (const [who, body, how] of [
    ['Racesetup', { action: 'setup_email' }, 'Send setup email'],
    ['Racereset', { action: 'reset_password', reason: 'their temporary password leaked' }, 'Reset password'],
  ] as const) {
    const t = await tempUser(who);
    const n = sent.length;
    let killed = 0;
    // Lands after the sign-in read the row and found the password right, before it writes its set-password link.
    afterCompare = async () => { jar = OWNER; killed = (await patch({ id: t.id, ...body })).status; jar = {}; };
    jar = {};
    const raced = await login(t.email, tempPw);
    const after = await row(t.id);
    const ownerTok = linkIn(sent[sent.length - 1]);
    ok(`${how} lands between a temporary-password sign-in's read and its write`, killed === 200 && sent.length === n + 1 && afterCompare === null, killed);
    ok('…the sign-in answers exactly like a wrong password: no link, no cookie', raced.status === 401 && raced.text === nobody.text && cookieOut(raced.res, 'admin_session') === null, raced.text);
    ok('…it leaves the owner’s link on the row and records a failed sign-in, not a sign-in', after.setPasswordToken === hashToken(ownerTok) && near(after.setPasswordTokenExpiry, 48) && !(await bcrypt.compare(tempPw, after.passwordHash)) && after.lastLoginAt === null
      && (await events({ accountId: t.id, kind: 'signin_ok' })) === 0 && (await events({ accountId: t.id, kind: 'signin_failed', detail: 'wrong password' })) === 1, { token: after.setPasswordToken === hashToken(ownerTok), lastLoginAt: after.lastLoginAt });
    ok('…the temporary password stays dead and the emailed link works', (await login(t.email, tempPw)).status === 401 && (await check(ownerTok)).ok === true);
  }
  // Without the owner in between, the same sign-in still works (the normal case is unchanged).
  const calm = await tempUser('Calm');
  const calmIn = await login(calm.email, tempPw);
  ok('a temporary-password sign-in with nothing in between: as before', calmIn.status === 200 && calmIn.json.mustChangePassword === true && (await row(calm.id)).setPasswordToken === hashToken(String(calmIn.json.setPasswordToken)) && !!(await row(calm.id)).lastLoginAt
    && (await events({ accountId: calm.id, kind: 'signin_ok' })) === 1, calmIn.json);

  // ── …and against a change of password that has already checked the current one ──
  const chasePw = 'Chase-own-password-9!';
  const thiefPw = 'A-new-password-by-thief-1!';
  const chase = await prisma.adminUser.create({ data: { name: 'Chase Lin', email: `${TAG}+chase@t.local`, passwordHash: await bcrypt.hash(chasePw, 4), passwordChangedAt: new Date(Date.now() - 86_400_000), role: 'support', active: true } });
  const chaseJar = { admin_session: await signAdminToken({ adminId: chase.id, email: chase.email, name: chase.name, role: 'support', sv: 0 }) };
  const nCh = sent.length;
  let chaseKilled = 0;
  afterCompare = async () => { jar = OWNER; chaseKilled = (await patch({ id: chase.id, action: 'reset_password', reason: 'their laptop was stolen' })).status; jar = chaseJar; };
  jar = chaseJar;
  const cp = await call(adminChangePassword, 'POST', '/api/admin/change-password', { currentPassword: chasePw, newPassword: thiefPw });
  const chaseRow = await row(chase.id);
  ok('the owner’s reset lands between change password’s check and its write', chaseKilled === 200 && sent.length === nCh + 1, chaseKilled);
  ok('…change password answers as for a wrong current password, with no new cookie', cp.status === 401 && cp.json.error === 'Current password is incorrect' && cookieOut(cp.res, 'admin_session') === null, cp.json);
  ok('…the reset stands: neither password works, the owner’s link is on the row, sessions are over', !(await bcrypt.compare(thiefPw, chaseRow.passwordHash)) && !(await bcrypt.compare(chasePw, chaseRow.passwordHash))
    && chaseRow.setPasswordToken === hashToken(linkIn(sent[nCh])) && chaseRow.sessionVersion === 1 && (await resolveAdminSession()) === null);
  jar = {};
  ok('…recorded as a failed try, never as a password changed on My profile', (await login(chase.email, thiefPw)).status === 401
    && (await events({ accountId: chase.id, kind: 'signin_failed', detail: 'change password, wrong current password' })) === 1 && (await events({ accountId: chase.id, kind: 'password_changed', detail: 'changed on My profile' })) === 0);
  // Without the owner in between, changing a password works as before.
  const dana = await prisma.adminUser.create({ data: { name: 'Dana Roe', email: `${TAG}+dana@t.local`, passwordHash: await bcrypt.hash(chasePw, 4), passwordChangedAt: new Date(Date.now() - 86_400_000), role: 'support', active: true } });
  jar = { admin_session: await signAdminToken({ adminId: dana.id, email: dana.email, name: dana.name, role: 'support', sv: 0 }) };
  const dcp = await call(adminChangePassword, 'POST', '/api/admin/change-password', { currentPassword: chasePw, newPassword: PW2 });
  const danaCookie = cookieOut(dcp.res, 'admin_session');
  ok('change password with nothing in between: as before (new password, version up by one, old cookie dead)', dcp.status === 200 && dcp.json.signedOutElsewhere === true && (await row(dana.id)).sessionVersion === 1 && await bcrypt.compare(PW2, (await row(dana.id)).passwordHash)
    && (await resolveAdminSession()) === null, dcp.json);
  jar = { admin_session: danaCookie! };
  ok('…and the cookie it hands back is live', !!danaCookie && (await resolveAdminSession())?.adminId === dana.id);

  // ── Turn off signs them out for good: a cookie from before never works again ──
  const tess = await prisma.adminUser.create({ data: { name: 'Tess Hale', email: `${TAG}+tess@t.local`, passwordHash: await bcrypt.hash(chasePw, 4), passwordChangedAt: new Date(Date.now() - 86_400_000), role: 'support', active: true } });
  jar = {};
  const tessIn = await login(tess.email, chasePw);
  const tessCookie = cookieOut(tessIn.res, 'admin_session');
  jar = { admin_session: tessCookie! };
  ok('(set-up) Tess is signed in', !!tessCookie && (await resolveAdminSession())?.adminId === tess.id);
  jar = OWNER;
  const tessOff = await patch({ id: tess.id, active: false, reason: 'on leave' });
  ok('turn off: every session they have ends with it (the version goes up)', tessOff.status === 200 && (await row(tess.id)).sessionVersion === 1 && !(await row(tess.id)).active);
  jar = { admin_session: tessCookie! };
  ok('…signed out while off', (await resolveAdminSession()) === null);
  jar = OWNER;
  ok('turn back on: 200, and the version does not move', (await patch({ id: tess.id, active: true, reason: 'back from leave' })).status === 200 && (await row(tess.id)).sessionVersion === 1);
  jar = { admin_session: tessCookie! };
  ok('…the cookie from before still does not work', (await resolveAdminSession()) === null);
  jar = {};
  const tessBack = await login(tess.email, chasePw);
  jar = { admin_session: cookieOut(tessBack.res, 'admin_session') ?? '' };
  ok('…she signs in again with her own password', tessBack.status === 200 && (await resolveAdminSession())?.adminId === tess.id);
  jar = OWNER;
  ok('a role change alone signs nobody out', (await patch({ id: tess.id, role: 'manager', reason: 'promoted' })).status === 200 && (await row(tess.id)).sessionVersion === 1);

  // ── Forgot password answers the same for anyone ──
  const f1 = await call(adminForgot, 'POST', '/api/admin/forgot-password', { email: `${TAG}+sam@t.local` });
  const f2 = await call(adminForgot, 'POST', '/api/admin/forgot-password', { email: `${TAG}+nobody@t.local` });
  await runAfter();
  ok('forgot password: the same answer for an invited login and an unknown address', f1.status === 200 && f1.text === f2.text && f1.text === '{"success":true}', [f1.text, f2.text]);

  jar = {};
  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
