// Admin Team (#769, Cam 2026-12-17: "they need to be sent a setup email"): adding an admin employee sends a setup
// email with a one-use 48-hour link and never shows or returns a password; Send again replaces the link; Reset
// password emails a 1-hour link; expired, used and turned-off links are refused; the Add dialog's preview is the
// email that is sent. Real database; the routes are called directly. NO email is ever sent: Resend is stubbed at
// fetch, with a fake key. Run: npx tsx scripts/admin-team-db-test.ts
import bcrypt from 'bcryptjs';
import { decodeJwt, SignJWT } from 'jose';
import { NextRequest } from 'next/server';

process.env.JWT_SECRET ||= 'ci-only-not-a-real-secret-0123456789abcdef';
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
import { signAdminToken, resolveAdminSession } from '../src/lib/admin-session';
import { signOwnerToken, STEP_UP_MINUTES } from '../src/lib/owner-session';
import { statusOf, type Admin } from '../src/app/admin/employees/logic';
import { GET as employeesGet, POST as employeesPost, PATCH as employeesPatch } from '../src/app/api/admin/employees/route';
import { POST as previewPost } from '../src/app/api/admin/employees/preview/route';
import { POST as setPassword } from '../src/app/api/admin/set-password/route';
import { POST as checkLink } from '../src/app/api/admin/set-password/check/route';
import { POST as adminLogin } from '../src/app/api/admin/login/route';
import { POST as adminForgot } from '../src/app/api/admin/forgot-password/route';

const TAG = 'adminteamtest';
const PW = 'A-strong-password-42!';
const PW2 = 'Another-strong-pw-77!';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const isSha = (v: string | null) => !!v && /^[a-f0-9]{64}$/.test(v);
const near = (d: Date | null, hours: number) => !!d && Math.abs(d.getTime() - (Date.now() + hours * 3_600_000)) < 120_000;
/** A signed link's own expiry (seconds), about this many hours from now. */
const expNear = (exp: number, hours: number) => near(new Date(exp * 1000), hours);

async function cleanup() {
  const admins = (await prisma.adminUser.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } })).map(a => a.id);
  await prisma.rateLimit.deleteMany({ where: { OR: [{ key: { startsWith: 'admin-team:' } }, { key: { contains: '198.51.100.' } }, { key: { contains: TAG } }] } });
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
  ] as const) {
    const a = await post({ ...body, reason: 'new support hire' });
    const p = await preview(body);
    ok(`add and preview refuse ${what}`, a.status === 400 && a.json.error === msg && p.status === 400 && p.json.error === msg, [a.json, p.json]);
  }
  ok('…and nobody was added, nothing sent', (await prisma.adminUser.count({ where: { email: { startsWith: TAG } } })) === 2 && sent.length === 0);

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
  ok('…and the cap is recorded', (await events({ accountId: joId, kind: 'rate_limited', detail: 'setup email, too many for this person this hour' })) === 1);
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'admin-team:' } } });

  // The email fails: said, recorded, shown, and sendable again.
  failMail = true;
  const bad = await patch({ id: joId, action: 'setup_email' });
  failMail = false;
  ok('send again: an email that did not send is a 502 that says so', bad.status === 502 && bad.json.error === `The setup email to ${joEmail} did not send. Check the address and send it again.`, bad.json);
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
  const secret = new TextEncoder().encode(process.env.JWT_SECRET);
  const lapsed = await new SignJWT({ adminId: joId, email: joEmail, kind: 'setup', type: 'admin_set_password' }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt(Math.floor(Date.now() / 1000) - 49 * 3600).setExpirationTime(Math.floor(Date.now() / 1000) - 3600).sign(secret);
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
  ok('reset while turned off → the same', (await patch({ id: joId, action: 'reset_password', reason: 'testing reset off' })).status === 409);
  ok('turn back on: 200', (await patch({ id: joId, active: true, reason: 'testing turn on' })).status === 200);
  jar = {};
  const backOn = await setPw(t4);
  ok('turned back on, the old link is still dead', backOn.status === 400 && backOn.json.error === 'Token already used or invalid' && (await row(joId)).mustChangePassword, backOn.json);
  jar = OWNER;
  ok('roster: Invite expired until a new email is sent', statusOf((await roster()).list.find(a => a.id === joId)!).row === 'Invite expired');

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
  ok('reset: audited and recorded', ((await prisma.adminAuditLog.findFirst({ where: { action: 'employee_reset_password', targetId: joId } }))?.after as { resetEmail?: string })?.resetEmail === 'sent'
    && (await events({ accountId: joId, kind: 'password_changed', detail: 'made unusable, reset by the owner (reset link emailed)' })) === 1
    && (await events({ accountId: joId, kind: 'access_changed', detail: 'admin password reset link sent by the owner (1-hour link)' })) === 1);
  const ckR = await check(tR);
  ok('check: a reset link is not greeted as a new person', ckR.ok === true && ckR.kind === 'owner_reset', ckR);
  const usedR = await setPw(tR, PW2);
  await runAfter();
  ok('the reset link sets a new password, once', usedR.status === 200 && (await login(joEmail, PW2)).status === 200 && (await setPw(tR, PW)).status === 400
    && (await events({ accountId: joId, kind: 'password_changed', detail: 'set from the owner’s reset link' })) === 1, usedR.json);

  jar = OWNER;
  failMail = true;
  const resetBad = await patch({ id: joId, action: 'reset_password', reason: 'testing a failed reset email' });
  failMail = false;
  ok('reset: an email that did not send is said, with what did happen', resetBad.status === 502 && /password was reset and they’re signed out, but the email to .* did not send/.test(String(resetBad.json.error)), resetBad.json);
  ok('…and recorded', (await events({ accountId: joId, kind: 'access_changed', detail: 'admin password reset by the owner, the reset email did not send' })) === 1);
  const rc: number[] = [];
  for (let i = 0; i < 4; i++) rc.push((await patch({ id: joId, action: 'reset_password', reason: 'testing the reset cap' })).status);
  ok('reset: capped at 5 an hour per person', rc.join() === '200,200,200,429', rc);
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'admin-team:' } } });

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

  // ── An old temporary password still works (the mustChangePassword sign-in) ──
  const temp = await prisma.adminUser.create({ data: { name: 'Old Temp', email: `${TAG}+temp@t.local`, passwordHash: await bcrypt.hash('Temp-pass-123456', 4), passwordChangedAt: new Date(), role: 'support', active: true, mustChangePassword: true } });
  const tRow = (await roster()).list.find(a => a.id === temp.id)!;
  ok('an older login with a temporary password reads as before (not Invited)', statusOf(tRow).row === 'Never signed in' && tRow.setupEmail === null);
  jar = {};
  const tempLogin = await login(temp.email, 'Temp-pass-123456');
  ok('…and still signs in to be sent to set their own', tempLogin.status === 200 && tempLogin.json.mustChangePassword === true && typeof tempLogin.json.setPasswordToken === 'string' && cookieOut(tempLogin.res, 'admin_session') === null, tempLogin.json);
  const tempCheck = await check(String(tempLogin.json.setPasswordToken));
  const tempSet = await setPw(String(tempLogin.json.setPasswordToken));
  ok('…which works as before', tempCheck.ok === true && tempCheck.kind === null && tempSet.status === 200 && (await login(temp.email, PW)).status === 200
    && (await events({ accountId: temp.id, kind: 'password_changed', detail: 'set in place of a temporary password' })) === 1, [tempCheck, tempSet.json]);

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
