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
import { markNoShow, dueDayEndNoShows, dueNoShowCharges, chargeNoShow, refundNoShowFee, type NoShowResult } from '../src/lib/no-show-fee';
import { emailNoShowCharge, noShowChargedCents, noShowChargedClaimKey, noShowChargeIds, bookingPolicySnapshot, bookingPolicyLines } from '../src/lib/no-show-charged-email';
import { describePolicy, policyFrom } from '../src/lib/cancel-policy';
import { CURRENT_TERMS_VERSION } from '../src/lib/terms';
import { NOREPLY_EMAIL } from '../src/lib/contact';

// Stripe stub: charges succeed unless the booking (and kind) is in failCharge; each is recorded per booking.
let n = 0;
const charges: { bookingId: string; amount: number; kind: 'course' | 'gr' | 'round' }[] = [];
const failCharge = new Map<string, Set<'course' | 'gr'>>();
const piAmount = new Map<string, number>();
let beforeCharge: ((bookingId: string, kind: string) => Promise<void>) | null = null;
const st = stripe as unknown as Record<string, Record<string, unknown>>;
st.paymentMethods.create = async () => ({ id: `pm_clone_${++n}` });
st.paymentIntents.search = async () => ({ data: [] });
st.paymentIntents.create = async (p: { amount: number; description?: string; metadata?: { bookingId?: string } }) => {
  const d = p.description ?? '';
  const bookingId = p.metadata?.bookingId ?? /booking (\S+)/.exec(d)?.[1] ?? '?';
  const kind = /^No-show fee/.test(d) ? 'course' : /GreenReserve booking fee/.test(d) ? 'gr' : 'round';
  if (kind !== 'round' && failCharge.get(bookingId)?.has(kind)) throw new Error('Your card was declined.');
  if (beforeCharge) await beforeCharge(bookingId, kind);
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
const results = new Map<string, NoShowResult[]>();
async function midnightRun(now: Date) {
  for (const id of await dueDayEndNoShows(now, { from: FROM })) await markNoShow(id, { type: 'cron' }, { auto: true, endOfDay: true });
  for (const id of await dueNoShowCharges(now)) {
    const r = await chargeNoShow(id);
    const o = await emailNoShowCharge(id, r);
    outcomes.set(id, [...(outcomes.get(id) ?? []), o]);
    results.set(id, [...(results.get(id) ?? []), r]);
  }
}
const mailsTo = (email: string) => mails.filter(m => m.to.includes(email));
const chargedCents = (id: string) => charges.filter(c => c.bookingId === id && c.kind !== 'round').reduce((s, c) => s + c.amount, 0);
/** The policy section of an email's plain text: the lines between its heading and the contact line. */
const policyOf = (text: string) => text.includes('CANCELLATION POLICY') ? text.split('CANCELLATION POLICY\n')[1].split('\n\nFor anything about this charge')[0].split('\n') : [];

(async () => {
  if (/neon\.tech|greenreserve\.app/.test(process.env.DATABASE_URL ?? '')) { console.error('Refusing: DATABASE_URL looks like prod.'); process.exit(1); }
  await cleanup();
  const tz = 'UTC';
  const yesterday = addDaysStr(todayIn(tz), -1);

  const op = await prisma.courseOperator.create({ data: { name: 'Owner', email: `${TAG}+owner@t.local`, password: 'x', emailVerified: true } });
  // The course's policy when the bookings are made: $15 late-cancellation fee inside 24 hours, a $25 no-show fee (per booking).
  const POLICY_AT_BOOKING = { cancellationHours: 24, lateCancellationFeeCents: 1500, lateFeeBasis: 'booking', lateFeeTiming: 'late_cancel', noShowFeeCents: 2500, noShowFeeBasis: 'booking', autoNoShowMinutes: null };
  const mkCourse = (slug: string, o: Record<string, unknown> = {}) => prisma.course.create({ data: {
    name: 'Charged Mail GC', slug: `${TAG}-${slug}`, operatorId: op.id, address: '1 Fairway Rd', city: 'Millbrook', state: 'NJ', zipCode: '07000', holes: 18, timezone: tz,
    phone: '(555) 010-3000', ...POLICY_AT_BOOKING, stripeAccountId: 'acct_test_nsce', stripeAccountActive: true, ...o } });
  const course = await mkCourse('a');
  const offline = await mkCourse('b', { stripeAccountActive: false });
  let t = 0;
  /** An online booking for 2 made under POLICY_AT_BOOKING: its snapshot matches the course's settings at the time. */
  const book = async (o: Record<string, unknown> = {}, courseId = course.id) => {
    const tt = await prisma.teeTime.create({ data: { courseId, date: yesterday, time: `${String(7 + Math.floor(t / 60)).padStart(2, '0')}:${String(t++ % 60).padStart(2, '0')}`, holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 4, playersBooked: 2 } });
    return prisma.booking.create({ data: {
      teeTimeId: tt.id, courseId, golferName: `Golfer ${++n} Q`, golferEmail: `${TAG}+g${n}@t.local`, players: 2,
      greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 300, totalAmount: 10300, status: 'confirmed', paymentStatus: 'card_on_file', source: 'online',
      stripeCustomerId: 'cus_nsce', stripePaymentMethodId: 'pm_nsce',
      noShowFeeTotal: 2500, cancellationFeeTotal: 1500, lateFeeTimingAtBooking: 'late_cancel', cancellationHoursAtBooking: 24, autoNoShowMinutesAtBooking: null,
      termsAcceptedAt: new Date(), termsVersion: CURRENT_TERMS_VERSION, ...o } });
  };

  const plain = await book();
  const held = await book({ lateFeeTimingAtBooking: 'hold_at_cutoff', paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: 'pi_hold_nsce', cancellationFeeTotal: 2000, cancellationFeeChargedAt: new Date(), cancellationFeeApplies: true });
  const declined = await book();
  failCharge.set(declined.id, new Set(['course', 'gr']));
  const noCard = await book({ stripeCustomerId: '', stripePaymentMethodId: '' });
  const partial = await book();
  failCharge.set(partial.id, new Set(['course']));
  const grDeclined = await book();
  failCharge.set(grDeclined.id, new Set(['gr']));
  const raced = await book();
  const mailFails = await book();
  failFor.add(mailFails.golferEmail);
  const placeholder = await book({ golferEmail: `walkin-${n}@noemail.greenreserve.app` });
  const twoRuns = await book({}, offline.id);
  // Older terms (before the end-of-day rule): staff mark it; it is charged under its own terms; its policy can't be rebuilt.
  const oldTerms = await book({ termsVersion: '2026-11-29' });
  await markNoShow(oldTerms.id, { type: 'staff' });

  // A check-in lands while the raced booking's GreenReserve charge is at Stripe: chargeNoShow refunds both in the run.
  beforeCharge = async (bookingId, kind) => {
    if (bookingId === raced.id && kind === 'gr') await prisma.booking.update({ where: { id: raced.id }, data: { checkedInAt: new Date(), status: 'completed', paymentStatus: 'paid', paidAt: new Date() } });
  };

  // The course REMOVES its fees after these bookings were made (reproduced in final review): the emails keep the bookings' terms.
  await prisma.course.update({ where: { id: course.id }, data: { lateCancellationFeeCents: 0, noShowFeeCents: 0 } });
  await midnightRun(new Date());

  // ── Sent once, after a successful charge, with the total as one figure ──
  const pm = mailsTo(plain.golferEmail);
  ok('a successful midnight charge sends the golfer exactly one email', pm.length === 1 && outcomes.get(plain.id)?.[0] === 'sent', { n: pm.length, o: outcomes.get(plain.id) });
  ok('…the total is exactly what was charged: $25 no-show fee + $3 booking fee = $28.00, as one figure', chargedCents(plain.id) === 2800 && !!pm[0]?.text.includes('Total charged: $28.00') && !!pm[0]?.text.includes('Your card was charged $28.00.') && !!pm[0]?.subject.includes('$28.00'), pm[0]?.text);
  ok('…and the booking-fee part is never shown on its own ($3.00 nowhere)', !/\$3\.00/.test(pm[0]?.text ?? '') && !/\$3\.00/.test(pm[0]?.html ?? ''));
  const hm = mailsTo(held.golferEmail);
  ok('with a $20 hold kept, the run charged $5 + $3: the email says $8.00', hm.length === 1 && chargedCents(held.id) === 800 && hm[0].text.includes('Total charged: $8.00'), { c: chargedCents(held.id), t: hm[0]?.text });
  ok('…sent as the course from noreply@ (lib/contact), like every golfer email', pm[0]?.from === `"Charged Mail GC" <${NOREPLY_EMAIL}>`, pm[0]?.from);
  ok('…content in order: course + tee time + date, marked a no-show, total, policy, who to contact', (() => {
    const x = pm[0]?.text ?? '';
    const i = [x.indexOf('Charged Mail GC on '), x.indexOf('was marked a no-show'), x.indexOf('Your card was charged $28.00'), x.indexOf('CANCELLATION POLICY'), x.indexOf('call Charged Mail GC at (555) 010-3000')];
    return i.every(v => v >= 0) && i.every((v, k) => k === 0 || v > i[k - 1]) && /^Your \d+:\d\d AM tee time at Charged Mail GC on /.test(x);
  })(), pm[0]?.text);

  // ── The policy is the one the booking was made under, in describePolicy()'s words ──
  const plainRow = await prisma.booking.findUniqueOrThrow({ where: { id: plain.id } });
  const snap = bookingPolicySnapshot(plainRow);
  const expected = snap ? describePolicy(snap, false, { termsOnly: true }).lines : [];
  const atBooking = describePolicy(policyFrom(POLICY_AT_BOOKING), false, { termsOnly: true }).lines;
  ok('the policy section is exactly describePolicy(booking snapshot, terms only).lines, in order, nothing else', expected.length >= 3 && JSON.stringify(policyOf(pm[0]?.text ?? '')) === JSON.stringify(expected) && JSON.stringify(bookingPolicyLines(plainRow)) === JSON.stringify(expected), { got: policyOf(pm[0]?.text ?? ''), expected });
  ok('…the snapshot reads the same as the course’s policy at booking time (describePolicy, terms only)', JSON.stringify(expected) === JSON.stringify(atBooking), { expected, atBooking });
  ok('course removed its fees after booking: the email still states the booking’s $15 late fee and $25 no-show fee, never "Cancel any time … at no charge"',
    (pm[0]?.text ?? '').includes('Cancel after that and a $15 late-cancellation fee is charged to your card.') && (pm[0]?.text ?? '').includes('If you don’t show, a $25 no-show fee is charged to your card.') && !(pm[0]?.text ?? '').includes('Cancel any time before your tee time at no charge.'), pm[0]?.text);
  ok('…and the policy’s $25 no-show fee is the course part actually charged', charges.some(c => c.bookingId === plain.id && c.kind === 'course' && c.amount === 2500));
  ok('the after-the-fact email drops "Your card is saved at booking. Nothing else is charged until you play." (termsOnly)', mails.length > 0 && mails.every(m => !/Nothing else is charged until you play|No card needed to book|charged to your card when you book/.test(m.text)));
  ok('…while describePolicy without termsOnly still ends with that line (every other surface unchanged)', !!snap && describePolicy(snap, false).lines.at(-1) === 'Your card is saved at booking. Nothing else is charged until you play.' && describePolicy(snap, false).lines.length === expected.length + 1);
  const lib = readFileSync('src/lib/no-show-charged-email.ts', 'utf8');
  ok('…and the sender words the policy only through describePolicy() of the snapshot (never the course’s settings)', lib.includes('describePolicy(p, b.feePaidCents > 0, { termsOnly: true }).lines') && !lib.includes('policyFrom('));

  // Raised after booking, too: a new booking made under $25, then the course moves to $40 per player before its midnight.
  {
    await prisma.course.update({ where: { id: course.id }, data: { ...POLICY_AT_BOOKING } });
    const raised = await book();
    await prisma.course.update({ where: { id: course.id }, data: { noShowFeeCents: 4000, noShowFeeBasis: 'player' } });
    await midnightRun(new Date(Date.now() + 1000));
    const rm = mailsTo(raised.golferEmail);
    ok('course raised its fee after booking: charged $25 + $3, and the email says the booking’s $25, never $40 per player', chargedCents(raised.id) === 2800 && rm.length === 1 && rm[0].text.includes('If you don’t show, a $25 no-show fee is charged to your card.') && !rm[0].text.includes('$40'), rm[0]?.text);
  }
  const om = mailsTo(oldTerms.golferEmail);
  ok('older terms (before the end-of-day rule): charged and emailed, the policy section left out rather than guessed', om.length === 1 && !om[0].text.includes('CANCELLATION POLICY') && om[0].text.includes('Total charged: $28.00'), om[0]?.text);
  ok('bookingPolicySnapshot is null without a stored window or timing', bookingPolicySnapshot({ ...plainRow, cancellationHoursAtBooking: null }) === null && bookingPolicySnapshot({ ...plainRow, lateFeeTimingAtBooking: null }) === null);
  ok('…"cancel late or don’t show" with the no-show total equal to the late fee reads as that one fee, not two',
    (() => { const p = bookingPolicySnapshot({ ...plainRow, lateFeeTimingAtBooking: 'late_cancel_or_no_show', noShowFeeTotal: 1500, cancellationFeeTotal: 1500 }); if (!p) return false; const l = describePolicy(p, false, { termsOnly: true }).lines; return p.noShowFeeCents === 0 && l.includes('Cancel after that, or don’t show, and a $15 fee is charged to your card.') && !l.some(x => x.includes('no-show fee is charged to your card')); })());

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
  const gdm = mailsTo(grDeclined.golferEmail);
  ok('booking fee declined, course part charged: the email states $25.00, the same figure as the policy’s no-show fee', chargedCents(grDeclined.id) === 2500 && gdm.length === 1 && gdm[0].text.includes('Total charged: $25.00') && gdm[0].text.includes('If you don’t show, a $25 no-show fee is charged to your card.'), { c: chargedCents(grDeclined.id), t: gdm[0]?.text });
  ok('a walk-in placeholder address: charged, never emailed', mails.every(m => !m.to.some(a => a.endsWith('@noemail.greenreserve.app'))) && outcomes.get(placeholder.id)?.[0] === 'no_address');
  ok('noShowChargedCents: failures and skips count zero', noShowChargedCents({ fee: { ok: false, error: 'x' }, courseFee: { charged: false, reason: 'declined' } }) === 0
    && noShowChargedCents({ fee: { ok: true, charged: false, reason: 'no card on file' }, courseFee: { charged: true, amountCents: 2500, stripeId: 'pi_a' } }) === 2500
    && noShowChargedCents({ fee: { ok: true, charged: true, amountCents: 300, paymentIntentId: 'pi_b' }, courseFee: { charged: true, amountCents: 2500, stripeId: 'pi_a' } }) === 2800);

  // ── A failed email never undoes or blocks the charge ──
  const mfMoves = await prisma.moneyMove.findMany({ where: { bookingId: mailFails.id } });
  ok('Resend refuses the email: the charge stands ($28 on the ledger), the outcome is "failed", the claim is given back', chargedCents(mailFails.id) === 2800 && mfMoves.reduce((s, m) => s + m.amountCents, 0) === 2800 && outcomes.get(mailFails.id)?.[0] === 'failed'
    && !(await prisma.rateLimit.findFirst({ where: { key: { startsWith: `noshow-charged:${mailFails.id}:` } } })), { o: outcomes.get(mailFails.id), mfMoves });
  ok('…and the failure is logged in the send log', (await prisma.sentMessage.count({ where: { kind: 'noshow_charged_email', status: 'failed', bookingId: mailFails.id } })) === 1);

  // ── Idempotent on a cron re-run ──
  const before = mails.length;
  await midnightRun(new Date(Date.now() + 2000));
  await midnightRun(new Date(Date.now() + 3600_000));
  ok('later cron runs charge nothing more and send nothing more', mails.length === before && chargedCents(plain.id) === 2800 && mailsTo(plain.golferEmail).length === 1, { before, after: mails.length });
  const r1 = results.get(plain.id)![0];
  const again = await emailNoShowCharge(plain.id, r1);
  ok('the same result emailed again (a sequential retry): both charges already claimed, nothing sent', again === 'already_sent' && mailsTo(plain.golferEmail).length === 1, again);
  ok('…each charge claimed on its own: noshow-charged:<booking>:<pi> for the course charge and for the booking fee', noShowChargeIds(r1).length === 2
    && (await Promise.all(noShowChargeIds(r1).map(id => prisma.rateLimit.findUnique({ where: { key: noShowChargedClaimKey(plain.id, id) } })))).every(Boolean));
  {
    // A result reporting only the course charge (what an overlapping run sees when Stripe replays its key): already claimed.
    const courseOnly: NoShowResult = { fee: { ok: true, charged: false, reason: 'fee already charged' }, courseFee: r1.courseFee };
    ok('…a second result reporting a subset of the same charges (a replayed key): already claimed, nothing sent', (await emailNoShowCharge(plain.id, courseOnly)) === 'already_sent' && mailsTo(plain.golferEmail).length === 1);
  }

  // ── A later real charge on the same mark gets its own email (final review 2) ──
  const tm = mailsTo(twoRuns.golferEmail);
  ok('run 1, the course’s Stripe account inactive: only the $3 booking fee charged, emailed as $3.00', chargedCents(twoRuns.id) === 300 && tm.length === 1 && tm[0].text.includes('Total charged: $3.00'), { c: chargedCents(twoRuns.id), t: tm.map(m => m.text) });
  await prisma.course.update({ where: { id: offline.id }, data: { stripeAccountActive: true } });
  await midnightRun(new Date(Date.now() + 2 * 3600_000));
  const tm2 = mailsTo(twoRuns.golferEmail);
  ok('run 2, account back: the $25 course part is charged and gets its own email stating $25.00 (not "already sent")', chargedCents(twoRuns.id) === 2800 && tm2.length === 2 && tm2[1].text.includes('Total charged: $25.00') && outcomes.get(twoRuns.id)?.at(-1) === 'sent', { c: chargedCents(twoRuns.id), o: outcomes.get(twoRuns.id), t: tm2.map(m => m.text) });
  await midnightRun(new Date(Date.now() + 3 * 3600_000));
  ok('…and nothing more after that', mailsTo(twoRuns.golferEmail).length === 2 && chargedCents(twoRuns.id) === 2800);

  // ── The guard right before sending: chargeNoShow's own no-show test, and the run's charges still live on the ledger ──
  const chargeOne = async () => {
    const b = await book();
    await markNoShow(b.id, { type: 'cron' }, { auto: true, endOfDay: true });
    return { b, r: await chargeNoShow(b.id) };
  };
  {
    const { b, r } = await chargeOne();
    await prisma.booking.update({ where: { id: b.id }, data: { checkedInAt: new Date() } }); // checked in after the charge; nothing refunded yet
    const o = await emailNoShowCharge(b.id, r);
    ok('result says charged, but the group was checked in since: nothing sent', noShowChargedCents(r) === 2800 && o === 'not_a_no_show' && mailsTo(b.golferEmail).length === 0, o);
  }
  {
    const { b, r } = await chargeOne();
    await prisma.booking.update({ where: { id: b.id }, data: { paidOffline: true } }); // paid at the counter since
    const o = await emailNoShowCharge(b.id, r);
    ok('…paid offline since: nothing sent', noShowChargedCents(r) === 2800 && o === 'not_a_no_show' && mailsTo(b.golferEmail).length === 0, o);
  }
  {
    const { b, r } = await chargeOne();
    await prisma.booking.update({ where: { id: b.id }, data: { shopLockedAt: new Date() } }); // a card charge for the round in flight
    const o = await emailNoShowCharge(b.id, r);
    ok('…a payment for the round in flight: nothing sent', noShowChargedCents(r) === 2800 && o === 'not_a_no_show' && mailsTo(b.golferEmail).length === 0, o);
  }
  {
    const { b, r } = await chargeOne();
    const back = await refundNoShowFee(b.id, 'test');
    const o = await emailNoShowCharge(b.id, r);
    ok('…the course charge was refunded since (booking still flagged): nothing sent', noShowChargedCents(r) === 2800 && back.refunded && o === 'charge_not_live' && mailsTo(b.golferEmail).length === 0, { back, o });
  }

  // ── Two overlapping hourly runs (final re-review; the reviewer's probe-race2): Stripe honours idempotency keys —
  //    a finished key replays the same PaymentIntent, a key still in flight is refused. Whatever the overlap, the
  //    "Total charged" figures across the golfer's emails add up to exactly what Stripe took, and no email states more.
  {
    const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
    const done = new Map<string, unknown>(); const inflight = new Set<string>();
    let replays = 0; let conflicts = 0;
    const created: { bookingId: string; amount: number }[] = [];
    st.paymentIntents.create = async (p: { amount: number; description?: string; metadata?: { bookingId?: string } }, o?: { idempotencyKey?: string }) => {
      const bookingId = p.metadata?.bookingId ?? /booking (\S+)/.exec(p.description ?? '')?.[1] ?? '?';
      const key = o?.idempotencyKey ?? `nokey${++n}`;
      if (done.has(key)) { replays++; return done.get(key); }
      if (inflight.has(key)) { conflicts++; throw new Error('idempotency_key_in_use (409)'); }
      inflight.add(key);
      await sleep(30);
      inflight.delete(key);
      const pi = { id: `pi_race_${++n}`, amount: p.amount, status: 'succeeded', created: Math.floor(Date.now() / 1000), latest_charge: `ch_${n}` };
      done.set(key, pi); created.push({ bookingId, amount: p.amount });
      return pi;
    };
    beforeCharge = null;
    const bad: unknown[] = [];
    let pairs = 0; let twoEmails = 0;
    const LAGS = [0, 10, 20, 28, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 42, 44, 46, 48, 50, 55, 60, 65, 70, 80, 100];
    for (const lagMs of LAGS) for (let rep = 0; rep < 2; rep++) {
      const b = await book();
      await markNoShow(b.id, { type: 'cron' }, { auto: true, endOfDay: true });
      const run = async (lag: number) => {
        await sleep(lag);
        if (!(await dueNoShowCharges(new Date())).includes(b.id)) return 'not due';
        return emailNoShowCharge(b.id, await chargeNoShow(b.id));
      };
      const [x, y] = await Promise.all([run(0), run(lagMs)]);
      pairs++;
      const took = created.filter(c => c.bookingId === b.id).reduce((s, c) => s + c.amount, 0);
      const told = mailsTo(b.golferEmail).map(e => Math.round(Number(/Total charged: \$([\d.]+)/.exec(e.text)?.[1] ?? 'NaN') * 100));
      if (told.length === 2) twoEmails++;
      if (took !== 2800 || told.reduce((s, v) => s + v, 0) !== took || told.some(v => !(v > 0) || v > took)) bad.push({ lagMs, took, told, x, y });
    }
    console.log(`      (${pairs} overlapping pairs; ${replays} replayed keys, ${conflicts} in-flight refusals, ${twoEmails} pairs split over two emails)`);
    ok(`two overlapping runs, ${pairs} pairs at ${LAGS.length} offsets: the emails’ totals add up to exactly what Stripe took ($28), none overstates`, bad.length === 0 && pairs === 52, bad.slice(0, 5));
    ok('…and the overlap was really exercised (Stripe replayed finished keys)', replays > 0, { replays, conflicts });
  }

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
