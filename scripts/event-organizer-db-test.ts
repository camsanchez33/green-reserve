// Event setup, simpler (Cam 2026-12-02) — Build's data half, part 2, against a
// real database: the organizer's link (made once, a new one stops the old,
// another course can't make one), what the organizer sees (the event, their
// open pay links when they pay, their own players with contact details and
// only a count of everyone else), adding, changing and removing their own
// players (never someone else's, never one with money on them, never past
// 1,000, never on a past or cancelled event), and the event terms agreed to
// and kept with the organizer's players, a sign-up and a payment once the
// terms are live (and asked nowhere while they aren't).
// Needs a database. Run: npx tsx scripts/event-organizer-db-test.ts
import { readFileSync } from 'fs';
import { PrismaClient } from '@prisma/client';
import { NextRequest } from 'next/server';
import { POST as organizerPOST } from '../src/app/api/event-organizer/[id]/route';
import { createEvent, cancelEvent, updateEvent } from '../src/lib/course-events';
import { createPayLink, acceptPaymentTerms, recordCoursePayment } from '../src/lib/event-payments';
import { organizerLinkFor, organizerView, organizerChange, organizerTokenValid, tokenMatches, MAX_EVENT_PLAYERS } from '../src/lib/event-organizer';
import { submitSignup, signupPage } from '../src/lib/event-signup';
import { setEventTermsLiveForTests, EVENT_TERMS_LIVE } from '../src/lib/event-terms';

const prisma = new PrismaClient();
const TAG = 'evorgtest';
let failed = 0;
const check = (label: string, ok: boolean, detail?: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail && !ok ? ' — ' + detail : ''}`); if (!ok) failed++; };
const tokenOf = (url: string) => new URL(url).searchParams.get('token') ?? '';

async function cleanup() {
  const courses = await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } });
  const courseId = { in: courses.map(c => c.id) };
  await prisma.teeTime.deleteMany({ where: { courseId } });
  await prisma.courseEvent.deleteMany({ where: { courseId } });
  await prisma.course.deleteMany({ where: { slug: { startsWith: TAG } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

async function main() {
  check('golfers are not asked to agree to event terms until legal review', EVENT_TERMS_LIVE === false);
  check('token check: equal only when equal, never when empty', tokenMatches('abc', 'abc') && !tokenMatches('abc', 'abd') && !tokenMatches('', '') && !tokenMatches('abc', 'ab'));
  await cleanup();
  const mk = async (n: number) => {
    const op = await prisma.courseOperator.create({ data: { name: 'A', email: `${TAG}${n}@test.local`, password: 'x' } });
    return prisma.course.create({ data: { name: `Org ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '1', city: 'T', state: 'NJ', zipCode: '07000', holes: 18, liveStatus: 'live', active: true, timezone: 'UTC' } });
  };
  const a = await mk(1), b = await mk(2);
  const base = { kind: 'outing', date: '2031-08-02', format: 'shotgun', startTime: '08:00', players: 72 };
  const { event: ev } = await createEvent(a.id, { ...base, name: 'Rotary Outing', payer: 'organizer', organizerName: 'Pat Organizer', organizerEmail: 'pat@test.local', pricePerPlayer: 90 }, 'o');

  // The link.
  const l1 = await organizerLinkFor(a.id, ev.id);
  check('the organizer’s link is made the first time', l1.ok && l1.value.made && /\/events\/.+\/organizer\?token=/.test(l1.value.url));
  const l2 = await organizerLinkFor(a.id, ev.id);
  check('asking again gives the same link', l2.ok && !l2.value.made && l1.ok && l2.value.url === l1.value.url);
  const cross = await organizerLinkFor(b.id, ev.id);
  check('another course can’t make a link for the event', !cross.ok && cross.status === 404);
  const t1 = l1.ok ? tokenOf(l1.value.url) : '';
  check('the token is long and random', t1.length >= 40);
  const l3 = await organizerLinkFor(a.id, ev.id, { rotate: true });
  const tok = l3.ok ? tokenOf(l3.value.url) : '';
  check('a new link replaces the old', l3.ok && l3.value.made && tok !== t1);
  check('…and the old one stops working', (await organizerView(ev.id, t1)) === null);
  check('a wrong or empty token sees nothing', (await organizerView(ev.id, tok + 'x')) === null && (await organizerView(ev.id, '')) === null);
  check('the link doesn’t open another event', (await organizerView((await createEvent(a.id, { ...base, name: 'Other', payer: 'players', date: '2031-08-03' }, 'o')).event.id, tok)) === null);

  // What the organizer sees: their bill's open pay links.
  const dep = await createPayLink(a.id, ev.id, { kind: 'deposit', amount: '500' }, 'o');
  const v1 = await organizerView(ev.id, tok);
  check('the organizer sees the event', v1?.name === 'Rotary Outing' && v1.dateLabel.length > 0 && !v1.cancelled && !v1.past);
  check('…and the open pay link for their bill', !!v1?.pay && v1.pay.links.length === 1 && dep.ok && v1.pay.links[0].payUrl.includes(dep.value.payToken) && v1.pay.links[0].totalCents === 50000, JSON.stringify(v1?.pay));
  check('…and what is owed', v1?.pay?.owedCents === 90 * 72 * 100, String(v1?.pay?.owedCents));
  check('there are no terms to agree to yet', v1?.terms.length === 0);

  // Answer types (Cam 2026-12-02): the organizer's answers are checked by type too, before anything is saved.
  const typedEv = (await createEvent(a.id, { ...base, name: 'Typed', payer: 'players', date: '2031-08-04' }, 'o')).event;
  await prisma.courseEvent.update({ where: { id: typedEv.id }, data: { signupQuestions: [{ id: 'age000000001', label: 'Age', required: false, type: 'number' }] } });
  const typedTok = new URL((await organizerLinkFor(a.id, typedEv.id) as { ok: true; value: { url: string } }).value.url).searchParams.get('token') ?? '';
  const badNum = await organizerChange(typedEv.id, typedTok, { action: 'add', players: [{ name: 'Al', answers: { age000000001: '1,5' } }] });
  check('a wrong number from the organizer is refused, naming the player and question', !badNum.ok && /^Player 1: the answer to “Age” should be a number/.test((badNum as { error: string }).error), JSON.stringify(badNum));
  check('…and nothing was saved', (await prisma.courseEventPlayer.count({ where: { eventId: typedEv.id } })) === 0);

  // Adding players.
  check('a player needs a name', !(await organizerChange(ev.id, tok, { action: 'add', players: [{ email: 'x@test.local' }] })).ok);
  check('a bad email is refused, naming the player', (await organizerChange(ev.id, tok, { action: 'add', players: [{ name: 'A' }, { name: 'B', email: 'nope' }] }) as { error?: string }).error?.startsWith('Player 2') === true);
  check('nothing is added when one player is wrong', (await prisma.courseEventPlayer.count({ where: { eventId: ev.id } })) === 0);
  const add = await organizerChange(ev.id, tok, { action: 'add', players: [
    { name: 'Alex Able', email: 'ALEX@test.local', phone: '555-111-2222' }, { name: 'Bo Baker' }, { name: 'Cy Cole', email: 'cy@test.local' }] });
  check('the organizer adds players', add.ok && add.value.added === 3);
  const added = await prisma.courseEventPlayer.findMany({ where: { eventId: ev.id }, orderBy: { sortOrder: 'asc' } });
  check('they go on the list as the organizer’s, in order, email lowercased', added.length === 3 && added.every(p => p.status === 'in' && p.source === 'organizer') && added[0].email === 'alex@test.local' && added.map(p => p.name).join() === 'Alex Able,Bo Baker,Cy Cole');
  // #751 (Cam 2026-12-13): players go into groups as they come in (lib/event-groups); staff can move them.
  check('they go into a group as they are added (#751)', added.every(p => p.groupNo === 1 && !p.groupManual));
  check('no terms agreement is recorded while terms aren’t live', added.every(p => p.termsAcceptedAt === null && p.termsText === ''));
  // A player staff added and one who signed up are counted, not shown.
  await prisma.courseEventPlayer.create({ data: { eventId: ev.id, name: 'Staff Added', email: 'secret@test.local', phone: '555-999-0000', source: 'staff', sortOrder: 50 } });
  const v2 = await organizerView(ev.id, tok);
  check('the organizer sees their own players with details', v2?.players.length === 3 && v2.players[0].email === 'alex@test.local');
  check('…and only a count of everyone else (no one else’s contact details)', v2?.othersOnList === 1 && !JSON.stringify(v2).includes('secret@test.local') && !JSON.stringify(v2).includes('Staff Added'));
  check('the view never carries the organizer token outside the pay link', !JSON.stringify(v2).includes(tok));

  // Changing and removing their own.
  const bo = added[1];
  const ed = await organizerChange(ev.id, tok, { action: 'edit', playerId: bo.id, player: { name: 'Bo Baker Jr', email: 'bo@test.local' } });
  check('the organizer changes one of theirs', ed.ok && (await prisma.courseEventPlayer.findUniqueOrThrow({ where: { id: bo.id } })).name === 'Bo Baker Jr');
  const staffP = await prisma.courseEventPlayer.findFirstOrThrow({ where: { eventId: ev.id, source: 'staff' } });
  check('…but not a player staff added', !(await organizerChange(ev.id, tok, { action: 'edit', playerId: staffP.id, player: { name: 'Hijack' } })).ok
    && (await prisma.courseEventPlayer.findUniqueOrThrow({ where: { id: staffP.id } })).name === 'Staff Added');
  check('…nor remove one', !(await organizerChange(ev.id, tok, { action: 'remove', playerId: staffP.id })).ok && (await prisma.courseEventPlayer.count({ where: { id: staffP.id } })) === 1);
  const cy = added[2];
  const link = await createPayLink(a.id, ev.id, { playerId: cy.id, amount: '90' }, 'o');
  const edPaid = await organizerChange(ev.id, tok, { action: 'edit', playerId: cy.id, player: { name: 'Someone Else', email: 'else@test.local' } });
  check('a player with a pay link out isn’t changed by the organizer', link.ok && !edPaid.ok && edPaid.status === 409 && (await prisma.courseEventPlayer.findUniqueOrThrow({ where: { id: cy.id } })).name === cy.name);
  // Audit 2026-12-11: a link made while the player is being edited carries the player as they are under the row lock,
  // never a name or email read before it. Deterministic: another transaction holds the player's lock, the link
  // request reads the player and waits on the lock, then the holder renames them and commits.
  for (const how of ['link', 'at the course'] as const) {
    await organizerChange(ev.id, tok, { action: 'add', players: [{ name: 'Race Old', email: 'race-old@test.local' }] });
    const pl = await prisma.courseEventPlayer.findFirstOrThrow({ where: { eventId: ev.id, name: 'Race Old' } });
    let made: Promise<{ ok: boolean; value?: { id: string } }> | null = null;
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "CourseEventPlayer" WHERE id = ${pl.id} FOR UPDATE`;
      made = how === 'link' ? createPayLink(a.id, ev.id, { playerId: pl.id, amount: '90' }, 'o') : recordCoursePayment(a.id, ev.id, { playerId: pl.id, amount: '90', method: 'check' }, 'o');
      await new Promise(r => setTimeout(r, 700)); // the request has read the player and is waiting on the lock
      await tx.courseEventPlayer.update({ where: { id: pl.id }, data: { name: 'Race New', email: 'race-new@test.local' } });
    }, { timeout: 10_000 });
    const l = await made!;
    const pay = l.ok && l.value ? await prisma.courseEventPayment.findUnique({ where: { id: l.value.id } }) : null;
    check(`a payment (${how}) made as the player is renamed carries the new name, not the old`,
      !!pay && pay.payerName === 'Race New' && pay.label === 'Race New — entry' && (how !== 'link' || pay.payerEmail === 'race-new@test.local'), JSON.stringify(pay));
    await prisma.moneyMove.deleteMany({ where: { eventPaymentId: pay?.id ?? '-' } }).catch(() => {});
    await prisma.courseEventPayment.deleteMany({ where: { playerId: pl.id } });
    await prisma.courseEventPlayer.delete({ where: { id: pl.id } });
  }
  const rmPaid = await organizerChange(ev.id, tok, { action: 'remove', playerId: cy.id });
  check('a player with a pay link out isn’t removed by the organizer', link.ok && !rmPaid.ok && rmPaid.status === 409 && (await prisma.courseEventPlayer.count({ where: { id: cy.id } })) === 1);
  const rm = await organizerChange(ev.id, tok, { action: 'remove', playerId: bo.id });
  check('a player with no money on them is removed', rm.ok && (await prisma.courseEventPlayer.count({ where: { id: bo.id } })) === 0);
  check('the old link changes nothing', !(await organizerChange(ev.id, t1, { action: 'add', players: [{ name: 'Z' }] })).ok);

  // A removed player's payment (its playerId cleared) never counts toward the organizer's bill (final review 2026-12-11).
  const before = (await organizerView(ev.id, tok))?.pay?.paidCents ?? -1;
  await prisma.courseEventPayment.create({ data: { eventId: ev.id, courseId: a.id, kind: 'player', label: 'Gone — entry', amountCents: 9000, method: 'cash', status: 'paid', paidAt: new Date(), playerId: null } });
  check('a removed player\u2019s payment isn\u2019t counted on the organizer\u2019s bill', (await organizerView(ev.id, tok))?.pay?.paidCents === before, String(before));

  // The route: a request without a valid link is refused before it can spend the event's shared limit.
  const post = (body: unknown) => organizerPOST(new NextRequest(`http://localhost/api/event-organizer/${ev.id}`, { method: 'POST', body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.8.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` } }), { params: Promise.resolve({ id: ev.id }) });
  check('the token check is right', (await organizerTokenValid(ev.id, tok)) && !(await organizerTokenValid(ev.id, t1)) && !(await organizerTokenValid(ev.id, '')));
  check('the route refuses a request with no token (404, not 429)', (await post({})).status === 404 && (await post({ token: t1, action: 'add', players: [{ name: 'Z' }] })).status === 404);
  const bucket = () => prisma.rateLimit.findUnique({ where: { key: `event-organizer:event:${ev.id}` } });
  check('…without spending the event\u2019s shared limit', (await bucket()) === null);
  const okPost = await post({ token: tok, action: 'add', players: [{ name: 'Route Added' }] });
  check('…and takes one with the link', okPost.status === 200 && (await prisma.courseEventPlayer.count({ where: { eventId: ev.id, name: 'Route Added' } })) === 1);
  check('…which spends the event\u2019s limit once', (await bucket())?.count === 1);
  await prisma.rateLimit.deleteMany({ where: { key: `event-organizer:event:${ev.id}` } });

  // A new organizer email stops the old organizer's link; any other change keeps it.
  const evInput = { ...base, name: 'Rotary Outing', payer: 'organizer', organizerName: 'Pat Organizer', organizerEmail: 'pat@test.local', pricePerPlayer: 90 };
  await updateEvent(a.id, ev.id, { ...evInput, name: 'Rotary Outing 2031' });
  check('an edit that keeps the organizer keeps their link', (await organizerView(ev.id, tok)) !== null);
  await updateEvent(a.id, ev.id, { ...evInput, organizerEmail: 'new@test.local' });
  const rotated = (await prisma.courseEvent.findUniqueOrThrow({ where: { id: ev.id } })).organizerToken;
  check('a new organizer email stops the old organizer\u2019s link', (await organizerView(ev.id, tok)) === null && rotated.length >= 40 && rotated !== tok);
  const tokNew = rotated;
  const { event: nolink } = await createEvent(a.id, { ...evInput, name: 'No link yet', date: '2031-08-23' }, 'o');
  await updateEvent(a.id, nolink.id, { ...evInput, name: 'No link yet', date: '2031-08-23', organizerEmail: 'other@test.local' });
  check('an event with no link gets none from an organizer change', (await prisma.courseEvent.findUniqueOrThrow({ where: { id: nolink.id } })).organizerToken === '');

  // The cap.
  const many = Array.from({ length: 200 }, (_, i) => ({ name: `P${i}` }));
  for (let i = 0; i < 4; i++) await organizerChange(ev.id, tokNew, { action: 'add', players: many });
  const count = await prisma.courseEventPlayer.count({ where: { eventId: ev.id } });
  const over = await organizerChange(ev.id, tokNew, { action: 'add', players: many });
  check(`an event stops at ${MAX_EVENT_PLAYERS} players`, !over.ok && over.status === 409 && (await prisma.courseEventPlayer.count({ where: { eventId: ev.id } })) === count, String(count));
  check('more than 200 at once is refused', !(await organizerChange(ev.id, tokNew, { action: 'add', players: [...many, { name: 'x' }] })).ok);

  // A tournament asks each player's handicap; players who pay their own see no bill.
  const { event: tn } = await createEvent(a.id, { ...base, name: 'Member-Guest', kind: 'tournament', playFormat: 'best_ball', payer: 'players', date: '2031-08-09' }, 'o');
  const tl = await organizerLinkFor(a.id, tn.id);
  const tv = await organizerView(tn.id, tl.ok ? tokenOf(tl.value.url) : '');
  check('a tournament asks the handicap and says how they play', tv?.questions[0]?.id === 'handicap' && tv.playFormat === 'Best ball');
  check('when players pay their own there is no bill on the organizer’s page', tv?.pay === null);
  await organizerChange(tn.id, tl.ok ? tokenOf(tl.value.url) : '', { action: 'add', players: [{ name: 'Hank', answers: { handicap: '12', bogus: 'x' } }] });
  const hank = await prisma.courseEventPlayer.findFirstOrThrow({ where: { eventId: tn.id } });
  check('answers are kept only for the questions asked', JSON.stringify(hank.answers) === '{"handicap":"12"}');

  // A cancelled event, and a past one, take no changes.
  await cancelEvent(a.id, tn.id);
  check('a cancelled event takes no changes', !(await organizerChange(tn.id, tl.ok ? tokenOf(tl.value.url) : '', { action: 'add', players: [{ name: 'Late' }] })).ok);
  check('…and its link no longer makes a new one', !(await organizerLinkFor(a.id, tn.id, { rotate: true })).ok);
  const { event: past } = await createEvent(a.id, { ...base, name: 'Past', payer: 'players', date: '2031-08-10' }, 'o');
  const pl = await organizerLinkFor(a.id, past.id);
  await prisma.courseEvent.update({ where: { id: past.id }, data: { date: '2020-01-01' } });
  check('a past event takes no changes', !(await organizerChange(past.id, pl.ok ? tokenOf(pl.value.url) : '', { action: 'add', players: [{ name: 'Late' }] })).ok);

  // Event terms, once live.
  setEventTermsLiveForTests(true);
  const { event: te } = await createEvent(a.id, { ...base, name: 'With terms', payer: 'organizer', pricePerPlayer: 50, date: '2031-08-16', refunds: 'yes', refundDaysBefore: 7, weatherPlan: 'cancel', weatherRefunds: 'yes' }, 'o');
  const tel = await organizerLinkFor(a.id, te.id);
  const ttok = tel.ok ? tokenOf(tel.value.url) : '';
  const tv2 = await organizerView(te.id, ttok);
  check('the organizer reads the terms as the course answered them', tv2?.terms.length === 3 && tv2.terms[0].startsWith('Full refund until 7 days'), JSON.stringify(tv2?.terms));
  check('adding players needs the organizer to agree', !(await organizerChange(te.id, ttok, { action: 'add', players: [{ name: 'Q' }] })).ok);
  await organizerChange(te.id, ttok, { action: 'add', players: [{ name: 'Q' }], termsAccepted: true });
  const q = await prisma.courseEventPlayer.findFirstOrThrow({ where: { eventId: te.id } });
  check('the agreement and the wording are kept with the players', !!q.termsAcceptedAt && q.termsText.split('\n').length === 3 && q.termsText.includes('the event is cancelled'));
  // An event with no terms answered asks nothing.
  check('an event without terms asks no agreement', (await organizerChange(ev.id, tokNew, { action: 'remove', playerId: added[0].id })).ok);
  // A payment: agreed before paying, kept on the payment.
  const pay = await createPayLink(a.id, te.id, { kind: 'deposit', amount: '100' }, 'o');
  if (!pay.ok) throw new Error('pay link');
  check('paying needs the agreement', (await acceptPaymentTerms(pay.value.id, pay.value.payToken, undefined)) === 'Agree to the terms first.');
  check('a wrong token records nothing', (await acceptPaymentTerms(pay.value.id, 'wrong', true)) === null && (await prisma.courseEventPayment.findUniqueOrThrow({ where: { id: pay.value.id } })).termsAcceptedAt === null);
  check('agreeing lets the payment go ahead', (await acceptPaymentTerms(pay.value.id, pay.value.payToken, true)) === null);
  const pr = await prisma.courseEventPayment.findUniqueOrThrow({ where: { id: pay.value.id } });
  check('…and is kept on the payment with the wording', !!pr.termsAcceptedAt && pr.termsText.includes('Full refund until 7 days'));
  check('once agreed it isn’t asked again', (await acceptPaymentTerms(pay.value.id, pay.value.payToken, undefined)) === null);
  // A sign-up: agreed before signing up, kept on each player.
  await prisma.courseEvent.update({ where: { id: te.id }, data: { signupOpen: true } });
  const page = await signupPage(te.id);
  check('the sign-up page shows the terms', page?.termsLines.length === 3);
  check('signing up needs the agreement', !(await submitSignup(te.id, { players: [{ name: 'S1', email: 's1@test.local' }] })).ok);
  const su = await submitSignup(te.id, { players: [{ name: 'S1', email: 's1@test.local' }, { name: 'S2' }], termsAccepted: true });
  const sps = await prisma.courseEventPlayer.findMany({ where: { eventId: te.id, source: 'signup' } });
  check('a sign-up keeps the agreement on each player', su.ok && sps.length === 2 && sps.every(p => !!p.termsAcceptedAt && p.termsText.length > 0));
  setEventTermsLiveForTests(false);
  check('with terms off nothing is asked', (await submitSignup(te.id, { players: [{ name: 'S3', email: 's3@test.local' }] })).ok && (await signupPage(te.id))?.termsLines.length === 0);
  setEventTermsLiveForTests(null);

  // Audit 2026-12-11: emailing the organizer's link is capped like the event pay links, before anything is made or sent.
  const route = readFileSync('src/app/api/operator/events/[id]/route.ts', 'utf8');
  const caseAt = route.indexOf("case 'organizer_link'");
  const caps = [route.indexOf('event-organizer-email:course:', caseAt), route.indexOf('event-organizer-email:event:', caseAt)];
  check('emailing the organizer\u2019s link is capped per course and per event, before the link is made', caps.every(i => i > caseAt && i < route.indexOf('organizerLinkFor(', caseAt)));

  await cleanup();
  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
}

main().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
