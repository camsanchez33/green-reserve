// COUNTER-MODE part 4c, against a database, through the real register route (POST /api/operator/shop-sales):
//   - a register checkout sent twice with the same submit key (one after the other, and two at the same instant) rings
//     up ONCE: one sale, one booking per walk-in, the ledger written once, and the repeat answers with the first sale;
//   - a cash items sale likewise: one sale, one ledger line;
//   - a refused submit (nothing rung up) gives its key back; a bad key is refused before anything;
//   - DUPLICATE-GUARD on the register's walk-ins: an identical walk-in rung up a moment ago (a new submit) is refused
//     409 duplicate_booking before anything is booked or settled, and "Add it anyway" (allowDuplicate) books it.
// Run: npx tsx scripts/register-submit-db-test.ts   (needs DATABASE_URL — a local Postgres, never prod)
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

import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { prisma } from '../src/lib/prisma';
import { setCounterModeForTests } from '../src/lib/counter-mode';
import { signToken, signStaffToken } from '../src/lib/auth';
import { PRESETS, type PermissionKey } from '../src/lib/staff-permissions';
import { todayIn } from '../src/lib/course-time';
import { DUPLICATE_BOOKING_MESSAGE } from '../src/lib/counter-pay';
import { POST as shopSalesPost } from '../src/app/api/operator/shop-sales/route';
import { POST as registerOpenPost } from '../src/app/api/operator/register-open/route';

const TAG = 'regsubmittest';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const keysOf = (k: string) => PRESETS.find(p => p.key === k)!.keys as PermissionKey[];
const as = (cookies: Record<string, string>, url: string, method = 'GET', body?: unknown) => {
  jar = Object.fromEntries(Object.entries(cookies).filter(([, v]) => v));
  const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  return new NextRequest(`http://localhost${url}`, {
    method, ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    headers: { 'content-type': 'application/json', 'user-agent': 'test-browser', ...(cookie ? { cookie } : {}) },
  });
};
const call = async (res: Promise<Response | undefined> | Response) => { const r = (await res)!; const text = await r.text(); let body: Record<string, unknown> = {}; try { body = JSON.parse(text); } catch { /* none */ } return { status: r.status, body }; };

async function cleanup() {
  const courses = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  for (const id of courses) await prisma.rateLimit.deleteMany({ where: { key: { contains: id } } });
  await prisma.courseMembership.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.membershipTier.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.shopSaleLine.deleteMany({ where: { sale: { courseId: { in: courses } } } });
  await prisma.shopSale.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.shopItem.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.bookingEvent.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.registerClose.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.registerOpen.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

// ── Static: the register keeps its key on a dropped connection or a 5xx (final review 2026-12-09, BLOCK) ──
{
  const page = readFileSync('src/app/dashboard/shop/page.tsx', 'utf8');
  ok('the register renews its submit key only on a 4xx answer (never on 0 or a 5xx, when the sale may be saved)',
    page.includes("if (r.status >= 400 && r.status < 500 && r.code !== 'submit_busy') submitKey.current = newSubmitKey();")
    && !page.includes("if (r.status !== 0 && r.code !== 'submit_busy') submitKey.current = newSubmitKey();")
    && (page.match(/submitKey\.current = newSubmitKey\(\)/g) ?? []).length === 3);
  ok('a 5xx on a cash or account sale says it may have gone through, not "Nothing was changed"', page.includes("keyed && r.status >= 500 ? 'This sale may have gone through — check Sales before ringing it up again.'"));
  ok('a new key comes with a changed cart, way to pay or account member', page.includes('}, [cartKey, pay, accountMember?.id]);'));
  const lib = readFileSync('src/lib/register-submit.ts', 'utf8');
  ok('a submit key carries no LIKE wildcard (no _ or %)', lib.includes('export const SUBMIT_KEY_RE = /^[A-Za-z0-9-]{16,80}$/;'));
}

(async () => {
  await cleanup();
  setCounterModeForTests(false); // as in production: the course register ('')
  const op = await prisma.courseOperator.create({ data: { name: 'Owner', email: `${TAG}@t.local`, password: 'x', emailVerified: true, onboardingStep: 3 } });
  const course = await prisma.course.create({ data: { name: 'Submit GC', slug: `${TAG}-a`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '9', holes: 18, timezone: 'UTC', takesCash: true, hasProShop: true } });
  const owner = { gr_operator: await signToken({ operatorId: op.id, email: op.email, sv: 0 }) };
  const st = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}-desk@t.local`, password: 'x', name: 'Desk', permissions: keysOf('front_desk'), permissionsSetAt: new Date() } });
  const desk = { gr_operator: await signStaffToken({ staffId: st.id, courseId: course.id, email: st.email, sv: 0 }) };
  const hat = await prisma.shopItem.create({ data: { courseId: course.id, name: 'Logo hat', priceCents: 2500, stockCount: 50 } });
  const today = todayIn('UTC');
  let n = 0;
  const slot = () => prisma.teeTime.create({ data: { courseId: course.id, date: today, time: `23:${String(50 + n++).padStart(2, '0')}`, holes: 18, greenFeeCents: 4000, cartFeeCents: 0, playersAvailable: 4, playersBooked: 0, status: 'available' } });
  const opened = await call(registerOpenPost(as(owner, '/api/operator/register-open', 'POST', { startingCashCents: 10000 })));
  ok('the register is open', opened.status === 200, opened.body);
  ok('front desk holds the walk-in and counter-payment keys', keysOf('front_desk').includes('sheet.walkin') && keysOf('front_desk').includes('sheet.counter_payment'));

  const sell = (body: Record<string, unknown>) => call(shopSalesPost(as(desk, '/api/operator/shop-sales', 'POST', { pay: 'cash', ...body })));
  const counts = async (teeTimeId?: string) => ({
    sales: await prisma.shopSale.count({ where: { courseId: course.id } }),
    bookings: teeTimeId ? await prisma.booking.count({ where: { teeTimeId, status: { not: 'cancelled' } } }) : 0,
    moves: await prisma.moneyMove.count({ where: { courseId: course.id } }),
  });

  // ── A walk-in with an item, sent twice in a row with the same key ──
  const t1 = await slot();
  const walk = (teeTimeId: string, name = 'Jane Walker') => ({ walkIns: [{ teeTimeId, golferName: name, players: 2 }], lines: [{ shopItemId: hat.id, quantity: 1 }] });
  const k1 = randomUUID();
  const before1 = await counts(t1.id);
  const a1 = await sell({ ...walk(t1.id), submitKey: k1 });
  const after1 = await counts(t1.id);
  const sale1 = a1.body.sale as { id: string } | undefined;
  ok('a walk-in rung up at the register: one sale, one booking', a1.status === 200 && !!sale1 && after1.sales === before1.sales + 1 && after1.bookings === 1, a1.body);
  ok('the ledger was written for it', after1.moves > before1.moves, { before1, after1 });
  const a2 = await sell({ ...walk(t1.id), submitKey: k1 });
  const after2 = await counts(t1.id);
  ok('the same submit again: answered with the FIRST sale (repeat)', a2.status === 200 && (a2.body.sale as { id: string }).id === sale1?.id && a2.body.repeat === true, a2.body);
  ok('…no second sale, booking or ledger line', after2.sales === after1.sales && after2.bookings === 1 && after2.moves === after1.moves, { after1, after2 });

  // ── The same, two copies at the same instant ──
  const t2 = await slot();
  const k2 = randomUUID();
  const before2 = await counts(t2.id);
  const [c1, c2] = await Promise.all([sell({ ...walk(t2.id, 'Sam Twin'), submitKey: k2 }), sell({ ...walk(t2.id, 'Sam Twin'), submitKey: k2 })]);
  const afterC = await counts(t2.id);
  const ids = [c1, c2].map(c => (c.body.sale as { id: string } | undefined)?.id);
  ok('two copies at once: both answered with the same one sale', c1.status === 200 && c2.status === 200 && !!ids[0] && ids[0] === ids[1], [c1.body, c2.body]);
  ok('…one sale, one booking', afterC.sales === before2.sales + 1 && afterC.bookings === 1, { before2, afterC });
  const movesC = await prisma.moneyMove.count({ where: { courseId: course.id, createdAt: { gte: new Date(Date.now() - 60_000) } } });
  ok('…the ledger written once for that sale (same count as one walk-in sale)', afterC.moves - before2.moves === after1.moves - before1.moves, { one: after1.moves - before1.moves, this: afterC.moves - before2.moves, movesC });

  // ── A walk-in alone (no items), double-tapped at once: one booking, one sale, ONE ledger line ──
  const t4 = await slot();
  const k9 = randomUUID();
  const b9 = await counts(t4.id);
  const w2 = await Promise.all([1, 2].map(() => sell({ walkIns: [{ teeTimeId: t4.id, golferName: 'Solo Round', players: 1 }], lines: [], submitKey: k9 })));
  const a9 = await counts(t4.id);
  ok('a walk-in alone, two at once: one booking, one sale, one ledger line', w2.every(r => r.status === 200) && a9.bookings === 1 && a9.sales === b9.sales + 1 && a9.moves === b9.moves + 1, { b9, a9, w2: w2.map(r => r.body) });

  // ── A cash items sale: one sale, ONE ledger line, sequential and concurrent ──
  const k3 = randomUUID();
  const b3 = await counts();
  const s1 = await sell({ lines: [{ shopItemId: hat.id, quantity: 2 }], submitKey: k3 });
  const s2 = await sell({ lines: [{ shopItemId: hat.id, quantity: 2 }], submitKey: k3 });
  const a3 = await counts();
  ok('items in cash twice with one key: one sale, the same answered twice', s1.status === 200 && s2.status === 200 && (s1.body.sale as { id: string }).id === (s2.body.sale as { id: string }).id && a3.sales === b3.sales + 1, [s1.body, s2.body]);
  ok('…one ledger line', a3.moves === b3.moves + 1 && (await prisma.moneyMove.count({ where: { courseId: course.id, saleId: (s1.body.sale as { id: string }).id } })) === 1, { b3, a3 });
  const k4 = randomUUID();
  const b4 = await counts();
  const conc = await Promise.all([1, 2, 3].map(() => sell({ lines: [{ shopItemId: hat.id, quantity: 1 }], submitKey: k4 })));
  const a4 = await counts();
  ok('three copies at once: one sale, one ledger line, every answer the same sale', a4.sales === b4.sales + 1 && a4.moves === b4.moves + 1 && new Set(conc.map(c => (c.body.sale as { id: string } | undefined)?.id)).size === 1 && conc.every(c => c.status === 200), conc.map(c => c.body));
  const stock = await prisma.shopItem.findUniqueOrThrow({ where: { id: hat.id } });
  ok('stock taken once per sale (50 − 1 − 1 − 2 − 1 = 45)', stock.stockCount === 45, stock.stockCount);

  // ── On account: the same submit twice in a row and three at once, one sale and one charge to the account ──
  const tier = await prisma.membershipTier.create({ data: { courseId: course.id, name: 'Full', accountOn: true, accountLimitCents: 100000 } });
  const pat = await prisma.courseMembership.create({ data: { courseId: course.id, tierId: tier.id, inviteName: 'Pat Member', inviteEmail: `${TAG}+pat@t.local`, status: 'active' } });
  const onAcct = (key: string) => call(shopSalesPost(as(desk, '/api/operator/shop-sales', 'POST', { pay: 'account', membershipId: pat.id, lines: [{ shopItemId: hat.id, quantity: 1 }], submitKey: key })));
  const acctSales = () => prisma.shopSale.count({ where: { courseId: course.id, status: 'paid_account' } });
  const kA = randomUUID();
  const bA = { sales: await acctSales(), moves: (await counts()).moves };
  const oa1 = await onAcct(kA);
  const oa2 = await onAcct(kA);
  ok('on account twice with one key: one sale, the first answered again', oa1.status === 200 && oa2.status === 200 && (oa1.body.sale as { id: string }).id === (oa2.body.sale as { id: string }).id && oa2.body.repeat === true && (await acctSales()) === bA.sales + 1, [oa1.body, oa2.body]);
  const kB = randomUUID();
  const bB = await acctSales();
  const oaC = await Promise.all([1, 2, 3].map(() => onAcct(kB)));
  ok('on account, three at once: one sale, every answer the same sale', oaC.every(c => c.status === 200) && new Set(oaC.map(c => (c.body.sale as { id: string } | undefined)?.id)).size === 1 && (await acctSales()) === bB + 1, oaC.map(c => c.body));
  ok('…the ledger written once per on-account sale (two sales: no more than two sales\' lines)', (await counts()).moves - bA.moves <= 2, { before: bA.moves, after: (await counts()).moves });

  // ── A refused submit gives its key back; a bad key is refused ──
  const k5 = randomUUID();
  const bad = await sell({ lines: [{ shopItemId: 'nope', quantity: 1 }], submitKey: k5 });
  ok('a refused sale (no such item) rings nothing up', bad.status >= 400 && bad.status < 500, bad.body);
  const good = await sell({ lines: [{ shopItemId: hat.id, quantity: 1 }], submitKey: k5 });
  ok('…and the same key then works (the claim was given back)', good.status === 200 && !good.body.repeat, good.body);
  const b6 = await counts();
  const badKey = await sell({ lines: [{ shopItemId: hat.id, quantity: 1 }], submitKey: 'x' });
  ok('a malformed key is refused 400 before anything', badKey.status === 400 && (await counts()).sales === b6.sales, badKey.body);
  const wild = await sell({ lines: [{ shopItemId: hat.id, quantity: 1 }], submitKey: 'abc_def_ghi_jkl_mno' });
  ok('a key with a LIKE wildcard (_) is refused 400', wild.status === 400 && (await counts()).sales === b6.sales, wild.body);
  const noKey = await sell({ lines: [{ shopItemId: hat.id, quantity: 1 }] });
  ok('no key (an older screen): rung up as before', noKey.status === 200, noKey.body);

  // ── A key whose submit stopped half way (claimed, no sale) is never rung up again ──
  const k7 = randomUUID();
  await prisma.rateLimit.create({ data: { key: `regsubmit:${course.id}:${k7}`, windowStart: new Date(Date.now() - 5 * 60_000) } });
  const b7 = await counts();
  const half = await sell({ lines: [{ shopItemId: hat.id, quantity: 1 }], submitKey: k7 });
  ok('a submit that stopped half way: 409 "check Sales", nothing rung up', half.status === 409 && half.body.code === 'submit_unknown' && (await counts()).sales === b7.sales, half.body);
  // Another course's key space is its own.
  ok('the claim is per course (keys carry the course)', (await prisma.rateLimit.count({ where: { key: { startsWith: `regsubmit:${course.id}:` } } })) >= 5);

  // ── DUPLICATE-GUARD on the register's walk-ins (a new submit, not a retry) ──
  const t3 = await slot();
  const d1 = await sell({ ...walk(t3.id, 'Dee Dupe'), submitKey: randomUUID() });
  ok('a walk-in rung up', d1.status === 200, d1.body);
  const bd = await counts(t3.id);
  const d2 = await sell({ ...walk(t3.id, '  dee   DUPE '), submitKey: randomUUID() });
  const ad = await counts(t3.id);
  ok('the identical walk-in again (new submit): 409 duplicate_booking with the tee sheet\'s words', d2.status === 409 && d2.body.code === 'duplicate_booking' && d2.body.error === DUPLICATE_BOOKING_MESSAGE, d2.body);
  ok('…nothing booked, sold or settled', ad.bookings === bd.bookings && ad.sales === bd.sales && ad.moves === bd.moves, { bd, ad });
  const k8 = randomUUID();
  const d3 = await sell({ ...walk(t3.id, 'Dee Dupe'), submitKey: k8 });
  ok('…and its key was given back (nothing moved)', d3.status === 409 && d3.body.code === 'duplicate_booking', d3.body);
  const d4 = await sell({ ...walk(t3.id, 'Dee Dupe'), submitKey: k8, allowDuplicate: true });
  ok('"Add it anyway" (allowDuplicate) books the second group, same key', d4.status === 200 && (await counts(t3.id)).bookings === 2, d4.body);
  const d5 = await sell({ ...walk(t3.id, 'Dee Dupe'), submitKey: randomUUID(), allowDuplicate: 'yes' });
  ok('allowDuplicate must be exactly true', d5.status === 409 && d5.body.code === 'duplicate_booking', d5.body);

  setCounterModeForTests(null);
  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); setCounterModeForTests(null); await cleanup().catch(() => {}); await prisma.$disconnect(); process.exit(1); });
