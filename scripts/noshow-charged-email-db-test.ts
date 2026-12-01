// NS-CHARGED-EMAIL (Cam 2026-12-01: "make it simple and direct and make it so they can see the cancellation policy
// and just have it show the total amount that was charged unless legally you have to break it down"): the email the
// golfer gets after the midnight no-show charge. Real database; Stripe and Resend stubbed. Runs the cron's step 3c
// exactly as the cron does (chargeNoShow, then emailNoShowCharge, awaited).
// Run: npx tsx scripts/noshow-charged-email-db-test.ts   (needs DATABASE_URL — a local Postgres, never prod)
import { readFileSync } from 'fs';

process.env.RESEND_API_KEY = 're_test_fake';
process.env.NEXT_PUBLIC_URL = 'https://greenreserve.test';
// Email stub: everything sent to Resend is kept; an address in failFor is refused.
const mails: { to: string[]; from: string; subject: string; text: string; html: string }[] = [];
const failFor = new Set<string>();
globalThis.fetch = (async (_u: unknown, init?: { body?: unknown }) => {
  const b = JSON.parse(String(init?.body ?? '{}'));
  const to: string[] = Array.isArray(b.to) ? b.to : [b.to];
  if (to.some(a => failFor.has(a))) return new Response(JSON.stringify({ name: 'validation_error', message: 'refused' }), { status: 422, headers: { 'content-type': 'application/json' } });
  mails.push({ to, from: b.from, subject: b.subject, text: b.text, html: b.html });
  return new Response(JSON.stringify({ id: `em_${mails.length}` }), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

import { prisma } from '../src/lib/prisma';
import { stripe } from '../src/lib/stripe';
import { todayIn, addDaysStr } from '../src/lib/course-time';
import { markNoShow, dueDayEndNoShows, dueNoShowCharges, chargeNoShow } from '../src/lib/no-show-fee';
import { emailNoShowCharge, noShowChargedCents, noShowChargedClaimKey } from '../src/lib/no-show-charged-email';
import { describePolicy, policyFrom } from '../src/lib/cancel-policy';
import { CURRENT_TERMS_VERSION } from '../src/lib/terms';
import { NOREPLY_EMAIL } from '../src/lib/contact';

// Stripe stub: charges succeed unless the booking (and kind) is in failCharge; each is recorded per booking.
let n = 0;
const charges: { bookingId: string; amount: number; kind: 'course' | 'gr' | 'round' }[] = [];
const failCharge = new Map<string, Set<'course' | 'gr'>>();
const piAmount = new Map<string, number>();
const st = stripe as unknown as Record<string, Record<string, unknown>>;
st.paymentMethods.create = async () => ({ id: `pm_clone_${++n}` });
st.paymentIntents.search = async () => ({ data: [] });
st.paymentIntents.create = async (p: { amount: number; description?: string; metadata?: { bookingId?: string } }) => {
  const d = p.description ?? '';
  const bookingId = p.metadata?.bookingId ?? /booking (\S+)/.exec(d)?.[1] ?? '?';
  const kind = /^No-show fee/.test(d) ? 'course' : /GreenReserve booking fee/.test(d) ? 'gr' : 'round';
  if (kind !== 'round' && failCharge.get(bookingId)?.has(kind)) throw new Error('Your card was declined.');
  charges.push({ bookingId, amount: p.amount, kind });
  const id = `pi_nsce_${++n}`;
  piAmount.set(id, p.amount);
  return { id, amount: p.amount, status: 'succeeded', created: Math.floor(Date.now() / 1000), latest_charge: `ch_${n}` };
};
st.refunds.create = async (p: { payment_intent: string; amount?: number }) => ({ id: `re_nsce_${++n}`, amount: p.amount ?? piAmount.get(p.payment_intent) ?? 0, status: 'succeeded' });

const TAG = 'nschargedmail';
let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)?.slice(0, 800)}`); if (!c) failed++; };

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.paymentEvent.deleteMany({ where: { booking: { courseId: { in: ids } } } });
  await prisma.bookingEvent.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'noshow-charged:' } } });
  await prisma.sentMessage.deleteMany({ where: { kind: 'noshow_charged_email', to: { contains: TAG } } });
}

const FROM = '2026-01-01'; // moves the Dec 1 floor back so yesterday's tee dates count (as noshow-midnight-db-test does)
/** The cron's steps 3b2 and 3c, as the cron runs them: mark, then charge and email each due booking. */
const outcomes = new Map<string, string[]>();
async function midnightRun(now: Date) {
  for (const id of await dueDayEndNoShows(now, { from: FROM })) await markNoShow(id, { type: 'cron' }, { auto: true, endOfDay: true });
  for (const id of await dueNoShowCharges(now)) {
    const r = await chargeNoShow(id);
    const o = await emailNoShowCharge(id, r);
    outcomes.set(id, [...(outcomes.get(id) ?? []), o]);
  }
}
const mailsTo = (email: string) => mails.filter(m => m.to.includes(email));
const chargedCents = (id: string) => charges.filter(c => c.bookingId === id && c.kind !== 'round').reduce((s, c) => s + c.amount, 0);
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

(async () => {
  if (/neon\.tech|greenreserve\.app/.test(process.env.DATABASE_URL ?? '')) { console.error('Refusing: DATABASE_URL looks like prod.'); process.exit(1); }
  await cleanup();
  const tz = 'UTC';
  const yesterday = addDaysStr(todayIn(tz), -1);

  const op = await prisma.courseOperator.create({ data: { name: 'Owner', email: `${TAG}+owner@t.local`, password: 'x', emailVerified: true } });
  const course = await prisma.course.create({ data: {
    name: 'Charged Mail GC', slug: `${TAG}-a`, operatorId: op.id, address: '1 Fairway Rd', city: 'Millbrook', state: 'NJ', zipCode: '07000', holes: 18, timezone: tz,
    phone: '(555) 010-3000', noShowFeeCents: 2000, lateCancellationFeeCents: 1500, lateFeeTiming: 'hold_at_cutoff', cancellationHours: 24,
    stripeAccountId: 'acct_test_nsce', stripeAccountActive: true } });
  let t = 0;
  const book = async (o: Record<string, unknown> = {}) => {
    const tt = await prisma.teeTime.create({ data: { courseId: course.id, date: yesterday, time: `07:${String(t++).padStart(2, '0')}`, holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 4, playersBooked: 2 } });
    return prisma.booking.create({ data: {
      teeTimeId: tt.id, courseId: course.id, golferName: `Golfer ${++n} Q`, golferEmail: `${TAG}+g${n}@t.local`, players: 2,
      greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 300, totalAmount: 10300, status: 'confirmed', paymentStatus: 'card_on_file', source: 'online',
      stripeCustomerId: 'cus_nsce', stripePaymentMethodId: 'pm_nsce', noShowFeeTotal: 2500, lateFeeTimingAtBooking: 'late_cancel',
      termsAcceptedAt: new Date(), termsVersion: CURRENT_TERMS_VERSION, ...o } });
  };

  const plain = await book();
  const held = await book({ lateFeeTimingAtBooking: 'hold_at_cutoff', paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: 'pi_hold_nsce', cancellationFeeTotal: 2000, cancellationFeeChargedAt: new Date(), cancellationFeeApplies: true });
  const declined = await book();
  failCharge.set(declined.id, new Set(['course', 'gr']));
  const noCard = await book({ stripeCustomerId: '', stripePaymentMethodId: '' });
  const partial = await book();
  failCharge.set(partial.id, new Set(['course']));
  const raced = await book();
  const mailFails = await book();
  failFor.add(mailFails.golferEmail);
  const placeholder = await book({ golferEmail: `walkin-${n}@noemail.greenreserve.app` });

  // A check-in lands while the raced booking's GreenReserve charge is at Stripe: chargeNoShow refunds both in the run.
  const realCreate = st.paymentIntents.create as (p: { amount: number; description?: string; metadata?: { bookingId?: string } }) => Promise<unknown>;
  st.paymentIntents.create = async (p: { amount: number; description?: string; metadata?: { bookingId?: string } }) => {
    if (p.metadata?.bookingId === raced.id && /GreenReserve booking fee/.test(p.description ?? '')) await prisma.booking.update({ where: { id: raced.id }, data: { checkedInAt: new Date(), status: 'completed', paymentStatus: 'paid', paidAt: new Date() } });
    return realCreate(p);
  };

  await midnightRun(new Date());

  // ── Sent once, after a successful charge, with the total as one figure ──
  const pm = mailsTo(plain.golferEmail);
  ok('a successful midnight charge sends the golfer exactly one email', pm.length === 1 && outcomes.get(plain.id)?.[0] === 'sent', { n: pm.length, o: outcomes.get(plain.id) });
  ok('…the total is exactly what was charged: $25 no-show fee + $3 booking fee = $28.00, as one figure', chargedCents(plain.id) === 2800 && pm[0]?.text.includes('Total charged: $28.00') && pm[0]?.text.includes('Your card was charged $28.00.') && pm[0]?.subject.includes('$28.00'), pm[0]?.text);
  ok('…and no part figure is shown (not $25.00, not $3.00)', !/\$25\.00|\$3\.00/.test(pm[0]?.text ?? '') && !/\$25\.00|\$3\.00/.test(pm[0]?.html ?? ''));
  const hm = mailsTo(held.golferEmail);
  ok('with a $20 hold kept, the run charged $5 + $3: the email says $8.00', hm.length === 1 && chargedCents(held.id) === 800 && hm[0].text.includes('Total charged: $8.00'), { c: chargedCents(held.id), t: hm[0]?.text });
  ok('…sent as the course from noreply@ (lib/contact), like every golfer email', pm[0]?.from === `"Charged Mail GC" <${NOREPLY_EMAIL}>`, pm[0]?.from);
  ok('…content in order: course + tee time + date, marked a no-show, total, policy, who to contact', (() => {
    const x = pm[0]?.text ?? '';
    const i = [x.indexOf('Charged Mail GC on '), x.indexOf('was marked a no-show'), x.indexOf('Your card was charged $28.00'), x.indexOf('CANCELLATION POLICY'), x.indexOf('call Charged Mail GC at (555) 010-3000')];
    return i.every(v => v >= 0) && i.every((v, k) => k === 0 || v > i[k - 1]) && x.startsWith('Your 7:00 AM tee time at Charged Mail GC on ');
  })(), pm[0]?.text);

  // ── Policy wording comes from describePolicy() ──
  const lines = describePolicy(policyFrom(course)).lines;
  ok('the policy is describePolicy(policyFrom(course)).lines, word for word, every line', lines.length >= 3 && lines.every(l => (pm[0]?.text ?? '').includes(l)), { lines, text: pm[0]?.text });
  const lib = readFileSync('src/lib/no-show-charged-email.ts', 'utf8');
  ok('…and the sender builds it only through describePolicy() (no policy wording of its own)', lib.includes('describePolicy(policyFrom(b.course)).lines') && !/hold|refunded when|cancel (any time|until)/i.test(readFileSync('src/lib/email-golfer.ts', 'utf8').split('export function noShowChargedEmail')[1].split('\nexport ')[0]));

  // ── No banned fee words; no fee parts named outside the policy ──
  const all = mails.map(m => m.subject + '\n' + m.text + '\n' + m.html).join('\n');
  ok('no "processing fee", "card fee", "convenience fee", "surcharge" or "service fee" anywhere (LQ-19)', !/processing|card fee|convenience|surcharge|service fee/i.test(all));
  const outsidePolicy = (pm[0]?.subject ?? '') + '\n' + (pm[0]?.text ?? '').split('CANCELLATION POLICY')[0] + '\n' + (pm[0]?.text ?? '').split('CANCELLATION POLICY')[1]?.split('For anything about this charge')[1];
  ok('outside the policy lines the email names no fee at all (no booking fee, no no-show fee, no GreenReserve part)', !/fee|GreenReserve’s|GreenReserve's/i.test(outsidePolicy), outsidePolicy);
  ok('it promises nothing it can’t keep: no refund, undo or dispute promise', !/refund|undo|reverse|dispute|will be returned/i.test(outsidePolicy), outsidePolicy);

  // ── Not sent on failure or when nothing was charged ──
  ok('a declined charge (both parts failed): no email', chargedCents(declined.id) === 0 && mailsTo(declined.golferEmail).length === 0 && outcomes.get(declined.id)?.[0] === 'nothing_charged', outcomes.get(declined.id));
  ok('no card on file (nothing charged): no email', chargedCents(noCard.id) === 0 && mailsTo(noCard.golferEmail).length === 0);
  ok('a check-in that raced the charge (both refunded in the run): no email', mailsTo(raced.golferEmail).length === 0 && !(outcomes.get(raced.id) ?? []).includes('sent'), outcomes.get(raced.id));
  const parm = mailsTo(partial.golferEmail);
  ok('course part declined, booking fee went through: the email states only what was charged ($3.00)', chargedCents(partial.id) === 300 && parm.length === 1 && parm[0].text.includes('Total charged: $3.00'), { c: chargedCents(partial.id), t: parm[0]?.text });
  ok('a walk-in placeholder address: charged, never emailed', mails.every(m => !m.to.some(a => a.endsWith('@noemail.greenreserve.app'))) && outcomes.get(placeholder.id)?.[0] === 'no_address');
  ok('noShowChargedCents: failures and skips count zero', noShowChargedCents({ fee: { ok: false, error: 'x' }, courseFee: { charged: false, reason: 'declined' } }) === 0
    && noShowChargedCents({ fee: { ok: true, charged: false, reason: 'no card on file' }, courseFee: { charged: true, amountCents: 2500 } }) === 2500
    && noShowChargedCents({ fee: { ok: true, charged: true, amountCents: 300, paymentIntentId: 'pi' }, courseFee: { charged: true, amountCents: 2500 } }) === 2800);

  // ── A failed email never undoes or blocks the charge ──
  const mfMoves = await prisma.moneyMove.findMany({ where: { bookingId: mailFails.id } });
  ok('Resend refuses the email: the charge stands ($28 on the ledger), the outcome is "failed", the claim is given back', chargedCents(mailFails.id) === 2800 && mfMoves.reduce((s, m) => s + m.amountCents, 0) === 2800 && outcomes.get(mailFails.id)?.[0] === 'failed'
    && !(await prisma.rateLimit.findFirst({ where: { key: { startsWith: `noshow-charged:${mailFails.id}:` } } })), { o: outcomes.get(mailFails.id), mfMoves });
  ok('…and the failure is logged in the send log', (await prisma.sentMessage.count({ where: { kind: 'noshow_charged_email', status: 'failed', bookingId: mailFails.id } })) === 1);

  // ── Idempotent on a cron re-run ──
  const before = mails.length;
  await midnightRun(new Date());
  await midnightRun(new Date(Date.now() + 3600_000));
  ok('later cron runs charge nothing more and send nothing more', mails.length === before && chargedCents(plain.id) === 2800 && mailsTo(plain.golferEmail).length === 1, { before, after: mails.length });
  const again = await emailNoShowCharge(plain.id, { fee: { ok: true, charged: true, amountCents: 300, paymentIntentId: 'pi_x' }, courseFee: { charged: true, amountCents: 2500 } });
  ok('the same mark emailed twice (a retry, a second instance): the claim refuses it', again === 'already_sent' && mailsTo(plain.golferEmail).length === 1, again);
  const p = await prisma.booking.findUniqueOrThrow({ where: { id: plain.id }, select: { noShowAt: true } });
  ok('…claimed under noshow-charged:<booking>:<noShowAt>', !!(await prisma.rateLimit.findUnique({ where: { key: noShowChargedClaimKey(plain.id, p.noShowAt!) } })));

  // ── The cron wires it as designed ──
  const cron = readFileSync('src/app/api/cron/hourly/route.ts', 'utf8');
  const step = cron.slice(cron.indexOf('for (const id of await dueNoShowCharges(now))'), cron.indexOf('// ─── 3d'));
  ok('cron 3c: chargeNoShow, then the email awaited (never fire-and-forget), inside the same per-booking try', /const charged = await chargeNoShow\(id\);\s*results\.noShowCharges\+\+;\s*if \(\(await emailNoShowCharge\(id, charged\)\) === 'sent'\) results\.noShowEmails\+\+;/.test(step), step);
  ok('the email sender goes through getResend() with a course From at noreply@', /export async function sendNoShowChargedEmail[\s\S]*?getResend\(\)\.emails\.send\(\{ meta: \{ kind: 'noshow_charged_email', bookingId: data\.bookingId \}, from: courseFrom\(ctx\.course\.name, NOREPLY_EMAIL\)/.test(readFileSync('src/lib/email.ts', 'utf8')));

  await cleanup();
  console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
  await prisma.$disconnect();
  process.exit(failed === 0 ? 0 : 1);
})().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });
