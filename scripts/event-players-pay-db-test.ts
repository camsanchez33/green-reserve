// Event setup, simpler (Cam 2026-12-02) — Build's data half, part 3, against a
// real database: the players' pay link. Made only when each player pays their
// own way, payments are on, there is a price and Stripe is connected; a new
// link stops the old; another course can't make one. A player on the list
// finds themselves by email and gets their own pay link (the same one staff
// would send, made once — asking again hands back the same link), a player who
// paid is told so, and someone not on the list gets no link and learns
// nothing about anyone else. Needs a database. Run: npx tsx scripts/event-players-pay-db-test.ts
import { PrismaClient } from '@prisma/client';
import { createEvent, updateEvent } from '../src/lib/course-events';
import { recordCoursePayment } from '../src/lib/event-payments';
import { playersPayLinkFor, playersPayView, playerPayLink } from '../src/lib/event-players-pay';

const prisma = new PrismaClient();
const TAG = 'evplayerspaytest';
let failed = 0;
const check = (label: string, ok: boolean, detail?: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail && !ok ? ' — ' + detail : ''}`); if (!ok) failed++; };
const tokenOf = (url: string) => new URL(url).searchParams.get('token') ?? '';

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
  check('a player on the list gets their own pay link', d1.ok && 'payUrl' in d1.value && links.length === 1 && d1.value.payUrl.includes(links[0].id) && d1.value.payUrl.includes(links[0].payToken));
  check('…for the event’s price, as a player’s entry', links[0].amountCents === 8500 && links[0].kind === 'player' && links[0].status === 'open' && links[0].method === 'link');
  const d2 = await playerPayLink(ev.id, tok, 'dana@test.local');
  check('asking again hands back the same link, not a second one', d2.ok && 'payUrl' in d2.value && d1.ok && 'payUrl' in d1.value && d2.value.payUrl === d1.value.payUrl
    && (await prisma.courseEventPayment.count({ where: { eventId: ev.id, playerId: dana.id } })) === 1);
  const both = await Promise.all([playerPayLink(ev.id, tok, 'eli@test.local'), playerPayLink(ev.id, tok, 'eli@test.local')]);
  const eli = await prisma.courseEventPlayer.findFirstOrThrow({ where: { eventId: ev.id, email: 'eli@test.local' } });
  check('two taps at once make one link', both.every(r => r.ok) && (await prisma.courseEventPayment.count({ where: { eventId: ev.id, playerId: eli.id, status: 'open' } })) === 1);
  // Paid at the course: the open link is cancelled first by staff; here a player with only a paid payment.
  const { event: ev2 } = await createEvent(a.id, { ...input, name: 'Paid already' }, 'o');
  const gus = await prisma.courseEventPlayer.create({ data: { eventId: ev2.id, name: 'Gus', email: 'gus@test.local' } });
  await recordCoursePayment(a.id, ev2.id, { amount: '85', method: 'check', playerId: gus.id }, 'o');
  const pl2 = await playersPayLinkFor(a.id, ev2.id);
  const g = await playerPayLink(ev2.id, pl2.ok ? tokenOf(pl2.value.url) : '', 'gus@test.local');
  check('a player who paid is told so and gets no link', g.ok && 'paid' in g.value && (await prisma.courseEventPayment.count({ where: { eventId: ev2.id, status: 'open' } })) === 0);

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
