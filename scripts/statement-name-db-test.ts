// STATEMENT-NAME (Cam 2026-12-07: a $143 check-in charge showed on his card as "ONLINE PAYMENTS BY STRIPE").
// Real database and the real route handlers; Stripe stubbed (every call recorded).
//  1. A new Express account is created with the name from the course name; if Stripe refuses the name the account
//     is still created and the reason is kept. A staff login can't start it.
//  2. Existing accounts: the account.updated webhook sets a name when the account has none, and NEVER replaces one
//     the owner set at Stripe (it is recorded as theirs). Our own update coming back changes nothing.
//  3. Get paid: the owner's page load fills an empty account in; the owner's Edit is checked on the server, sent to
//     Stripe, and kept in the settings history; a staff login is refused on both verbs and reaches neither Stripe
//     nor the database. A refusal by Stripe is shown in Stripe's words and recorded; nothing changes.
//  4. A rename carries to the statement only when GreenReserve set the name; the owner's own is never replaced, and
//     a refusal by Stripe never blocks the rename.
//  5. No charge path sends a per-charge suffix, on an account with a name or without one, so every statement reads
//     the full name; and a charge retried under its idempotency key after the course got its name sends exactly
//     the same request (the stub refuses a changed one, as Stripe does).
// Run: npx tsx scripts/statement-name-db-test.ts
import { readFileSync } from 'fs';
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
nextServer.after = (task: unknown) => { Promise.resolve(typeof task === 'function' ? (task as () => unknown)() : task).catch(() => {}); };
process.env.NEXT_PUBLIC_URL ||= 'http://localhost:3000';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_statement_name';

import { prisma } from '../src/lib/prisma';
import { stripe, chargeOnConnectedAccount, chargeOneIntent } from '../src/lib/stripe';
import { signToken, signStaffToken } from '../src/lib/auth';
import { ALL_KEYS } from '../src/lib/staff-permissions';
import { currentVersion, DOCUMENT_DIR, listVersions, type AgreementDocument } from '../src/lib/agreements';
import { publishAgreementVersion } from '../src/lib/agreement-publish';
import { todayIn } from '../src/lib/course-time';
import { performCheckIn } from '../src/lib/checkin-booking';
import { performCancellation } from '../src/lib/cancel-booking';
import { chargeCutoffHold } from '../src/lib/cutoff-hold';
import { saleIntent } from '../src/lib/shop-sales';
import { GET as connectGET } from '../src/app/api/operator/stripe/connect/route';
import { GET as nameGET, PATCH as namePATCH } from '../src/app/api/operator/stripe/statement-name/route';
import { PATCH as settingsPATCH } from '../src/app/api/operator/settings/route';
import { POST as webhookPOST } from '../src/app/api/stripe/webhook/route';

const TAG = 'stmtname';
let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)?.slice(0, 700)}`); if (!c) failed++; };

// ── Stripe stub ──
type Settings = { payments?: { statement_descriptor?: string }; card_payments?: { statement_descriptor_prefix?: string } };
type Acct = { id: string; settings: { payments: { statement_descriptor: string | null }; card_payments: { statement_descriptor_prefix: string | null } }; charges_enabled: boolean; payouts_enabled: boolean; capabilities: { card_payments: string } };
const accounts = new Map<string, Acct>();
const creates: { settings?: Settings }[] = [];
const updates: { id: string; settings?: Settings }[] = [];
const intents: { p: Record<string, unknown>; account?: string; key?: string }[] = [];
const sentUnderKey = new Map<string, string>(); // Stripe compares a reused idempotency key's request
let refuse: string | null = null; // Stripe's refusal for a statement name, when set
let n = 0;
const refusal = () => Object.assign(new Error(refuse ?? ''), { type: 'StripeInvalidRequestError', param: 'settings[payments][statement_descriptor]' });
const put = (id: string, s?: Settings): Acct => {
  const a = accounts.get(id) ?? { id, settings: { payments: { statement_descriptor: null }, card_payments: { statement_descriptor_prefix: null } }, charges_enabled: true, payouts_enabled: true, capabilities: { card_payments: 'active' } };
  if (s?.payments?.statement_descriptor) a.settings.payments.statement_descriptor = s.payments.statement_descriptor;
  if (s?.card_payments?.statement_descriptor_prefix) a.settings.card_payments.statement_descriptor_prefix = s.card_payments.statement_descriptor_prefix;
  accounts.set(id, a);
  return a;
};
const st = stripe as unknown as Record<string, Record<string, unknown>>;
st.accounts.create = async (p: { settings?: Settings }) => { creates.push(p); if (refuse && p.settings) throw refusal(); return put(`acct_${TAG}_${++n}`, p.settings); };
st.accounts.retrieve = async (id: string) => put(id);
st.accounts.update = async (id: string, p: { settings?: Settings }) => { updates.push({ id, ...p }); if (refuse && p.settings) throw refusal(); return put(id, p.settings); };
st.accountLinks.create = async () => ({ url: 'https://connect.stripe.test/onboard' });
const clones = new Map<string, string>(); // the clone is made under its own key, so Stripe replays it on a retry
st.paymentMethods.create = async (_p: unknown, o?: { idempotencyKey?: string }) => {
  const id = (o?.idempotencyKey && clones.get(o.idempotencyKey)) || `pm_clone_${++n}`;
  if (o?.idempotencyKey) clones.set(o.idempotencyKey, id);
  return { id };
};
st.paymentIntents.create = async (p: Record<string, unknown>, o?: { stripeAccount?: string; idempotencyKey?: string }) => {
  if (o?.idempotencyKey) {
    const was = sentUnderKey.get(o.idempotencyKey), now = JSON.stringify([p, o.stripeAccount]);
    if (was !== undefined && was !== now) throw Object.assign(new Error('Keys for idempotent requests can only be used with the same parameters they were first used with.'), { type: 'StripeIdempotencyError' });
    sentUnderKey.set(o.idempotencyKey, now);
  }
  intents.push({ p, account: o?.stripeAccount, key: o?.idempotencyKey }); return { id: `pi_${TAG}_${++n}`, amount: p.amount, status: p.confirm ? 'succeeded' : 'requires_payment_method', application_fee_amount: p.application_fee_amount ?? 0, created: Math.floor(Date.now() / 1000) }; };
st.paymentIntents.confirm = async (id: string) => ({ id, amount: 0, status: 'succeeded' });
st.paymentIntents.retrieve = async (id: string) => ({ id, amount: 0, status: 'requires_payment_method' });
st.paymentIntents.search = async () => ({ data: [] });
st.refunds.create = async (p: { amount?: number }) => ({ id: `re_${TAG}_${++n}`, amount: p.amount ?? 0, status: 'succeeded' });
const noSuffix = (from: number) => intents.slice(from).every(x => !('statement_descriptor_suffix' in x.p) && !('statement_descriptor' in x.p));

const req = (url: string, method: string, body?: unknown) => new NextRequest(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers: { 'content-type': 'application/json', 'user-agent': 'test-browser' } });
const call = async (r: Response) => ({ status: r.status, body: await r.json() });
const getName = () => nameGET().then(call);
const patchName = (b: unknown) => namePATCH(req('http://localhost/api/operator/stripe/statement-name', 'PATCH', b)).then(call);
const connect = () => connectGET(req('http://localhost/api/operator/stripe/connect?from=setup', 'GET')).then(call);
const rename = (name: string) => settingsPATCH(req('http://localhost/api/operator/settings', 'PATCH', { name })).then(call);
const accountUpdated = async (id: string) => {
  const evt = JSON.stringify({ id: `evt_${TAG}_${++n}`, object: 'event', type: 'account.updated', account: id, data: { object: put(id) } });
  const sig = stripe.webhooks.generateTestHeaderString({ payload: evt, secret: process.env.STRIPE_WEBHOOK_SECRET as string });
  return (await webhookPOST(new NextRequest('http://localhost/api/stripe/webhook', { method: 'POST', body: evt, headers: { 'stripe-signature': sig } }))).status;
};
const row = (id: string) => prisma.course.findUniqueOrThrow({ where: { id }, select: { name: true, stripeAccountId: true, statementDescriptor: true, statementPrefix: true, statementSetBy: true, statementError: true } });

async function clean() {
  const ids = (await prisma.course.findMany({ where: { OR: [{ slug: { startsWith: TAG } }, { operator: { email: { startsWith: TAG } } }] }, select: { id: true } })).map(c => c.id);
  await prisma.courseSettingChange.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.agreementAcceptance.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.shopSale.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.paymentEvent.deleteMany({ where: { booking: { courseId: { in: ids } } } });
  await prisma.bookingEvent.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseSetup.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.cronRunLog.deleteMany({ where: { detail: { contains: `evt_${TAG}_` } } }).catch(() => {});
}

(async () => {
  await clean();
  for (const d of Object.keys(DOCUMENT_DIR) as AgreementDocument[]) for (const v of listVersions(d)) { try { await publishAgreementVersion(d, v); } catch { /* a draft waiting on counsel */ } }
  const owner = await prisma.courseOperator.create({ data: { name: 'Pat Owner', email: `${TAG}+owner@t.local`, password: 'x' } });
  const mk = async (name: string, slug: string, extra: Record<string, unknown> = {}) => {
    const c = await prisma.course.create({ data: { name, slug: `${TAG}-${slug}`, operatorId: owner.id, address: '1 Fairway Dr', city: 'Mahwah', state: 'NJ', zipCode: '07430', holes: 18, timezone: 'UTC', setup: { create: {} }, ...extra } });
    for (const d of Object.keys(DOCUMENT_DIR) as AgreementDocument[]) await prisma.agreementAcceptance.create({ data: { courseId: c.id, document: d, version: currentVersion(d), textHash: 'x', signerName: 'Pat', signerTitle: 'Owner', signerEmail: `${TAG}+sig@t.local` } });
    return c;
  };
  const course = await mk("St. Andrew's Maple Run Golf Club", 'a');
  const staff = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}+mgr@t.local`, password: 'x', name: 'Mo Manager', preset: 'manager', permissions: ALL_KEYS, permissionsSetAt: new Date() } });
  const as = async (who: 'owner' | 'staff', courseId = course.id) => {
    jar = who === 'owner'
      ? { gr_operator: await signToken({ operatorId: owner.id, email: owner.email, sv: 0 }), gr_active_course: courseId }
      : { gr_operator: await signStaffToken({ staffId: staff.id, courseId: course.id, email: staff.email, sv: 0 }) };
  };

  // ---------- 1. a new account ----------
  await as('staff');
  const staffConnect = await connect();
  ok('a staff login can’t start Stripe: 403, no account made', staffConnect.status === 403 && creates.length === 0, staffConnect);
  await as('owner');
  ok('before Stripe is connected Get paid has nothing to show, and nothing is sent to Stripe', await getName().then(r => r.status === 200 && r.body.descriptor === '' && r.body.line === '' && r.body.error === '') && updates.length === 0);
  ok('…and the owner can’t set a name yet: 400 "Connect Stripe first."', await patchName({ name: 'MAPLE RUN' }).then(r => r.status === 400 && r.body.error === 'Connect Stripe first.') && updates.length === 0);
  const made = await connect();
  const c1 = await row(course.id);
  ok('the owner connects: the Express account is created with the statement name and its short name together', made.status === 200 && creates.length === 1
    && creates[0].settings?.payments?.statement_descriptor === 'ST. ANDREWS MAPLE RUN' && creates[0].settings?.card_payments?.statement_descriptor_prefix === 'ST. ANDRE', { made, create: creates[0] });
  ok('…and the course records it as set by GreenReserve', !!c1.stripeAccountId && c1.statementDescriptor === 'ST. ANDREWS MAPLE RUN' && c1.statementPrefix === 'ST. ANDRE' && c1.statementSetBy === 'auto' && c1.statementError === '', c1);

  const refusedCourse = await mk('Hollow Pines', 'b');
  await as('owner', refusedCourse.id);
  refuse = 'The statement descriptor must reflect your business name.';
  const before = creates.length;
  const made2 = await connect();
  refuse = null;
  const c2 = await row(refusedCourse.id);
  ok('Stripe refuses the name at creation: the account is still created, without one', made2.status === 200 && creates.length === before + 2 && !!creates[before].settings && !creates[before + 1].settings && !!c2.stripeAccountId, { made2, n: creates.length - before });
  ok('…the reason is kept in Stripe’s words, and no name is recorded', c2.statementError === 'The statement descriptor must reflect your business name.' && c2.statementDescriptor === '' && c2.statementPrefix === '' && c2.name === 'Hollow Pines', c2);
  ok('…Get paid shows the reason (and sets the name once Stripe takes it)', await getName().then(async r => r.status === 200 && r.body.line === 'HOLLOW PINES' && r.body.error === '' && (await row(refusedCourse.id)).statementSetBy === 'auto'));

  // ---------- 2. existing accounts: the webhook ----------
  const legacy = await mk('Cedar Ridge Golf Course', 'c', { stripeAccountId: `acct_${TAG}_legacy`, stripeAccountActive: true });
  put(legacy.stripeAccountId);
  let u = updates.length;
  ok('account.updated on an account with no name: 200', (await accountUpdated(legacy.stripeAccountId)) === 200);
  const l1 = await row(legacy.id);
  ok('…the name is set from the course name, full and short together', updates.length === u + 1 && updates[u].id === legacy.stripeAccountId && updates[u].settings?.payments?.statement_descriptor === 'CEDAR RIDGE GOLF' && updates[u].settings?.card_payments?.statement_descriptor_prefix === 'CEDAR',
    updates.slice(u));
  ok('…and recorded as GreenReserve’s', l1.statementDescriptor === 'CEDAR RIDGE GOLF' && l1.statementPrefix === 'CEDAR' && l1.statementSetBy === 'auto', l1);
  u = updates.length;
  await accountUpdated(legacy.stripeAccountId);
  ok('our own update coming back as account.updated changes nothing (no loop)', updates.length === u && (await row(legacy.id)).statementSetBy === 'auto');

  const theirs = await mk('Willow Bend Golf Club', 'd', { stripeAccountId: `acct_${TAG}_theirs`, stripeAccountActive: true });
  put(theirs.stripeAccountId, { payments: { statement_descriptor: 'WB GOLF AND TENNIS' }, card_payments: { statement_descriptor_prefix: 'WB GOLF AN' } });
  u = updates.length;
  await accountUpdated(theirs.stripeAccountId);
  const t1 = await row(theirs.id);
  ok('account.updated on an account whose owner set a name at Stripe: NOTHING is sent to Stripe', updates.length === u, updates.slice(u));
  ok('…their name is recorded as the owner’s, short name as Stripe holds it', t1.statementDescriptor === 'WB GOLF AND TENNIS' && t1.statementPrefix === 'WB GOLF AN' && t1.statementSetBy === 'owner', t1);
  ok('…and Stripe still holds it', accounts.get(theirs.stripeAccountId)?.settings.payments.statement_descriptor === 'WB GOLF AND TENNIS');
  // The owner changes GreenReserve's name in their Stripe dashboard: from then on it is theirs.
  put(legacy.stripeAccountId, { payments: { statement_descriptor: 'CEDAR RIDGE GC' }, card_payments: { statement_descriptor_prefix: 'CEDARRIDGE' } });
  u = updates.length;
  await accountUpdated(legacy.stripeAccountId);
  const l2 = await row(legacy.id);
  ok('a name the owner changed at Stripe after ours becomes theirs, and is not put back', updates.length === u && l2.statementDescriptor === 'CEDAR RIDGE GC' && l2.statementSetBy === 'owner', l2);
  ok('an account.updated for an account no course holds is acknowledged and does nothing', (await accountUpdated(`acct_${TAG}_nobody`)) === 200 && updates.length === u);
  // Stripe refuses the backfill: the webhook still answers 200 and the reason is kept.
  const picky = await mk('Birch Hill', 'e', { stripeAccountId: `acct_${TAG}_picky`, stripeAccountActive: true });
  refuse = 'Statement descriptor is too generic.';
  const pickyStatus = await accountUpdated(picky.stripeAccountId);
  refuse = null;
  const p1 = await row(picky.id);
  ok('Stripe refuses the name on the webhook: 200 (no retry storm), the reason kept, the course untouched', pickyStatus === 200 && p1.statementError === 'Statement descriptor is too generic.' && p1.statementDescriptor === '' && p1.name === 'Birch Hill', { pickyStatus, p1 });
  const noLatin = await mk('ゴルフ', 'f', { stripeAccountId: `acct_${TAG}_nolatin`, stripeAccountActive: true });
  u = updates.length;
  await accountUpdated(noLatin.stripeAccountId);
  ok('a course name with nothing a statement can show: nothing is sent, and the page is told why', updates.length === u && /no letters or numbers/.test((await row(noLatin.id)).statementError));

  // ---------- 3. Get paid: the page load and the owner's Edit ----------
  const loadOnly = await mk('Maple Run Golf Club', 'g', { stripeAccountId: `acct_${TAG}_load`, stripeAccountActive: true });
  await as('staff');
  u = updates.length;
  const staffGet = await getName();
  const staffPatch = await patchName({ name: 'STAFF WAS HERE' });
  ok('a staff login (every permission) is refused the read and the edit: 403 and 403', staffGet.status === 403 && staffPatch.status === 403, { staffGet, staffPatch });
  ok('…nothing reached Stripe or the course', updates.length === u && (await row(course.id)).statementDescriptor === 'ST. ANDREWS MAPLE RUN' && (await prisma.courseSettingChange.count({ where: { courseId: course.id, field: { startsWith: 'statementDescriptor' } } })) === 0);
  jar = {};
  ok('no login: 401 on both', (await getName()).status === 401 && (await patchName({ name: 'MAPLE RUN' })).status === 401 && updates.length === u);

  await as('owner', loadOnly.id);
  const loaded = await getName();
  ok('the owner’s next Get paid page load sets the name on an account that has none', loaded.status === 200 && loaded.body.line === 'MAPLE RUN GOLF CLUB' && loaded.body.descriptor === 'MAPLE RUN GOLF CLUB' && loaded.body.setBy === 'auto' && updates.length === u + 1 && updates[u].id === loadOnly.stripeAccountId, { loaded, sent: updates.slice(u) });
  u = updates.length;
  ok('…a second load sends nothing', (await getName()).body.line === 'MAPLE RUN GOLF CLUB' && updates.length === u);
  await as('owner', theirs.id);
  ok('…and a page load never replaces the owner’s own name', await getName().then(r => r.body.descriptor === 'WB GOLF AND TENNIS' && r.body.line === 'WB GOLF AND TENNIS' && r.body.setBy === 'owner') && updates.length === u);

  await as('owner', loadOnly.id);
  for (const [bad, why] of [["ST. ANDREW'S", /\*/], ['12345', /letter/], ['ABCD', /5 to 22/], ['A'.repeat(23), /5 to 22/], ['GOLF ゴルフ', /plain English/], ['', /Type the name/], [42, /Type the name/]] as const) {
    const r = await patchName({ name: bad });
    ok(`the owner’s Edit, ${JSON.stringify(bad)}: 400 with the reason, nothing sent to Stripe`, r.status === 400 && why.test(r.body.error) && updates.length === u, r);
  }
  ok('…a body that isn’t JSON: 400', (await namePATCH(new NextRequest('http://localhost/api/operator/stripe/statement-name', { method: 'PATCH', body: 'not json' }))).status === 400 && updates.length === u);
  const edited = await patchName({ name: ' maple run gc ', courseId: course.id });
  const e1 = await row(loadOnly.id);
  ok('the owner’s Edit: 200, sent to THEIR course’s account (never one named in the request), full and short together', edited.status === 200 && edited.body.line === 'MAPLE RUN GC' && edited.body.descriptor === 'MAPLE RUN GC' && updates.length === u + 1 && updates[u].id === loadOnly.stripeAccountId
    && updates[u].settings?.payments?.statement_descriptor === 'MAPLE RUN GC' && updates[u].settings?.card_payments?.statement_descriptor_prefix === 'MAPLE RUN', { edited, sent: updates.slice(u) });
  ok('…recorded as the owner’s', e1.statementDescriptor === 'MAPLE RUN GC' && e1.statementSetBy === 'owner' && e1.statementError === '', e1);
  const audit = await prisma.courseSettingChange.findMany({ where: { courseId: loadOnly.id, field: 'statementDescriptor' } });
  ok('…and audited: who, old and new', audit.length === 1 && audit[0].actorType === 'operator' && audit[0].actorId === owner.id && audit[0].actorName === 'Pat Owner' && audit[0].before === 'MAPLE RUN GOLF CLUB' && audit[0].after === 'MAPLE RUN GC', audit);
  ok('…the other course in the request was not touched', (await row(course.id)).statementDescriptor === 'ST. ANDREWS MAPLE RUN');
  u = updates.length;
  refuse = 'The statement descriptor MAPLE RUN XX is not allowed.';
  const refused = await patchName({ name: 'MAPLE RUN XX' });
  refuse = null;
  const e2 = await row(loadOnly.id);
  ok('Stripe refuses the owner’s name: 400 with Stripe’s reason shown', refused.status === 400 && refused.body.error === 'Stripe didn’t accept that name: The statement descriptor MAPLE RUN XX is not allowed.', refused);
  ok('…the name on record is unchanged, and the refusal is kept in the settings history', e2.statementDescriptor === 'MAPLE RUN GC' && e2.statementSetBy === 'owner'
    && (await prisma.courseSettingChange.count({ where: { courseId: loadOnly.id, field: 'statementDescriptor.refused', before: 'MAPLE RUN XX', after: 'The statement descriptor MAPLE RUN XX is not allowed.' } })) === 1, e2);
  u = updates.length;
  await accountUpdated(loadOnly.stripeAccountId);
  ok('the webhook after the owner’s Edit leaves it alone', updates.length === u && (await row(loadOnly.id)).statementSetBy === 'owner');

  // ---------- 4. a rename ----------
  await as('owner');
  u = updates.length;
  const renamed = await rename('Pebble Creek Golf Club');
  const r1 = await row(course.id);
  ok('the owner renames the course: a name GreenReserve set follows it', renamed.status === 200 && r1.name === 'Pebble Creek Golf Club' && updates.length === u + 1 && updates[u].settings?.payments?.statement_descriptor === 'PEBBLE CREEK GOLF CLUB' && updates[u].settings?.card_payments?.statement_descriptor_prefix === 'PEBBLE'
    && r1.statementDescriptor === 'PEBBLE CREEK GOLF CLUB' && r1.statementPrefix === 'PEBBLE' && r1.statementSetBy === 'auto', { renamed: renamed.status, r1, sent: updates.slice(u) });
  u = updates.length;
  await rename('Pebble Creek Golf Club');
  ok('…the same name sent back sends nothing', updates.length === u);
  refuse = 'Not allowed.';
  const renamed2 = await rename('Pebble Creek Links');
  refuse = null;
  const r2 = await row(course.id);
  ok('Stripe refuses the new statement name: the rename is still saved (never blocked)', renamed2.status === 200 && r2.name === 'Pebble Creek Links', { s: renamed2.status, r2 });
  ok('…the old statement name stays on record with the reason beside it', r2.statementDescriptor === 'PEBBLE CREEK GOLF CLUB' && r2.statementSetBy === 'auto' && r2.statementError === 'Not allowed.', r2);
  await as('owner', loadOnly.id);
  u = updates.length;
  const renamed3 = await rename('Maple Run Country Club');
  const r3 = await row(loadOnly.id);
  ok('renaming a course whose owner set the statement name: saved, and their name is NOT replaced', renamed3.status === 200 && r3.name === 'Maple Run Country Club' && updates.length === u && r3.statementDescriptor === 'MAPLE RUN GC' && r3.statementSetBy === 'owner', { r3, sent: updates.slice(u) });

  // ---------- 5. every charge path: no suffix, so the statement reads the full name ----------
  const acct = loadOnly.stripeAccountId; // has a name on record (and on the account)
  const base = { customerId: 'cus_x', paymentMethodId: 'pm_x', amountCents: 1000, applicationFeeCents: 0, description: 'x' };
  let i = intents.length;
  await chargeOnConnectedAccount({ ...base, connectedAccountId: acct });
  ok('chargeOnConnectedAccount on an account with a name: no statement_descriptor_suffix, no statement_descriptor', intents.length === i + 1 && noSuffix(i) && intents[i].account === acct, intents.slice(i));

  // The flip the review found: a charge first tried before the course had a name, retried under the same key after.
  const flip = await mk('Spruce Hollow Golf Club', 'h', { stripeAccountId: `acct_${TAG}_flip`, stripeAccountActive: true });
  put(flip.stripeAccountId);
  i = intents.length;
  const first = await chargeOnConnectedAccount({ ...base, connectedAccountId: flip.stripeAccountId, idempotencyKey: `checkin-${TAG}-flip-pm_x` }).then(() => 'ok', (e: Error) => e.message);
  await accountUpdated(flip.stripeAccountId);
  const named = await row(flip.id);
  const retry = await chargeOnConnectedAccount({ ...base, connectedAccountId: flip.stripeAccountId, idempotencyKey: `checkin-${TAG}-flip-pm_x` }).then(() => 'ok', (e: Error) => e.message);
  ok('a charge retried under its key after the course got its name sends the very same request (Stripe replays it, never refuses it)',
    first === 'ok' && retry === 'ok' && named.statementPrefix === 'SPRUCE' && intents.length === i + 2 && JSON.stringify(intents[i].p) === JSON.stringify(intents[i + 1].p) && noSuffix(i), { first, retry, named, sent: intents.slice(i) });

  // Check-in: the charge Cam saw.
  const tt = await prisma.teeTime.create({ data: { courseId: loadOnly.id, date: todayIn('UTC'), time: '23:50', holes: 18, greenFeeCents: 7150, cartFeeCents: 0, playersAvailable: 4, playersBooked: 2 } });
  const booking = (extra: Record<string, unknown> = {}) => prisma.booking.create({ data: { courseId: loadOnly.id, teeTimeId: tt.id, golferName: 'Pat Card', golferEmail: `${TAG}@g.local`, players: 2,
    greenFeeTotal: 14300, cartFeeTotal: 0, accessFeeTotal: 0, totalAmount: 14300, status: 'confirmed', paymentStatus: 'card_on_file', stripeCustomerId: 'cus_x', stripePaymentMethodId: 'pm_x', ...extra } });
  i = intents.length;
  const checked = await performCheckIn((await booking()).id, { type: 'staff', id: null });
  ok('check-in charges $143.00 on the course’s account with no suffix (the statement reads the full name)', !('error' in checked) && intents.length === i + 1 && intents[i].p.amount === 14300 && intents[i].account === acct && noSuffix(i), { checked, sent: intents.slice(i) });

  // The cutoff hold (cron), a late cancel under the cron's own key, and a late cancel on its own.
  const soon = new Date(Date.now() + 2 * 3600_000);
  const st2 = await prisma.teeTime.create({ data: { courseId: loadOnly.id, date: soon.toISOString().slice(0, 10), time: soon.toISOString().slice(11, 16), holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 4, playersBooked: 2 } });
  const held = await booking({ teeTimeId: st2.id, cancellationFeeTotal: 2000, cancellationFeeApplies: true, cancellationHoursAtBooking: 24, lateFeeTimingAtBooking: 'hold_at_cutoff' });
  i = intents.length;
  const hold = await chargeCutoffHold(held.id);
  ok('the cutoff hold: no suffix', hold === 'charged' && intents.length === i + 1 && intents[i].p.amount === 2000 && noSuffix(i), { hold, sent: intents.slice(i) });
  const racing = await booking({ teeTimeId: st2.id, cancellationFeeTotal: 2000, cancellationFeeApplies: true, cancellationHoursAtBooking: 24, lateFeeTimingAtBooking: 'hold_at_cutoff' });
  i = intents.length;
  await performCancellation(racing.id, { type: 'golfer', id: null }, { notifySlotAlerts: false });
  ok('a late cancel charging that hold under the cron’s key: no suffix', intents.length === i + 1 && intents[i].p.amount === 2000 && noSuffix(i), intents.slice(i));
  const late = await booking({ teeTimeId: st2.id, cancellationFeeTotal: 1500, cancellationFeeApplies: true, cancellationHoursAtBooking: 24, lateFeeTimingAtBooking: 'late_cancel' });
  i = intents.length;
  await performCancellation(late.id, { type: 'golfer', id: null }, { notifySlotAlerts: false });
  ok('a late-cancellation fee charged on the cancel: no suffix', intents.length === i + 1 && intents[i].p.amount === 1500 && noSuffix(i), intents.slice(i));

  // Pro shop: the pay link and the card reader.
  const sale = await prisma.shopSale.create({ data: { courseId: loadOnly.id, totalCents: 2500 } });
  i = intents.length;
  await saleIntent(sale.id, '', 2500, 0, 'Maple Run', acct, 'card');
  const sale2 = await prisma.shopSale.create({ data: { courseId: loadOnly.id, totalCents: 2500 } });
  await saleIntent(sale2.id, '', 2500, 0, 'Maple Run', acct, 'card_present');
  ok('a pro shop sale, on the pay link and on the card reader: no suffix', intents.length === i + 2 && JSON.stringify(intents[i + 1].p.payment_method_types) === '["card_present"]' && noSuffix(i), intents.slice(i));

  // Dues and member statements (ONE intent per term or statement).
  const one = { existingIntentId: '', onCreated: async () => {}, customerId: 'cus_x', paymentMethodId: 'pm_x', connectedAccountId: acct, amountCents: 50000, applicationFeeCents: 500, description: 'x' };
  i = intents.length;
  await chargeOneIntent({ ...one, intentKey: `${TAG}-dues` });
  await chargeOneIntent({ ...one, intentKey: `${TAG}-statement` });
  ok('dues and a member’s statement (chargeOneIntent): no suffix', intents.length === i + 2 && noSuffix(i), intents.slice(i));
  ok('no charge in this whole run sent a statement_descriptor_suffix or statement_descriptor', noSuffix(0) && intents.length > 0);
  // The card-reader round and dues paths are read in scripts/statement-name-test.ts (every intent create in src).
  const src = (f: string) => readFileSync(f, 'utf8');
  ok('reader rounds and reader dues send no suffix', ['src/lib/reader-rounds.ts', 'src/lib/dues-reader.ts'].every(f => !/statement_descriptor_suffix|statementSuffix/.test(src(f))));

  await clean();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await clean().catch(() => {}); process.exit(1); });
