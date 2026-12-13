// #750 (Cam 2026-12-13, "Tighten it"; from #734's security review): the players' pay link no longer tells anyone
// holding it whether an email is on the event's list. A player asks for a code (askPlayerPayCode), is emailed it only
// when their email is on the list, and sees their own pay link only after a right code (payWithCode). Pinned here,
// against a real database:
//   - enumeration: asking for a code answers a listed and an unlisted email identically (body, status, and a code row
//     made for both); only the listed one is emailed; a wrong code reads the same for a listed, an unlisted and a
//     never-asked email; "you've paid" is only told after a right code
//   - expiry (10 minutes), single use (again, and two taps at once), a new code ends the last, 5 wrong tries end it
//   - only an HMAC is stored, bound to the event: a code for one event is nothing on another
//   - one right code covers every player on that email (EVENT-PAY-CODE, Cam 2026-12-13, "Yes, cover all"): each
//     with their own pay link or "paid"
//   - rate limits, every one: per connection, per link and per address for sends and tries; over a per-address cap
//     the answer is a plain 429 (the same for an address on the list and off it); two daily caps (#755 review), both
//     per address and connection: sends (20) and tries (25), each checked before its hourly per-address cap, so a
//     stranger's connection past its day stops spending the real player's hour (one connection holds an address at
//     most ~4 hours a day on sends, ~2.5 on tries); over a per-link cap the answer says "Wait an hour" (the window);
//     every cap fails closed; a bad link spends no event limit
//   - security events: a right code is 'signin_ok', a wrong one 'signin_failed' (golfer)
//   - the routes: the send's lookup and email run in after(); the old one-step lookup (email only) gives no link
// No email is sent: the sender is a stand-in that records what would go. Needs a database.
// Run: npx tsx scripts/event-pay-code-db-test.ts
import { readFileSync } from 'fs';
import { PrismaClient } from '@prisma/client';
import { NextRequest } from 'next/server';
import { POST as payPOST } from '../src/app/api/event-players-pay/[id]/route';
import { createEvent } from '../src/lib/course-events';
import { recordCoursePayment } from '../src/lib/event-payments';
import { playersPayLinkFor, askPlayerPayCode, payWithCode, PAY_CODE_LIMITS, PAY_CODE_KEYS, CODE_SENT, BAD_CODE, TOO_MANY_FOR_ADDRESS, TOO_MANY_FOR_ADDRESS_TODAY, TOO_MANY_ON_LINK } from '../src/lib/event-players-pay';
import { rateLimit } from '../src/lib/rate-limit';
import { prisma as appPrisma } from '../src/lib/prisma';
import { issueEventPayCode, useEventPayCode, purgeOldEventPayCodes, EVENT_CODE_TTL_MS, EVENT_CODE_MAX_TRIES } from '../src/lib/event-pay-code';

const prisma = new PrismaClient();
const TAG = 'evpaycodetest';
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); if (!ok) failed++; };
const tokenOf = (url: string) => new URL(url).searchParams.get('token') ?? '';
type Found = { name: string; payUrl?: string; paid?: true; error?: string };
/** The players a right code hands back. */
const found = (r: { body: Record<string, unknown> }) => (Array.isArray(r.body.players) ? r.body.players as Found[] : []);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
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
  const failsLogged = await prisma.securityEvent.count({ where: { kind: 'signin_failed', surface: 'golfer', detail: 'event pay code wrong or expired', email: { in: [listed, unlisted] } } });
  check('wrong codes are signin_failed security events (golfer)', failsLogged >= 2, failsLogged);
  check('…and no right-code event yet', (await prisma.securityEvent.count({ where: { kind: 'signin_ok', surface: 'golfer', email: listed } })) === 0);

  // ── A right code ──
  await clearLimits();
  const right = await pay(` ${listed.toUpperCase()} `, listedCode);
  const ann = await prisma.courseEventPlayer.findFirstOrThrow({ where: { eventId: ev.id, email: listed } });
  const annLink = await prisma.courseEventPayment.findFirst({ where: { eventId: ev.id, playerId: ann.id, status: 'open' } });
  const annFound = found(right);
  check('a right code opens the player’s own pay link, for the event’s price', right.status === 200 && annFound.length === 1 && annFound[0].name === 'Ann Able'
    && typeof annFound[0].payUrl === 'string' && !!annLink && annFound[0].payUrl.includes(annLink.id) && annLink.amountCents === 8500, right);
  check('…and is a signin_ok security event (golfer, "event pay code")', (await prisma.securityEvent.count({ where: { kind: 'signin_ok', surface: 'golfer', email: listed, detail: 'event pay code' } })) === 1);
  const again = await pay(listed, listedCode);
  check('the same code a second time does nothing (single use)', again.status === 400 && JSON.stringify(again.body) === JSON.stringify(BAD_CODE), again);
  const paidCode = await codeFor(paidEmail);
  check('a player who paid is emailed a code like anyone on the list', /^\d{6}$/.test(paidCode));
  const paidRes = await pay(paidEmail, paidCode);
  check('…and is told they’ve paid only after the right code', paidRes.status === 200 && same(found(paidRes), [{ name: 'Gus Good', paid: true }]), paidRes);

  // ── One code covers everyone on the email (EVENT-PAY-CODE, Cam 2026-12-13, "Yes, cover all") ──
  await clearLimits();
  {
    const fam = `fam@${TAG}.test`;
    await prisma.courseEventPlayer.createMany({ data: [
      { eventId: ev.id, name: 'Fam One', email: fam, sortOrder: 10 },
      { eventId: ev.id, name: 'Fam Two', email: fam, sortOrder: 11 },
      { eventId: ev.id, name: 'Fam Three', email: fam, sortOrder: 12 },
      { eventId: ev.id, name: 'Fam Waits', email: fam, status: 'waitlist', sortOrder: 13 },
    ] });
    const [f1, f2, f3] = await Promise.all(['Fam One', 'Fam Two', 'Fam Three'].map(name => prisma.courseEventPlayer.findFirstOrThrow({ where: { eventId: ev.id, name } })));
    await recordCoursePayment(course.id, ev.id, { amount: '85', method: 'check', playerId: f2.id }, 'o');
    sent.length = 0;
    const c = await codeFor(fam);
    check('several players on one email: one code is emailed, once', sent.length === 1 && sent[0].email === fam && /^\d{6}$/.test(c), sent);
    const r = await pay(fam, c);
    const list = found(r);
    const [l1, l3] = [await prisma.courseEventPayment.findFirst({ where: { eventId: ev.id, playerId: f1.id, status: 'open' } }),
      await prisma.courseEventPayment.findFirst({ where: { eventId: ev.id, playerId: f3.id, status: 'open' } })];
    check('…one right code shows every one of them in list order (not the wait-listed one)', r.status === 200 && list.map(p => p.name).join() === 'Fam One,Fam Two,Fam Three', r);
    check('…each unpaid one with their own pay link, for the event’s price', !!l1 && !!l3 && l1.id !== l3.id && !!list[0].payUrl?.includes(l1.id) && !!list[2].payUrl?.includes(l3.id)
      && l1.amountCents === 8500 && l3.amountCents === 8500 && l1.payerName === 'Fam One' && l3.payerName === 'Fam Three', [l1, l3]);
    check('…the one who paid shows paid, with no new link', list[1].paid === true && !list[1].payUrl && (await prisma.courseEventPayment.count({ where: { eventId: ev.id, playerId: f2.id, status: 'open' } })) === 0);
    check('…and nobody else on the list is in it', !list.some(p => /Ann|Gus|Wait/.test(p.name)));
    check('…the code is used once for all of them', (await pay(fam, c)).status === 400);
    await prisma.courseEventPayment.update({ where: { id: l1!.id }, data: { status: 'paid', paidAt: new Date() } });
    const r2 = await pay(fam, await codeFor(fam));
    const list2 = found(r2);
    check('a new code later: the one paid since shows paid, the other gets the same link as before', list2.length === 3 && list2[0].paid === true && list2[1].paid === true
      && list2[2].payUrl === list[2].payUrl, list2);
    await prisma.courseEventPayment.update({ where: { id: l3!.id }, data: { status: 'paid', paidAt: new Date() } });
    const r3 = await pay(fam, await codeFor(fam));
    check('…and once all have paid, every one shows paid', same(found(r3), [{ name: 'Fam One', paid: true }, { name: 'Fam Two', paid: true }, { name: 'Fam Three', paid: true }]), r3);
  }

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
    check('…the next is refused out loud (429, "Too many codes for this address"), and nothing is made or emailed', over.status === 429 && same(over.body, TOO_MANY_FOR_ADDRESS)
      && over.deliver === null && /^Too many codes for this address\. Wait an hour, or call the course\.$/.test(String(over.body.error)), over);
    const xs = [];
    for (let i = 0; i < PAY_CODE_LIMITS.sendPerAddress[0] + 1; i++) xs.push(await ask(unlisted));
    check('…exactly the same for an address not on the list (the same count, the same answer)', xs.slice(0, -1).every(x => x.status === 200 && same(x.body, CODE_SENT))
      && xs[xs.length - 1].status === over.status && same(xs[xs.length - 1].body, over.body) && xs[xs.length - 1].deliver === null);
    check('…a cap per address per event: the other event’s link still sends', (await ask(listed, tok2, ev2.id)).status === 200);
    check('…another address on the same link still sends', (await ask(waiting)).status === 200);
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
    check('…saying "Wait an hour", true to the link’s hour-long window', same(r.body, TOO_MANY_ON_LINK) && PAY_CODE_LIMITS.sendPerLink[1] === 3600
      && /^Too many tries on this link\. Wait an hour, or call the course\.$/.test(String(r.body.error)), r.body);
    check('…and another event’s link is not', (await ask(listed, tok2, ev2.id)).status === 200);
  }
  await clearLimits();
  {
    const c = await codeFor(listed);
    for (let i = 0; i < PAY_CODE_LIMITS.triesPerAddress[0]; i++) await pay(listed, other(c));
    // The code itself died after 5; a fresh one, issued directly so the send cap isn't in the way, still meets the address cap.
    const c2 = await issueEventPayCode(ev.id, listed);
    const r = await pay(listed, c2);
    check(`tries per address: past ${PAY_CODE_LIMITS.triesPerAddress[0]} an hour even a right code is refused out loud (429)`, r.status === 429 && same(r.body, TOO_MANY_FOR_ADDRESS), r);
    check('…and leaves the code unused', !(await prisma.eventPayCode.findFirstOrThrow({ where: { eventId: ev.id, email: listed }, orderBy: { createdAt: 'desc' } })).usedAt);
    check('…and is a security event', (await prisma.securityEvent.count({ where: { kind: 'rate_limited', surface: 'golfer', email: listed, detail: 'event pay code tries (per address)' } })) >= 1);
    const us = [];
    for (let i = 0; i < PAY_CODE_LIMITS.triesPerAddress[0] + 1; i++) us.push(await pay(unlisted, '123456'));
    check('…exactly the same for an address not on the list', us.slice(0, -1).every(u => u.status === 400 && same(u.body, BAD_CODE)) && us[us.length - 1].status === r.status && same(us[us.length - 1].body, r.body));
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
    await prisma.rateLimit.create({ data: { key: PAY_CODE_KEYS.triesPerLink(ev.id), count: PAY_CODE_LIMITS.triesPerLink[0] - 1, windowStart: new Date() } });
    check(`tries per link: the ${PAY_CODE_LIMITS.triesPerLink[0]}th try in an hour is still answered`, (await pay(listed, '123456')).status === 400);
    const overLink = await pay(`other@${TAG}.test`, '123456');
    check(`…past ${PAY_CODE_LIMITS.triesPerLink[0]} the link is refused (429), whatever the address, saying "Wait an hour" (its window)`, overLink.status === 429
      && same(overLink.body, TOO_MANY_ON_LINK) && PAY_CODE_LIMITS.triesPerLink[1] === 3600, overLink);
    check('…and another event’s link is not', (await pay(listed, '123456', tok2, ev2.id)).status === 400);
  }
  // Sends per address and connection, for the day (#755 review): one connection can't keep emailing an address all
  // day, and a stranger's connection can't lock the real player out for a day (Cam 2026-12-13).
  await clearLimits();
  {
    const [dayN] = PAY_CODE_LIMITS.sendPerAddressIpDay;
    const them = freshIp(), player = freshIp();
    // Fill the day from one connection, an hour at a time: the hour's buckets are cleared, the day's is kept.
    const fill = async (email: string, ip: string) => {
      const out = [];
      for (let i = 0; i < dayN + 1; i++) {
        if (i % PAY_CODE_LIMITS.sendPerAddress[0] === 0) await prisma.rateLimit.deleteMany({ where: { key: { in: [PAY_CODE_KEYS.sendPerAddress(ev.id, email), PAY_CODE_KEYS.sendPerIp(ip)] } } });
        const a = await ask(email, tok, ev.id, ip);
        await a.deliver?.();
        out.push(a);
      }
      return out;
    };
    sent.length = 0;
    const answers = await fill(listed, them);
    const over = answers[answers.length - 1];
    check(`sends per address and connection per day: the first ${dayN} from one connection are sent`, answers.slice(0, -1).every(a => a.status === 200 && !!a.deliver) && sent.length === dayN, sent.length);
    check(`…the ${dayN + 1}th from that connection in a day is refused out loud (429, "today"), and nothing is made or emailed`, over.status === 429 && over.deliver === null && same(over.body, TOO_MANY_FOR_ADDRESS_TODAY)
      && /^Too many codes for this address today\. Try again tomorrow, or call the course\.$/.test(String(over.body.error)) && sent.length === dayN, over);
    check('…and it is a security event', (await prisma.securityEvent.count({ where: { kind: 'rate_limited', surface: 'golfer', email: listed, detail: 'event pay code (per address and connection, daily)' } })) >= 1);
    const mine = await ask(listed, tok, ev.id, player);
    await mine.deliver?.();
    check(`…a stranger's ${dayN + 1} sends from one connection don't stop the real player on another connection: their code is sent`, mine.status === 200 && same(mine.body, CODE_SENT) && sent.length === dayN + 1 && sent[sent.length - 1].email === listed, mine);
    check('…the other event’s link still sends to it, even from that connection', (await ask(listed, tok2, ev2.id, them)).status === 200);
    const them2 = freshIp(), player2 = freshIp();
    const xs = await fill(unlisted, them2);
    check('…exactly the same for an address not on the list', xs.slice(0, -1).every(x => x.status === 200 && same(x.body, CODE_SENT)) && xs[xs.length - 1].status === 429 && same(xs[xs.length - 1].body, over.body), xs[xs.length - 1]);
    const yours = await ask(unlisted, tok, ev.id, player2);
    check('…including another connection still being answered', yours.status === 200 && same(yours.body, mine.body), yours);
    const day = await prisma.rateLimit.findUnique({ where: { key: PAY_CODE_KEYS.sendPerAddressIpDay(ev.id, listed, them) } });
    check('…the key is per event, address and connection, a day long', PAY_CODE_KEYS.sendPerAddressIpDay(ev.id, listed, them) === `send:event-pay-code:addr-ip-day:${ev.id}:${listed}:${them}`
      && PAY_CODE_LIMITS.sendPerAddressIpDay[1] === 86400 && !!day, day);
    check('…and no daily count is kept per address alone', (await prisma.rateLimit.count({ where: { key: { startsWith: `send:event-pay-code:addr-day:${ev.id}:` } } })) === 0);
  }
  await clearLimits();
  {
    // The day is checked before the hour (#755 review), so it counts every ask from the connection, the hour's refusals too.
    const ip = freshIp();
    const n = PAY_CODE_LIMITS.sendPerAddress[0] + 3;
    for (let i = 0; i < n; i++) await ask(listed, tok, ev.id, ip);
    const day = await prisma.rateLimit.findUnique({ where: { key: PAY_CODE_KEYS.sendPerAddressIpDay(ev.id, listed, ip) } });
    check('sends the hour refused still count toward that connection’s day (the day is checked first)', day?.count === n, day?.count);
  }
  await clearLimits();
  {
    // A stranger asks for the real player's address 5 times an hour, every hour, from one connection; the real player
    // asks once an hour from theirs. Each hour the stranger uses the address's hour first; once the stranger's
    // connection passes its 20 for the day it is refused before the hour is counted, so the real player gets a code.
    const [hourN] = PAY_CODE_LIMITS.sendPerAddress, [dayN] = PAY_CODE_LIMITS.sendPerAddressIpDay;
    const held = dayN / hourN;
    const them = freshIp(), player = freshIp();
    // A new hour: the hourly buckets' windows are moved back past an hour; the day's are kept.
    const nextHour = () => prisma.rateLimit.updateMany({ where: { key: { in: [PAY_CODE_KEYS.sendPerAddress(ev.id, listed), PAY_CODE_KEYS.sendPerIp(them), PAY_CODE_KEYS.sendPerIp(player), PAY_CODE_KEYS.sendPerLink(ev.id)] } },
      data: { windowStart: new Date(Date.now() - 3601_000) } });
    sent.length = 0;
    const hours: { theirs: number[]; mine: number; mineBody: unknown }[] = [];
    for (let h = 0; h <= held; h++) {
      await nextHour();
      const theirs: number[] = [];
      for (let i = 0; i < hourN; i++) { const a = await ask(listed, tok, ev.id, them); await a.deliver?.(); theirs.push(a.status); }
      const mine = await ask(listed, tok, ev.id, player);
      await mine.deliver?.();
      hours.push({ theirs, mine: mine.status, mineBody: mine.body });
    }
    check(`a stranger asking ${hourN} times an hour from one connection holds the address for ${held} hours: the real player is refused out loud each of them`,
      hours.slice(0, held).every(h => h.theirs.every(s => s === 200) && h.mine === 429 && same(h.mineBody, TOO_MANY_FOR_ADDRESS)), hours);
    check(`…once the stranger passes ${dayN}, their asks are refused for the day and the real player’s code is sent`,
      hours[held].theirs.every(s => s === 429) && hours[held].mine === 200 && same(hours[held].mineBody, CODE_SENT)
      && sent.length === dayN + 1 && sent[sent.length - 1].email === listed, hours[held]);
  }
  // Tries per address and connection, for the day (#755 review): guessing from one connection is bounded, and that
  // connection can't lock the real player out.
  await clearLimits();
  {
    const [dayN] = PAY_CODE_LIMITS.triesPerAddressIpDay;
    const them = freshIp(), player = freshIp();
    const c = await codeFor(listed);
    await prisma.rateLimit.create({ data: { key: PAY_CODE_KEYS.triesPerAddressIpDay(ev.id, listed, them), count: dayN - 1, windowStart: new Date() } });
    const last = await pay(listed, other(c), tok, ev.id, them);
    check(`tries per address and connection: the ${dayN}th in a day is still answered`, last.status === 400 && same(last.body, BAD_CODE), last);
    const hourBefore = (await prisma.rateLimit.findUnique({ where: { key: PAY_CODE_KEYS.triesPerAddress(ev.id, listed) } }))?.count ?? 0;
    const r = await pay(listed, c, tok, ev.id, them);
    check(`…past ${dayN} even a right code from that connection is refused out loud (429, "today")`, r.status === 429 && same(r.body, TOO_MANY_FOR_ADDRESS_TODAY), r);
    check('…without spending the address’s hourly count (the real player’s tries)', ((await prisma.rateLimit.findUnique({ where: { key: PAY_CODE_KEYS.triesPerAddress(ev.id, listed) } }))?.count ?? 0) === hourBefore);
    check('…and leaves the code unused', !(await prisma.eventPayCode.findFirstOrThrow({ where: { eventId: ev.id, email: listed }, orderBy: { createdAt: 'desc' } })).usedAt);
    check('…and is a security event', (await prisma.securityEvent.count({ where: { kind: 'rate_limited', surface: 'golfer', email: listed, detail: 'event pay code tries (per address and connection, daily)' } })) >= 1);
    const mine = await pay(listed, c, tok, ev.id, player);
    check('…the real player on their own connection still gets in with the right code', mine.status === 200 && found(mine).length === 1, mine);
    await prisma.rateLimit.create({ data: { key: PAY_CODE_KEYS.triesPerAddressIpDay(ev.id, unlisted, them), count: dayN, windowStart: new Date() } });
    const u = await pay(unlisted, '123456', tok, ev.id, them);
    check('…exactly the same for an address not on the list', u.status === r.status && same(u.body, r.body), u);
    check('…the key is per event, address and connection, a day long', PAY_CODE_KEYS.triesPerAddressIpDay(ev.id, listed, them) === `event-pay-try:addr-ip:${ev.id}:${listed}:${them}` && PAY_CODE_LIMITS.triesPerAddressIpDay[1] === 86400);
  }
  await clearLimits();
  {
    const bucket = () => prisma.rateLimit.findUnique({ where: { key: PAY_CODE_KEYS.triesPerLink(ev.id) } });
    const noTok = await pay(listed, '123456', 'wrong-token');
    check('a bad link is refused (404) without spending the event’s limit', noTok.status === 404 && (await bucket()) === null);
    const noTokAsk = await ask(listed, 'wrong-token');
    check('…and asking for a code with it sends nothing', noTokAsk.status === 404 && noTokAsk.deliver === null && (await prisma.rateLimit.findUnique({ where: { key: PAY_CODE_KEYS.sendPerLink(ev.id) } })) === null);
    const short = await pay(listed, '12345');
    check('a code that isn’t 6 digits is refused before a try is counted', short.status === 400 && short.body.code === 'bad_code'
      && !(await prisma.rateLimit.findUnique({ where: { key: PAY_CODE_KEYS.triesPerAddress(ev.id, listed) } })));
    check('a bad email is refused', (await ask('nope')).status === 400 && (await pay('nope', '123456')).status === 400);
  }
  // Every cap, and only these: six hourly-or-shorter ones, and the two daily ones (#755 review), each answered plainly.
  const capNames = Object.keys(PAY_CODE_LIMITS).sort();
  const daily = Object.entries(PAY_CODE_LIMITS).filter(([, [, w]]) => w > 3600).map(([n]) => n).sort();
  check('the caps are the six hourly-or-shorter ones and the two daily ones (20 sends and 25 tries, each per address and connection)',
    same(capNames, ['sendPerAddress', 'sendPerAddressIpDay', 'sendPerIp', 'sendPerLink', 'triesPerAddress', 'triesPerAddressIpDay', 'triesPerIp', 'triesPerLink'])
    && same(daily, ['sendPerAddressIpDay', 'triesPerAddressIpDay']) && PAY_CODE_LIMITS.sendPerAddressIpDay[0] === 20 && PAY_CODE_LIMITS.triesPerAddressIpDay[0] === 25
    && same(Object.keys(PAY_CODE_KEYS).sort(), capNames), capNames);
  const libSrc = readFileSync('src/lib/event-players-pay.ts', 'utf8');
  check('…and the doors use every one of them, through its key', capNames.every(n => libSrc.includes(`cap(PAY_CODE_KEYS.${n}(`) && libSrc.includes(`PAY_CODE_LIMITS.${n})`)) && !/cap\(`/.test(libSrc));
  // Fail closed: with the counter broken (its query throws), every cap refuses, and both doors answer 429.
  await clearLimits();
  {
    const orig = appPrisma.$queryRaw;
    const quiet = console.error;
    (appPrisma as unknown as { $queryRaw: unknown }).$queryRaw = () => { throw new Error('counter down (test)'); };
    console.error = () => {};
    try {
      const keys: Record<keyof typeof PAY_CODE_KEYS, string> = {
        sendPerIp: PAY_CODE_KEYS.sendPerIp('10.75.9.9'), sendPerLink: PAY_CODE_KEYS.sendPerLink(ev.id), sendPerAddress: PAY_CODE_KEYS.sendPerAddress(ev.id, listed),
        sendPerAddressIpDay: PAY_CODE_KEYS.sendPerAddressIpDay(ev.id, listed, '10.75.9.9'),
        triesPerIp: PAY_CODE_KEYS.triesPerIp('10.75.9.9'), triesPerLink: PAY_CODE_KEYS.triesPerLink(ev.id), triesPerAddress: PAY_CODE_KEYS.triesPerAddress(ev.id, listed),
        triesPerAddressIpDay: PAY_CODE_KEYS.triesPerAddressIpDay(ev.id, listed, '10.75.9.9'),
      };
      const refused: string[] = [];
      for (const n of capNames as (keyof typeof PAY_CODE_KEYS)[]) if (!(await rateLimit(keys[n], PAY_CODE_LIMITS[n][0], PAY_CODE_LIMITS[n][1]))) refused.push(n);
      check('every cap fails closed when the counter is down', same(refused, capNames), refused);
      check('…a control key (not money) still fails open', await rateLimit('login:control-test', 1, 60));
      const a = await ask(listed), p = await pay(listed, '123456');
      check('…and both doors answer 429, sending nothing', a.status === 429 && a.deliver === null && p.status === 429, [a.status, p.status]);
    } finally {
      (appPrisma as unknown as { $queryRaw: unknown }).$queryRaw = orig;
      console.error = quiet;
    }
  }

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
  const findMe = readFileSync('src/app/events/[id]/pay/FindMe.tsx', 'utf8');
  check('the page shows a refused send’s own words (the 429), never the "on its way" note', (() => { const i = findMe.indexOf('async function sendCode'); const bad = findMe.indexOf('if (!res.ok) { setError(data.error', i); const note = findMe.indexOf('a new code is on its way', i); return i > 0 && bad > i && note > bad; })());
  check('the page lists every player a right code hands back, each pay page in a new tab', /data\.players/.test(findMe) && /target="_blank" rel="noopener noreferrer"/.test(findMe));
  check('a refused send (429) still shows the code box, keeping what was typed, so a code already in the inbox can be used (#755 review)', (() => {
    const i = findMe.indexOf('async function sendCode'); const b = findMe.indexOf('if (res.status === 429) {', i); const end = findMe.indexOf('return;', b);
    const branch = b > i && end > b ? findMe.slice(b, end) : '';
    return branch.includes("setError(data.error") && branch.includes("setStep('code')") && branch.includes('setRefused(true)') && !branch.includes("setCode('')") && b < findMe.indexOf('if (!res.ok)', i);
  })());
  check('…and then doesn’t say a code was just sent', /\{refused\s*\?\s*<p[^>]*>Already have a code from us for /.test(findMe));
  const payPage = readFileSync('src/app/events/[id]/pay/page.tsx', 'utf8'), payTotal = readFileSync('src/app/events/[id]/pay/PayTotal.tsx', 'utf8');
  check('the summary card’s one-player "You pay" line is left out while several players are listed (#755 review)', payPage.includes('<YouPayLine label={usd(view.priceCents + view.feeCents)} />')
    && !/>You pay</.test(payPage) && payPage.includes('<PayTotalProvider>') && /if \(several\) return null;/.test(payTotal)
    && findMe.includes('setSeveral(!!players && players.length > 1)'));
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
