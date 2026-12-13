// #750 (Cam 2026-12-13, "Tighten it"; from #734's security review): the players' pay link no longer tells anyone
// holding it whether an email is on the event's list. A player asks for a code (askPlayerPayCode), is emailed it only
// when their email is on the list, and sees their own pay link only after a right code (payWithCode). Pinned here,
// against a real database:
//   - enumeration: asking for a code answers a listed and an unlisted email identically (body, status, and a code row
//     made for both); only the listed one is emailed; a wrong code reads the same for a listed, an unlisted and a
//     never-asked email; "you've paid" is only told after a right code
//   - expiry (10 minutes), single use (again, and two taps at once), a new code ends the last, 5 wrong tries end it
//   - only an HMAC is stored, bound to the event: a code for one event is nothing on another
//   - rate limits: per connection, per link and per address for sends and tries; the per-address caps answer as a
//     send / as a wrong code; the send caps fail closed; a bad link spends no event limit
//   - the routes: the send's lookup and email run in after(); the old one-step lookup (email only) gives no link
// No email is sent: the sender is a stand-in that records what would go. Needs a database.
// Run: npx tsx scripts/event-pay-code-db-test.ts
import { readFileSync } from 'fs';
import { PrismaClient } from '@prisma/client';
import { NextRequest } from 'next/server';
import { POST as payPOST } from '../src/app/api/event-players-pay/[id]/route';
import { createEvent } from '../src/lib/course-events';
import { recordCoursePayment } from '../src/lib/event-payments';
import { playersPayLinkFor, askPlayerPayCode, payWithCode, PAY_CODE_LIMITS, CODE_SENT, BAD_CODE } from '../src/lib/event-players-pay';
import { issueEventPayCode, useEventPayCode, purgeOldEventPayCodes, EVENT_CODE_TTL_MS, EVENT_CODE_MAX_TRIES } from '../src/lib/event-pay-code';

const prisma = new PrismaClient();
const TAG = 'evpaycodetest';
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); if (!ok) failed++; };
const tokenOf = (url: string) => new URL(url).searchParams.get('token') ?? '';
const other = (c: string) => (c === '000000' ? '000001' : '000000');

// What would have been emailed. Nothing reaches Resend.
const sent: { email: string; code: string; eventName: string }[] = [];
const fakeSend = async (d: { email: string; code: string; eventName: string }) => { sent.push({ email: d.email, code: d.code, eventName: d.eventName }); };

let ipN = 0;
const freshIp = () => `10.75.${Math.floor(++ipN / 250)}.${ipN % 250}`;
const req = (ip = freshIp()) => new Request('http://localhost/api/event-players-pay/x', { method: 'POST', headers: { 'x-forwarded-for': ip } });

const eventIds: string[] = [];
async function clearLimits() {
  // Only this test's buckets: its addresses, its connections (10.75.*) and its events' links.
  await prisma.rateLimit.deleteMany({ where: { OR: [{ key: { contains: `@${TAG}.test` } }, { key: { contains: '10.75.' } }, ...eventIds.map(id => ({ key: { endsWith: `:event:${id}` } }))] } });
}

async function cleanup() {
  const courses = await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } });
  const courseId = { in: courses.map(c => c.id) };
  await prisma.moneyMove.deleteMany({ where: { courseId } });
  await prisma.teeTime.deleteMany({ where: { courseId } });
  await prisma.courseEvent.deleteMany({ where: { courseId } }); // codes cascade
  await prisma.course.deleteMany({ where: { slug: { startsWith: TAG } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.securityEvent.deleteMany({ where: { OR: [{ email: { endsWith: `@${TAG}.test` } }, { ip: { startsWith: '10.75.' } }] } });
  await clearLimits();
}

async function main() {
  await cleanup();
  const op = await prisma.courseOperator.create({ data: { name: 'A', email: `${TAG}@test.local`, password: 'x' } });
  const course = await prisma.course.create({ data: { name: 'Code Course', slug: `${TAG}-1`, operatorId: op.id, address: '1', city: 'T', state: 'NJ', zipCode: '07000', holes: 18, liveStatus: 'live', active: true, timezone: 'UTC', stripeAccountId: `acct_${TAG}`, stripeAccountActive: true } });
  const input = { kind: 'outing', date: '2031-09-06', format: 'shotgun', startTime: '08:00', players: 40, name: 'Code Outing', payer: 'players', pricePerPlayer: 85 };
  const { event: ev } = await createEvent(course.id, input, 'o');
  const { event: ev2 } = await createEvent(course.id, { ...input, name: 'Second Outing' }, 'o');
  const link = await playersPayLinkFor(course.id, ev.id);
  const link2 = await playersPayLinkFor(course.id, ev2.id);
  const tok = link.ok ? tokenOf(link.value.url) : '', tok2 = link2.ok ? tokenOf(link2.value.url) : '';
  eventIds.push(ev.id, ev2.id);
  const listed = `ann@${TAG}.test`, unlisted = `stranger@${TAG}.test`, paidEmail = `gus@${TAG}.test`, waiting = `wait@${TAG}.test`;
  await prisma.courseEventPlayer.createMany({ data: [
    { eventId: ev.id, name: 'Ann Able', email: listed, sortOrder: 0 },
    { eventId: ev.id, name: 'Gus Good', email: paidEmail, sortOrder: 1 },
    { eventId: ev.id, name: 'Wait Lister', email: waiting, status: 'waitlist', sortOrder: 2 },
    { eventId: ev2.id, name: 'Ann Able', email: listed, sortOrder: 0 },
  ] });
  const gus = await prisma.courseEventPlayer.findFirstOrThrow({ where: { eventId: ev.id, email: paidEmail } });
  await recordCoursePayment(course.id, ev.id, { amount: '85', method: 'check', playerId: gus.id }, 'o');
  const ask = async (email: string, token = tok, eventId = ev.id, ip?: string) => askPlayerPayCode(req(ip), eventId, { token, email }, fakeSend);
  const pay = async (email: string, code: string, token = tok, eventId = ev.id, ip?: string) => payWithCode(req(ip), eventId, { token, email, code });
  /** Ask, run what the route would run after answering, and hand back the code that would have been emailed. */
  const codeFor = async (email: string, eventId = ev.id, token = tok) => {
    const r = await ask(email, token, eventId);
    await r.deliver?.();
    return [...sent].reverse().find(s => s.email === email)?.code ?? '';
  };

  // ── Enumeration ──
  sent.length = 0;
  const a1 = await ask(listed.toUpperCase()), a2 = await ask(unlisted), a3 = await ask(waiting);
  check('asking for a code: a listed, an unlisted and a wait-listed email get the same answer', a1.status === 200 && JSON.stringify(a1.body) === JSON.stringify(CODE_SENT)
    && [a2, a3].every(a => a.status === a1.status && JSON.stringify(a.body) === JSON.stringify(a1.body)), [a1.body, a2.body, a3.body]);
  check('…and each leaves work for after the answer', !!a1.deliver && !!a2.deliver && !!a3.deliver);
  await a1.deliver!(); await a2.deliver!(); await a3.deliver!();
  check('…only the listed email is emailed (lower-cased), with the event’s name', sent.length === 1 && sent[0].email === listed && sent[0].eventName === 'Code Outing' && /^\d{6}$/.test(sent[0].code), sent);
  const rows = await prisma.eventPayCode.findMany({ where: { eventId: ev.id } });
  check('…a code row is made for every address asked about, so typing a code reads the same', rows.length === 3 && [listed, unlisted, waiting].every(e => rows.some(r => r.email === e)));
  check('…only an HMAC is stored, never the code', rows.every(r => /^[0-9a-f]{64}$/.test(r.codeHash)) && !rows.some(r => r.codeHash.includes(sent[0].code)));
  const listedCode = sent[0].code;
  const w1 = await pay(listed, other(listedCode)), w2 = await pay(unlisted, listedCode), w3 = await pay(`never@${TAG}.test`, listedCode), w4 = await pay(waiting, listedCode);
  check('a wrong code reads the same for a listed, an unlisted, a never-asked and a wait-listed email', [w1, w2, w3, w4].every(w => w.status === 400 && JSON.stringify(w.body) === JSON.stringify(BAD_CODE)), [w1, w2, w3, w4]);
  check('…and gives no pay link', (await prisma.courseEventPayment.count({ where: { eventId: ev.id, status: 'open' } })) === 0);
  const old1 = await payPOST(new NextRequest(`http://localhost/api/event-players-pay/${ev.id}`, { method: 'POST', body: JSON.stringify({ token: tok, email: listed }), headers: { 'content-type': 'application/json', 'x-forwarded-for': freshIp() } }), { params: Promise.resolve({ id: ev.id }) });
  const old2 = await payPOST(new NextRequest(`http://localhost/api/event-players-pay/${ev.id}`, { method: 'POST', body: JSON.stringify({ token: tok, email: unlisted }), headers: { 'content-type': 'application/json', 'x-forwarded-for': freshIp() } }), { params: Promise.resolve({ id: ev.id }) });
  const [o1, o2] = [await old1.json(), await old2.json()];
  check('the old one-step lookup (email, no code) gives no link and the same answer either way', old1.status === 400 && old2.status === 400 && JSON.stringify(o1) === JSON.stringify(o2) && !('payUrl' in o1), [o1, o2]);
  const failsLogged = await prisma.securityEvent.count({ where: { kind: 'second_factor_failed', surface: 'golfer', email: { in: [listed, unlisted] } } });
  check('wrong codes are security events (golfer)', failsLogged >= 2, failsLogged);

  // ── A right code ──
  await clearLimits();
  const right = await pay(` ${listed.toUpperCase()} `, listedCode);
  const ann = await prisma.courseEventPlayer.findFirstOrThrow({ where: { eventId: ev.id, email: listed } });
  const annLink = await prisma.courseEventPayment.findFirst({ where: { eventId: ev.id, playerId: ann.id, status: 'open' } });
  check('a right code opens the player’s own pay link, for the event’s price', right.status === 200 && typeof right.body.payUrl === 'string' && !!annLink && (right.body.payUrl as string).includes(annLink.id) && annLink.amountCents === 8500, right);
  const again = await pay(listed, listedCode);
  check('the same code a second time does nothing (single use)', again.status === 400 && JSON.stringify(again.body) === JSON.stringify(BAD_CODE), again);
  const paidCode = await codeFor(paidEmail);
  check('a player who paid is emailed a code like anyone on the list', /^\d{6}$/.test(paidCode));
  const paidRes = await pay(paidEmail, paidCode);
  check('…and is told they’ve paid only after the right code', paidRes.status === 200 && paidRes.body.paid === true, paidRes);

  // Two taps at once with one right code: one success.
  {
    const c = await codeFor(listed);
    const both = await Promise.all([pay(listed, c), pay(listed, c), pay(listed, c)]);
    check('three taps at once with one right code: exactly one succeeds', both.filter(b => b.status === 200).length === 1 && both.filter(b => b.status === 400).length === 2, both.map(b => b.status));
  }

  // ── Expiry, replacement, tries ──
  await clearLimits();
  {
    const stale = await issueEventPayCode(ev.id, listed, new Date(Date.now() - EVENT_CODE_TTL_MS - 1000));
    const r = await pay(listed, stale);
    check('a code older than 10 minutes doesn’t work', r.status === 400 && JSON.stringify(r.body) === JSON.stringify(BAD_CODE), r);
    const fresh = await issueEventPayCode(ev.id, listed, new Date(Date.now() - EVENT_CODE_TTL_MS + 60_000));
    check('…one with a minute left still does', await useEventPayCode(ev.id, listed, fresh));
    const first = await issueEventPayCode(ev.id, listed);
    const second = await issueEventPayCode(ev.id, listed);
    check('a new code ends the last', first === second || !(await useEventPayCode(ev.id, listed, first)));
    check('…and the new one works', await useEventPayCode(ev.id, listed, second));
    const c = await issueEventPayCode(ev.id, listed);
    for (let i = 0; i < EVENT_CODE_MAX_TRIES; i++) await useEventPayCode(ev.id, listed, other(c));
    check(`after ${EVENT_CODE_MAX_TRIES} wrong tries even the right code is refused`, !(await useEventPayCode(ev.id, listed, c)));
    const row = await prisma.eventPayCode.findFirst({ where: { eventId: ev.id, email: listed }, orderBy: { createdAt: 'desc' } });
    check('…and the code is ended', !!row?.usedAt && row.attempts === EVENT_CODE_MAX_TRIES, row);
    const four = await issueEventPayCode(ev.id, listed);
    for (let i = 0; i < EVENT_CODE_MAX_TRIES - 1; i++) await useEventPayCode(ev.id, listed, other(four));
    check(`after ${EVENT_CODE_MAX_TRIES - 1} wrong tries the right code still works`, await useEventPayCode(ev.id, listed, four));
    const par = await issueEventPayCode(ev.id, listed);
    const guesses = await Promise.all(Array.from({ length: 12 }, () => useEventPayCode(ev.id, listed, other(par))));
    const parRow = await prisma.eventPayCode.findFirst({ where: { eventId: ev.id, email: listed }, orderBy: { createdAt: 'desc' } });
    check(`12 guesses at once compare at most ${EVENT_CODE_MAX_TRIES} times`, guesses.every(g => !g) && (parRow?.attempts ?? 99) <= EVENT_CODE_MAX_TRIES, parRow?.attempts);
  }
  // A code is bound to its event: Ann is on both lists.
  {
    const c = await codeFor(listed, ev2.id, tok2);
    check('a code for one event is nothing on another', !!c && (await pay(listed, c)).status === 400);
    check('…and works on its own event’s link', (await pay(listed, c, tok2, ev2.id)).status === 200);
    const c2 = await codeFor(listed);
    check('a right code with the other event’s link is refused (the link and the event must match)', (await pay(listed, c2, tok2, ev.id)).status === 404);
  }

  // ── Rate limits ──
  await clearLimits();
  {
    sent.length = 0;
    const answers = [];
    for (let i = 0; i < PAY_CODE_LIMITS.sendPerAddress[0] + 1; i++) answers.push(await ask(listed));
    const over = answers[answers.length - 1];
    check(`sends per address: the first ${PAY_CODE_LIMITS.sendPerAddress[0]} make a code`, answers.slice(0, -1).every(a => !!a.deliver && a.status === 200));
    check('…the next answers exactly as a send, but nothing is made or emailed', over.status === 200 && JSON.stringify(over.body) === JSON.stringify(CODE_SENT) && over.deliver === null);
    check('…the same for an address not on the list', await (async () => { const xs = []; for (let i = 0; i < PAY_CODE_LIMITS.sendPerAddress[0] + 1; i++) xs.push(await ask(unlisted)); const x = xs[xs.length - 1]; return x.status === 200 && JSON.stringify(x.body) === JSON.stringify(CODE_SENT) && x.deliver === null; })());
    check('…and it is a security event', (await prisma.securityEvent.count({ where: { kind: 'rate_limited', surface: 'golfer', email: listed } })) >= 1);
  }
  await clearLimits();
  {
    const ip = freshIp();
    const r = [];
    for (let i = 0; i < PAY_CODE_LIMITS.sendPerIp[0] + 1; i++) r.push(await ask(`p${i}@${TAG}.test`, tok, ev.id, ip));
    check(`sends per connection: past ${PAY_CODE_LIMITS.sendPerIp[0]} in 10 minutes from one connection, refused (429)`, r.slice(0, -1).every(x => x.status === 200) && r[r.length - 1].status === 429 && r[r.length - 1].deliver === null);
  }
  await clearLimits();
  {
    await prisma.rateLimit.create({ data: { key: `send:event-pay-code:event:${ev.id}`, count: PAY_CODE_LIMITS.sendPerLink[0], windowStart: new Date() } });
    const r = await ask(`late@${TAG}.test`);
    check(`sends per link: past ${PAY_CODE_LIMITS.sendPerLink[0]} an hour the link is refused (429), whatever the address`, r.status === 429 && r.deliver === null, r);
    check('…and another event’s link is not', (await ask(listed, tok2, ev2.id)).status === 200);
  }
  await clearLimits();
  {
    const c = await codeFor(listed);
    for (let i = 0; i < PAY_CODE_LIMITS.triesPerAddress[0]; i++) await pay(listed, other(c));
    // The code itself died after 5; a fresh one, issued directly so the send cap isn't in the way, still meets the address cap.
    const c2 = await issueEventPayCode(ev.id, listed);
    const r = await pay(listed, c2);
    check(`tries per address: past ${PAY_CODE_LIMITS.triesPerAddress[0]} even a right code answers as a wrong one`, r.status === 400 && JSON.stringify(r.body) === JSON.stringify(BAD_CODE), r);
    check('…and leaves the code unused', !(await prisma.eventPayCode.findFirstOrThrow({ where: { eventId: ev.id, email: listed }, orderBy: { createdAt: 'desc' } })).usedAt);
  }
  await clearLimits();
  {
    const ip = freshIp();
    const r = [];
    for (let i = 0; i < PAY_CODE_LIMITS.triesPerIp[0] + 1; i++) r.push(await pay(`q${i}@${TAG}.test`, '123456', tok, ev.id, ip));
    check(`tries per connection: past ${PAY_CODE_LIMITS.triesPerIp[0]} in 10 minutes from one connection, refused (429)`, r.slice(0, -1).every(x => x.status === 400) && r[r.length - 1].status === 429);
  }
  await clearLimits();
  {
    await prisma.rateLimit.create({ data: { key: `event-players-pay:event:${ev.id}`, count: PAY_CODE_LIMITS.triesPerLink[0], windowStart: new Date() } });
    check(`tries per link: past ${PAY_CODE_LIMITS.triesPerLink[0]} an hour the link is refused (429)`, (await pay(listed, '123456')).status === 429);
  }
  await clearLimits();
  {
    const bucket = () => prisma.rateLimit.findUnique({ where: { key: `event-players-pay:event:${ev.id}` } });
    const noTok = await pay(listed, '123456', 'wrong-token');
    check('a bad link is refused (404) without spending the event’s limit', noTok.status === 404 && (await bucket()) === null);
    const noTokAsk = await ask(listed, 'wrong-token');
    check('…and asking for a code with it sends nothing', noTokAsk.status === 404 && noTokAsk.deliver === null && (await prisma.rateLimit.findUnique({ where: { key: `send:event-pay-code:event:${ev.id}` } })) === null);
    const short = await pay(listed, '12345');
    check('a code that isn’t 6 digits is refused before a try is counted', short.status === 400 && short.body.code === 'bad_code'
      && !(await prisma.rateLimit.findUnique({ where: { key: `event-players-pay:verify:${ev.id}:${listed}` } })));
    check('a bad email is refused', (await ask('nope')).status === 400 && (await pay('nope', '123456')).status === 400);
  }
  const rl = readFileSync('src/lib/rate-limit.ts', 'utf8');
  check('the send caps fail closed (each is an email)', /key\.startsWith\('send:'\)/.test(rl) && Object.keys(PAY_CODE_LIMITS).filter(k => k.startsWith('send')).length === 4
    && readFileSync('src/lib/event-players-pay.ts', 'utf8').match(/cap\(`send:event-pay-code:/g)?.length === 4);

  // ── A new link, payments off ──
  await clearLimits();
  {
    const rotated = await playersPayLinkFor(course.id, ev.id, { rotate: true });
    const newTok = rotated.ok ? tokenOf(rotated.value.url) : '';
    check('after the link is replaced, the old one sends no code', (await ask(listed, tok)).status === 404);
    const c = await codeFor(listed, ev.id, newTok);
    check('…and a code asked for on the new link works there', !!c && (await pay(listed, c, newTok)).status === 200);
  }

  // ── The routes ──
  const codeRoute = readFileSync('src/app/api/event-players-pay/[id]/code/route.ts', 'utf8');
  check('the send route runs the lookup and the email in after(), never before answering', /after\(\(\) => deliver\(\)\.catch\(/.test(codeRoute) && !/await deliver|await r\.deliver/.test(codeRoute));
  const lib = readFileSync('src/lib/event-players-pay.ts', 'utf8');
  check('the send step never reads the list before answering', (() => { const i = lib.indexOf('export async function askPlayerPayCode'); const j = lib.indexOf('const deliver = async', i); return i > 0 && j > i && !lib.slice(i, j).includes('courseEventPlayer'); })());
  check('the emailed code goes through getResend, from noreply (lib/contact)', /export async function sendEventPayCode[\s\S]{0,400}getResend\(\)\.emails\.send\(\{ meta: \{ kind: 'event_pay_code'[\s\S]{0,120}courseFrom\(ctx\.course\.name, NOREPLY_EMAIL\)/.test(readFileSync('src/lib/email.ts', 'utf8')));

  // ── Housekeeping ──
  await prisma.eventPayCode.updateMany({ where: { eventId: ev.id }, data: { createdAt: new Date(Date.now() - 25 * 3600_000) } });
  const purged = await purgeOldEventPayCodes();
  check('codes older than a day are purged', purged > 0 && (await prisma.eventPayCode.count({ where: { eventId: ev.id } })) === 0);
  await codeFor(listed, ev2.id, tok2);
  await prisma.courseEvent.delete({ where: { id: ev2.id } });
  check('an event’s codes go with it', (await prisma.eventPayCode.count({ where: { eventId: ev2.id } })) === 0);

  await cleanup();
  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
}

main().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
