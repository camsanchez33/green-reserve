// Event setup, simpler (Cam 2026-12-02) — Build's data half, part 3, against a
// real database: the players' pay link. Made only when each player pays their
// own way, payments are on, there is a price and Stripe is connected; a new
// link stops the old; another course can't make one. A player on the list
// finds themselves by email and gets their own pay link (the same one staff
// would send, made once — asking again hands back the same link), a player who
// paid is told so, and someone not on the list gets no link and learns
// nothing about anyone else. Several players on one email each get their own
// link (EVENT-PAY-CODE, Cam 2026-12-13, "Yes, cover all"). Needs a database. Run: npx tsx scripts/event-players-pay-db-test.ts
import { PrismaClient } from '@prisma/client';
import { NextRequest } from 'next/server';
import { POST as playersPayPOST } from '../src/app/api/event-players-pay/[id]/route';
import { createEvent, updateEvent } from '../src/lib/course-events';
import { recordCoursePayment, createPayLink } from '../src/lib/event-payments';
import { playersPayLinkFor, playersPayView, playerPayLink, PAY_CODE_KEYS } from '../src/lib/event-players-pay';

const prisma = new PrismaClient();
const TAG = 'evplayerspaytest';
let failed = 0;
const check = (label: string, ok: boolean, detail?: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail && !ok ? ' — ' + detail : ''}`); if (!ok) failed++; };
const tokenOf = (url: string) => new URL(url).searchParams.get('token') ?? '';
type Found = Awaited<ReturnType<typeof playerPayLink>>;
/** The one player found (null when none, or more than one). */
const only = (r: Found) => (r.ok && r.value.players.length === 1 ? r.value.players[0] : null);
const urlOf = (r: Found) => { const p = only(r); return p && 'payUrl' in p ? p.payUrl : ''; };
const byName = (r: Found, name: string) => (r.ok ? r.value.players.find(p => p.name === name) : undefined);
const urlFor = (r: Found, name: string) => { const p = byName(r, name); return p && 'payUrl' in p ? p.payUrl : ''; };
const paidFor = (r: Found, name: string) => { const p = byName(r, name); return !!p && 'paid' in p; };

async function cleanup() {
  const courses = await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } });
  const courseId = { in: courses.map(c => c.id) };
  await prisma.moneyMove.deleteMany({ where: { courseId } });
  await prisma.teeTime.deleteMany({ where: { courseId } });
  await prisma.courseEvent.deleteMany({ where: { courseId } });
  await prisma.course.deleteMany({ where: { slug: { startsWith: TAG } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

async function main() {
  await cleanup();
  const mk = async (n: number, stripe: boolean) => {
    const op = await prisma.courseOperator.create({ data: { name: 'A', email: `${TAG}${n}@test.local`, password: 'x' } });
    return prisma.course.create({ data: { name: `PP ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '1', city: 'T', state: 'NJ', zipCode: '07000', holes: 18, liveStatus: 'live', active: true, timezone: 'UTC',
      ...(stripe ? { stripeAccountId: `acct_${TAG}${n}`, stripeAccountActive: true } : {}) } });
  };
  const a = await mk(1, true), b = await mk(2, true), noStripe = await mk(3, false);
  const base = { kind: 'outing', date: '2031-09-06', format: 'shotgun', startTime: '08:00', players: 40 };
  const input = { ...base, name: 'Players pay', payer: 'players', pricePerPlayer: 85 };
  const { event: ev } = await createEvent(a.id, input, 'o');

  // When it can be made.
  const { event: org } = await createEvent(a.id, { ...base, name: 'Organizer pays', payer: 'organizer', pricePerPlayer: 85 }, 'o');
  check('not when the organizer pays', !(await playersPayLinkFor(a.id, org.id)).ok);
  const { event: free } = await createEvent(a.id, { ...base, name: 'Free', paymentsOn: false }, 'o');
  check('not when payments are off', !(await playersPayLinkFor(a.id, free.id)).ok);
  const { event: noPrice } = await createEvent(a.id, { ...base, name: 'No price', payer: 'players' }, 'o');
  check('not without a price', !(await playersPayLinkFor(a.id, noPrice.id)).ok);
  const { event: ns } = await createEvent(noStripe.id, input, 'o');
  check('not without Stripe connected', !(await playersPayLinkFor(noStripe.id, ns.id)).ok);
  check('another course can’t make it', (await playersPayLinkFor(b.id, ev.id) as { status?: number }).status === 404);
  const l1 = await playersPayLinkFor(a.id, ev.id);
  check('made when each player pays their own way', l1.ok && l1.value.made && /\/events\/.+\/pay\?token=/.test(l1.value.url));
  const l2 = await playersPayLinkFor(a.id, ev.id);
  check('asking again gives the same link', l2.ok && l1.ok && !l2.value.made && l2.value.url === l1.value.url);
  const old = l1.ok ? tokenOf(l1.value.url) : '';
  const l3 = await playersPayLinkFor(a.id, ev.id, { rotate: true });
  const tok = l3.ok ? tokenOf(l3.value.url) : '';
  check('a new link stops the old', tok !== old && (await playersPayView(ev.id, old)) === null);

  // The page.
  const v = await playersPayView(ev.id, tok);
  check('the page shows the event, its price and fee, open', v?.name === 'Players pay' && v.priceCents === 8500 && v.open && v.feeCents >= 0);
  check('a wrong token sees nothing', (await playersPayView(ev.id, tok + 'x')) === null && (await playersPayView(ev.id, '')) === null);

  // The course's list.
  await prisma.courseEventPlayer.createMany({ data: [
    { eventId: ev.id, name: 'Dana Diaz', email: 'dana@test.local', sortOrder: 0 },
    { eventId: ev.id, name: 'Eli Evans', email: 'eli@test.local', sortOrder: 1 },
    { eventId: ev.id, name: 'Fay Ford', email: '', sortOrder: 2 },
    { eventId: ev.id, name: 'Wait Lister', email: 'wait@test.local', status: 'waitlist', sortOrder: 3 },
  ] });
  check('an email that isn’t on the list gets no link', !(await playerPayLink(ev.id, tok, 'nobody@test.local')).ok);
  const miss = await playerPayLink(ev.id, tok, 'nobody@test.local');
  check('…and is told nothing about anyone else', !miss.ok && !/Dana|Eli|Fay/.test(miss.error));
  check('someone on the waiting list gets no link', !(await playerPayLink(ev.id, tok, 'wait@test.local')).ok);
  check('a bad email is refused', (await playerPayLink(ev.id, tok, 'nope') as { status?: number }).status === 400);
  check('the old link finds no one', !(await playerPayLink(ev.id, old, 'dana@test.local')).ok);
  const d1 = await playerPayLink(ev.id, tok, '  DANA@test.local ');
  const dana = await prisma.courseEventPlayer.findFirstOrThrow({ where: { eventId: ev.id, email: 'dana@test.local' } });
  const links = await prisma.courseEventPayment.findMany({ where: { eventId: ev.id, playerId: dana.id } });
  check('a player on the list gets their own pay link', !!urlOf(d1) && only(d1)?.name === 'Dana Diaz' && links.length === 1 && urlOf(d1).includes(links[0].id) && urlOf(d1).includes(links[0].payToken));
  check('…for the event’s price, as a player’s entry', links[0].amountCents === 8500 && links[0].kind === 'player' && links[0].status === 'open' && links[0].method === 'link');
  const d2 = await playerPayLink(ev.id, tok, 'dana@test.local');
  check('asking again hands back the same link, not a second one', !!urlOf(d2) && urlOf(d2) === urlOf(d1)
    && (await prisma.courseEventPayment.count({ where: { eventId: ev.id, playerId: dana.id } })) === 1);
  const both = await Promise.all([playerPayLink(ev.id, tok, 'eli@test.local'), playerPayLink(ev.id, tok, 'eli@test.local')]);
  const eli = await prisma.courseEventPlayer.findFirstOrThrow({ where: { eventId: ev.id, email: 'eli@test.local' } });
  check('two taps at once make one link', both.every(r => r.ok) && (await prisma.courseEventPayment.count({ where: { eventId: ev.id, playerId: eli.id, status: 'open' } })) === 1);
  // Audit 2026-12-11: a substitute made while the old player's link is being made. The old email gets nothing and
  // never sees the new name; the new email then gets the link. Another transaction holds the player's lock, the
  // page's request finds the player and waits on it, the holder swaps in the substitute and commits.
  {
    const sub = await prisma.courseEventPlayer.create({ data: { eventId: ev.id, name: 'Sub Old', email: 'sub-old@test.local', sortOrder: 9 } });
    let asked: ReturnType<typeof playerPayLink> | null = null;
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "CourseEventPlayer" WHERE id = ${sub.id} FOR UPDATE`;
      asked = playerPayLink(ev.id, tok, 'sub-old@test.local');
      await new Promise(r => setTimeout(r, 700)); // the page has found the player and is waiting on the lock
      await tx.courseEventPlayer.update({ where: { id: sub.id }, data: { name: 'Sub New', email: 'sub-new@test.local' } });
    }, { timeout: 10_000 });
    const r = await asked!;
    check('the old email gets no link once a substitute is swapped in as it asks', !r.ok && (r as { status?: number }).status === 404
      && (await prisma.courseEventPayment.count({ where: { eventId: ev.id, playerId: sub.id } })) === 0, JSON.stringify(r));
    const n = await playerPayLink(ev.id, tok, 'sub-new@test.local');
    const pay = await prisma.courseEventPayment.findFirst({ where: { eventId: ev.id, playerId: sub.id } });
    check('…and the substitute\u2019s email then gets the link, in their name', !!urlOf(n) && pay?.payerName === 'Sub New' && pay.payerEmail === 'sub-new@test.local', JSON.stringify(pay));
  }
  // Paid at the course: the open link is cancelled first by staff; here a player with only a paid payment.
  const { event: ev2 } = await createEvent(a.id, { ...input, name: 'Paid already' }, 'o');
  const gus = await prisma.courseEventPlayer.create({ data: { eventId: ev2.id, name: 'Gus', email: 'gus@test.local' } });
  await recordCoursePayment(a.id, ev2.id, { amount: '85', method: 'check', playerId: gus.id }, 'o');
  const pl2 = await playersPayLinkFor(a.id, ev2.id);
  const g = await playerPayLink(ev2.id, pl2.ok ? tokenOf(pl2.value.url) : '', 'gus@test.local');
  check('a player who paid is told so and gets no link', !!only(g) && 'paid' in only(g)! && (await prisma.courseEventPayment.count({ where: { eventId: ev2.id, status: 'open' } })) === 0);

  // Several players on one email: EVENT-PAY-CODE (Cam 2026-12-13, "Yes, cover all") — every one of them, in list
  // order, with their own link or "paid", so a couple or an organizer pays for all of them.
  const { event: ev3 } = await createEvent(a.id, { ...input, name: 'Shared email' }, 'o');
  const [h1, h2] = [await prisma.courseEventPlayer.create({ data: { eventId: ev3.id, name: 'Hal', email: 'home@test.local', sortOrder: 0 } }),
    await prisma.courseEventPlayer.create({ data: { eventId: ev3.id, name: 'Hil', email: 'home@test.local', sortOrder: 1 } })];
  const pl3 = await playersPayLinkFor(a.id, ev3.id);
  const t3 = pl3.ok ? tokenOf(pl3.value.url) : '';
  await recordCoursePayment(a.id, ev3.id, { amount: '85', method: 'check', playerId: h1.id }, 'o');
  const s1 = await playerPayLink(ev3.id, t3, 'home@test.local');
  const h2link = await prisma.courseEventPayment.findFirst({ where: { eventId: ev3.id, playerId: h2.id, status: 'open' } });
  check('a shared email: the one who paid shows paid, the other gets their own link', s1.ok && s1.value.players.map(p => p.name).join() === 'Hal,Hil'
    && paidFor(s1, 'Hal') && !!h2link && urlFor(s1, 'Hil').includes(h2link.id), JSON.stringify(s1));
  await prisma.courseEventPayment.update({ where: { id: h2link!.id }, data: { status: 'paid', paidAt: new Date() } });
  const s2 = await playerPayLink(ev3.id, t3, 'home@test.local');
  check('…and both show paid once both have paid', s2.ok && s2.value.players.length === 2 && s2.value.players.every(p => 'paid' in p), JSON.stringify(s2));
  const [k1, k2] = [await prisma.courseEventPlayer.create({ data: { eventId: ev3.id, name: 'Kit', email: 'pair@test.local', sortOrder: 2 } }),
    await prisma.courseEventPlayer.create({ data: { eventId: ev3.id, name: 'Kat', email: 'pair@test.local', sortOrder: 3 } })];
  const s3 = await playerPayLink(ev3.id, t3, 'pair@test.local');
  const [k1link, k2link] = [await prisma.courseEventPayment.findFirst({ where: { eventId: ev3.id, playerId: k1.id, status: 'open' } }),
    await prisma.courseEventPayment.findFirst({ where: { eventId: ev3.id, playerId: k2.id, status: 'open' } })];
  check('with neither paid, each gets their own link, in their own name, for the event’s price', !!k1link && !!k2link && k1link.id !== k2link.id
    && urlFor(s3, 'Kit').includes(k1link.id) && urlFor(s3, 'Kat').includes(k2link.id) && k1link.payerName === 'Kit' && k2link.payerName === 'Kat'
    && k1link.amountCents === 8500 && k2link.amountCents === 8500, JSON.stringify(s3));
  const s3b = await playerPayLink(ev3.id, t3, 'pair@test.local');
  check('…asking again hands back the same two links', urlFor(s3b, 'Kit') === urlFor(s3, 'Kit') && urlFor(s3b, 'Kat') === urlFor(s3, 'Kat')
    && (await prisma.courseEventPayment.count({ where: { eventId: ev3.id, playerId: { in: [k1.id, k2.id] } } })) === 2);

  // The price changes after links were handed out: the next look-up gets links at the new price.
  const before = await prisma.courseEventPayment.findFirstOrThrow({ where: { eventId: ev3.id, playerId: k1.id, status: 'open' } });
  await updateEvent(a.id, ev3.id, { ...input, name: 'Shared email', pricePerPlayer: 60 });
  const s4 = await playerPayLink(ev3.id, t3, 'pair@test.local');
  const after = await prisma.courseEventPayment.findFirst({ where: { eventId: ev3.id, playerId: k1.id, status: 'open' } });
  const afterK2 = await prisma.courseEventPayment.findFirst({ where: { eventId: ev3.id, playerId: k2.id, status: 'open' } });
  check('a link made here at the old price is cancelled and made again at the new one', s4.ok && !!after && after.amountCents === 6000 && after.id !== before.id
    && afterK2?.amountCents === 6000 && urlFor(s4, 'Kat').includes(afterK2.id)
    && (await prisma.courseEventPayment.findUniqueOrThrow({ where: { id: before.id } })).status === 'void', JSON.stringify(after?.amountCents));
  // A link staff made for their own amount is handed back as it is.
  await prisma.courseEventPayment.update({ where: { id: after!.id }, data: { status: 'void' } });
  const staffLink = await createPayLink(a.id, ev3.id, { playerId: k1.id, amount: '40' }, 'staff@test.local');
  const s5 = await playerPayLink(ev3.id, t3, 'pair@test.local');
  check('a link staff made for their own amount stays', staffLink.ok && urlFor(s5, 'Kit').includes(staffLink.value.id));

  // The route: a request without a valid link is refused before it spends the event's shared limit.
  const post = (id: string, body: unknown) => playersPayPOST(new NextRequest(`http://localhost/api/event-players-pay/${id}`, { method: 'POST', body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.7.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` } }), { params: Promise.resolve({ id }) });
  const bucket = () => prisma.rateLimit.findUnique({ where: { key: PAY_CODE_KEYS.triesPerLink(ev3.id) } });
  check('no token: refused (404) without spending the event\u2019s limit', (await post(ev3.id, { email: 'pair@test.local' })).status === 404 && (await bucket()) === null);
  // #750: an email alone opens nothing any more; a code is needed (scripts/event-pay-code-db-test.ts).
  const okRes = await post(ev3.id, { token: t3, email: 'pair@test.local' });
  check('with the link but no code: no pay link, and the event\u2019s limit spent once', okRes.status === 400 && !('payUrl' in (await okRes.json())) && (await bucket())?.count === 1);
  await prisma.rateLimit.deleteMany({ where: { key: PAY_CODE_KEYS.triesPerLink(ev3.id) } });

  // Payments turned off: the link stops handing out pay links (and the links out are voided by the update).
  await updateEvent(a.id, ev.id, { ...input, paymentsOn: false });
  const off = await playerPayLink(ev.id, tok, 'fay@test.local');
  check('with payments off the link hands out nothing', !off.ok && off.status === 409);
  check('…and the page says it isn’t open', (await playersPayView(ev.id, tok))?.open === false);
  check('the token never shows in what the page reads', !JSON.stringify(await playersPayView(ev.id, tok)).includes(tok));

  await cleanup();
  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
}

main().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
