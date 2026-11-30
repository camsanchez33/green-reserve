// NS-MIDNIGHT (Cam 2026-11-30: "at midnight at the end of the day anyone who has not checked in or paid for that
// day is marked a no show and is charged that fee at midnight, and the course can mark someone as a no show and
// they will get charged that night as well, and they can only mark someone as a no show after their tee time, and
// it can only be charged the no show fee to match the terms the golfer agreed to"), plus NS-HEADSUP (Build, for
// Cam's approval): the 9pm email to the course. Real database, Stripe and Resend stubbed; the staff actions go
// through the real PATCH /api/operator/bookings handler.
// Run: npx tsx scripts/noshow-midnight-db-test.ts   (needs DATABASE_URL — a local Postgres, never prod)
import { readFileSync } from 'fs';
import { NextRequest } from 'next/server';

let jar: Record<string, string> = {};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers');
nextHeaders.cookies = async () => ({ get: (n: string) => (jar[n] ? { name: n, value: jar[n] } : undefined), getAll: () => [], has: (n: string) => n in jar, set: () => {} });
nextHeaders.headers = async () => new Headers({ 'user-agent': 'test-browser' });
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextServer = require('next/server');
nextServer.after = (task: unknown) => { void Promise.resolve(typeof task === 'function' ? (task as () => unknown)() : task).catch(() => {}); };

process.env.RESEND_API_KEY = 're_test_fake';
process.env.NEXT_PUBLIC_URL = 'https://greenreserve.test';
// Email stub: everything sent to Resend.
const mails: { to: string[]; subject: string; text: string; html: string }[] = [];
globalThis.fetch = (async (_u: unknown, init?: { body?: unknown }) => {
  const b = JSON.parse(String(init?.body ?? '{}'));
  mails.push({ to: Array.isArray(b.to) ? b.to : [b.to], subject: b.subject, text: b.text, html: b.html });
  return new Response(JSON.stringify({ id: `em_${mails.length}` }), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

import { prisma } from '../src/lib/prisma';
import { stripe } from '../src/lib/stripe';
import { signToken, signStaffToken } from '../src/lib/auth';
import { todayIn, addDaysStr } from '../src/lib/course-time';
import { markNoShow, dueDayEndNoShows, dueNoShowCharges, chargeNoShow, dayEndChargeList } from '../src/lib/no-show-fee';
import { sendNoShowHeadsUps, headsUpRecipients } from '../src/lib/no-show-heads-up';
import { describePolicy, policyFrom } from '../src/lib/cancel-policy';
import { CURRENT_TERMS_VERSION, NO_SHOW_DAY_END_TERMS_VERSION, SHOP_FEE_TERMS_VERSION, agreedToDayEndNoShow } from '../src/lib/terms';
import { PATCH } from '../src/app/api/operator/bookings/route';

// Stripe stub: every charge succeeds; each one is counted per booking.
let n = 0;
const charges: { bookingId: string; amount: number }[] = [];
const refunds: string[] = [];
const st = stripe as unknown as Record<string, Record<string, unknown>>;
st.paymentMethods.create = async () => ({ id: `pm_clone_${++n}` });
st.paymentIntents.create = async (p: { amount: number; description?: string }) => {
  const bookingId = /booking (\S+)/.exec(p.description ?? '')?.[1] ?? '?';
  charges.push({ bookingId, amount: p.amount });
  return { id: `pi_nsm_${++n}`, amount: p.amount, status: 'succeeded' };
};
st.refunds.create = async (p: { payment_intent: string }) => { refunds.push(p.payment_intent); return { id: `re_nsm_${++n}`, amount: 2500 }; };

const TAG = 'nsmidnight';
let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)?.slice(0, 500)}`); if (!c) failed++; };

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.memberCharge.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseMembership.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.paymentEvent.deleteMany({ where: { booking: { courseId: { in: ids } } } });
  await prisma.bookingEvent.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseEvent.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.blackout.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseStaff.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'noshow-headsup:' } } });
}

/** The cron's no-show steps, in its order (3b2 then 3c), at `now`. */
async function midnightRun(now: Date) {
  for (const id of await dueDayEndNoShows(now)) await markNoShow(id, { type: 'cron' }, { auto: true, endOfDay: true });
  for (const id of await dueNoShowCharges(now)) await chargeNoShow(id);
}
const chargedFor = (id: string) => charges.filter(c => c.bookingId === id);
const ledgerFor = (id: string) => prisma.moneyMove.findMany({ where: { bookingId: id, what: 'no_show_fee' } });

(async () => {
  if (/neon\.tech|greenreserve\.app/.test(process.env.DATABASE_URL ?? '')) { console.error('Refusing: DATABASE_URL looks like prod.'); process.exit(1); }
  await cleanup();
  const tz = 'UTC';
  const today = todayIn(tz);
  const yesterday = addDaysStr(today, -1);
  const tomorrow = addDaysStr(today, 1);
  const afterTonight = new Date(`${tomorrow}T00:30:00Z`); // the first run after tonight's midnight
  const ninePm = new Date(`${today}T21:30:00Z`);

  const op = await prisma.courseOperator.create({ data: { name: 'Owner', email: `${TAG}+owner@t.local`, password: 'x', emailVerified: true } });
  const mkCourse = (slug: string, o: Record<string, unknown> = {}) => prisma.course.create({ data: {
    name: `Midnight GC ${slug}`, slug: `${TAG}-${slug}`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '0', holes: 18, timezone: tz,
    noShowFeeCents: 2500, stripeAccountId: 'acct_test_nsm', stripeAccountActive: true, ...o } });
  const course = await mkCourse('a');
  const noFee = await mkCourse('nofee', { noShowFeeCents: 0 });

  let t = 0;
  const slot = async (courseId: string, date: string, time?: string, eventId: string | null = null) => prisma.teeTime.create({ data: {
    courseId, date, time: time ?? `${String(6 + Math.floor(t / 60)).padStart(2, '0')}:${String(t++ % 60).padStart(2, '0')}`,
    holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 4, playersBooked: 2, ...(eventId ? { eventId, status: 'blocked' } : {}) } });
  /** An online booking under the current terms, a $25 no-show fee and a card — override anything. */
  const book = async (date: string, o: Record<string, unknown> = {}, opts: { courseId?: string; time?: string; eventId?: string } = {}) => {
    const courseId = opts.courseId ?? course.id;
    const tt = await slot(courseId, date, opts.time, opts.eventId ?? null);
    return prisma.booking.create({ data: {
      teeTimeId: tt.id, courseId, golferName: `Golfer ${++n} Q`, golferEmail: `${TAG}+g${n}@t.local`, players: 2,
      greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 0, totalAmount: 10000, status: 'confirmed', paymentStatus: 'card_on_file', source: 'online',
      stripeCustomerId: 'cus_nsm', stripePaymentMethodId: 'pm_nsm', noShowFeeTotal: 2500, lateFeeTimingAtBooking: 'late_cancel',
      termsAcceptedAt: new Date(), termsVersion: CURRENT_TERMS_VERSION, ...o } });
  };

  // ── The terms snapshot ──
  ok('the current terms carry the end-of-day rule; v2026-11-29 and older do not; the shop-fee version does',
    CURRENT_TERMS_VERSION === NO_SHOW_DAY_END_TERMS_VERSION && agreedToDayEndNoShow(CURRENT_TERMS_VERSION) && agreedToDayEndNoShow(SHOP_FEE_TERMS_VERSION)
    && !agreedToDayEndNoShow('2026-11-29') && !agreedToDayEndNoShow('2026-08') && !agreedToDayEndNoShow(null) && !agreedToDayEndNoShow(''));

  // ── 1. A booking made under the new terms, never checked in: marked + charged its agreed fee at midnight, once ──
  const plain = await book(yesterday, { noShowFeeTotal: 3000 }); // agreed $30 at booking; the course charges $25 today
  ok('…not marked before its midnight', !(await dueDayEndNoShows(new Date(`${yesterday}T23:30:00Z`))).includes(plain.id));
  await midnightRun(new Date());
  const plainAfter = await prisma.booking.findUniqueOrThrow({ where: { id: plain.id } });
  const plainMark = await prisma.bookingEvent.findFirst({ where: { bookingId: plain.id, type: 'no_show_marked' } });
  ok('post-ship booking not checked in: marked a no-show by the cron at midnight', !!plainAfter.noShowAt && plainMark?.actorType === 'cron' && (plainMark?.metadata as { endOfDay?: boolean })?.endOfDay === true, plainMark);
  ok('…and charged the fee agreed at booking ($30, not the course’s $25 today), in the same run', chargedFor(plain.id).length === 1 && chargedFor(plain.id)[0].amount === 3000, chargedFor(plain.id));
  ok('…through recordMove (one ledger row, on the course’s account)', (await ledgerFor(plain.id)).length === 1 && (await ledgerFor(plain.id))[0].account === 'course');
  await midnightRun(new Date());
  await midnightRun(new Date(Date.now() + 3600_000));
  ok('…and never again: later runs charge nothing more', chargedFor(plain.id).length === 1 && (await ledgerFor(plain.id)).length === 1 && (await prisma.bookingEvent.count({ where: { bookingId: plain.id, type: 'no_show_marked' } })) === 1);

  // ── 2. Bookings made before the rule shipped keep their old terms ──
  const old = await book(yesterday, { termsVersion: '2026-11-29' });
  const noTerms = await book(yesterday, { termsVersion: null, termsAcceptedAt: null });
  await midnightRun(new Date());
  const oldAfter = await prisma.booking.findUniqueOrThrow({ where: { id: old.id } });
  ok('pre-ship booking (terms v2026-11-29): untouched — not marked, not charged', !oldAfter.noShowAt && chargedFor(old.id).length === 0);
  ok('an online booking with no recorded terms: untouched', !(await prisma.booking.findUniqueOrThrow({ where: { id: noTerms.id } })).noShowAt && chargedFor(noTerms.id).length === 0);

  // ── 3. Never marked ──
  const membership = await prisma.courseMembership.create({ data: { courseId: course.id } });
  const onAccountLine = await book(yesterday);
  await prisma.memberCharge.create({ data: { courseId: course.id, membershipId: membership.id, kind: 'round', amountCents: 10000, bookingId: onAccountLine.id } });
  const onAccount = await book(yesterday, { paymentStatus: 'on_account' });
  const ev = await prisma.courseEvent.create({ data: { courseId: course.id, name: 'Club Champ', date: yesterday, startTime: '08:00', holdFrom: '08:00', holdTo: '10:00' } });
  const eventEntry = await book(yesterday, {}, { eventId: ev.id });
  const calledOff = await book(yesterday, { status: 'cancelled', cancelledAt: new Date() });
  const closedDay = await book(addDaysStr(today, -2));
  await prisma.blackout.create({ data: { courseId: course.id, date: addDaysStr(today, -2), reason: 'Flooded' } });
  const checkedIn = await book(yesterday, { status: 'completed', checkedInAt: new Date(), paymentStatus: 'paid', paidAt: new Date() });
  const paid = await book(yesterday, { paymentStatus: 'paid', paidAt: new Date() }); // admin "Collect payment": paid, still confirmed
  const paidOffline = await book(yesterday, { paymentStatus: 'paid_offline', paidOffline: true, paidAt: new Date() });
  const cleared = await book(yesterday);
  await prisma.bookingEvent.create({ data: { bookingId: cleared.id, courseId: course.id, type: 'no_show_cleared', actorType: 'staff' } });
  const splitPaid = await book(yesterday, { splitFromId: plain.id, paymentStatus: 'paid', paidAt: new Date() });
  await midnightRun(new Date());
  for (const [label, b] of [['a round put on a member account (its MemberCharge line)', onAccountLine], ['a round on a member account (on_account)', onAccount], ['an event entry', eventEntry],
    ['a round the course called off (cancelled)', calledOff], ['a booking on a day the course closed', closedDay], ['a checked-in group', checkedIn], ['a paid round', paid],
    ['a round paid at the counter', paidOffline], ['a booking staff cleared ("Undo no-show")', cleared], ['a split part whose own payment is settled', splitPaid]] as const) {
    const after = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    ok(`never marked: ${label}`, !after.noShowAt && chargedFor(b.id).length === 0, { noShowAt: after.noShowAt, charges: chargedFor(b.id) });
  }

  // ── 4. No no-show fee: marked, never charged — not even GreenReserve's booking fee ──
  const free = await book(yesterday, { noShowFeeTotal: 0, accessFeeTotal: 300, paymentStatus: 'no_payment_method', stripeCustomerId: '', stripePaymentMethodId: '' }, { courseId: noFee.id });
  const freeCard = await book(yesterday, { noShowFeeTotal: 0, accessFeeTotal: 300, cancellationFeeTotal: 2000 }, { courseId: noFee.id }); // a late-cancel-only policy: a card, no no-show fee
  const walkIn = await book(yesterday, { source: 'walk_in', paymentStatus: 'manual', termsVersion: null, termsAcceptedAt: null, noShowFeeTotal: 0, stripeCustomerId: '', stripePaymentMethodId: '' });
  await midnightRun(new Date());
  await midnightRun(new Date(Date.now() + 3600_000));
  for (const [label, b] of [['a no-fee policy, no card', free], ['a policy with no no-show fee, card on file', freeCard], ['a walk-in the course entered', walkIn]] as const) {
    const after = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    const tried = await prisma.paymentEvent.count({ where: { bookingId: b.id } });
    ok(`no no-show fee — marked, never charged: ${label}`, !!after.noShowAt && chargedFor(b.id).length === 0 && tried === 0, { noShowAt: after.noShowAt, charges: chargedFor(b.id), tried });
  }
  ok('…and chargeNoShow itself refuses such a mark (a cancel reaching it charges nothing either)', (await chargeNoShow(freeCard.id)).courseFee.charged === false && chargedFor(freeCard.id).length === 0);

  // ── 5. Staff marking through the real route ──
  const ownerToken = await signToken({ operatorId: op.id, email: op.email, sv: 0 });
  const patch = async (body: Record<string, unknown>) => {
    jar = { gr_operator: ownerToken };
    const r = await PATCH(new NextRequest('http://localhost/api/operator/bookings', { method: 'PATCH', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
    return { status: r.status, body: await r.json() as Record<string, unknown> };
  };
  const later = await book(tomorrow, {}, { time: '10:00' });
  const early = await patch({ id: later.id, action: 'no_show' });
  ok('staff mark before the tee time → 409, nothing flagged', early.status === 409 && !(await prisma.booking.findUniqueOrThrow({ where: { id: later.id } })).noShowAt, early);

  const teedOff = await book(today, {}, { time: '00:00' });
  const marked = await patch({ id: teedOff.id, action: 'no_show' });
  ok('staff mark after the tee time → flagged, nothing charged yet', marked.status === 200 && chargedFor(teedOff.id).length === 0 && !!(await prisma.booking.findUniqueOrThrow({ where: { id: teedOff.id } })).noShowAt, marked);
  ok('…the toast says when: at midnight, and that Undo or a check-in before then cancels it', /taken at midnight if they still haven’t checked in — “Undo no-show” or checking them in before then cancels it/.test(String(marked.body.fee)), marked.body);
  const undone = await book(today, {}, { time: '00:01' });
  await patch({ id: undone.id, action: 'no_show' });
  const undo = await patch({ id: undone.id, action: 'still_coming' });
  const lateArrival = await book(today, {}, { time: '00:02' });
  await patch({ id: lateArrival.id, action: 'no_show' });
  await prisma.booking.update({ where: { id: lateArrival.id }, data: { noShowAt: null, checkedInAt: new Date(), status: 'completed', paymentStatus: 'paid', paidAt: new Date() } }); // what a late check-in leaves
  const unmarkedLate = await book(today, {}, { time: '00:03' });
  await prisma.booking.update({ where: { id: unmarkedLate.id }, data: { checkedInAt: new Date(), status: 'completed', paymentStatus: 'paid', paidAt: new Date() } });

  // ── 6. NS-HEADSUP at 9pm: exactly the groups midnight will charge, once ──
  const staffOk = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}+desk@t.local`, password: 'x', name: 'Desk', permissions: ['sheet.view', 'sheet.no_show'], permissionsSetAt: new Date() } });
  await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}+starter@t.local`, password: 'x', name: 'Starter', permissions: ['sheet.view'], permissionsSetAt: new Date() } });
  await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}+gone@t.local`, password: 'x', name: 'Gone', permissions: ['sheet.view', 'sheet.no_show'], permissionsSetAt: new Date(), active: false } });
  const todayOpen = await book(today, { golferName: 'Open Tonight' }, { time: '15:00' });
  const todayFree = await book(today, { noShowFeeTotal: 0 }, { time: '15:10' });
  const todayOld = await book(today, { termsVersion: '2026-11-29' }, { time: '15:20' });
  const recipients = await headsUpRecipients(course.id);
  ok('heads-up goes to the owner and active staff who mark no-shows — not a starter without it, not a disabled login', recipients.length === 2 && recipients[0] === op.email && recipients[1] === staffOk.email, recipients);
  const list = (await dayEndChargeList(course.id, today)).map(g => g.bookingId).sort();
  const expect = [todayOpen.id, teedOff.id].sort();
  ok('the list is exactly the groups midnight will charge (open under the new terms + staff-marked; not undone, checked in, no-fee or pre-ship)', JSON.stringify(list) === JSON.stringify(expect), { list, expect });
  mails.length = 0;
  ok('…nothing before 9pm course time', (await sendNoShowHeadsUps(new Date(`${today}T20:30:00Z`))).sent === 0 && mails.length === 0);
  const r1 = await sendNoShowHeadsUps(ninePm);
  const r2 = await sendNoShowHeadsUps(new Date(ninePm.getTime() + 3600_000));
  const ours = mails.filter(m => m.to.includes(op.email));
  ok('…one email at 9pm, and only one for the day', r1.sent >= 1 && ours.length === 1, { r1, r2, n: ours.length });
  const m = ours[0];
  ok('…it names those groups (and no others) and links the tee sheet for that date', !!m && m.text.includes('Open Tonight') && m.text.includes(teedOff.golferName) && !m.text.includes(todayFree.golferName) && !m.text.includes(todayOld.golferName)
    && !m.text.includes(undone.golferName) && !m.text.includes(lateArrival.golferName) && m.text.includes(`/dashboard?date=${today}`) && /2 groups will be charged a no-show fee at midnight/.test(m.subject), m && { s: m.subject, t: m.text.slice(0, 800) });
  ok('…sent to the owner and the desk login together', !!m && m.to.length === 2 && m.to.includes(staffOk.email));
  ok('no email for a course with nothing to charge tonight', !mails.some(x => x.text.includes(noFee.name)));

  // ── 7. Midnight: staff mark charged; undo and late check-in charge nothing ──
  await midnightRun(afterTonight);
  ok('staff mark after the tee time → charged at midnight, once', chargedFor(teedOff.id).length === 1 && chargedFor(teedOff.id)[0].amount === 2500);
  ok('undo before midnight → no charge, and the end-of-day run does not re-mark it', undo.status === 200 && chargedFor(undone.id).length === 0 && !(await prisma.booking.findUniqueOrThrow({ where: { id: undone.id } })).noShowAt);
  ok('late check-in before midnight → no charge', chargedFor(lateArrival.id).length === 0 && chargedFor(unmarkedLate.id).length === 0);
  ok('the open group from the heads-up is charged at midnight', chargedFor(todayOpen.id).length === 1 && !!(await prisma.booking.findUniqueOrThrow({ where: { id: todayOpen.id } })).noShowAt);
  ok('…the no-fee one is marked only; the pre-ship one is untouched', chargedFor(todayFree.id).length === 0 && !!(await prisma.booking.findUniqueOrThrow({ where: { id: todayFree.id } })).noShowAt
    && !(await prisma.booking.findUniqueOrThrow({ where: { id: todayOld.id } })).noShowAt);
  // Undo after midnight refunds the charge, and the rule never marks it again.
  const undoAfter = await patch({ id: teedOff.id, action: 'still_coming' });
  await midnightRun(new Date(afterTonight.getTime() + 3600_000));
  ok('undo after midnight → refunded (recordMove out), never re-marked or charged again', undoAfter.status === 200 && refunds.length >= 1
    && (await prisma.moneyMove.count({ where: { bookingId: teedOff.id, what: 'no_show_fee', direction: 'out' } })) === 1 && chargedFor(teedOff.id).length === 1
    && !(await prisma.booking.findUniqueOrThrow({ where: { id: teedOff.id } })).noShowAt);

  // ── 8. describePolicy wording (the only golfer-facing source) ──
  const withFee = describePolicy(policyFrom({ noShowFeeCents: 2500 })).lines;
  const eodLine = 'A group that hasn’t checked in or paid by the end of its day counts as a no-show and is charged the no-show fee at midnight (course time). A late group checked in before then isn’t charged.';
  ok('describePolicy states the rule plainly for a policy with a no-show fee', withFee.includes(eodLine), withFee);
  const lateOrNoShow = describePolicy(policyFrom({ lateCancellationFeeCents: 2000, lateFeeTiming: 'late_cancel_or_no_show' })).lines;
  ok('…under "cancel late or don’t show" it names "the fee" (the late fee is the no-show charge)', lateOrNoShow.some(l => l.startsWith('A group that hasn’t checked in or paid by the end of its day counts as a no-show and is charged the fee at midnight')), lateOrNoShow);
  const auto = describePolicy(policyFrom({ noShowFeeCents: 2500, autoNoShowMinutes: 30 })).lines;
  ok('…the per-course "N minutes after tee time" option still reads, beside it', auto.includes('A group not checked in 30 minutes after its tee time counts as a no-show.') && auto.includes(eodLine));
  const none = describePolicy(policyFrom({})).lines.join(' ');
  ok('…and says nothing of it when nothing is charged for a no-show', !/end of its day/.test(none), none);

  // ── 9. Source pins ──
  const cron = readFileSync('src/app/api/cron/hourly/route.ts', 'utf8');
  ok('the hourly cron marks (3b2) before it charges (3c), and sends the heads-up', cron.indexOf('dueDayEndNoShows(now)') > cron.indexOf('dueAutoNoShows(now)') && cron.indexOf('dueDayEndNoShows(now)') < cron.indexOf('dueNoShowCharges(now)')
    && cron.includes("{ auto: true, endOfDay: true }") && cron.includes('await sendNoShowHeadsUps(now)'));
  const terms = readFileSync('src/app/terms/page.tsx', 'utf8');
  ok('/terms section 4 states the end-of-day rule', terms.includes('not checked in and not paid by the end of its day (midnight at the course) counts as a no-show'));

  await cleanup();
  console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
  await prisma.$disconnect();
  process.exit(failed === 0 ? 0 : 1);
})().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });
