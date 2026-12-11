// Memberships item 4 (Cam 2026-11-16): season passes — a membership kind with fixed dates. Paid once (no initiation,
// no renewal), every pass ends on its end date whenever it was bought, member rates only from its first day through
// its last (no grace days), sold at the course only, never sold after its season. Real database, Stripe stubbed.
// Run: npx tsx scripts/season-pass-db-test.ts
import Stripe from 'stripe';
import { NextRequest } from 'next/server';
// next/headers only works inside a real request: the tiers route reads this jar instead.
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
import { signToken } from '../src/lib/auth';
import { prisma } from '../src/lib/prisma';
import { stripe } from '../src/lib/stripe';
import { payDuesByCard } from '../src/lib/dues-payment';
import { markDuesPaidAtCourse, amountsDue } from '../src/lib/membership-dues';
import { paidUntilRenewal } from '../src/lib/membership-renewal';
import { validatePassDates, passNotSellable, seasonPassRefusal } from '../src/lib/season-pass';
import { liveMembershipWhere, membershipLive } from '../src/lib/member-rates';
import { importMembers } from '../src/lib/member-import';
import { maybeSendPayLink } from '../src/lib/membership-pay-link';
const TAG = 'seasonpass1';
let failed = 0;
const ok = (l: string, c: boolean, i: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || !i ? '' : ' — ' + (typeof i === 'string' ? i : JSON.stringify(i))}`); if (!c) failed++; };
process.env.STRIPE_SECRET_KEY = 'sk_test_fake';

// ── Stripe stubs ─────────────────────────────────────────────────────────────
type PI = { id: string; amount: number; status: string; account: string; payment_method_types: string[]; application_fee_amount?: number; key: string; metadata: Record<string, string> };
const intents = new Map<string, PI>();
type Act = { type: string; status: string; failure_message?: string; process_payment_intent: { payment_intent: string } };
const readers = new Map<string, { id: string; location: string; account: string; status: string; device_type: string; action: Act | null }>();
let confirmOutcome = 'succeeded' as 'succeeded' | 'decline';
const s = stripe as unknown as Record<string, Record<string, unknown>>;
s.paymentIntents.create = async (p: { amount: number; payment_method_types: string[]; application_fee_amount?: number; metadata: Record<string, string> }, o: { stripeAccount: string; idempotencyKey: string }) => {
  const found = [...intents.values()].find(x => x.key === o.idempotencyKey); if (found) return { ...found };
  const pi: PI = { id: `pi_${intents.size + 1}`, amount: p.amount, status: 'requires_payment_method', account: o.stripeAccount, payment_method_types: p.payment_method_types, application_fee_amount: p.application_fee_amount, key: o.idempotencyKey, metadata: p.metadata ?? {} };
  intents.set(pi.id, pi); return { ...pi };
};
s.paymentIntents.retrieve = async (id: string) => ({ ...intents.get(id)! });
s.paymentIntents.cancel = async (id: string) => { const pi = intents.get(id)!; if (pi.status === 'succeeded') throw new Stripe.errors.StripeInvalidRequestError({ message: 'already succeeded', type: 'invalid_request_error' } as never); pi.status = 'canceled'; return { ...pi }; };
s.paymentIntents.capture = async (id: string) => { intents.get(id)!.status = 'succeeded'; return { ...intents.get(id)! }; };
s.paymentIntents.confirm = async (id: string) => {
  const pi = intents.get(id)!;
  if (!pi.payment_method_types.includes('card')) throw new Stripe.errors.StripeInvalidRequestError({ message: 'payment method type not allowed', type: 'invalid_request_error' } as never);
  if (confirmOutcome === 'decline') throw new Stripe.errors.StripeCardError({ message: 'Your card was declined.', type: 'card_error' } as never);
  pi.status = 'succeeded'; return { ...pi };
};
s.customers.create = async () => ({ id: `cus_${Math.random().toString(36).slice(2, 8)}` });
s.paymentMethods.attach = async () => ({});
s.paymentMethods.create = async () => ({ id: `pm_clone_${Math.random().toString(36).slice(2, 8)}` });
const terminal = stripe.terminal as unknown as Record<string, Record<string, unknown>>;
terminal.readers.retrieve = async (id: string, _p: unknown, o: { stripeAccount: string }) => {
  const r = readers.get(id); if (!r || r.account !== o.stripeAccount) throw new Stripe.errors.StripeInvalidRequestError({ message: 'No such reader', type: 'invalid_request_error' } as never);
  return { ...r };
};
terminal.readers.processPaymentIntent = async (id: string, p: { payment_intent: string }) => {
  const r = readers.get(id)!;
  if (r.action?.status === 'in_progress') throw new Stripe.errors.StripeInvalidRequestError({ message: 'Reader is busy', type: 'invalid_request_error', code: 'terminal_reader_busy' } as never);
  r.action = { type: 'process_payment_intent', status: 'in_progress', process_payment_intent: { payment_intent: p.payment_intent } }; return { ...r };
};
terminal.readers.cancelAction = async (id: string) => { const r = readers.get(id)!; if (!r.action || r.action.status !== 'in_progress') throw new Stripe.errors.StripeInvalidRequestError({ message: 'Cannot cancel', type: 'invalid_request_error' } as never); r.action = null; return { ...r }; };
const tap = (readerId: string, good = true) => {
  const r = readers.get(readerId)!; const pi = intents.get(r.action!.process_payment_intent.payment_intent)!;
  if (good) { pi.status = 'succeeded'; r.action!.status = 'succeeded'; } else { r.action!.status = 'failed'; r.action!.failure_message = 'Your card was declined.'; }
};

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseMembership.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.membershipTier.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

(async () => {
  void readers; void confirmOutcome; void tap; void Stripe;
  await cleanup();
  // ── Dates ──
  const today = '2026-12-11';
  ok('dates: both days are needed', 'error' in validatePassDates('2027-04-01', '', today));
  ok('dates: a made-up day is refused', 'error' in validatePassDates('2027-02-30', '2027-10-31', today));
  ok('dates: the end before the start is refused', 'error' in validatePassDates('2027-10-31', '2027-04-01', today));
  ok('dates: a season already over is refused', 'error' in validatePassDates('2026-04-01', '2026-10-31', today));
  ok('dates: longer than 13 months is refused', 'error' in validatePassDates('2027-01-01', '2028-03-01', today));
  ok('dates: next season is fine', JSON.stringify(validatePassDates('2027-04-01', '2027-10-31', today)) === '{"startsOn":"2027-04-01","endsOn":"2027-10-31"}');

  const op = await prisma.courseOperator.create({ data: { name: 'x', email: `${TAG}@t.local`, password: 'x' } });
  const c = await prisma.course.create({ data: { name: 'Pass GC', slug: `${TAG}-a`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '0', holes: 18, timezone: 'UTC', stripeAccountId: 'acct_a', stripeAccountActive: true, memberGraceDays: 7 } });
  const now = new Date();
  const day = (n: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + n)).toISOString().slice(0, 10);
  // A pass that started 10 days ago and ends in 100; one that starts in 20 days; one that ended yesterday.
  const pass = await prisma.membershipTier.create({ data: { courseId: c.id, name: 'Season', kind: 'pass', passStartsOn: day(-10), passEndsOn: day(100), annualFeeCents: 50_000, initiationFeeCents: 20_000 } });
  const soon = await prisma.membershipTier.create({ data: { courseId: c.id, name: 'Next season', kind: 'pass', passStartsOn: day(20), passEndsOn: day(200), annualFeeCents: 50_000 } });
  const over = await prisma.membershipTier.create({ data: { courseId: c.id, name: 'Last season', kind: 'pass', passStartsOn: day(-200), passEndsOn: day(-1), annualFeeCents: 50_000 } });
  let n = 0;
  const member = (tierId: string) => prisma.courseMembership.create({ data: { courseId: c.id, tierId, membershipType: 'Season', status: 'awaiting_payment', addedBy: 'counter', inviteEmail: `${TAG}+${n++}@t.local`, inviteName: 'Pat Pass', payToken: `tok${n}` } });
  const get = (id: string) => prisma.courseMembership.findUniqueOrThrow({ where: { id }, include: { tier: true } });

  // ── Price: the pass's price + 1%, never an initiation fee ──
  const a = await member(pass.id);
  const due = amountsDue({ lastPaidAt: null, initiationWaived: false, tier: pass });
  ok('price: no initiation fee on a pass, the 1% on top', due.initiationCents === 0 && due.duesCents === 50_000 && due.feeCents === 500 && due.totalCents === 50_500, due);

  // ── Paid by card: the pass's own dates, whenever it was bought ──
  const paid = await payDuesByCard({ membershipId: a.id, courseId: c.id, paymentMethodId: 'pm_x', expectedTotalCents: 50_500, by: 'staff' });
  let A = await get(a.id);
  ok('card: paid and active', paid.ok && A.status === 'active' && A.paymentStatus === 'paid', paid);
  ok('card: it runs the pass dates (first day to last day), not 12 months from today', A.validFrom?.toISOString().slice(0, 10) === day(-10) && A.validUntil?.toISOString().slice(0, 10) === day(100) && A.expiresAt?.toISOString().slice(0, 10) === day(100), { from: A.validFrom, until: A.validUntil, exp: A.expiresAt });
  ok('card: the dues are on the ledger once', (await prisma.moneyMove.count({ where: { courseId: c.id, what: 'dues' } })) === 1);
  ok('paid once: nothing more is due on it, ever', paidUntilRenewal(A, A.tier) && seasonPassRefusal(A, 'UTC') !== null);
  const again = await payDuesByCard({ membershipId: a.id, courseId: c.id, paymentMethodId: 'pm_x', expectedTotalCents: 50_500, by: 'staff' });
  ok('paid once: a second card payment is refused', !again.ok && again.status === 409, again);
  const againCash = await markDuesPaidAtCourse(c.id, a.id, { method: 'check' });
  ok('paid once: a second payment at the course is refused too (any PIN)', !againCash.ok && againCash.status === 409, againCash);
  ok('paid once: no pay link goes out', (await maybeSendPayLink(a.id, true)) === 'nothing_owed');

  // ── Rates only in season, no grace days ──
  ok('rates: live today, in season', membershipLive(A, c));
  ok('rates: not live the day after its last day, though the course keeps 7 grace days', !membershipLive(A, c, new Date(`${day(101)}T12:00:00Z`)));
  const b = await member(soon.id);
  const paidSoon = await markDuesPaidAtCourse(c.id, b.id, { method: 'check' });
  const B = await get(b.id);
  ok('next season, paid by check: active, but no member rates before its first day', paidSoon.ok && B.status === 'active' && !membershipLive(B, c) && membershipLive(B, c, new Date(`${day(20)}T12:00:00Z`)), paidSoon);
  const live = await prisma.courseMembership.findMany({ where: { courseId: c.id, ...liveMembershipWhere(c) }, select: { id: true } });
  ok('the database filter agrees: only the pass in season is live', live.length === 1 && live[0].id === a.id, live);

  // ── Never sold after its season ──
  const z = await member(over.id);
  ok('ended: not sellable', passNotSellable(over, 'UTC') !== null);
  const zCard = await payDuesByCard({ membershipId: z.id, courseId: c.id, paymentMethodId: 'pm_x', expectedTotalCents: 50_500, by: 'staff' });
  const zCash = await markDuesPaidAtCourse(c.id, z.id, { method: 'check' });
  ok('ended: card and check are both refused, nothing on the ledger', !zCard.ok && zCard.status === 409 && !zCash.ok && zCash.status === 409 && (await prisma.moneyMove.count({ where: { courseId: c.id, what: 'dues' } })) === 2, { zCard, zCash });
  ok('ended: no pay link', (await maybeSendPayLink(z.id)) === 'nothing_owed');

  // ── Never imported ──
  const imp = await importMembers(c.id, [{ line: 2, email: `${TAG}+imp@t.local`, name: 'Imp Ort', phone: '', tier: '', paid: true, expires: '' }], { defaultTierId: pass.id, paidByDefault: true, addedBy: 'import' });
  ok('import: a pass as the default is refused', 'error' in imp, imp);
  const full = await prisma.membershipTier.create({ data: { courseId: c.id, name: 'Full', annualFeeCents: 100_000 } });
  const m0 = await prisma.courseMembership.create({ data: { courseId: c.id, tierId: full.id, membershipType: 'Full', status: 'active', paymentStatus: 'paid', lastPaidAt: new Date(), expiresAt: new Date(`${day(300)}T00:00:00Z`), inviteEmail: `${TAG}+m0@t.local`, inviteName: 'Plain Member' } });
  const imp2 = await importMembers(c.id, [{ line: 2, email: `${TAG}+imp2@t.local`, name: 'Imp Two', phone: '', tier: 'Season', paid: true, expires: '' }], { defaultTierId: full.id, paidByDefault: true, addedBy: 'import' });
  ok('import: a row naming a pass is skipped, never put on another tier', !('error' in imp2) && imp2.added === 0 && imp2.skipped.length === 1, imp2);

  // ── The tiers route ──
  const tiersRoute = await import('../src/app/api/operator/tiers/route');
  jar = { gr_operator: await signToken({ operatorId: op.id, email: op.email }) };
  const call = async (method: 'POST' | 'PATCH', body: unknown) => {
    const r = await tiersRoute[method](new NextRequest('http://localhost/api/operator/tiers', { method, body: JSON.stringify(body) }));
    return { status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  };
  const made = await call('POST', { name: 'Route Pass', kind: 'pass', passStartsOn: day(30), passEndsOn: day(200), annualFee: '400', initiationFee: '150', autoRenew: true, termMonths: 12 });
  ok('route: a pass is made with its dates, no initiation fee, no auto-renew', made.status === 201 && made.body.kind === 'pass' && made.body.passStartsOn === day(30) && made.body.passEndsOn === day(200) && made.body.initiationFee === 0 && made.body.autoRenew === false, made);
  ok('route: a pass with no dates → 400', (await call('POST', { name: 'No Dates', kind: 'pass', annualFee: '400' })).status === 400);
  ok('route: a pass with no price → 400', (await call('POST', { name: 'Free Pass', kind: 'pass', passStartsOn: day(30), passEndsOn: day(200) })).status === 400);
  ok('route: an unknown kind → 400', (await call('POST', { name: 'Odd', kind: 'punch_card', annualFee: '10' })).status === 400);
  const pid = String(made.body.id);
  ok('route: a pass never becomes a membership', (await call('PATCH', { id: pid, kind: 'membership' })).status === 400);
  ok('route: a membership has no dates', (await call('PATCH', { id: full.id, passStartsOn: day(1), passEndsOn: day(9) })).status === 400);
  const moved = await call('PATCH', { id: pid, passStartsOn: day(31) });
  ok('route: an unpaid pass\'s dates can move', moved.status === 200 && moved.body.passStartsOn === day(31), moved);
  ok('route: the price can\'t go to nothing', (await call('PATCH', { id: pid, annualFee: '0' })).status === 400);
  ok('route: auto-renew can\'t be turned on for a pass', (await call('PATCH', { id: pid, autoRenew: true })).body.autoRenew === false);
  ok('route: a paid pass\'s dates stay → 409', (await call('PATCH', { id: pass.id, passEndsOn: day(120) })).status === 409);

  // ── The members route ──
  const membersRoute = await import('../src/app/api/operator/members/route');
  const mcall = async (method: 'POST' | 'PATCH', body: unknown) => {
    const r = await membersRoute[method](new NextRequest('http://localhost/api/operator/members', { method, body: JSON.stringify(body) }));
    return { status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  };
  const added = await mcall('POST', { email: `${TAG}+route@t.local`, name: 'Route Member', tierId: pass.id });
  const addedRow = await prisma.courseMembership.findFirst({ where: { courseId: c.id, inviteEmail: `${TAG}+route@t.local` } });
  ok('members: added to a pass without asking → waits for payment (a member only once paid)', added.status < 300 && addedRow?.status === 'awaiting_payment', { added, status: addedRow?.status });
  ok('members: a typed end date on a pass → 400', (await mcall('POST', { email: `${TAG}+route2@t.local`, name: 'R2', tierId: pass.id, expiresAt: day(50) })).status === 400);
  ok('members: an ended pass can\'t be sold → 409', (await mcall('POST', { email: `${TAG}+route3@t.local`, name: 'R3', tierId: over.id })).status === 409);
  ok('members: an unpaid pass can\'t be made active by hand → 409', (await mcall('PATCH', { id: addedRow!.id, status: 'active' })).status === 409);
  ok('members: a pass member\'s end date can\'t be typed → 400', (await mcall('PATCH', { id: a.id, expiresAt: day(300), expiresAtWas: day(100) })).status === 400);
  ok('members: a member with paid time still running can\'t be switched onto a pass → 409', (await mcall('PATCH', { id: m0.id, tierId: pass.id })).status === 409);
  ok('members: nobody switches off a pass → 409', (await mcall('PATCH', { id: a.id, tierId: full.id })).status === 409);

  // ── Paid once, even when two counters press Mark paid together ──
  for (let round = 0; round < 5; round++) {
    const r = await member(pass.id);
    const results = await Promise.all([0, 1, 2].map(() => markDuesPaidAtCourse(c.id, r.id, { method: 'check' })));
    const moves = await prisma.moneyMove.count({ where: { membershipId: r.id, what: 'dues' } });
    if (round === 0 || moves !== 1) ok(`race: three Mark paid at once record the pass once (round ${round + 1})`, moves === 1 && results.filter(x => x.ok).length === 1, { moves, results });
  }

  // ── The card reader refuses a paid pass too ──
  await prisma.course.update({ where: { id: c.id }, data: { terminalLocationId: 'tml_a' } });
  readers.set('tmr_a', { id: 'tmr_a', location: 'tml_a', account: 'acct_a', status: 'online', device_type: 'simulated_wisepos_e', action: null });
  const { startDuesOnReader } = await import('../src/lib/dues-reader');
  const onReader = await startDuesOnReader(c.id, a.id, 'tmr_a', 'desk');
  ok('reader: a paid pass is refused, and the reader is left free', !onReader.ok && (await prisma.courseMembership.findUniqueOrThrow({ where: { id: a.id } })).duesReaderId === '', onReader);

  // ── Next season: a past holder buys the new pass; a member moves off a pass ──
  const done = await prisma.courseMembership.create({ data: { courseId: c.id, tierId: over.id, membershipType: 'Last season', status: 'active', paymentStatus: 'paid', lastPaidAt: new Date(`${day(-200)}T12:00:00Z`), validFrom: new Date(`${day(-200)}T00:00:00Z`), validUntil: new Date(`${day(-1)}T00:00:00Z`), expiresAt: new Date(`${day(-1)}T00:00:00Z`), inviteEmail: `${TAG}+done@t.local`, inviteName: 'Last Year', payToken: 'tokdone' } });
  ok('next season: someone on a pass still running can\'t be switched → 409', (await mcall('PATCH', { id: a.id, tierId: soon.id })).status === 409);
  const sw = await mcall('PATCH', { id: done.id, tierId: soon.id });
  const D = await get(done.id);
  ok('next season: last season\'s holder moves onto the new pass and waits for payment, no dates yet', sw.status === 200 && D.tierId === soon.id && D.status === 'awaiting_payment' && D.paymentStatus === 'unpaid' && D.validFrom === null && D.validUntil === null, { sw, D: { tier: D.tierId, s: D.status, p: D.paymentStatus } });
  const dPaid = await markDuesPaidAtCourse(c.id, done.id, { method: 'check' });
  const D2 = await get(done.id);
  ok('next season: paying stamps the new season\'s dates', dPaid.ok && D2.validFrom?.toISOString().slice(0, 10) === day(20) && D2.validUntil?.toISOString().slice(0, 10) === day(200), dPaid);
  const unpaidFull = await prisma.courseMembership.create({ data: { courseId: c.id, tierId: full.id, membershipType: 'Full', status: 'awaiting_payment', inviteEmail: `${TAG}+uf@t.local`, inviteName: 'Unpaid Full', payToken: 'tokuf' } });
  ok('next season: moving onto an ended pass → 409', (await mcall('PATCH', { id: unpaidFull.id, tierId: over.id })).status === 409);

  // ── Old pass dates never stick to a membership ──
  const old = await prisma.courseMembership.create({ data: { courseId: c.id, tierId: null, membershipType: 'Season', status: 'active', paymentStatus: 'paid', lastPaidAt: new Date(`${day(-200)}T12:00:00Z`), validFrom: new Date(`${day(-200)}T00:00:00Z`), validUntil: new Date(`${day(-1)}T00:00:00Z`), expiresAt: new Date(`${day(-1)}T00:00:00Z`), inviteEmail: `${TAG}+old@t.local`, inviteName: 'Old Pass', payToken: 'tokold' } });
  const toFull = await mcall('PATCH', { id: old.id, tierId: full.id });
  const O = await get(old.id);
  ok('stale dates: a former pass holder (pass tier gone) moves onto a membership with the old dates cleared', toFull.status === 200 && O.validFrom === null && O.validUntil === null && O.status === 'awaiting_payment', { toFull, O: { from: O.validFrom, s: O.status } });
  const oPaid = await markDuesPaidAtCourse(c.id, old.id, { method: 'check' });
  const O2 = await get(old.id);
  ok('stale dates: once paid they are a live member', oPaid.ok && O2.validFrom === null && O2.validUntil === null && membershipLive(O2, c), oPaid);
  // A membership paid by card after carrying pass dates is cleared too (recordPaidTerm).
  const old2 = await prisma.courseMembership.create({ data: { courseId: c.id, tierId: full.id, membershipType: 'Full', status: 'awaiting_payment', validFrom: new Date(`${day(-200)}T00:00:00Z`), validUntil: new Date(`${day(-1)}T00:00:00Z`), inviteEmail: `${TAG}+old2@t.local`, inviteName: 'Old Two', payToken: 'tokold2' } });
  const o2 = await payDuesByCard({ membershipId: old2.id, courseId: c.id, paymentMethodId: 'pm_x', expectedTotalCents: 101_000, by: 'staff' });
  const O3 = await get(old2.id);
  ok('stale dates: a card payment on a membership clears pass dates', o2.ok && O3.validFrom === null && O3.validUntil === null && membershipLive(O3, c), o2);

  // ── A membership still works as before ──
  const m = await prisma.courseMembership.create({ data: { courseId: c.id, tierId: full.id, membershipType: 'Full', status: 'awaiting_payment', addedBy: 'counter', inviteEmail: `${TAG}+full@t.local`, inviteName: 'Full Member', payToken: 'tokfull' } });
  const mPaid = await markDuesPaidAtCourse(c.id, m.id, { method: 'check' });
  const M = await get(m.id);
  const months = M.expiresAt ? Math.round((M.expiresAt.getTime() - now.getTime()) / (30.4 * 86_400_000)) : -1;
  ok('membership: paid → a 12-month term, no pass dates', mPaid.ok && months === 12 && M.validFrom === null && M.validUntil === null, { months, M: { from: M.validFrom, until: M.validUntil } });

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nseason-pass-db: all passed');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });
