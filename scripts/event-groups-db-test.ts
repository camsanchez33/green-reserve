// #751 (Cam 2026-12-13: "the groups should be like a player signs up with people they want in their group and they
// can also manually adjust"), against a real database and the real routes: players are placed into groups as they
// come in from the sign-up page, the organizer's page and a pasted list, with the people they named under "Plays
// with"; staff move players by hand on the Players tab (the event route's group_moves / player_set), a move by hand
// is kept when later sign-ups come in, and no group ever goes over the event's group size. Nothing is emailed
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
import { placeNewPlayers } from '../src/lib/event-groups';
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
  check('"Who else you want to play with" is kept with the player', s3.ok && m.get('Eve Ellis')!.playWith === 'Fay Fox');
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

  // ── Pair in list order: the size becomes the event's ──
  const pair = await patch(le.id, { action: 'pairings_auto', size: 3 });
  check('Pair in list order sets the event’s group size and keeps requests together', pair.status === 200 && (await prisma.courseEvent.findUniqueOrThrow({ where: { id: le.id } })).groupSize === 3 && (await maxInGroup(le.id)) <= 3
    && (await byName(le.id)).get('Di Four')!.groupNo === (await byName(le.id)).get('Ed Five')!.groupNo, pair.body.error);
  check('…a size outside 2 to 5 is refused', (await patch(le.id, { action: 'pairings_auto', size: 9 })).status === 400);
  await patch(le.id, { action: 'players_add', text: 'Ike Nine' });
  check('…and new players are placed in groups of 3 after', (await maxInGroup(le.id)) <= 3 && (await byName(le.id)).get('Ike Nine')!.groupNo != null);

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
