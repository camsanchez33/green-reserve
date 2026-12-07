// COUNTER-MODE PR 1 (Cam 2026-12-07): the actor refactor changes no stored string. Operator routes and libs record who
// did it from the session's actorId / actorName / actorLabel (lib/actor), not from `session.email` or
// `session.staffId ?? session.operatorId`, so a counter PIN (a person with no email) can be attributed later by the
// same code. This pins:
//   1. no `session.email` under src/app/api/operator outside the short list where the EMAIL itself is wanted;
//   2. no `staffId ?? operatorId` actor built by hand in an operator route;
//   3. for an owner and a staff login, every stored actor string is what it was before (computed here the old way,
//      from the rows), through to the register's own openedBy / closedBy columns and their display names.
// Needs a database. Run: npx tsx scripts/actor-attribution-test.ts
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { prisma } from '../src/lib/prisma';
import { staffAuthRow, operatorAuthRow } from '../src/lib/session';
import { loginActor, eventActor, settingActor, senderOf, actorNames, actorDisplay } from '../src/lib/actor';
import { courseSender } from '../src/lib/support-chats';
import { actorFor } from '../src/lib/assistant/save';
import { openRegister, registerOpenFor } from '../src/lib/register-open';
import { closeDay, recentCloses } from '../src/lib/register-close';

const TAG = 'actorattributiontest';
let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const j = (v: unknown) => JSON.stringify(v);

// Where the sign-in EMAIL is the point, not the actor: file → how many uses it may hold.
const EMAIL_ALLOWED: Record<string, number> = {
  'src/app/api/operator/sign/route.ts': 2,          // the agreement's signer email
  'src/app/api/operator/agreement/route.ts': 2,     // the agreement's signer email and its acceptance log
  'src/app/api/operator/reader-order/route.ts': 1,  // the Stripe checkout's customer email
  'src/app/api/operator/profile/route.ts': 1,       // the login's own profile
  'src/app/api/operator/events/[id]/route.ts': 2,   // reply-to on an email the course sends (reminder, moved onto the list)
  'src/app/api/operator/events/[id]/payments/route.ts': 2, // reply-to on a pay link the course sends
};

const walk = (dir: string): string[] => readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : []; });

function sourceRules() {
  const files = walk('src/app/api/operator');
  const emailUses: Record<string, number> = {};
  const handBuilt: string[] = [];
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    const n = (src.match(/\bsession\s*\.\s*email\b/g) ?? []).length;
    if (n) emailUses[f] = n;
    // `session.staffId ?? session.operatorId` (the id itself). The `operator:<id>` consent form is a different record.
    if (/staffId\s*\?\?\s*(g\.)?session\s*\.\s*operatorId/.test(src) || /operatorId\s*\|\|\s*(g\.)?session\s*\.\s*staffId/.test(src)) handBuilt.push(f);
  }
  const over = Object.entries(emailUses).filter(([f, n]) => n > (EMAIL_ALLOWED[f] ?? 0));
  ok('no operator route reads session.email outside the allowlist (agreement signer, reader order, profile, reply-to)', over.length === 0, over);
  ok('…and the allowlist holds nothing stale', Object.keys(EMAIL_ALLOWED).every(f => emailUses[f] === EMAIL_ALLOWED[f]), emailUses);
  ok('no operator route builds the actor id by hand', handBuilt.length === 0, handBuilt);
  const replyTo = readFileSync('src/app/api/operator/events/[id]/route.ts', 'utf8');
  const payLinks = readFileSync('src/app/api/operator/events/[id]/payments/route.ts', 'utf8');
  ok('the uses in the events route are reply-to addresses (the reminder, and the email when a group is moved onto the list)', replyTo.includes('replyTo: g.session.email,') && replyTo.includes("await moveOntoList(courseId, id, String(body.groupKey ?? ''), g.session.email);"));
  ok('…and in the event payments route, the pay link\'s reply-to (both sends)', payLinks.includes('await sendLink(courseId, p, event, event.course.name, via, session.email);') && payLinks.includes('await sendLink(courseId, own, event, event.course.name, via, session.email);'));

  const session = readFileSync('src/lib/session.ts', 'utf8');
  ok('the session takes the staff actor from the signed token and the row read with it', session.includes('...loginActor(session.staffId, session.email, row.name),'));
  ok('…and the owner actor the same way', session.includes('...loginActor(session.operatorId, session.email, operator.name),'));
  for (const [f, needle] of [
    ['src/lib/support-chats.ts', 'return senderOf(session);'],
    ['src/lib/assistant/save.ts', 'return settingActor(session);'],
    ['src/lib/register-open.ts', "import { actorNames, actorDisplay } from './actor';"],
    ['src/lib/register-close.ts', "import { actorNames, actorDisplay } from './actor';"],
    ['src/lib/birdie/tools.ts', 'await actorNames(ctx.courseId,'],
  ] as const) ok(`${f} resolves through lib/actor`, readFileSync(f, 'utf8').includes(needle));
  ok('names for stored labels are looked up in one place', !/courseStaff\.findMany\(\{ where: \{ courseId[^}]*\}, select: \{ email: true, name: true \} \}\)/.test(readFileSync('src/lib/register-open.ts', 'utf8') + readFileSync('src/lib/birdie/tools.ts', 'utf8')));
}

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.registerOpen.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.registerClose.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

(async () => {
  sourceRules();
  await cleanup();

  const op = await prisma.courseOperator.create({ data: { name: 'Olive Owner', email: `${TAG}-Owner@t.local`, password: 'x' } });
  const mk = (n: string, operatorId: string) => prisma.course.create({ data: { name: `Actor ${n}`, slug: `${TAG}-${n}`, operatorId, address: '1', city: 'X', state: 'NJ', zipCode: '9', holes: 18, timezone: 'UTC' } });
  const c = await mk('a', op.id), other = await mk('b', op.id);
  const noName = await prisma.courseOperator.create({ data: { name: '', email: `${TAG}-blank@t.local`, password: 'x' } });
  await mk('c', noName.id);
  const staff = await prisma.courseStaff.create({ data: { email: `${TAG}-sam@t.local`, password: 'x', name: 'Sam Staff', courseId: c.id } });
  const staffNoName = await prisma.courseStaff.create({ data: { email: `${TAG}-nameless@t.local`, password: 'x', name: '', courseId: c.id } });

  // The session's actor fields, built as resolveDashboardSession builds them: the id and email from the token
  // (here: the row's), the name from the row the session read.
  const ownerRow = await operatorAuthRow(op.id), blankRow = await operatorAuthRow(noName.id);
  const staffRow = await staffAuthRow(staff.id), namelessRow = await staffAuthRow(staffNoName.id);
  const owner = { isStaff: false, operatorId: op.id, staffId: null, email: op.email, ...loginActor(op.id, op.email, ownerRow!.name) };
  const blank = { isStaff: false, operatorId: noName.id, staffId: null, email: noName.email, ...loginActor(noName.id, noName.email, blankRow!.name) };
  const sam = { isStaff: true, operatorId: null, staffId: staff.id, email: staff.email, ...loginActor(staff.id, staff.email, staffRow!.name) };
  const nameless = { isStaff: true, operatorId: null, staffId: staffNoName.id, email: staffNoName.email, ...loginActor(staffNoName.id, staffNoName.email, namelessRow!.name) };
  ok('the session read carries the name on the row', ownerRow?.name === 'Olive Owner' && staffRow?.name === 'Sam Staff' && blankRow?.name === '' && namelessRow?.name === '');

  // What each site stored before this change, written out the old way.
  for (const [who, s, row] of [['owner', owner, op], ['owner with no name', blank, noName], ['staff', sam, staff], ['staff with no name', nameless, staffNoName]] as const) {
    ok(`${who}: the label is the sign-in email, byte for byte (soldBy, closedBy, openedBy, createdBy, addedBy, doneBy)`, s.actorLabel === s.email && s.actorLabel === row.email);
    ok(`${who}: the id is staffId ?? operatorId`, s.actorId === (s.staffId ?? s.operatorId) && j(eventActor(s)) === j({ type: 'staff', id: s.staffId ?? s.operatorId }));
    const oldSetting = s.isStaff ? { type: 'staff', id: s.staffId ?? '', name: row.name ?? '' } : { type: 'operator', id: s.operatorId ?? '', name: row.name ?? '' };
    ok(`${who}: the settings-change actor is unchanged`, j(settingActor(s)) === j(oldSetting) && j(await actorFor(s)) === j(oldSetting), settingActor(s));
    const oldSender = { id: s.operatorId || s.staffId || s.email, name: row.name ? row.name : s.email };
    ok(`${who}: the message sender is unchanged (name, else the email)`, j(senderOf(s)) === j(oldSender) && j(await courseSender(s)) === j(oldSender), senderOf(s));
  }

  // Through the register: the columns hold the label, and the views show the name where the course has one.
  const opened = await openRegister(c.id, { startingCashCents: 10000 }, sam.actorLabel, 'open');
  const openRow = await prisma.registerOpen.findFirst({ where: { courseId: c.id }, select: { openedBy: true } });
  ok('opening the register stores the staff email', opened.ok && openRow?.openedBy === staff.email, openRow);
  const closed = await closeDay(c.id, { countedCashCents: 10000 }, owner.actorLabel, { mayCloseUnopened: false });
  const closeRow = await prisma.registerClose.findFirst({ where: { courseId: c.id }, select: { closedBy: true } });
  ok('closing out stores the owner email (its case kept)', closed.ok && closeRow?.closedBy === op.email, { closed, closeRow });
  const view = await registerOpenFor(c.id);
  ok('the opening shows the staff member by name', view.ok && view.value.history.some(h => h.openedBy === 'Sam Staff'), view);
  ok('the close-out shows the owner by name', (await recentCloses(c.id))[0]?.closedBy === 'Olive Owner');

  const names = await actorNames(c.id, [staff.email.toUpperCase(), op.email, staffNoName.email, 'counter:abc', 'someone@else.local', '']);
  ok('names: staff and owner, matched case-blind', names.get(staff.email.toLowerCase()) === 'Sam Staff' && names.get(op.email.toLowerCase()) === 'Olive Owner' && names.size === 2, [...names]);
  ok('a label with no name on file is shown as stored', actorDisplay(names, staffNoName.email) === staffNoName.email && actorDisplay(names, 'counter:abc') === 'counter:abc' && actorDisplay(names, op.email) === 'Olive Owner');
  ok('another course\'s staff are never named', (await actorNames(other.id, [staff.email])).size === 0);

  await cleanup(); await prisma.$disconnect();
  if (failed) { console.error(`${failed} failed`); process.exit(1); }
  console.log('actor-attribution: all passed');
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
