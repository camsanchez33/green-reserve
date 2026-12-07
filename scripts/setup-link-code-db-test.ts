// SETUP-LINK-CODE (Cam 2026-12-07: "the first page they open when starting their setup is create password; don't you
// think it should have some verification?"): the setup link's emailed code, through the real routes
// (/api/setup/open, /code, /verify, /use) on a real database.
//  1. Opening sends nothing and says only the masked address; set-password is refused with no verified code.
//  2. Send me a code: to the link's own address (an address in the body is ignored), noreply@, the subject
//     "Your GreenReserve code: 123456"; only an HMAC stored, 10 minutes; nothing of the code in the answer.
//  3. Wrong codes get one answer; a new code ends the last; five wrong tries end the code (parallel guesses too);
//     an expired code and a used code get the same answer.
//  4. A right code: the proof cookie (httpOnly, /api/setup only), used once. Set-password then works only from that
//     browser, only for 30 minutes, only for that link.
//  5. A code and a proof for one link are nothing on another link.
//  6. Send caps per link and per address, the tries cap per address; all fail CLOSED when the counter breaks.
//  7. Every refused link gets the open door's one answer on the new routes; 404 with the switch off.
//  8. A link sent before this step (no code columns set) works through the new step. A manager's link too.
//  9. The owner-email change (lib/owner-email-change): the old link sends no code; the new link's code goes to the
//     new address.
// 10. A failed send leaves no live code.
// 12. A link's whole life: 20 codes at most (fails closed); 20 wrong codes in total revoke the link.
// 13. A failed send writes its own security row.
// 14. The older set-your-password link (lib/operator-setup) is neither minted nor honoured for an owner of a
//     new-setup course (CourseSetup); old-era courses and forgot-password links are untouched.
// 11. securityEvent rows: setup_code_sent, second_factor_failed, setup_code_verified, password_changed, rate_limited.
// Resend is stubbed (every email is captured, none leaves). Run: npx tsx scripts/setup-link-code-db-test.ts
import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { createHash } from 'crypto';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers');
nextHeaders.headers = async () => new Headers({ 'user-agent': 'test-browser' });
// Admin routes (section 14) read their session from this jar; the setup routes take no session.
let jar: Record<string, string> = {};
nextHeaders.cookies = async () => ({ get: (k: string) => (jar[k] ? { name: k, value: jar[k] } : undefined), getAll: () => Object.entries(jar).map(([name, value]) => ({ name, value })), has: (k: string) => k in jar, set: () => {} });
const afterTasks: Promise<unknown>[] = [];
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextServer = require('next/server');
nextServer.after = (task: unknown) => { afterTasks.push(Promise.resolve(typeof task === 'function' ? (task as () => unknown)() : task).catch(() => {})); };
type Sent = { from: string; to: string; subject: string; html: string; text: string };
const sent: Sent[] = [];
let sendFails = false;
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('resend').Resend = class { emails = { send: async (o: Sent) => { if (sendFails) return { data: null, error: { message: 'Resend down' } }; sent.push(o); return { data: { id: 'stub' }, error: null }; } }; };

process.env.NEXT_PUBLIC_URL = 'https://greenreserve.test';

import { prisma } from '../src/lib/prisma';
import { setupV2Switch } from '../src/lib/onboarding-switch';
import { hashToken } from '../src/lib/token-hash';
import { verifyToken } from '../src/lib/auth';
import { NOREPLY_EMAIL } from '../src/lib/contact';
import { issueSetupLinkV2, newSetupToken, SETUP_LINK_FAILED, SETUP_LINK_RATE_LIMITED, type SetupRecipient } from '../src/lib/setup-link';
import {
  SETUP_CODE_COOKIE, SETUP_CODE_WRONG, SETUP_CODE_NEEDED, SETUP_CODE_TOO_MANY, SETUP_CODE_SEND_FAILED, SETUP_CODE_MAX_TRIES,
  SETUP_CODE_TTL_MS, SETUP_CODE_VERIFIED_MS, SETUP_CODES_PER_LINK_HOUR, SETUP_CODES_PER_IP_HOUR, SETUP_CODE_TRIES_PER_IP,
  hashSetupCode, maskEmail,
} from '../src/lib/setup-link-code';
import { changeOwnerEmail } from '../src/lib/owner-email-change';
import { signAdminToken } from '../src/lib/admin-session';
import { issueSetupLink, NewSetupCourseError, OLD_LINK_ADMIN_MESSAGE, OLD_LINK_OWNER_MESSAGE } from '../src/lib/operator-setup';
import { SETUP_CODES_PER_LINK_LIFE, SETUP_CODE_WRONG_PER_LINK_LIFE } from '../src/lib/setup-link-code';
import { readFileSync } from 'fs';
import { GET as resetGET, POST as resetPOST } from '../src/app/api/auth/reset-password/route';
import { POST as inquiriesPOST } from '../src/app/api/admin/inquiries/route';
import { POST as previewPOST } from '../src/app/api/preview/send/route';
import { POST as openPOST } from '../src/app/api/setup/open/route';
import { POST as codePOST } from '../src/app/api/setup/code/route';
import { POST as verifyPOST } from '../src/app/api/setup/verify/route';
import { POST as usePOST } from '../src/app/api/setup/use/route';

const TAG = 'setuplinkcode';
const MAIL = (n: string) => `${TAG}+${n}@t.local`;
const PW = 'Correct-Horse-9-Battery';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
let ipN = 0;
const freshIp = () => `203.0.${113 + Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}`;
type Opts = { ip?: string; cookie?: string };
const jpost = (path: string, body: unknown, o: Opts = {}) => new NextRequest(`http://localhost/api/setup/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-real-ip': o.ip ?? freshIp(), 'user-agent': 'test-browser', ...(o.cookie ? { cookie: o.cookie } : {}) } });
type Answer = { status: number; j: Record<string, unknown>; text: string; setCookie: string };
const answer = async (r: Response): Promise<Answer> => { const text = await r.text(); let j: Record<string, unknown> = {}; try { j = JSON.parse(text); } catch { /* not JSON */ } return { status: r.status, j, text, setCookie: r.headers.get('set-cookie') ?? '' }; };
const open = async (token: unknown, o?: Opts) => answer(await openPOST(jpost('open', { token }, o)));
const send = async (token: unknown, o?: Opts, extra: Record<string, unknown> = {}) => answer(await codePOST(jpost('code', { token, ...extra }, o)));
const verify = async (token: unknown, code: unknown, o?: Opts) => answer(await verifyPOST(jpost('verify', { token, code }, o)));
const use = async (token: unknown, password: unknown, o?: Opts) => answer(await usePOST(jpost('use', { token, password }, o)));

const GENERIC = JSON.stringify({ error: SETUP_LINK_FAILED });
const WRONG = JSON.stringify({ error: SETUP_CODE_WRONG, wrongCode: true });
const NEEDED = JSON.stringify({ error: SETUP_CODE_NEEDED, needCode: true });
const SUBJECT = /^Your GreenReserve code: (\d{6})$/;
const codeIn = (m: Sent | undefined) => (m?.subject.match(SUBJECT) ?? [])[1] ?? '';
const lastCode = () => codeIn(sent[sent.length - 1]);
const proofCookie = (a: Answer) => { const m = a.setCookie.match(new RegExp(`${SETUP_CODE_COOKIE}=([A-Za-z0-9_-]{43})`)); return m ? `${SETUP_CODE_COOKIE}=${m[1]}` : ''; };
const other = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
const linkOf = (token: string) => prisma.setupLink.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } });
const events = (kind: string, accountId: string) => prisma.securityEvent.findMany({ where: { kind, accountId }, orderBy: { createdAt: 'asc' } });
const tokOf = (url: string) => new URL(url).searchParams.get('t')!;

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.securityEvent.deleteMany({ where: { OR: [{ email: { startsWith: TAG } }, { userAgent: 'test-browser' }] } }).catch(() => {});
  await prisma.rateLimit.deleteMany({ where: { OR: [{ key: { startsWith: 'setup-link:' } }, { key: { startsWith: 'setup-code:' } }, { key: { startsWith: 'secev:' } }] } }).catch(() => {});
  await prisma.sentMessage.deleteMany({ where: { OR: [{ courseId: { in: ids } }, { to: { startsWith: TAG } }] } }).catch(() => {});
  const inqs = (await prisma.courseInquiry.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } })).map(i => i.id);
  await prisma.inquiryStatusEvent.deleteMany({ where: { inquiryId: { in: inqs } } });
  await prisma.courseInquiry.deleteMany({ where: { id: { in: inqs } } });
  await prisma.adminAuditLog.deleteMany({ where: { actorName: `${TAG} admin` } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

let n = 0;
/** A new owner with a course in setup and one link to them. */
async function fresh(name = 'Jo Park') {
  n++;
  const op = await prisma.courseOperator.create({ data: { name, email: MAIL(`owner${n}`), password: 'x' } });
  const course = await prisma.course.create({ data: { name: `${TAG} Course ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, setup: { create: {} } } });
  const token = tokOf((await issueSetupLinkV2(course.id, { operatorId: op.id })).url);
  return { op, course, token, link: await linkOf(token) };
}
/** Send a code and type it back: the proof cookie of the browser that did. */
async function verified(token: string) {
  await send(token);
  return proofCookie(await verify(token, lastCode()));
}

(async () => {
  await cleanup();
  setupV2Switch.isOn = () => true;

  // ---------- 1. Opening sends nothing; no password without a code ----------
  const a = await fresh();
  sent.length = 0;
  const o1 = await open(a.token);
  ok('open: says where the code will go, masked, and that no code was typed here', o1.status === 200 && o1.j.email === maskEmail(a.op.email) && o1.j.email === 's•••@t.local' && o1.j.codeVerified === false, o1.j);
  ok('…never the address itself', !o1.text.includes(a.op.email));
  ok('…and opening sends no email and stores no code (link scanners open links)', sent.length === 0 && (await linkOf(a.token)).codeHash === null && (await linkOf(a.token)).codeSentAt === null);
  const u0 = await use(a.token, PW);
  const opAfterU0 = await prisma.courseOperator.findUniqueOrThrow({ where: { id: a.op.id } });
  ok('use with no verified code: refused (400, needCode), the link unspent, the password untouched', u0.status === 400 && u0.text === NEEDED && !(await linkOf(a.token)).usedAt && opAfterU0.password === 'x' && opAfterU0.sessionVersion === a.op.sessionVersion, u0);
  ok('…no session cookie', !u0.setCookie.includes('gr_operator='));
  ok('…recorded as a refused link in the security log', (await events('signin_failed', a.op.id)).some(e => e.detail === 'setup link use, no verified code'));
  ok('…a made-up cookie is no better', (await use(a.token, PW, { cookie: `${SETUP_CODE_COOKIE}=${'A'.repeat(43)}` })).text === NEEDED);

  // ---------- 2. Send me a code ----------
  const s1 = await send(a.token, undefined, { email: 'attacker@evil.test', to: 'attacker@evil.test' });
  const code1 = lastCode();
  const row1 = await linkOf(a.token);
  ok('send: answers only { ok: true }', s1.status === 200 && s1.text === JSON.stringify({ ok: true }), s1);
  ok('…one email, to the link’s own address (an address in the body is ignored), from noreply@', sent.length === 1 && sent[0].to === a.op.email && sent[0].from.includes(`<${NOREPLY_EMAIL}>`), sent.map(m => `${m.from} → ${m.to}`));
  ok('…subject "Your GreenReserve code: 123456", the code alone on its own line in the text', SUBJECT.test(sent[0].subject) && sent[0].text.split('\n').includes(code1), sent[0].subject);
  ok('…no code in the answer or its cookies', !s1.text.includes(code1) && !s1.setCookie);
  ok('…stored as an HMAC bound to the link, never the code or a plain hash of it', !!row1.codeHash && /^[0-9a-f]{64}$/.test(row1.codeHash) && row1.codeHash === hashSetupCode(row1.id, code1) && row1.codeHash !== createHash('sha256').update(code1).digest('hex') && !JSON.stringify(row1).includes(`"${code1}"`));
  ok('…good for 10 minutes, no tries used', Math.abs(row1.codeExpiresAt!.getTime() - Date.now() - SETUP_CODE_TTL_MS) < 30_000 && row1.codeAttempts === 0 && !!row1.codeSentAt);
  ok('…securityEvent setup_code_sent', (await events('setup_code_sent', a.op.id)).length === 1 && (await events('setup_code_sent', a.op.id))[0].email === a.op.email);
  ok('…the SentMessage log keeps no code', (await prisma.sentMessage.findMany({ where: { to: a.op.email } })).every(m => !JSON.stringify(m).includes(code1)));

  // ---------- 3. Wrong codes, a new code, lockout, expiry ----------
  const w1 = await verify(a.token, other(code1));
  ok('a wrong code: 400 with the one answer, no cookie', w1.status === 400 && w1.text === WRONG && !w1.setCookie, w1);
  ok('…one try used, securityEvent second_factor_failed', (await linkOf(a.token)).codeAttempts === 1 && (await events('second_factor_failed', a.op.id)).length === 1);
  const shapes = [await verify(a.token, ''), await verify(a.token, '12345'), await verify(a.token, 1234567), await verify(a.token, null)];
  ok('…a short, empty or non-text code gets the same answer', shapes.every(r => r.text === WRONG), shapes.map(r => r.text));
  // A new code ends the last (and gives the tries back for the new one).
  await send(a.token);
  const code2 = lastCode();
  if (code2 === code1) { await send(a.token); }
  const code2b = lastCode();
  ok('a new code: tries start again', (await linkOf(a.token)).codeAttempts === 0 && sent.every(m => m.to === a.op.email));
  if (code2b !== code1) ok('…and the old code no longer works', (await verify(a.token, code1)).text === WRONG);
  // Four wrong, then the right one still works (five tries in all).
  const b = await fresh();
  await send(b.token);
  const bCode = lastCode();
  for (let i = 0; i < SETUP_CODE_MAX_TRIES - 1; i++) await verify(b.token, other(bCode));
  ok('four wrong tries leave the code alive', (await linkOf(b.token)).codeAttempts === SETUP_CODE_MAX_TRIES - 1 && !!(await linkOf(b.token)).codeHash);
  const bRight = await verify(b.token, bCode);
  ok('…and the right code on the fifth try works', bRight.status === 200 && !!proofCookie(bRight), bRight);
  // Five wrong end it.
  const c = await fresh();
  await send(c.token);
  const cCode = lastCode();
  const cWrongs: Answer[] = [];
  for (let i = 0; i < SETUP_CODE_MAX_TRIES; i++) cWrongs.push(await verify(c.token, other(cCode)));
  const cRow = await linkOf(c.token);
  ok('five wrong tries: each the same answer, and the code is ended', cWrongs.every(r => r.status === 400 && r.text === WRONG) && cRow.codeHash === null && cRow.codeExpiresAt === null, cRow.codeAttempts);
  const cLate = await verify(c.token, cCode);
  ok('…the right code afterwards gets the same answer (lockout)', cLate.status === 400 && cLate.text === WRONG && !cLate.setCookie && !(await linkOf(c.token)).codeVerifiedAt);
  ok('…the link itself still opens, and a new code works', (await open(c.token)).status === 200 && !!(await verified(c.token)));
  // Parallel guesses never compare more than five times.
  const p = await fresh();
  await send(p.token);
  const pCode = lastCode();
  const guesses = Array.from({ length: 12 }, (_, i) => String((Number(pCode) + 1 + i) % 1_000_000).padStart(6, '0'));
  const burst = await Promise.all(guesses.map(g => verify(p.token, g)));
  const pRow = await linkOf(p.token);
  ok('twelve guesses at once: all refused, at most five compared, the code ended', burst.every(r => r.text === WRONG) && pRow.codeAttempts <= SETUP_CODE_MAX_TRIES && pRow.codeHash === null && (await verify(p.token, pCode)).text === WRONG, pRow.codeAttempts);
  // Expiry.
  const e = await fresh();
  await send(e.token);
  const eCode = lastCode();
  await prisma.setupLink.update({ where: { id: e.link.id }, data: { codeExpiresAt: new Date(Date.now() - 1000) } });
  const eLate = await verify(e.token, eCode);
  ok('an expired code (10 minutes): the same answer, nothing verified', eLate.status === 400 && eLate.text === WRONG && !(await linkOf(e.token)).codeVerifiedAt);
  ok('…no code sent at all: the same answer', (await verify((await fresh()).token, '123456')).text === WRONG);

  // ---------- 4. A right code, once; then the password ----------
  await send(a.token);
  const aCode = lastCode();
  const v1 = await verify(a.token, aCode);
  const aCookie = proofCookie(v1);
  const aRow = await linkOf(a.token);
  ok('a right code: 200 { ok: true } and the proof cookie', v1.status === 200 && v1.text === JSON.stringify({ ok: true }) && !!aCookie, v1);
  ok('…httpOnly, SameSite=strict, only for /api/setup, for 30 minutes', /HttpOnly/i.test(v1.setCookie) && /SameSite=strict/i.test(v1.setCookie) && /Path=\/api\/setup(;|$)/i.test(v1.setCookie) && v1.setCookie.includes(`Max-Age=${SETUP_CODE_VERIFIED_MS / 1000}`), v1.setCookie.replace(/=[A-Za-z0-9_-]{43}/, '=…'));
  ok('…only the proof’s hash is stored; the code is used up', aRow.codeHash === null && !!aRow.codeVerifiedAt && aRow.codeProofHash === hashToken(aCookie.split('=')[1]) && !JSON.stringify(aRow).includes(aCookie.split('=')[1]));
  ok('…securityEvent setup_code_verified', (await events('setup_code_verified', a.op.id)).length === 1);
  const again = await verify(a.token, aCode);
  ok('the same code a second time: refused (used once)', again.status === 400 && again.text === WRONG && !again.setCookie);
  ok('open from that browser says the code was typed; from another it does not', (await open(a.token, { cookie: aCookie })).j.codeVerified === true && (await open(a.token)).j.codeVerified === false);
  ok('use from another browser (no cookie) is still refused', (await use(a.token, PW)).text === NEEDED && !(await linkOf(a.token)).usedAt);
  // The 30 minutes.
  await prisma.setupLink.update({ where: { id: a.link.id }, data: { codeVerifiedAt: new Date(Date.now() - SETUP_CODE_VERIFIED_MS - 1000) } });
  const stale = await use(a.token, PW, { cookie: aCookie });
  ok('use more than 30 minutes after the code: refused, the link unspent', stale.status === 400 && stale.text === NEEDED && !(await linkOf(a.token)).usedAt && (await open(a.token, { cookie: aCookie })).j.codeVerified === false);
  await prisma.setupLink.update({ where: { id: a.link.id }, data: { codeVerifiedAt: new Date(Date.now() - SETUP_CODE_VERIFIED_MS + 60_000) } });
  const weak = await use(a.token, 'short', { cookie: aCookie });
  ok('a weak password is still the password rule, the link unspent', weak.status === 400 && String(weak.j.error).startsWith('Password must') && !(await linkOf(a.token)).usedAt);
  const u1 = await use(a.token, PW, { cookie: aCookie });
  await Promise.all(afterTasks);
  const opA = await prisma.courseOperator.findUniqueOrThrow({ where: { id: a.op.id } });
  const session = (u1.setCookie.match(/gr_operator=([^;]+)/) ?? [])[1] ?? '';
  ok('use inside the 30 minutes, from that browser: the password is set and the owner signed in', u1.status === 200 && u1.j.ok === true && u1.j.redirect === '/dashboard/setup' && await bcrypt.compare(PW, opA.password) && (await verifyToken(session))?.operatorId === a.op.id, u1.j);
  ok('…the link is spent, the proof gone from the link and the browser', !!(await linkOf(a.token)).usedAt && (await linkOf(a.token)).codeProofHash === null && new RegExp(`${SETUP_CODE_COOKIE}=;[^,]*Max-Age=0`, 'i').test(u1.setCookie), u1.setCookie.replace(/gr_operator=[^;]+/, 'gr_operator=…'));
  ok('…securityEvent password_changed (set via the link) and signin_ok', (await events('password_changed', a.op.id)).some(ev => ev.detail === 'owner, onboarding setup link') && (await events('signin_ok', a.op.id)).length === 1);
  const spent = [await open(a.token, { cookie: aCookie }), await send(a.token), await verify(a.token, aCode), await use(a.token, PW, { cookie: aCookie })];
  ok('the spent link: open, send, verify and use all get the one link answer', spent.every(r => r.status === 400 && r.text === GENERIC), spent.map(r => r.text));

  // ---------- 5. One link's code and proof are nothing on another ----------
  const x = await fresh();
  const y = await fresh();
  await send(x.token);
  let xCode = lastCode();
  await send(y.token);
  let yCode = lastCode();
  while (xCode === yCode) { await send(y.token, { ip: freshIp() }); yCode = lastCode(); }
  const cross = await verify(y.token, xCode);
  ok('link X’s code typed on link Y: the wrong-code answer, nothing verified on Y', cross.status === 400 && cross.text === WRONG && !(await linkOf(y.token)).codeVerifiedAt);
  ok('…and X’s code is untouched by it', (await linkOf(x.token)).codeAttempts === 0 && !!(await linkOf(x.token)).codeHash);
  const xCookie = proofCookie(await verify(x.token, xCode));
  const crossUse = await use(y.token, PW, { cookie: xCookie });
  ok('link X’s proof cookie on link Y: set-password refused, Y unspent', !!xCookie && crossUse.status === 400 && crossUse.text === NEEDED && !(await linkOf(y.token)).usedAt);
  ok('…and the same stored hash would not help: the HMAC is bound to the link id', hashSetupCode(x.link.id, xCode) !== hashSetupCode(y.link.id, xCode));
  xCode = '';

  // ---------- 6. Caps ----------
  const r = await fresh();
  sent.length = 0;
  const perLink: Answer[] = [];
  for (let i = 0; i < SETUP_CODES_PER_LINK_HOUR + 1; i++) perLink.push(await send(r.token));
  const liveBefore = lastCode();
  ok(`per link: ${SETUP_CODES_PER_LINK_HOUR} codes an hour, then 429 from any address, and no email`, perLink.slice(0, -1).every(q => q.status === 200) && perLink[perLink.length - 1].status === 429 && perLink[perLink.length - 1].j.error === SETUP_CODE_TOO_MANY && sent.length === SETUP_CODES_PER_LINK_HOUR, perLink.map(q => q.status));
  ok('…the last code sent still works (a refused send ends nothing)', (await verify(r.token, liveBefore)).status === 200);
  ok('…securityEvent rate_limited', (await prisma.securityEvent.count({ where: { kind: 'rate_limited', accountId: r.op.id, detail: 'setup link code, send' } })) === 1);
  const oneIp = freshIp();
  const many = [await fresh(), await fresh(), await fresh()];
  sent.length = 0;
  const perIp: number[] = [];
  for (let i = 0; i < SETUP_CODES_PER_IP_HOUR + 1; i++) perIp.push((await send(many[i % 3].token, { ip: oneIp })).status);
  ok(`per address: ${SETUP_CODES_PER_IP_HOUR} codes an hour across links, then 429`, perIp.slice(0, -1).every(q => q === 200) && perIp[perIp.length - 1] === 429 && sent.length === SETUP_CODES_PER_IP_HOUR, perIp);
  ok('…another address still gets one for the same link', (await send(many[0].token)).status === 200);
  const triesIp = freshIp();
  const t = await fresh();
  let lastTry: Answer = await verify(t.token, '000000', { ip: triesIp });
  for (let i = 1; i < SETUP_CODE_TRIES_PER_IP + 1; i++) lastTry = await verify(t.token, '000000', { ip: triesIp });
  ok(`tries per address: after ${SETUP_CODE_TRIES_PER_IP} in 15 minutes the address is refused (429)`, lastTry.status === 429 && lastTry.j.error === SETUP_LINK_RATE_LIMITED, lastTry);
  // Fail closed: the counter's table is unreachable.
  const f = await fresh();
  await send(f.token);
  const fCode = lastCode();
  sent.length = 0;
  const realQueryRaw = prisma.$queryRaw.bind(prisma);
  const quiet = console.error; console.error = () => {};
  (prisma as unknown as { $queryRaw: unknown }).$queryRaw = async () => { throw new Error('RateLimit is down'); };
  const closedSend = await send(f.token);
  const closedTry = await verify(f.token, fCode);
  (prisma as unknown as { $queryRaw: unknown }).$queryRaw = realQueryRaw;
  console.error = quiet;
  ok('a broken counter: no code is sent (fails closed)', closedSend.status === 429 && sent.length === 0, closedSend);
  ok('…and no code is checked (fails closed)', closedTry.status === 429 && !(await linkOf(f.token)).codeVerifiedAt, closedTry);
  ok('…with the counter back, the same code works', (await verify(f.token, fCode)).status === 200);

  // ---------- 7. Refused links and the switch ----------
  const revoked = await fresh();
  await prisma.setupLink.update({ where: { id: revoked.link.id }, data: { revokedAt: new Date() } });
  const expiredL = await fresh();
  await prisma.setupLink.update({ where: { id: expiredL.link.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  sent.length = 0;
  const refused = [
    await send('A'.repeat(43)), await send('garbage'), await send(undefined), await send(42), await send(revoked.token), await send(expiredL.token),
    await verify('B'.repeat(43), '123456'), await verify(revoked.token, '123456'), await verify(expiredL.token, '123456'), await verify(undefined, undefined),
  ];
  ok('made-up, malformed, missing, revoked and expired links on /code and /verify: the open door’s one answer', refused.every(q => q.status === 400 && q.text === GENERIC), refused.map(q => q.text));
  ok('…and no email for any of them', sent.length === 0);
  setupV2Switch.isOn = () => false;
  const offs = [await send(x.token), await verify(x.token, '123456')];
  setupV2Switch.isOn = () => true;
  ok('switch off: /code and /verify answer 404', offs.every(q => q.status === 404), offs.map(q => q.status));

  // ---------- 8. A link sent before this step; a manager's link ----------
  n++;
  const oldOp = await prisma.courseOperator.create({ data: { name: 'Old Link', email: MAIL(`owner${n}`), password: 'x' } });
  const oldCourse = await prisma.course.create({ data: { name: `${TAG} Course ${n}`, slug: `${TAG}-${n}`, operatorId: oldOp.id, setup: { create: {} } } });
  const oldToken = newSetupToken();
  // Written with only the columns that existed before the migration, three days ago.
  await prisma.$executeRaw`INSERT INTO "SetupLink" ("id", "courseId", "operatorId", "email", "role", "tokenHash", "sentAt", "expiresAt", "createdAt")
    VALUES (${`${TAG}-old-${Date.now()}`}, ${oldCourse.id}, ${oldOp.id}, ${oldOp.email}, 'owner', ${hashToken(oldToken)}, now() - interval '3 days', now() + interval '4 days', now() - interval '3 days')`;
  sent.length = 0;
  const oldOpen = await open(oldToken);
  const oldNoCode = await use(oldToken, PW);
  const oldCookie = await verified(oldToken);
  const oldUse = await use(oldToken, PW, { cookie: oldCookie });
  ok('a link sent before this step: opens, asks for a code, and then sets the password', oldOpen.status === 200 && oldOpen.j.codeVerified === false && oldNoCode.text === NEEDED && sent.length === 1 && sent[0].to === oldOp.email && oldUse.status === 200 && oldUse.j.redirect === '/dashboard/setup', { oldOpen: oldOpen.j, oldUse: oldUse.j });
  const staff = await prisma.courseStaff.create({ data: { courseId: oldCourse.id, email: MAIL('manager'), password: 'x', name: 'Ivy Invited', invitedAt: new Date() } });
  const mTok = tokOf((await issueSetupLinkV2(oldCourse.id, { staffId: staff.id } as SetupRecipient)).url);
  sent.length = 0;
  const mNo = await use(mTok, PW);
  const mCookie = await verified(mTok);
  const mUse = await use(mTok, PW, { cookie: mCookie });
  ok('a manager’s link: refused without a code; the code goes to the manager; then they are signed in', mNo.text === NEEDED && sent.length === 1 && sent[0].to === MAIL('manager') && mUse.status === 200 && mUse.setCookie.includes('gr_operator='), mUse.j);
  ok('…with the manager’s own security rows', (await events('setup_code_sent', staff.id)).length === 1 && (await events('setup_code_verified', staff.id)).length === 1 && (await events('password_changed', staff.id)).length === 1);

  // ---------- 9. The owner-email change ----------
  const ch = await fresh();
  const chCookie = await verified(ch.token);
  const newEmail = MAIL('corrected');
  const changed = await changeOwnerEmail({ courseId: ch.course.id, operatorId: ch.op.id, email: newEmail, live: false, actorName: `${TAG} manager` });
  sent.length = 0;
  const afterChange = [await open(ch.token, { cookie: chCookie }), await send(ch.token), await verify(ch.token, '123456'), await use(ch.token, PW, { cookie: chCookie })];
  ok('owner email changed: the old link sends no code and sets no password, even with a code already verified', changed.ok && afterChange.every(q => q.status === 400 && q.text === GENERIC) && sent.length === 0 && (await prisma.courseOperator.findUniqueOrThrow({ where: { id: ch.op.id } })).password === 'x', afterChange.map(q => q.text));
  const newTok = tokOf((await issueSetupLinkV2(ch.course.id, { operatorId: ch.op.id })).url);
  const newOpen = await open(newTok);
  await send(newTok);
  ok('…the new link’s code goes to the new address only', newOpen.j.email === maskEmail(newEmail) && sent.length === 1 && sent[0].to === newEmail && (await linkOf(newTok)).email === newEmail, sent.map(m => m.to));
  const newUse = await use(newTok, PW, { cookie: proofCookie(await verify(newTok, lastCode())) });
  ok('…and it sets the password for the changed login', newUse.status === 200 && await bcrypt.compare(PW, (await prisma.courseOperator.findUniqueOrThrow({ where: { id: ch.op.id } })).password));

  // ---------- 10. A failed send ----------
  const sf = await fresh();
  await send(sf.token);
  const sfCode = lastCode();
  sent.length = 0;
  const quiet2 = console.error; console.error = () => {};
  sendFails = true;
  const failedSend = await send(sf.token);
  sendFails = false;
  console.error = quiet2;
  const sfRow = await linkOf(sf.token);
  ok('a send that fails: 502 with plain words, no live code left, no "sent" event for it', failedSend.status === 502 && failedSend.j.error === SETUP_CODE_SEND_FAILED && sfRow.codeHash === null && (await events('setup_code_sent', sf.op.id)).length === 1, failedSend);
  const sfEvents = await events('setup_code_send_failed', sf.op.id);
  ok('…and its own security row (setup_code_send_failed), with no code in it', sfEvents.length === 1 && sfEvents[0].email === sf.op.email && sfEvents[0].detail === 'owner, setup link', sfEvents.map(ev => ev.detail));
  ok('…the earlier code was replaced, so it no longer works either', (await verify(sf.token, sfCode)).text === WRONG);

  // ---------- 12. A link's whole life ----------
  const life = await fresh();
  await send(life.token);
  // 19 already sent over the week (the hourly caps make that a matter of days; the counter is set here).
  await prisma.rateLimit.update({ where: { key: `setup-code:send:life:${life.link.id}` }, data: { count: SETUP_CODES_PER_LINK_LIFE - 1 } });
  await prisma.rateLimit.deleteMany({ where: { key: `setup-code:send:link:${life.link.id}` } });
  sent.length = 0;
  const life20 = await send(life.token);
  const life21 = await send(life.token);
  const lifeLast = lastCode();
  ok(`a link sends ${SETUP_CODES_PER_LINK_LIFE} codes in its life; the next ask revokes it and gets "ask GreenReserve for a new one", though the hour's cap has room`, life20.status === 200 && life21.status === 400 && life21.text === GENERIC && sent.length === 1 && !!(await linkOf(life.token)).revokedAt && (await linkOf(life.token)).codeHash === null, [life20.status, life21.text]);
  ok('…securityEvent locked_out, once', (await events('locked_out', life.op.id)).length === 1 && (await events('locked_out', life.op.id))[0].detail === `setup link revoked after ${SETUP_CODES_PER_LINK_LIFE} codes sent`);
  const lifeAfter = [await open(life.token), await send(life.token), await verify(life.token, lifeLast), await use(life.token, PW)];
  ok('…after that every door gets the link’s one answer, the last code included', lifeAfter.every(q => q.status === 400 && q.text === GENERIC) && (await events('locked_out', life.op.id)).length === 1, lifeAfter.map(q => q.text));
  // A broken counter refuses the send (fails closed) but never revokes a link.
  const lifeDown = await fresh();
  await send(lifeDown.token);
  const realRaw = prisma.$queryRaw.bind(prisma);
  const hush = console.error; console.error = () => {};
  (prisma as unknown as { $queryRaw: unknown }).$queryRaw = async () => { throw new Error('RateLimit is down'); };
  const downSend = await send(lifeDown.token);
  (prisma as unknown as { $queryRaw: unknown }).$queryRaw = realRaw;
  console.error = hush;
  ok('…a broken counter refuses the send with "try again" and revokes nothing', downSend.status === 429 && downSend.j.error === SETUP_CODE_TOO_MANY && !(await linkOf(lifeDown.token)).revokedAt && (await open(lifeDown.token)).status === 200, downSend);
  const lifeKey = await prisma.rateLimit.findUniqueOrThrow({ where: { key: `setup-code:send:life:${life.link.id}` } });
  ok('…counted on a 7-day key under the fail-closed prefix', lifeKey.key.startsWith('setup-code:') && lifeKey.count === SETUP_CODES_PER_LINK_LIFE + 1);
  // 20 wrong codes in total, across four codes of five tries each.
  const wl = await fresh();
  const wlAnswers: Answer[] = [];
  for (let round = 0; round < SETUP_CODE_WRONG_PER_LINK_LIFE / SETUP_CODE_MAX_TRIES; round++) {
    await send(wl.token);
    const cd = lastCode();
    for (let i = 0; i < SETUP_CODE_MAX_TRIES; i++) {
      if (wlAnswers.length === SETUP_CODE_WRONG_PER_LINK_LIFE - 1) ok('19 wrong codes in total: the link still works', !(await linkOf(wl.token)).revokedAt && (await open(wl.token)).status === 200);
      wlAnswers.push(await verify(wl.token, other(cd)));
    }
  }
  const wlRow = await linkOf(wl.token);
  ok(`${SETUP_CODE_WRONG_PER_LINK_LIFE} wrong codes in total: each the wrong-code answer, and the link is revoked`, wlAnswers.length === SETUP_CODE_WRONG_PER_LINK_LIFE && wlAnswers.every(q => q.status === 400 && q.text === WRONG) && !!wlRow.revokedAt && !wlRow.usedAt && wlRow.codeHash === null);
  const wlAfter = [await open(wl.token), await send(wl.token), await verify(wl.token, '123456'), await use(wl.token, PW)];
  ok('…after that open, send, verify and use get the link’s one answer; no password was set', wlAfter.every(q => q.status === 400 && q.text === GENERIC) && (await prisma.courseOperator.findUniqueOrThrow({ where: { id: wl.op.id } })).password === 'x', wlAfter.map(q => q.text));
  ok('…securityEvent locked_out, once', (await events('locked_out', wl.op.id)).length === 1 && (await events('locked_out', wl.op.id))[0].detail === `setup link revoked after ${SETUP_CODE_WRONG_PER_LINK_LIFE} wrong codes`);
  const wlNew = tokOf((await issueSetupLinkV2(wl.course.id, { operatorId: wl.op.id })).url);
  ok('…a new link from GreenReserve starts clean and works', (await use(wlNew, PW, { cookie: await verified(wlNew) })).status === 200);
  ok('…right codes never count toward it', (await prisma.rateLimit.count({ where: { key: `setup-code:wrong:life:${b.link.id}`, count: { gt: SETUP_CODE_MAX_TRIES - 1 } } })) === 0);

  // Parallel guesses across the line: 16 wrong so far, twelve more at once on one code (at most five are compared).
  const pg = await fresh();
  await send(pg.token);
  const pgCode = lastCode();
  await verify(pg.token, other(pgCode));
  await prisma.rateLimit.update({ where: { key: `setup-code:wrong:life:${pg.link.id}` }, data: { count: SETUP_CODE_WRONG_PER_LINK_LIFE - SETUP_CODE_MAX_TRIES + 1 } });
  const pgGuesses = Array.from({ length: 12 }, (_, i) => String((Number(pgCode) + 2 + i) % 1_000_000).padStart(6, '0'));
  const pgBurst = await Promise.all(pgGuesses.map(g => verify(pg.token, g)));
  const pgRow = await linkOf(pg.token);
  ok('wrong guesses at once that cross the 20: every one refused, the link revoked, locked_out written exactly once', pgBurst.every(q => q.status === 400 && (q.text === WRONG || q.text === GENERIC) && !q.setCookie) && !!pgRow.revokedAt && !pgRow.codeVerifiedAt && (await events('locked_out', pg.op.id)).length === 1, { texts: pgBurst.map(q => q.text), attempts: pgRow.codeAttempts });
  ok('…and the right code afterwards is the link’s one answer', (await verify(pg.token, pgCode)).text === GENERIC);
  // The right code racing the wrong one that would be the 20th. Two fair outcomes, never a third: the wrong guess was
  // compared and counted, so the link is revoked and sets no password even from a browser holding a proof; or the
  // right code used the code up first, so the wrong guess was never compared or counted and the link carries on.
  const race = { revoked: 0, rightFirst: 0 };
  for (let i = 0; i < 12; i++) {
    const rc = await fresh();
    await send(rc.token);
    const rcCode = lastCode();
    await verify(rc.token, other(rcCode));
    const wrongKey = `setup-code:wrong:life:${rc.link.id}`;
    await prisma.rateLimit.update({ where: { key: wrongKey }, data: { count: SETUP_CODE_WRONG_PER_LINK_LIFE - 1 } });
    const [right, wrongOne] = await Promise.all([verify(rc.token, rcCode), verify(rc.token, other(rcCode))]);
    const cookie = proofCookie(right);
    const counted = (await prisma.rateLimit.findUniqueOrThrow({ where: { key: wrongKey } })).count;
    const mid = await linkOf(rc.token);
    const after = await use(rc.token, PW, { cookie: cookie || undefined });
    const opRow = await prisma.courseOperator.findUniqueOrThrow({ where: { id: rc.op.id } });
    const lockedOut = (await events('locked_out', rc.op.id)).length;
    const revokedFair = !!mid.revokedAt && counted === SETUP_CODE_WRONG_PER_LINK_LIFE && lockedOut === 1 && after.status === 400 && after.text === GENERIC && opRow.password === 'x';
    const rightFirstFair = !mid.revokedAt && counted === SETUP_CODE_WRONG_PER_LINK_LIFE - 1 && lockedOut === 0 && !!cookie && wrongOne.text === WRONG && after.status === 200;
    if (revokedFair) race.revoked++; else if (rightFirstFair) race.rightFirst++;
    else ok(`the right code racing the 20th wrong one (round ${i})`, false, { right: right.text, wrongOne: wrongOne.text, after: after.text, revokedAt: mid.revokedAt, counted, lockedOut });
  }
  ok('the right code racing the 20th wrong one, 12 rounds: a counted 20th always revokes and no password is set, even holding a proof; otherwise it was never counted', race.revoked + race.rightFirst === 12, race);
  console.log(`      (revoked in ${race.revoked} rounds, the right code first in ${race.rightFirst})`);

  // ---------- 14. The older set-your-password link ----------
  const v2 = await fresh();
  let threw: unknown = null;
  try { await issueSetupLink(v2.op.id); } catch (err) { threw = err; }
  const v2Op = await prisma.courseOperator.findUniqueOrThrow({ where: { id: v2.op.id } });
  ok('issueSetupLink refuses an owner of a new-setup course, and leaves their sign-in untouched', threw instanceof NewSetupCourseError && (threw as Error).message === OLD_LINK_ADMIN_MESSAGE && v2Op.resetToken === null);
  // One already in their inbox (minted before this change): not honoured, with or without the page's setup flag.
  const resetPost = async (body: unknown) => answer(await resetPOST(new NextRequest('http://localhost/api/auth/reset-password', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-real-ip': freshIp(), 'user-agent': 'test-browser' } })));
  const oldLink = 'a'.repeat(64);
  await prisma.courseOperator.update({ where: { id: v2.op.id }, data: { resetToken: hashToken(oldLink), resetTokenExpiry: new Date(Date.now() + 5 * 86_400_000) } });
  const oldTries = [await resetPost({ token: oldLink, password: PW, setup: true }), await resetPost({ token: oldLink, password: PW })];
  const v2After = await prisma.courseOperator.findUniqueOrThrow({ where: { id: v2.op.id } });
  ok('an older link already sent to a new-setup owner is refused with what to do, flag or no flag; no password, no session', oldTries.every(q => q.status === 400 && q.j.error === OLD_LINK_OWNER_MESSAGE && !q.setCookie.includes('gr_operator=')) && v2After.password === 'x' && v2After.sessionVersion === v2.op.sessionVersion, oldTries.map(q => q.j));
  ok('…recorded as a refused link', (await events('signin_failed', v2.op.id)).some(ev => ev.detail === 'owner set-your-password link refused, the course is on the new setup'));
  const oldGet = await answer(await resetGET(new NextRequest(`http://localhost/api/auth/reset-password?token=${oldLink}`, { headers: { 'x-real-ip': freshIp(), 'user-agent': 'test-browser' } })));
  ok('…opening it (GET) is refused the same way, so the password form never shows; no address in the answer', oldGet.status === 400 && oldGet.j.error === OLD_LINK_OWNER_MESSAGE && oldGet.j.useSetupLink === true && oldGet.j.valid === undefined && !oldGet.text.includes(v2.op.email), oldGet.j);
  const resetPage = readFileSync('src/app/dashboard/reset-password/page.tsx', 'utf8');
  ok('…and the page shows that message in place of the form and of Request New Link', resetPage.includes('if (d.useSetupLink === true && typeof d.error === \'string\') setRefused(d.error);') && resetPage.includes('{!checking && !validToken && refused && (') && resetPage.includes('{!checking && !validToken && !refused && ('));
  ok('…their setup link still works, through the code', (await use(v2.token, PW, { cookie: await verified(v2.token) })).status === 200);
  // A forgot-password link (1 hour) for the same owner is an ordinary reset.
  const forgot = 'b'.repeat(64);
  await prisma.courseOperator.update({ where: { id: v2.op.id }, data: { resetToken: hashToken(forgot), resetTokenExpiry: new Date(Date.now() + 50 * 60_000) } });
  const forgotGet = await answer(await resetGET(new NextRequest(`http://localhost/api/auth/reset-password?token=${forgot}`)));
  ok('a forgot-password link for that owner still opens (GET valid)', forgotGet.status === 200 && forgotGet.j.valid === true);
  const forgotUse = await resetPost({ token: forgot, password: PW + 'y' });
  await Promise.all(afterTasks);
  ok('a forgot-password link for that owner still resets the password', forgotUse.status === 200 && await bcrypt.compare(PW + 'y', (await prisma.courseOperator.findUniqueOrThrow({ where: { id: v2.op.id } })).password), forgotUse.j);
  const ar0 = await fresh();
  // An old-era course (no CourseSetup) keeps the older link.
  const eraOp = await prisma.courseOperator.create({ data: { name: 'Old Era', email: MAIL('oldera'), password: 'x' } });
  const eraCourse = await prisma.course.create({ data: { name: `${TAG} Old Era`, slug: `${TAG}-oldera`, operatorId: eraOp.id } });
  const eraUrl = await issueSetupLink(eraOp.id);
  const eraGet = await answer(await resetGET(new NextRequest(`http://localhost/api/auth/reset-password?token=${new URL(eraUrl, 'http://localhost').searchParams.get('token')}`)));
  ok('an old-era course’s link still opens (GET valid)', eraGet.status === 200 && eraGet.j.valid === true, eraGet.j);
  const eraUse = await resetPost({ token: new URL(eraUrl, 'http://localhost').searchParams.get('token'), password: PW, setup: true });
  ok('an old-era course (no CourseSetup): the older link is minted and sets the password as before', eraUse.status === 200 && await bcrypt.compare(PW, (await prisma.courseOperator.findUniqueOrThrow({ where: { id: eraOp.id } })).password), eraUse.j);
  setupV2Switch.isOn = () => false;
  let offUrl = '';
  try { offUrl = await issueSetupLink(ar0.op.id); } catch { /* refused */ }
  setupV2Switch.isOn = () => true;
  ok('with the new setup switched off the older link is minted as before (it is the only way in then)', offUrl.includes('/dashboard/reset-password?token='));
  // The admin routes that send it.
  const admin = await prisma.adminUser.create({ data: { name: `${TAG} admin`, email: MAIL('admin'), passwordHash: 'x', role: 'manager', active: true } });
  jar = { admin_session: await signAdminToken({ adminId: admin.id, email: admin.email, name: admin.name, role: 'manager', mfa: true, sv: 0 }) };
  const INQ = { contactTitle: 'Owner', phone: '', address: '', zipCode: '', courseType: 'public', city: 'T', state: 'VT' };
  const ar = await fresh();
  const arInq = await prisma.courseInquiry.create({ data: { contactName: 'Jo Park', email: MAIL('inq-new'), courseName: ar.course.name, ...INQ, status: 'building', builtCourseId: ar.course.id } });
  const adminPost = async (handler: (r: NextRequest, c: never) => Promise<Response>, url: string, body: unknown) => answer(await handler(new NextRequest(url, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'user-agent': 'test-browser' } }), undefined as never));
  sent.length = 0;
  const access = await adminPost(inquiriesPOST as never, 'http://localhost/api/admin/inquiries', { action: 'send_dashboard_access', inquiryId: arInq.id });
  const preview = await adminPost(previewPOST as never, 'http://localhost/api/preview/send', { courseId: ar.course.id });
  const previewInq = await adminPost(previewPOST as never, 'http://localhost/api/preview/send', { inquiryId: arInq.id });
  const arOp = await prisma.courseOperator.findUniqueOrThrow({ where: { id: ar.op.id } });
  ok('admin Send dashboard access for a new-setup course: 409 "send its setup link instead", no email, no link minted', access.status === 409 && access.j.error === OLD_LINK_ADMIN_MESSAGE && sent.length === 0 && arOp.resetToken === null, access);
  ok('admin Send preview for a new-setup course (by course and by inquiry): the same 409, no email', [preview, previewInq].every(q => q.status === 409 && q.j.error === OLD_LINK_ADMIN_MESSAGE) && sent.length === 0, [preview, previewInq]);
  const eraInq = await prisma.courseInquiry.create({ data: { contactName: 'Old Era', email: MAIL('inq-old'), courseName: eraCourse.name, ...INQ, status: 'building', builtCourseId: eraCourse.id } });
  const eraOp2 = await prisma.courseOperator.create({ data: { name: 'Old Era Two', email: MAIL('oldera2'), password: 'x' } });
  const eraCourse2 = await prisma.course.create({ data: { name: `${TAG} Old Era 2`, slug: `${TAG}-oldera2`, operatorId: eraOp2.id } });
  const eraInq2 = await prisma.courseInquiry.create({ data: { contactName: 'Old Era Two', email: MAIL('inq-old2'), courseName: eraCourse2.name, ...INQ, status: 'building', builtCourseId: eraCourse2.id } });
  sent.length = 0;
  const eraAccess = await adminPost(inquiriesPOST as never, 'http://localhost/api/admin/inquiries', { action: 'send_dashboard_access', inquiryId: eraInq2.id });
  ok('…an old-era course still gets the set-your-password email from the same button', eraAccess.status === 200 && sent.length === 1 && sent[0].to === MAIL('oldera2') && sent[0].text.includes('/dashboard/reset-password?token='), eraAccess);
  void eraInq;
  jar = {};

  // ---------- 11. Nothing leaks ----------
  const everything = [o1, s1, w1, v1, u1, u0, cross, crossUse, stale].map(q => q.text).join('\n');
  ok('no answer carries a token, a token hash, a course id or an address', ![a.token, a.link.tokenHash, a.course.id, a.op.email, y.token, y.op.email].some(v => everything.includes(v)));
  ok('no security row keeps a code or a token', (await prisma.securityEvent.findMany({ where: { email: { startsWith: TAG } } })).every(ev => !/\d{6}/.test(ev.detail) && !ev.detail.includes(a.token)));

  await cleanup();
  await prisma.$disconnect();
  if (failed) { console.log(`setup-link-code-db: ${failed} FAILED`); process.exit(1); }
  console.log('setup-link-code-db: all passed');
})().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });
