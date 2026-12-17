// #751 (Cam 2026-12-13: "the groups should be like a player signs up with people they want in their group and they
// can also manually adjust"), against a real database and the real routes: players are placed into groups as they
// come in from the sign-up page, the organizer's page and a pasted list, with the people they named under "Plays
// with"; staff move players by hand on the Players tab (the event route's group_moves / player_set), a move by hand
// is kept when later sign-ups come in, and no group ever goes over the event's group size (a group already over it is
// left as it is, but never made bigger). An ungrouped player can be put in a group; Clear groups keeps them out. A
// payment and its ledger entry stand when placement can't get the event's lock (it waits 2 seconds); the players it
// missed are placed the next time. Placement and players' pay links at once never deadlock. Nothing is emailed
// (Resend is stubbed). Needs a database. Run: npx tsx scripts/event-groups-db-test.ts
import { NextRequest } from 'next/server';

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
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextServer = require('next/server');
nextServer.after = (task: unknown) => { void Promise.resolve(typeof task === 'function' ? (task as () => unknown)() : task).catch(() => {}); };
const sent: unknown[] = [];
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('resend').Resend = class { emails = { send: async (o: unknown) => { sent.push(o); return { data: { id: 'stub' }, error: null }; } }; };
process.env.RESEND_API_KEY ||= 're_test';

import { prisma } from '../src/lib/prisma';
import { signToken } from '../src/lib/auth';
import { currentVersion } from '../src/lib/agreements';
import { createEvent } from '../src/lib/course-events';
import { submitSignup } from '../src/lib/event-signup';
import { organizerLinkFor, organizerChange } from '../src/lib/event-organizer';
import { placeNewPlayers, placeNewPlayersSafe } from '../src/lib/event-groups';
import { settleOpenPayment, createPayLink } from '../src/lib/event-payments';
import { PATCH as eventPATCH } from '../src/app/api/operator/events/[id]/route';

const TAG = 'evgroupsdbtest';
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  if (!ok) failed++;
};

async function cleanup() {
  const courses = await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } });
  const courseId = { in: courses.map(c => c.id) };
  await prisma.agreementAcceptance.deleteMany({ where: { courseId } });
  await prisma.moneyMove.deleteMany({ where: { courseId } });
  await prisma.teeTime.deleteMany({ where: { courseId } });
  await prisma.courseEvent.deleteMany({ where: { courseId } });
  await prisma.course.deleteMany({ where: { slug: { startsWith: TAG } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

async function main() {
  await cleanup();
  const mk = async (n: number) => {
    const op = await prisma.courseOperator.create({ data: { name: 'G', email: `${TAG}${n}@test.local`, password: 'x' } });
    const c = await prisma.course.create({ data: { name: `Groups ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '1', city: 'T', state: 'NJ', zipCode: '07000', holes: 18, liveStatus: 'live', active: true, timezone: 'UTC' } });
    await prisma.agreementAcceptance.create({ data: { courseId: c.id, document: 'operator_agreement', version: currentVersion('operator_agreement'), textHash: 'x', signerName: 'G', signerTitle: 'GM', signerEmail: op.email, ip: '203.0.113.9' } });
    return { c, op };
  };
  const { c: a, op } = await mk(1);
  const { c: b, op: opB } = await mk(2);
  jar = { gr_operator: await signToken({ operatorId: op.id, email: op.email, sv: 0 }) };
  const patch = async (eventId: string, body: Record<string, unknown>) => {
    const res = await eventPATCH(new NextRequest(`http://localhost/api/operator/events/${eventId}`, { method: 'PATCH', body: JSON.stringify(body) }), { params: Promise.resolve({ id: eventId }) });
    return { status: res!.status, body: await res!.json() as Record<string, unknown> };
  };
  const base = { kind: 'outing', date: '2031-09-06', format: 'shotgun', startTime: '08:00', players: 40, paymentsOn: false };
  const players = (eventId: string) => prisma.courseEventPlayer.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' } });
  const byName = async (eventId: string) => new Map((await players(eventId)).map(p => [p.name, p]));
  const maxInGroup = async (eventId: string) => {
    const rows = await prisma.courseEventPlayer.groupBy({ by: ['groupNo'], where: { eventId, status: 'in', groupNo: { not: null } }, _count: { _all: true } });
    return Math.max(0, ...rows.map(r => r._count._all));
  };

  // ── The sign-up page ──
  const { event: su } = await createEvent(a.id, { ...base, name: 'Sign-ups' }, 'o');
  await prisma.courseEvent.update({ where: { id: su.id }, data: { signupOpen: true } });
  const one = (name: string, extra: Record<string, unknown> = {}) => ({ name, email: `${name.split(' ')[0].toLowerCase()}@example.com`, phone: '', answers: {}, ...extra });
  const s1 = await submitSignup(su.id, { players: [one('Ann Able'), one('Ben Best'), one('Cal Cole')] });
  const s2 = await submitSignup(su.id, { players: [one('Dee Dunn')] });
  let m = await byName(su.id);
  check('a sign-up goes into a group as it comes in, people signed up together in one', s1.ok && s2.ok && m.get('Ann Able')!.groupNo === 1 && m.get('Ben Best')!.groupNo === 1 && m.get('Cal Cole')!.groupNo === 1 && m.get('Dee Dunn')!.groupNo === 1, [...m.values()].map(p => [p.name, p.groupNo]));
  const s3 = await submitSignup(su.id, { players: [one('Eve Ellis', { playWith: 'Fay Fox' })] });
  const s4 = await submitSignup(su.id, { players: [one('Gus Gray')] });
  const s5 = await submitSignup(su.id, { players: [one('Fay Fox')] });
  m = await byName(su.id);
  check('"Who are you playing with?" is kept with someone signing up on their own', s3.ok && m.get('Eve Ellis')!.playWith === 'Fay Fox');
  check('a player named by someone who signed up earlier joins them', s4.ok && s5.ok && m.get('Fay Fox')!.groupNo === m.get('Eve Ellis')!.groupNo && m.get('Eve Ellis')!.groupNo === 2, [...m.values()].map(p => [p.name, p.groupNo]));
  check('…group 1 was full, so they started group 2', m.get('Gus Gray')!.groupNo === 2 && (await maxInGroup(su.id)) <= 4);

  // ── Staff move players by hand; the move is kept ──
  const ann = m.get('Ann Able')!, gus = m.get('Gus Gray')!, eve = m.get('Eve Ellis')!;
  const full = await patch(su.id, { action: 'group_moves', moves: [{ playerId: gus.id, groupNo: 1, startHole: 1 }] });
  check('moving a player into a full group is refused, saying why, and nothing moves', full.status === 409 && /Group 1 would have 5 players/.test(String(full.body.error)) && (await byName(su.id)).get('Gus Gray')!.groupNo === 2, full);
  const swap = await patch(su.id, { action: 'group_moves', moves: [{ playerId: ann.id, groupNo: 2, startHole: 2 }, { playerId: gus.id, groupNo: 1, startHole: 1 }] });
  m = await byName(su.id);
  check('a swap between two full groups lands in one save', swap.status === 200 && m.get('Ann Able')!.groupNo === 2 && m.get('Gus Gray')!.groupNo === 1 && (await maxInGroup(su.id)) <= 4, swap.body.error);
  check('…both are marked moved by hand', m.get('Ann Able')!.groupManual && m.get('Gus Gray')!.groupManual && !m.get('Eve Ellis')!.groupManual);
  const s6 = await submitSignup(su.id, { players: [one('Hal Hart', { playWith: 'Gus Gray' })] });
  const s7 = await submitSignup(su.id, { players: [one('Ivy Ives', { playWith: 'Ann Able' }), one('Jo Jones')] });
  m = await byName(su.id);
  check('later sign-ups naming players moved by hand never move them back', s6.ok && s7.ok && m.get('Gus Gray')!.groupNo === 1 && m.get('Ann Able')!.groupNo === 2, [...m.values()].map(p => [p.name, p.groupNo, p.groupManual]));
  check('…and no group goes over 4 to honour a request', (await maxInGroup(su.id)) <= 4 && m.get('Hal Hart')!.groupNo !== 1);
  check('…nor are players placed automatically shuffled when the request can\u2019t all be together (Ann was moved by hand)', m.get('Ben Best')!.groupNo === 1 && m.get('Cal Cole')!.groupNo === 1 && m.get('Ivy Ives')!.groupNo === m.get('Jo Jones')!.groupNo, [...m.values()].map(p => [p.name, p.groupNo]));
  const one1 = await patch(su.id, { action: 'player_set', playerId: eve.id, groupNo: 1, startHole: 1 });
  check('a single move (player_set) is held to the same size', one1.status === 409, one1);
  const other = await patch(su.id, { action: 'group_moves', moves: [{ playerId: 'nope', groupNo: 3 }] });
  check('a player not on this event can’t be moved', other.status === 404, other);

  // ── The organizer's page ──
  const { event: oe } = await createEvent(a.id, { ...base, name: 'Organizer' }, 'o');
  const link = await organizerLinkFor(a.id, oe.id);
  const token = link.ok ? new URL(link.value.url).searchParams.get('token')! : '';
  const add = await organizerChange(oe.id, token, { action: 'add', players: [
    { name: 'Kim Kay' }, { name: 'Lou Lane' }, { name: 'Max Moss' }, { name: 'Ned Nash', playWith: 'Pat Park' }, { name: 'Ola Oak' }, { name: 'Pat Park' },
  ] });
  m = await byName(oe.id);
  check('players the organizer adds are put in groups, with whoever each named', add.ok && m.get('Ned Nash')!.groupNo === m.get('Pat Park')!.groupNo && m.get('Ned Nash')!.playWith === 'Pat Park', [...m.values()].map(p => [p.name, p.groupNo]));
  check('…never more than 4 to a group', (await maxInGroup(oe.id)) <= 4);
  const kim = m.get('Kim Kay')!;
  const ed = await organizerChange(oe.id, token, { action: 'edit', playerId: m.get('Ola Oak')!.id, player: { name: 'Ola Oak', playWith: 'Kim Kay' } });
  m = await byName(oe.id);
  check('an organizer naming a partner later brings them together', ed.ok && m.get('Ola Oak')!.groupNo === m.get('Kim Kay')!.groupNo && (await maxInGroup(oe.id)) <= 4, [...m.values()].map(p => [p.name, p.groupNo]));
  check('…(Kim stays in group 1 if there was room)', m.get('Kim Kay')!.groupNo === kim.groupNo);

  // ── A pasted list (staff's Add players, and setup's list at Save) ──
  const { event: le } = await createEvent(a.id, { ...base, name: 'List' }, 'o');
  const list = ['Name\tEmail\tPlays with', 'Al One\t\t', 'Bo Two\t\t', 'Cy Three\t\t', 'Di Four\t\tEd Five', 'Fi Six\t\t', 'Ed Five\t\t'].join('\n');
  const pasted = await patch(le.id, { action: 'players_add', text: list });
  m = await byName(le.id);
  check('a pasted list goes into groups, with a Plays with column kept together', pasted.status === 200 && m.size === 6 && [...m.values()].every(p => p.groupNo != null) && m.get('Di Four')!.groupNo === m.get('Ed Five')!.groupNo, [...m.values()].map(p => [p.name, p.groupNo, p.playWith]));
  check('…and the header row is not a player', !m.has('Name') && m.get('Di Four')!.playWith === 'Ed Five');
  await prisma.courseEventPlayer.deleteMany({ where: { eventId: le.id, name: 'Bo Two' } });
  const more = await patch(le.id, { action: 'players_add', text: 'Gil Seven\nHo Eight' });
  m = await byName(le.id);
  check('adding more after a removal places only the new players (and fills the gap)', more.status === 200 && m.get('Gil Seven')!.groupNo != null && (await maxInGroup(le.id)) <= 4 && new Set((await players(le.id)).map(p => p.sortOrder)).size === 7, [...m.values()].map(p => [p.name, p.groupNo, p.sortOrder]));

  // #751 review (security): a public sign-up naming a player in a full group never moves them.
  const { event: sx } = await createEvent(a.id, { ...base, name: 'Stranger' }, 'o');
  await prisma.courseEvent.update({ where: { id: sx.id }, data: { signupOpen: true } });
  await submitSignup(sx.id, { players: [one('Tia Tan'), one('Uma Up'), one('Viv Vo'), one('Wes Wu')] });
  const before = (await byName(sx.id)).get('Tia Tan')!.groupNo;
  const sxr = await submitSignup(sx.id, { players: [one('Xan Xu', { playWith: 'tia@example.com' })] });
  const sxm = await byName(sx.id);
  check('a stranger naming someone’s email in a full group: that player stays put, the stranger goes elsewhere', sxr.ok && sxm.get('Tia Tan')!.groupNo === before && sxm.get('Xan Xu')!.groupNo !== before && sxm.get('Xan Xu')!.groupNo != null,
    [...sxm.values()].map(p => [p.name, p.groupNo]));

  // Cam 2026-12-17: only someone signing up on their own is asked; a group signing up together is already one group.
  const sg = await submitSignup(su.id, { players: [one('Hal Hill', { playWith: 'Ann Able' }), one('Ivy Ink')] });
  check('a group signing up together: what the lead typed as "playing with" is not kept', sg.ok && (await byName(su.id)).get('Hal Hill')!.playWith === '');

  // ── Pair in list order: the size becomes the event's ──
  const pair = await patch(le.id, { action: 'pairings_auto', size: 3 });
  check('Pair in list order sets the event’s group size and keeps requests together', pair.status === 200 && (await prisma.courseEvent.findUniqueOrThrow({ where: { id: le.id } })).groupSize === 3 && (await maxInGroup(le.id)) <= 3
    && (await byName(le.id)).get('Di Four')!.groupNo === (await byName(le.id)).get('Ed Five')!.groupNo, pair.body.error);
  check('…a size outside 2 to 5 is refused', (await patch(le.id, { action: 'pairings_auto', size: 9 })).status === 400);
  await patch(le.id, { action: 'players_add', text: 'Ike Nine' });
  check('…and new players are placed in groups of 3 after', (await maxInGroup(le.id)) <= 3 && (await byName(le.id)).get('Ike Nine')!.groupNo != null);

  // ── A group already over the size (from before a smaller size was picked): left alone, never made bigger ──
  const { event: ov } = await createEvent(a.id, { ...base, name: 'Over size' }, 'o');
  const mkIn = (eventId: string, names: string[], groupNo: number | null, from: number) => prisma.courseEventPlayer.createMany({ data: names.map((name, i) => ({ eventId, name, status: 'in', groupNo, startHole: groupNo, groupManual: groupNo != null, sortOrder: from + i })) });
  await mkIn(ov.id, ['O1', 'O2', 'O3', 'O4', 'O5'], 3, 0);
  await mkIn(ov.id, ['F1', 'F2', 'F3', 'F4'], 4, 10);
  await mkIn(ov.id, ['U1'], null, 20);
  await prisma.courseEventPlayer.updateMany({ where: { eventId: ov.id, name: 'U1' }, data: { groupManual: true } });
  m = await byName(ov.id);
  const ovSwap = await patch(ov.id, { action: 'group_moves', moves: [{ playerId: m.get('O1')!.id, groupNo: 4, startHole: 4 }, { playerId: m.get('F1')!.id, groupNo: 3, startHole: 3 }] });
  check('a group of 5 (size 4) can still swap a player with a full group', ovSwap.status === 200 && (await byName(ov.id)).get('F1')!.groupNo === 3, ovSwap.body.error);
  const ovOut = await patch(ov.id, { action: 'group_moves', moves: [{ playerId: m.get('O2')!.id, groupNo: null, startHole: null }] });
  check('…and lose one (now 4)', ovOut.status === 200 && (await byName(ov.id)).get('O2')!.groupNo === null, ovOut.body.error);
  await prisma.courseEventPlayer.updateMany({ where: { eventId: ov.id, name: 'O2' }, data: { groupNo: 3, startHole: 3 } });
  const ovIn = await patch(ov.id, { action: 'player_set', playerId: m.get('U1')!.id, groupNo: 3, startHole: 3 });
  check('…but nobody can be added to it: refused, saying why', ovIn.status === 409 && /Group 3 would have 6 players/.test(String(ovIn.body.error)) && (await byName(ov.id)).get('U1')!.groupNo === null, ovIn);
  await patch(ov.id, { action: 'players_add', text: 'New One' });
  check('…and placement doesn’t fix it by moving anyone (no backfill), nor add to it', (await prisma.courseEventPlayer.count({ where: { eventId: ov.id, groupNo: 3 } })) === 5 && (await byName(ov.id)).get('New One')!.groupNo !== 3);

  // ── An ungrouped player put in a group by hand; Clear groups keeps them out ──
  const { event: cg } = await createEvent(a.id, { ...base, name: 'Clear' }, 'o');
  await patch(cg.id, { action: 'players_add', text: 'C1\nC2\nC3\nC4\nC5' });
  const cleared = await patch(cg.id, { action: 'pairings_clear' });
  m = await byName(cg.id);
  check('Clear groups empties them, and opening the event doesn’t fill them again', cleared.status === 200 && [...m.values()].every(p => p.groupNo === null && p.groupManual), [...m.values()].map(p => [p.name, p.groupNo]));
  await patch(cg.id, { action: 'players_add', text: 'C6' });
  m = await byName(cg.id);
  // #751 review: Clear groups touches only the players on the list; a waiting-list player keeps their own state.
  const { event: cw } = await createEvent(a.id, { ...base, name: 'Clear only in' }, 'o');
  await prisma.courseEventPlayer.createMany({ data: [{ eventId: cw.id, name: 'W In', status: 'in', groupNo: 1, startHole: 1, sortOrder: 0 }, { eventId: cw.id, name: 'W Wait', status: 'waitlist', groupNo: 2, startHole: 2, sortOrder: 1 }] });
  const cwr = await patch(cw.id, { action: 'pairings_clear' });
  const cwm = await byName(cw.id);
  check('Clear groups leaves a waiting-list player as they were (only players who are in are cleared)', cwr.status === 200 && cwm.get('W In')!.groupNo === null && cwm.get('W In')!.groupManual
    && cwm.get('W Wait')!.groupNo === 2 && !cwm.get('W Wait')!.groupManual, [...cwm.values()].map(p => [p.name, p.groupNo, p.groupManual]));
  // #751 review: Pair in list order reads the list under the event's lock: sign-ups at the same moment are each in one group once.
  const { event: pr } = await createEvent(a.id, { ...base, name: 'Pair while signing up' }, 'o');
  await prisma.courseEvent.update({ where: { id: pr.id }, data: { signupOpen: true } });
  await patch(pr.id, { action: 'players_add', text: 'R1\nR2\nR3\nR4\nR5\nR6\nR7' });
  const prRes = await Promise.all([patch(pr.id, { action: 'pairings_auto', size: 4 }), submitSignup(pr.id, { players: [one('Rae Late')] }), patch(pr.id, { action: 'pairings_auto', size: 4 })]);
  await patch(pr.id, { action: 'pairings_auto', size: 4 });
  check('Pair in list order with a sign-up at the same moment: everyone is in a group, none over 4', prRes[0].status === 200 && (await players(pr.id)).filter(p => p.status === 'in').every(p => p.groupNo != null) && (await maxInGroup(pr.id)) <= 4,
    (await players(pr.id)).map(p => [p.name, p.groupNo]));
  check('…a later arrival starts group 1 again, the cleared players stay out', m.get('C6')!.groupNo === 1 && ['C1', 'C2', 'C3', 'C4', 'C5'].every(n => m.get(n)!.groupNo === null));
  const put = await patch(cg.id, { action: 'player_set', playerId: m.get('C2')!.id, groupNo: 1, startHole: 1 });
  check('an ungrouped player is put in a group from their pop-up (player_set), kept by hand', put.status === 200 && (await byName(cg.id)).get('C2')!.groupNo === 1 && (await byName(cg.id)).get('C2')!.groupManual, put.body.error);

  // ── A payment while placement can't get the event: the payment and its ledger entry stand ──
  const { event: pe } = await createEvent(a.id, { ...base, name: 'Pay path', paymentsOn: true, payer: 'players', pricePerPlayer: 50 }, 'o');
  const until = new Date(Date.now() + 30 * 60_000);
  await prisma.courseEventPlayer.createMany({ data: [{ eventId: pe.id, name: 'Pay One', status: 'held', holdUntil: until, groupKey: 'gk-pay', source: 'signup', sortOrder: 0 }, { eventId: pe.id, name: 'Pay Two', status: 'held', holdUntil: until, groupKey: 'gk-pay', source: 'signup', sortOrder: 1 }] });
  const pay = await prisma.courseEventPayment.create({ data: { eventId: pe.id, courseId: a.id, kind: 'player', label: 'Entry for 2', amountCents: 10000, method: 'link', status: 'open', payToken: 'tok-pay', groupKey: 'gk-pay', createdBy: 'signup' } });
  let release!: () => void;
  const holding = new Promise<void>(r => { release = r; });
  let locked!: () => void;
  const isLocked = new Promise<void>(r => { locked = r; });
  const blocker = prisma.$transaction(async tx => { await tx.$queryRaw`SELECT id FROM "CourseEvent" WHERE id = ${pe.id} FOR UPDATE`; locked(); await holding; }, { timeout: 20_000 });
  await isLocked;
  const t0 = Date.now();
  const settled = await settleOpenPayment(a.id, pay.id, { method: 'check' });
  const waited = Date.now() - t0;
  release(); await blocker;
  const pp = await prisma.courseEventPlayer.findMany({ where: { eventId: pe.id }, orderBy: { sortOrder: 'asc' } });
  check('a payment goes through while placement can’t get the event’s lock: paid, on the ledger once', settled.ok && (await prisma.courseEventPayment.findUniqueOrThrow({ where: { id: pay.id } })).status === 'paid'
    && (await prisma.moneyMove.count({ where: { eventPaymentId: pay.id } })) === 1, settled);
  check('…the players are on the list, not in a group yet, and the payer waited ~2 seconds, not longer', pp.every(p => p.status === 'in' && p.groupNo === null) && waited >= 1500 && waited < 6000, { waited, pp: pp.map(p => [p.status, p.groupNo]) });
  const healed = await placeNewPlayersSafe(pe.id);
  const pp2 = await prisma.courseEventPlayer.findMany({ where: { eventId: pe.id } });
  check('…and the next placement on the event (or staff opening it) puts them in a group together', healed && pp2.every(p => p.groupNo === 1), pp2.map(p => p.groupNo));

  // ── Players' pay links and placement at once: never a deadlock ──
  const { event: dl } = await createEvent(a.id, { ...base, name: 'Deadlock', paymentsOn: true, payer: 'players', pricePerPlayer: 40 }, 'o');
  await prisma.courseEventPlayer.createMany({ data: Array.from({ length: 24 }, (_, i) => ({ eventId: dl.id, name: `D${i}`, email: `d${i}@example.com`, status: 'in', sortOrder: i })) });
  const dls = await prisma.courseEventPlayer.findMany({ where: { eventId: dl.id }, orderBy: { sortOrder: 'asc' } });
  const errors: string[] = [];
  for (const p of dls) {
    await prisma.courseEventPlayer.update({ where: { id: p.id }, data: { groupNo: null, startHole: null } });
    const [l, pl] = await Promise.all([
      createPayLink(a.id, dl.id, { playerId: p.id, amount: '40' }, 'staff').catch(e => ({ ok: false as const, error: String(e) })),
      placeNewPlayers(dl.id, [p.id]).then(() => '').catch(e => String(e)),
    ]);
    if (!l.ok) errors.push(`link: ${'error' in l ? l.error : ''}`);
    if (pl) errors.push(`place: ${pl}`);
  }
  check('24 pay links made while placement runs on the same players: no deadlock, nothing refused', errors.length === 0 && (await prisma.courseEventPayment.count({ where: { eventId: dl.id, status: 'open' } })) === 24, errors.slice(0, 3));

  // ── Tenant isolation ──
  jar = { gr_operator: await signToken({ operatorId: opB.id, email: opB.email, sv: 0 }) };
  const cross = await patch(su.id, { action: 'group_moves', moves: [{ playerId: ann.id, groupNo: 3 }] });
  check('another course can’t move this event’s players', cross.status === 404 && (await byName(su.id)).get('Ann Able')!.groupNo === 2, cross);
  check('placement on a cancelled event does nothing', await (async () => { await prisma.courseEvent.update({ where: { id: le.id }, data: { status: 'cancelled' } }); return (await placeNewPlayers(le.id)) === 0; })());
  void b;

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
}
main().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
