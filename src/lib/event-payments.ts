// W2-9b (Cam 2026-10-22: "completely up to the courses on how to handle/charge
// money … deposits need flexibility"; refunds "up to courses … we just have to be
// able to accommodate that"). Money toward an event: any amount, any number of
// payments, each either taken at the course (recorded — cash, check, the
// course's own card machine; no charge here, no GreenReserve fee, like
// paid_offline) or a pay link the organizer opens on their own phone, which is
// a direct charge on the course's Stripe account.
//
// A pay link is the walk-up sale machine (lib/shop-sales.ts), every write
// conditional on the status it expects:
//   open ──(card claimed)──▶ paying ──(charged)──▶ paid
//                              └──(declined)──▶ open
//   open ──(void / paid another way)──▶ void / paid
// ONE PaymentIntent per payment (idempotency key per payment), so a retry, a
// second tab or a reclaimed stale claim can never charge twice. Void and
// "paid another way" cancel that intent first.
//
// Refunds: reserved on the payment first (refundedCents, conditional on what is
// left), then Stripe is asked with the refund row's id as the idempotency key
// and in its metadata. A definite Stripe refusal gives the reservation back; an
// unsure answer keeps it pending, and "Try again" first looks for a refund
// already carrying that id (the key alone expires after 24 hours).
import { randomUUID } from 'crypto';
import Stripe from 'stripe';
import { prisma } from './prisma';
import { stripe, refundOnConnectedAccount } from './stripe';
import { ACCESS_FEE_CENTS, EVENT_FEE_ON } from './booking-fees';
import { recordMove } from './money-ledger';
import { cashRefused } from '@/lib/takes-cash';
import { eventTermsText, hasTerms, eventTermsLive } from './event-terms';
import { placeNewPlayersSafe } from './event-groups';
import { isSetupBill, SETUP_BILL_BY, STAFF_VOID_NOTE, setupBillCancelled, organizerBillHeadcount, depositCentsOf, type BillPlan } from './event-shared';

/** LEDGER-1: a payment taken at the course is cash, or another way the course took it (a check, its own card machine). */
const ledgerMethod = (m: string) => (m === 'cash' ? 'cash' : 'other') as 'cash' | 'other';

/** LEDGER-1: a paid event payment, on the ledger once (a card payment by its PaymentIntent). */
async function ledgerPaid(paymentId: string, actor: string, drawer = '') {
  const p = await prisma.courseEventPayment.findUnique({ where: { id: paymentId }, select: { courseId: true, amountCents: true, feeCents: true, method: true, paymentIntentId: true, status: true } });
  if (!p || p.status !== 'paid') return;
  const card = p.method === 'link';
  await recordMove({ courseId: p.courseId, what: 'event', direction: 'in', method: card ? 'card' : ledgerMethod(p.method), account: 'course', amountCents: card ? p.amountCents + p.feeCents : p.amountCents, platformFeeCents: card ? p.feeCents : 0, stripeId: card ? p.paymentIntentId || null : null, eventPaymentId: paymentId, actor, drawer: p.method === 'cash' ? drawer : '' });
}

export const MAX_EVENT_PAYMENT_CENTS = 10_000_000; // $100,000 — a typo guard
export const STALE_CHARGE_MS = 10 * 60 * 1000;
export const PAY_KINDS = ['deposit', 'balance', 'other', 'player'] as const;
export const COURSE_METHODS = ['cash', 'check', 'card_counter', 'other'] as const;
export const METHOD_LABEL: Record<string, string> = { link: 'Pay link', cash: 'Cash', check: 'Check', card_counter: 'Card at the course', other: 'Other' };

type Result<T> = { ok: true; value: T } | { ok: false; status: number; error: string };
const fail = (status: number, error: string) => ({ ok: false as const, status, error });
const str = (v: unknown, max: number) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);

/** Dollars typed by staff → cents; null if not a positive amount within the guard. */
export function toCents(v: unknown): number | null {
  const n = Number(String(v ?? '').replace(/[$,\s]/g, ''));
  if (!Number.isFinite(n) || n <= 0) return null;
  const c = Math.round(n * 100);
  return c > 0 && c <= MAX_EVENT_PAYMENT_CENTS ? c : null;
}

/** GreenReserve's fee on an online payment, while EVENT_FEE_ON: $1.50 × players on a balance, $1.50 on a player's own payment. */
export function eventFeeFor(kind: string, headcount: number | null, on: boolean = EVENT_FEE_ON): number {
  if (!on) return 0;
  if (kind === 'player') return ACCESS_FEE_CENTS;
  return kind === 'balance' && headcount && headcount > 0 ? headcount * ACCESS_FEE_CENTS : 0;
}

/**
 * Pure: where an event's money stands. Only paid payments count; refunds come off.
 * Until a balance confirms the headcount, an organizer's guarantee is the floor:
 * the higher of the guarantee and the players on the list (Cam 2026-10-24).
 */
export function eventMoney(e: { pricePerPlayerCents: number; finalHeadcount: number | null; players: number; entrants: number; payer?: string; guaranteedPlayers?: number | null },
  payments: { status: string; amountCents: number; refundedCents: number }[]) {
  const guaranteed = e.payer !== 'players' ? e.guaranteedPlayers ?? null : null;
  // #751 (Cam 2026-12-13): when the organizer pays, the bill is for the players expected (or the guarantee), growing
  // only past it with the list (organizerBillHeadcount), so "owed" here matches the bill setup made.
  const headcount = e.finalHeadcount ?? (e.payer === 'organizer' ? organizerBillHeadcount(e, e.entrants)
    : guaranteed != null ? Math.max(guaranteed, e.entrants) : (e.entrants || e.players));
  const totalCents = e.pricePerPlayerCents * headcount;
  const paidCents = payments.filter(p => p.status === 'paid').reduce((n, p) => n + p.amountCents, 0);
  const refundedCents = payments.filter(p => p.status === 'paid').reduce((n, p) => n + p.refundedCents, 0);
  const openCents = payments.filter(p => p.status === 'open' || p.status === 'paying').reduce((n, p) => n + p.amountCents, 0);
  return { headcount, headcountConfirmed: e.finalHeadcount != null, totalCents, paidCents, refundedCents, keptCents: paidCents - refundedCents, openCents, owedCents: Math.max(0, totalCents - (paidCents - refundedCents)) };
}

async function eventOf(courseId: string, eventId: string) {
  return prisma.courseEvent.findFirst({ where: { id: eventId, courseId }, include: { _count: { select: { entrants: true } } } });
}

/**
 * W2-9c: a payment for one player on the event's list. The player must be on
 * THIS event; their name and contact fill in what staff left blank.
 */
async function playerOf(eventId: string, playerId: unknown) {
  if (playerId == null || playerId === '') return { player: null };
  const player = await prisma.courseEventPlayer.findFirst({ where: { id: String(playerId), eventId } });
  return player ? { player } : { error: fail(404, 'That player isn\u2019t on this event any more — refresh the page.') };
}

/**
 * W2-9d: a player's own payments — their own, plus their sign-up group's (one
 * charge paid by whoever signed the group up covers everyone in it).
 */
export function playerPaymentsWhere(eventId: string, player: { id: string; groupKey: string }) {
  return { eventId, OR: [{ playerId: player.id }, ...(player.groupKey ? [{ groupKey: player.groupKey }] : [])] };
}

/** The organizer's payments (their bill): not a player's own, not a sign-up's. A removed player's payment keeps kind 'player'. */
export const ORGANIZER_PAYMENT = { playerId: null, groupKey: '', kind: { not: 'player' } };

/** W2-9d: how long a paying-now sign-up keeps its spots while they pay. */
export const HOLD_MINUTES = 30;

/**
 * W2-9d: a sign-up group's hold, checked before their card is charged. Null =
 * fine to charge (still held and in time, or already on the list).
 */
export async function holdProblem(groupKey: string, now: Date = new Date()): Promise<string | null> {
  if (!groupKey) return null;
  const ps = await prisma.courseEventPlayer.findMany({ where: { groupKey }, select: { status: true, holdUntil: true } });
  if (!ps.length) return 'The course took this sign-up off the list — ask them about it.';
  if (ps.every(p => p.status === 'in')) return null;
  if (ps.some(p => p.status === 'waitlist')) return 'You\u2019re on the waiting list — the course will be in touch if a spot opens.';
  if (ps.some(p => p.status === 'held' && p.holdUntil && p.holdUntil > now)) return null;
  return `Your ${HOLD_MINUTES}-minute hold ran out, so the spots went back. Sign up again if there\u2019s still room.`;
}

/** W2-9d: a sign-up group's payment went through — they're on the list (even if the hold had just run out: the money is taken). */
async function confirmGroupOf(paymentId: string) {
  const p = await prisma.courseEventPayment.findUnique({ where: { id: paymentId }, select: { groupKey: true, status: true } });
  if (!p?.groupKey || p.status !== 'paid') return;
  await prisma.courseEventPlayer.updateMany({ where: { groupKey: p.groupKey, status: { in: ['held', 'lapsed'] } }, data: { status: 'in', holdUntil: null } });
  // #751: on the list now, so into a group. Never stands in the way of the payment: one try that waits at most 2 seconds
  // for the event; if it fails it is logged, and the next placement on the event (or staff opening it) places them.
  try {
    const placed = await prisma.courseEventPlayer.findMany({ where: { groupKey: p.groupKey, status: 'in', groupNo: null }, select: { id: true, eventId: true } });
    if (placed.length) await placeNewPlayersSafe(placed[0].eventId, placed.map(x => x.id), { attempts: 1 });
  } catch (err) {
    console.error(JSON.stringify({ ev: 'event_groups.place_paid.fail', paymentId, error: err instanceof Error ? err.message : String(err) }));
  }
}

/** Pure: where one player's own payments stand. */
export function playerPayState(payments: { status: string; amountCents: number; refundedCents: number }[]): 'paid' | 'sent' | 'none' {
  if (payments.some(p => p.status === 'paid' && p.amountCents > p.refundedCents)) return 'paid';
  if (payments.some(p => p.status === 'open' || p.status === 'paying')) return 'sent';
  return 'none';
}

/** A payment taken at the course: recorded as paid, nothing charged here. */
/** Part 4b: `drawer` is the register taking cash (lib/register-drawer; '' = the course's). */
/** #751: money from the organizer while setup's bill is waiting cancels that bill first (refused if it can't be: they may be
 *  paying it right now), then setup's bill is made again for what's left (`bill`), so the organizer is never billed past the total. */
export async function recordCoursePayment(courseId: string, eventId: string, input: Record<string, unknown>, actor: string, drawer = ''): Promise<Result<{ id: string; bill?: SetupBill | null; billError?: string }>> {
  const event = await eventOf(courseId, eventId);
  if (!event) return fail(404, 'Event not found.');
  const amountCents = toCents(input.amount);
  if (!amountCents) return fail(400, 'Enter the amount taken (up to $100,000).');
  const method = (COURSE_METHODS as readonly string[]).includes(String(input.method)) ? String(input.method) : null;
  if (!method) return fail(400, 'Say how it was paid.');
  if (method === 'cash') { const off = await cashRefused(courseId, drawer); if (off) return fail(409, off); } // Takes cash off (part 4b: or a card-only counter)
  const who = await playerOf(eventId, input.playerId);
  if (who.error) return who.error;
  const player = who.player;
  const kind = player ? 'player' : (PAY_KINDS as readonly string[]).includes(String(input.kind)) && input.kind !== 'player' ? String(input.kind) : 'other';
  // Revamp 3 fix 10 (Cam 2026-10-29): a captain pays at the course for their whole sign-up.
  // The payment carries the sign-up's groupKey, so it covers every player in it (playerPaymentsWhere).
  const forGroup = !!player && input.forGroup === true && !!player.groupKey;
  const team = forGroup ? await prisma.courseEventPlayer.findMany({ where: { eventId, groupKey: player!.groupKey, status: 'in' }, select: { id: true, name: true, groupKey: true }, orderBy: { sortOrder: 'asc' } }) : [];
  const data = {
    eventId, courseId, kind, playerId: player?.id ?? null, ...(forGroup ? { groupKey: player!.groupKey } : {}),
    label: str(input.label, 80) || (player ? (forGroup ? `${player.name} — entry for ${team.length}` : `${player.name} — entry`) : kind === 'deposit' ? 'Deposit' : kind === 'balance' ? 'Balance' : 'Payment'),
    amountCents, method, status: 'paid', paidAt: new Date(),
    payerName: str(input.payerName, 120) || player?.name || '', note: str(input.note, 300), createdBy: actor,
  };
  if (!player) {
    // A pay link staff sent is checked first, so a refusal leaves setup's bill as it was (checked again under the lock).
    const staffLink = await prisma.courseEventPayment.findFirst({ where: { ...ORGANIZER_PAYMENT, eventId, courseId, status: { in: ['open', 'paying'] }, NOT: { createdBy: { endsWith: SETUP_BILL_BY } } }, select: { status: true } });
    if (staffLink) return fail(409, organizerLinkOut(staffLink.status));
    // Setup's bill (#751) is cancelled before the money is recorded, so the organizer can't also pay it by card.
    const setup = await prisma.courseEventPayment.findFirst({ where: { ...ORGANIZER_PAYMENT, eventId, courseId, status: { in: ['open', 'paying'] }, createdBy: { endsWith: SETUP_BILL_BY } } });
    if (setup) {
      const v = await settleOpenPayment(courseId, setup.id, 'void');
      if (!v.ok) return fail(409, `The organizer’s bill from setup couldn’t be cancelled, so nothing was recorded: ${v.error}`);
    }
    // Under the event's lock, as the organizer's links are made: a bill setup made again meanwhile is never left beside it.
    const p = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "CourseEvent" WHERE id = ${eventId} FOR UPDATE`;
      const open = await tx.courseEventPayment.findMany({ where: { ...ORGANIZER_PAYMENT, eventId, status: { in: ['open', 'paying'] } }, select: { createdBy: true, status: true } });
      if (open.some(isSetupBill)) return 'again' as const;
      // A pay link staff sent the organizer is still out (#751 security review): as for a player, the money is recorded
      // by marking that link paid, so the organizer can't also pay it by card.
      if (open.length) return { link: open[0].status };
      return tx.courseEventPayment.create({ data });
    });
    if (p === 'again') return fail(409, 'The organizer’s bill from setup was just made again — refresh, cancel it, and record the payment.');
    if ('link' in p) return fail(409, organizerLinkOut(p.link));
    await ledgerPaid(p.id, 'staff', drawer);
    if (!setup) return { ok: true, value: { id: p.id } };
    // Setup's bill again, for what's left: the whole of it (one payment), or the deposit less what was just taken.
    const plan: BillPlan = setup.kind === 'deposit' ? { kind: 'deposit', cents: setup.amountCents - amountCents } : { kind: 'one' };
    const b = await organizerBillAtSave(courseId, eventId, actor, { plan, owned: true });
    return { ok: true, value: { id: p.id, bill: b.ok ? b.value : null, billError: b.ok ? '' : b.error } };
  }
  // A player's own payment: under the same lock as sending them a link, and
  // never alongside one that is paid, being paid, or still open — so cash at
  // the counter and their card can't both land.
  // For a whole sign-up, every player in it is checked the same way (locked in id order).
  const covered = forGroup ? team : [player];
  const r = await prisma.$transaction(async tx => {
    // The event first, then its players (#751): the order placement and staff moves take them in, so none can deadlock.
    await tx.$queryRaw`SELECT id FROM "CourseEvent" WHERE id = ${eventId} FOR SHARE`;
    for (const p of [...covered].sort((a, b) => a.id.localeCompare(b.id))) await tx.$queryRaw`SELECT id FROM "CourseEventPlayer" WHERE id = ${p.id} FOR UPDATE`;
    // Their name read again under the lock, so an edit made meanwhile is what the payment carries (audit 2026-12-11).
    const cur = await tx.courseEventPlayer.findFirst({ where: { id: player.id, eventId }, select: { name: true } });
    if (!cur) return { gone: true as const };
    const fresh = cur.name === player.name ? data : {
      ...data,
      label: str(input.label, 80) || (forGroup ? `${cur.name} — entry for ${team.length}` : `${cur.name} — entry`),
      payerName: str(input.payerName, 120) || cur.name,
    };
    for (const p of covered) {
      const theirs = await tx.courseEventPayment.findMany({ where: playerPaymentsWhere(eventId, { id: p.id, groupKey: p.groupKey }), select: { status: true, amountCents: true, refundedCents: true } });
      if (theirs.some(x => x.status === 'paying')) return { stop: 'paying' as const, name: p.name };
      const state = playerPayState(theirs);
      if (state !== 'none') return { stop: state, name: p.name };
    }
    return { made: await tx.courseEventPayment.create({ data: fresh }) };
  });
  if ('gone' in r) return fail(404, 'That player isn\u2019t on this event any more — refresh the page.');
  if ('stop' in r) {
    if (r.stop === 'paying') return fail(409, `${r.name} is paying their link right now — wait a moment and refresh.`);
    if (r.stop === 'paid') return fail(409, `${r.name} has already paid.`);
    return fail(409, `${r.name} has a pay link — mark that link paid instead, so they can\u2019t pay twice.`);
  }
  await ledgerPaid(r.made.id, 'staff', drawer);
  return { ok: true, value: { id: r.made.id } };
}

/** Refused by createPayLink's `organizerBill` option: the organizer already has a bill waiting (open or being paid). */
export const BILL_EXISTS = 'The organizer already has a bill on this event.';
/**
 * GreenReserve's fee on an organizer's balance, less the fee already paid on their earlier balances (Cam 2026-12-17: the
 * $1.50/player fee rides on the balance, once per player). A refund leaves the fee where it is (the PaymentIntent's
 * application fee isn't refunded), so a refunded balance still counts; one paid another way carries none (feeCents 0).
 */
export function feeStillDue(feeCents: number, paidBalances: { feeCents: number }[]): number {
  return Math.max(0, feeCents - paidBalances.reduce((n, b) => n + b.feeCents, 0));
}

/** Refused when money from the organizer is recorded while a pay link staff sent them is out (#751 security review). */
const organizerLinkOut = (status: string) => status === 'paying'
  ? 'The organizer is paying their link right now — wait a moment and refresh.'
  : 'The organizer has a pay link waiting — mark that link paid instead, or cancel it first, so they can’t pay twice.';

/** Refused when staff send the organizer a balance while another balance is still waiting (#751 security review). */
export const BALANCE_OPEN = 'The organizer already has a balance waiting to be paid. Send that one again, or cancel it first.';

/** Refused by createPayLink's `organizerBill`: under the event's lock, the organizer turned out to owe nothing more. */
export const NOTHING_LEFT = 'The organizer owes nothing more on this event.';
/** Refused by createPayLink's `organizerBill`: staff cancelled setup's bill on the Payments tab (#768); a new one comes only from there. */
export const STAFF_CANCELLED = 'Staff cancelled the organizer’s bill. Send a new one from the Payments tab.';
const TOO_BIG = 'The bill comes to more than $100,000, the most one pay link can take. Send it in parts from the Payments tab.';

/**
 * #751: setup's bill as the event, its list and its payments stand: the headcount (Cam's rule, organizerBillHeadcount),
 * the whole bill, what's left beyond what's kept, and what `plan` bills now (all that's left, or the deposit up to it).
 * createPayLink works it out again under the event's lock when it makes the bill.
 */
export function setupBillFigures(e: { pricePerPlayerCents: number; players: number; guaranteedPlayers?: number | null; finalHeadcount?: number | null }, entrants: number,
  pays: { status: string; amountCents: number; refundedCents: number }[], plan: BillPlan) {
  // A headcount confirmed on a balance still wins, as in eventMoney(), so the bill and "owed" never differ.
  const headcount = e.finalHeadcount ?? organizerBillHeadcount(e, entrants);
  const totalCents = e.pricePerPlayerCents * headcount;
  const keptCents = pays.filter(p => p.status === 'paid').reduce((n, p) => n + p.amountCents - p.refundedCents, 0);
  const leftCents = Math.max(0, totalCents - keptCents);
  const deposit = depositCentsOf(plan, totalCents);
  // A deposit that would cover all that's left is the balance (#751 review): it finishes the bill, so it carries the fee.
  const kind = plan.kind === 'deposit' && deposit < leftCents ? 'deposit' as const : 'balance' as const;
  return { headcount, totalCents, leftCents, deposit, kind, amountCents: kind === 'deposit' ? deposit : leftCents };
}

/** Refused when staff send the organizer a link while setup's bill is still waiting (#751): never two bills at once. */
export const setupBillOpen = (cents: number) =>
  `The organizer’s bill from setup ($${(cents / 100).toFixed(2)}) is still waiting to be paid. Cancel it first, so they never get two bills.`;

/** A pay link for the organizer: any amount the course chooses; a balance confirms the headcount. */
/** `expectEmail` (the players' pay page): the player must still have the email typed there once locked, or no link is made (404). */
/** `organizerBill` (event setup's bill, #751): made only when the organizer has no link waiting, checked under the event's lock (409 BILL_EXISTS),
 *  and it never confirms the headcount (setup bills the players expected; the guarantee still counts). Any other organizer
 *  link is refused while setup's bill is waiting (409). */
export async function createPayLink(courseId: string, eventId: string, input: Record<string, unknown>, actor: string, opts: { expectEmail?: string; organizerBill?: BillPlan } = {}): Promise<Result<{ id: string; payToken: string; amountCents: number; feeCents: number; label: string }>> {
  const event = await eventOf(courseId, eventId);
  if (!event) return fail(404, 'Event not found.');
  if (event.status !== 'planned') return fail(409, 'This event was cancelled.');
  // Event setup, simpler (Cam 2026-12-02): payments are offered, never forced — with them off there are no pay links.
  if (!event.paymentsOn) return fail(409, 'Payments are off for this event. Turn them on under Change details to send a pay link.');
  const who = await playerOf(eventId, input.playerId);
  if (who.error) return who.error;
  const player = who.player;
  let kind = player ? 'player' : (PAY_KINDS as readonly string[]).includes(String(input.kind)) && input.kind !== 'player' ? String(input.kind) : 'other';
  let headcount: number | null = null;
  if (kind === 'balance' && !opts.organizerBill) {
    const h = Number(input.headcount);
    if (!Number.isInteger(h) || h < 1 || h > 1000) return fail(400, 'Confirm the final headcount (1 to 1,000).');
    headcount = h;
  }
  let amountCents = toCents(input.amount) ?? 0;
  if (!amountCents && !opts.organizerBill) return fail(400, 'Enter the amount (up to $100,000).');
  const badEmail = (e: string) => !!e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
  if (badEmail((str(input.payerEmail, 200) || player?.email || '').toLowerCase())) return fail(400, 'That email doesn’t look right.');
  let feeCents = eventFeeFor(kind, headcount);
  let billLabel = '';
  const payToken = randomUUID();
  const p = await prisma.$transaction(async tx => {
    // The player's name and contact are read again under their row lock, so an edit made while this request was
    // on its way (staff, or the organizer's link) is what the link carries (audit 2026-12-11).
    let cur: typeof player = null;
    if (player) {
      // One live link per player. The player's row is locked while we check and
      // create, so two sends at once can't both make a link. The event is taken first (#751), the order placement
      // and staff moves take them in: the payment row needs the event (its key) anyway, so the other way round two
      // could each wait on the other.
      await tx.$queryRaw`SELECT id FROM "CourseEvent" WHERE id = ${eventId} FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM "CourseEventPlayer" WHERE id = ${player.id} FOR UPDATE`;
      cur = await tx.courseEventPlayer.findFirst({ where: { id: player.id, eventId } });
      if (!cur) return 'gone' as const;
      if (opts.expectEmail !== undefined && (cur.email ?? '').toLowerCase() !== opts.expectEmail) return 'gone' as const;
      const theirs = await tx.courseEventPayment.findMany({ where: playerPaymentsWhere(eventId, cur), select: { status: true, amountCents: true, refundedCents: true } });
      const state = playerPayState(theirs);
      if (state !== 'none') return { stop: state, name: cur.name };
    } else {
      // The organizer's links are made one at a time per event (#751), so setup's bill is checked and made under this
      // lock and a second save, or a link staff send at the same moment, can never leave the organizer two bills.
      await tx.$queryRaw`SELECT id FROM "CourseEvent" WHERE id = ${eventId} FOR UPDATE`;
      const waiting = await tx.courseEventPayment.findMany({ where: { ...ORGANIZER_PAYMENT, eventId, status: { in: ['open', 'paying'] } }, select: { createdBy: true, amountCents: true, kind: true } });
      if (opts.organizerBill && waiting.length) return 'bill_exists' as const;
      // One balance at a time (#751 security review): a second while one is waiting could be paid as well, the course's
      // amount and GreenReserve's fee twice. Staff cancel the first (or send it again) instead.
      if (!opts.organizerBill && kind === 'balance' && waiting.some(w => w.kind === 'balance')) return 'balance_open' as const;
      const setup = waiting.find(isSetupBill);
      if (!opts.organizerBill && setup) return { setupOpen: setup.amountCents };
      if (opts.organizerBill) {
        // Setup's bill is worked out here, under the event's lock, from the event, its list and its payments as they
        // are now: money recorded a moment ago (a check, cash) is counted, so the organizer is never billed past the total.
        const ev = await tx.courseEvent.findUniqueOrThrow({ where: { id: eventId }, select: { pricePerPlayerCents: true, players: true, guaranteedPlayers: true, finalHeadcount: true } });
        const entrants = await tx.courseEventPlayer.count({ where: { eventId, status: 'in' } });
        const pays = await tx.courseEventPayment.findMany({ where: { eventId, courseId }, orderBy: { createdAt: 'asc' },
          select: { status: true, amountCents: true, refundedCents: true, playerId: true, groupKey: true, kind: true, createdBy: true, note: true } });
        // Staff cancelled setup's bill on the Payments tab, maybe at this same moment (#768): a save never makes it again.
        if (setupBillCancelled(pays)) return 'staff_cancelled' as const;
        const fig = setupBillFigures(ev, entrants, pays, opts.organizerBill);
        if (fig.amountCents <= 0) return 'nothing_left' as const;
        if (fig.amountCents > MAX_EVENT_PAYMENT_CENTS) return 'too_big' as const;
        amountCents = fig.amountCents;
        kind = fig.kind;
        headcount = fig.kind === 'balance' ? fig.headcount : null;
        feeCents = eventFeeFor(kind, headcount);
        billLabel = fig.kind === 'deposit' ? 'Deposit' : `Bill for ${fig.headcount} player${fig.headcount === 1 ? '' : 's'}`;
      }
      if (kind === 'balance' && feeCents > 0) {
        // GreenReserve's fee is per player once (Cam 2026-12-17: the fee rides on the balance): a later balance for more
        // players carries only the fee for the players not already paid for on an earlier balance.
        const before = await tx.courseEventPayment.findMany({ where: { ...ORGANIZER_PAYMENT, eventId, kind: 'balance', status: 'paid' }, select: { feeCents: true } });
        feeCents = feeStillDue(feeCents, before);
      }
    }
    const payerEmail = (str(input.payerEmail, 200) || cur?.email || '').toLowerCase();
    if (badEmail(payerEmail)) return 'bad_email' as const;
    const label = billLabel || str(input.label, 80) || (cur ? `${cur.name} — entry` : kind === 'deposit' ? 'Deposit' : kind === 'balance' ? `Balance for ${headcount} player${headcount === 1 ? '' : 's'}` : 'Payment');
    if (headcount != null && !opts.organizerBill) await tx.courseEvent.update({ where: { id: eventId }, data: { finalHeadcount: headcount } });
    return tx.courseEventPayment.create({
      data: {
        eventId, courseId, kind, label, amountCents, feeCents, method: 'link', status: 'open', payToken, headcount, playerId: cur?.id ?? null,
        payerName: str(input.payerName, 120) || cur?.name || '', payerEmail, payerPhone: str(input.payerPhone, 40) || cur?.phone || '', note: str(input.note, 300), createdBy: actor,
      },
    });
  });
  if (p === 'gone') return fail(404, 'That player isn\u2019t on this event any more — refresh the page.');
  if (p === 'bad_email') return fail(400, 'That email doesn’t look right.');
  if (p === 'bill_exists') return fail(409, BILL_EXISTS);
  if (p === 'balance_open') return fail(409, BALANCE_OPEN);
  if (p === 'nothing_left') return fail(409, NOTHING_LEFT);
  if (p === 'too_big') return fail(400, TOO_BIG);
  if (p === 'staff_cancelled') return fail(409, STAFF_CANCELLED);
  if ('setupOpen' in p) return fail(409, setupBillOpen(Number(p.setupOpen)));
  if ('stop' in p) return fail(409, p.stop === 'paid' ? `${p.name} has already paid.` : `${p.name} already has a pay link — send it again instead.`);
  return { ok: true, value: { id: p.id, payToken, amountCents: p.amountCents, feeCents: p.feeCents, label: p.label } };
}

export const whyNotOpen = (status: string) =>
  status === 'paying' ? 'The organizer is paying right now — wait a moment and refresh.'
    : status === 'paid' ? 'This payment is already paid.'
    : 'This pay link was cancelled.';

/** Stop an open link's PaymentIntent so it can't be paid later. Null = safe to settle. */
async function stopIntent(courseId: string, paymentId: string): Promise<string | null> {
  const p = await prisma.courseEventPayment.findFirst({ where: { id: paymentId, courseId }, select: { status: true, paymentIntentId: true, chargeStartedAt: true } });
  if (!p) return 'Payment not found.';
  if (p.status !== 'open') return whyNotOpen(p.status);
  if (!p.paymentIntentId) return null;
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { stripeAccountId: true } });
  if (!course?.stripeAccountId) return null;
  const pi = await stripe.paymentIntents.retrieve(p.paymentIntentId, {}, { stripeAccount: course.stripeAccountId });
  if (pi.status === 'succeeded') { await markPaid(paymentId, p.chargeStartedAt ?? new Date(0), pi.id); return 'This was just paid by card — it can’t be cancelled.'; }
  if (pi.status === 'processing') return 'The organizer’s card payment is still going through — wait a few minutes.';
  if (pi.status !== 'canceled') await stripe.paymentIntents.cancel(pi.id, {}, { stripeAccount: course.stripeAccountId });
  return null;
}

/** Cancel an open pay link, or record that it was paid another way at the course. */
/** `voidNote`: a note the cancelled payment keeps (staff cancelling setup's bill: STAFF_VOID_NOTE). */
export async function settleOpenPayment(courseId: string, paymentId: string, to: 'void' | { method: string }, drawer = '', voidNote = ''): Promise<Result<null>> {
  if (to !== 'void' && !(COURSE_METHODS as readonly string[]).includes(to.method)) return fail(400, 'Say how it was paid.');
  if (to !== 'void' && to.method === 'cash') { const off = await cashRefused(courseId, drawer); if (off) return fail(409, off); } // Takes cash off (part 4b: or a card-only counter)
  const stop = await stopIntent(courseId, paymentId);
  if (stop) return fail(409, stop);
  const done = await prisma.courseEventPayment.updateMany({
    where: { id: paymentId, courseId, status: 'open' },
    data: to === 'void' ? { status: 'void', voidedAt: new Date(), ...(voidNote ? { note: voidNote } : {}) } : { status: 'paid', paidAt: new Date(), method: to.method, feeCents: 0 },
  });
  if (!done.count) {
    const p = await prisma.courseEventPayment.findFirst({ where: { id: paymentId, courseId }, select: { status: true } });
    return fail(p ? 409 : 404, p ? whyNotOpen(p.status) : 'Payment not found.');
  }
  if (to !== 'void') { await ledgerPaid(paymentId, 'staff', drawer); await confirmGroupOf(paymentId); }
  return { ok: true, value: null };
}

/** Cancelling an event cancels its open pay links (never one being paid right now). */
export async function voidOpenLinks(courseId: string, eventId: string): Promise<{ voided: number; failed: string[] }> {
  const open = await prisma.courseEventPayment.findMany({ where: { eventId, courseId, status: 'open' }, select: { id: true, label: true } });
  let voided = 0; const failed: string[] = [];
  for (const p of open) {
    try { const r = await settleOpenPayment(courseId, p.id, 'void'); if (r.ok) voided++; else failed.push(`${p.label}: ${r.error}`); }
    catch (err) { failed.push(`${p.label}: ${err instanceof Error ? err.message : 'Stripe error'}`); }
  }
  return { voided, failed };
}

export type SetupBill = {
  /** made = a new bill; remade = the old unpaid one was cancelled and made again; kept = left as it is; cancelled = the old unpaid one was cancelled; none = no bill. */
  state: 'made' | 'remade' | 'kept' | 'cancelled' | 'none';
  bill: { id: string; kind: string; label: string; amountCents: number; feeCents: number; headcount: number | null; status: string; payUrl: string | null } | null;
  /** kept: 'paid' (the organizer paid or is paying it) or 'staff' (the course billed from the Payments tab); none: 'cancelled' (staff cancelled setup's bill, #768). */
  why: '' | 'paid' | 'staff' | 'cancelled';
  /** What the price and headcount now come to beyond what's paid, when the bill is kept paid. */
  leftCents: number;
};

const payUrlOf = (p: { id: string; payToken: string; status: string }) =>
  p.status === 'open' && p.payToken ? `${process.env.NEXT_PUBLIC_URL || 'https://greenreserve.app'}/pay/event/${p.id}?token=${p.payToken}` : null;

const dollars = (c: number) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** What a save (or a payment recorded, or a guarantee) did to setup's bill, for the page's note ('' = nothing to say). */
export function setupBillNote(b: SetupBill): string {
  const total = b.bill ? dollars(b.bill.amountCents + b.bill.feeCents) : '';
  const what = b.bill?.kind === 'deposit' ? 'deposit' : 'bill';
  if (b.state === 'made') return `The organizer’s ${what} was made: ${total}.`;
  if (b.state === 'remade') return `The organizer’s ${what} is now ${total}; the old link was cancelled.`;
  if (b.state === 'cancelled') return 'The organizer’s unpaid bill was cancelled.';
  if (b.state === 'kept' && b.why === 'paid' && b.leftCents > 0) return `The ${what} is paid. Send the other ${dollars(b.leftCents)} from Payments.`;
  return '';
}

/**
 * The deposit choice as the payments route's setup_bill takes it: plan 'one' or 'deposit', with `deposit` (dollars) or
 * `depositPercent` (1 to 99). Null = no plan given: a later save keeps the plan setup's bill already has.
 */
export function parseBillPlan(body: Record<string, unknown>): Result<BillPlan | null> {
  if (body.plan == null || body.plan === '') return { ok: true, value: null };
  if (body.plan === 'one') return { ok: true, value: { kind: 'one' } };
  if (body.plan !== 'deposit') return fail(400, 'Say how the organizer pays.');
  const pct = String(body.depositPercent ?? '').trim();
  if (pct) {
    const n = Number(pct);
    if (!Number.isInteger(n) || n < 1 || n > 99) return fail(400, 'The deposit has to be a whole percent from 1 to 99.');
    return { ok: true, value: { kind: 'deposit', percent: n } };
  }
  const cents = toCents(body.deposit);
  if (!cents) return fail(400, 'Enter the deposit (up to $100,000).');
  return { ok: true, value: { kind: 'deposit', cents } };
}

/** The organizer's live payments: open, being paid, or paid and not all refunded (a fully refunded one is not "paid"). */
const liveOrganizer = (p: { playerId: string | null; groupKey: string; kind: string; status: string; amountCents: number; refundedCents: number }) =>
  !p.playerId && !p.groupKey && p.kind !== 'player' && (p.status === 'open' || p.status === 'paying' || (p.status === 'paid' && p.amountCents > p.refundedCents));

/**
 * "Bill at Save" (Cam 2026-12-13, #751): the organizer's bill, made when setup saves an event the organizer pays for,
 * and brought up to date when Change details saves it again, a guarantee is recorded, or a payment is recorded while
 * it is open. Made only through createPayLink (paid through the pay page and recordMove()), never charged here.
 *
 * Its size (Cam 2026-12-13): the players expected, or the guarantee once given, growing only when more are on the
 * list (organizerBillHeadcount), times the price, less what's already kept. It never confirms the headcount
 * (finalHeadcount), so a guarantee still counts. How it's paid (Cam 2026-12-13, "it's up to course how they want the
 * organizer to pay"): one payment ('balance', with eventFeeFor's fee), or a deposit now ('deposit', no fee) with the
 * rest sent later from the Payments tab, as today.
 *
 * Never a second bill: a bill the course sent from the Payments tab, or setup's bill once paid or being paid, is kept
 * as it is; an unpaid setup bill whose amount, headcount, plan or organizer changed is cancelled and made again; one
 * that no longer applies (players pay, no price, nothing owed) is cancelled. Everything is checked before the old
 * bill is cancelled, so a refusal leaves it in place.
 *
 * `plan`: the deposit choice given with this save (null = keep the plan the open bill has). `owned`: the caller just
 * cancelled setup's open bill itself (a payment recorded against it), so a bill for what's left is made again.
 * `onlyIfOpen`: change setup's bill only if one is waiting (a guarantee recorded on the Payments tab never makes one).
 * `noNewBill`: an edit that names no plan: keep a waiting bill up to date and say what's left on a paid one, never make one.
 */
export async function organizerBillAtSave(courseId: string, eventId: string, actor: string,
  opts: { plan?: BillPlan | null; owned?: boolean; onlyIfOpen?: boolean; noNewBill?: boolean } = {}): Promise<Result<SetupBill>> {
  const e = await prisma.courseEvent.findFirst({ where: { id: eventId, courseId }, include: { course: { select: { stripeAccountId: true, stripeAccountActive: true } } } });
  if (!e) return fail(404, 'Event not found.');
  if (e.status !== 'planned') return fail(409, 'This event was cancelled.');
  const pays = await prisma.courseEventPayment.findMany({ where: { eventId, courseId }, orderBy: { createdAt: 'asc' } });
  const live = pays.filter(liveOrganizer);
  const ours = live.filter(isSetupBill);
  const theirs = live.filter(p => !isSetupBill(p));
  const open = ours.find(p => p.status === 'open') ?? null;
  const settled = ours.find(p => p.status !== 'open') ?? null;
  const view = (p: typeof pays[number]) => ({ id: p.id, kind: p.kind, label: p.label, amountCents: p.amountCents, feeCents: p.feeCents, headcount: p.headcount, status: p.status, payUrl: payUrlOf(p) });
  const none: SetupBill = { state: 'none', bill: null, why: '', leftCents: 0 };
  if (opts.onlyIfOpen && !open) return { ok: true, value: none };

  /** Cancel setup's unpaid bill. A link being paid right now can't be: that is said, never hidden. */
  let voidedElsewhere = false, staffCancelled = false;
  const cancelOpen = async (): Promise<string | null> => {
    if (!open) return null;
    const v = await settleOpenPayment(courseId, open.id, 'void');
    if (!v.ok) {
      // Another save (or staff) cancelled it a moment ago: that's what we wanted.
      const now = await prisma.courseEventPayment.findFirst({ where: { id: open.id, courseId }, select: { status: true, note: true } });
      if (now?.status !== 'void') return v.error;
      voidedElsewhere = true;
      staffCancelled = now.note === STAFF_VOID_NOTE;
    }
    return null;
  };

  if (!(e.paymentsOn && e.payer === 'organizer' && e.pricePerPlayerCents > 0)) {
    // Players pay their own way now (the course hosts it), or there's no price: setup's own unpaid bill no longer applies.
    // (Payments off: updateEvent cancelled it.)
    if (!open) return { ok: true, value: none };
    const err = await cancelOpen();
    if (err) return fail(409, `The organizer’s bill couldn’t be cancelled: ${err}`);
    return { ok: true, value: { ...none, state: 'cancelled' } };
  }
  // The course billed the organizer from the Payments tab: a link of theirs is waiting, or they took over the billing
  // before setup made one. That is the bill.
  if (theirs.some(p => p.status !== 'paid') || (!opts.owned && !ours.length && theirs.length)) return { ok: true, value: { ...none, state: 'kept', why: 'staff' } };
  // Staff cancelled setup's bill on the Payments tab (Cam 2026-12-17, #768): a save never makes it again; a new bill
  // comes only from the Payments tab. (A payment recorded against it — `owned` — still bills what's left.)
  if (!opts.owned && !ours.length && setupBillCancelled(pays)) return { ok: true, value: { ...none, why: 'cancelled' } };

  // What's left is read here for the checks below, and worked out again by createPayLink under the event's lock, so
  // money recorded meanwhile (a check at the same moment as this save) is never billed again.
  const entrants = await prisma.courseEventPlayer.count({ where: { eventId, status: 'in' } });
  const plan: BillPlan = opts.plan ?? (open?.kind === 'deposit' ? { kind: 'deposit', cents: open.amountCents } : { kind: 'one' });
  const { headcount, totalCents, leftCents, deposit, kind, amountCents } = setupBillFigures(e, entrants, pays, plan);
  if (settled) return { ok: true, value: { state: 'kept', bill: view(settled), why: 'paid', leftCents } };
  if (opts.plan?.kind === 'deposit' && deposit >= totalCents) {
    return fail(400, `A deposit has to be less than the whole bill (${dollars(totalCents)}). Choose One payment to bill it all now.`);
  }
  const payerName = e.organizerName, payerEmail = e.organizerEmail.toLowerCase(), payerPhone = e.organizerPhone;
  if (open && open.kind === kind && open.amountCents === amountCents && (kind !== 'balance' || open.headcount === headcount)
    && open.payerName === payerName && open.payerEmail === payerEmail && open.payerPhone === payerPhone) {
    return { ok: true, value: { state: 'kept', bill: view(open), why: '', leftCents: 0 } };
  }
  if (headcount < 1 || amountCents <= 0) {
    const err = await cancelOpen();
    if (err) return fail(409, `The organizer’s bill couldn’t be changed: ${err}`);
    return { ok: true, value: { ...none, state: open || opts.owned ? 'cancelled' : 'none' } };
  }
  // A save that says nothing about how the organizer pays never makes a bill, nor brings back one staff cancelled.
  if (opts.noNewBill && !open) return { ok: true, value: none };
  // Checked before the old bill is cancelled, so a refusal leaves it where it was.
  if (amountCents > MAX_EVENT_PAYMENT_CENTS) return fail(400, TOO_BIG);
  if (!e.course.stripeAccountId || !e.course.stripeAccountActive) return fail(409, 'Connect Stripe in Settings so the organizer can pay online, then save again or send the bill from the Payments tab.');
  if (payerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payerEmail)) return fail(400, 'The organizer’s email doesn’t look right. Fix it under Change details.');
  const err = await cancelOpen();
  if (err) return fail(409, `The organizer’s bill couldn’t be changed: ${err}`);
  // Staff cancelled it at this same moment: an edit that names no plan doesn't bring it back.
  if (opts.noNewBill && voidedElsewhere) return { ok: true, value: { ...none, state: 'cancelled' } };
  // Staff cancelled it on the Payments tab at this same moment (#768): no save brings it back, plan or not.
  if (staffCancelled) return { ok: true, value: { ...none, state: 'cancelled', why: 'cancelled' } };
  const made = await createPayLink(courseId, eventId, { kind, payerName, payerEmail, payerPhone },
    `${(actor || 'staff').slice(0, 80)}${SETUP_BILL_BY}`, { organizerBill: plan });
  if (!made.ok) {
    // Money came in meanwhile and nothing is left: the old bill is cancelled and no new one is needed.
    if (made.error === NOTHING_LEFT) return { ok: true, value: { ...none, state: open || opts.owned ? 'cancelled' : 'none' } };
    if (made.error === STAFF_CANCELLED) return { ok: true, value: { ...none, state: open ? 'cancelled' : 'none', why: 'cancelled' } };
    if (made.error !== BILL_EXISTS) return made;
    // Another save made it a moment ago (or staff sent one): that one is the bill.
    const now = await prisma.courseEventPayment.findFirst({ where: { ...ORGANIZER_PAYMENT, eventId, courseId, status: { in: ['open', 'paying'] } }, orderBy: { createdAt: 'desc' } });
    return { ok: true, value: { state: 'kept', bill: now && isSetupBill(now) ? view(now) : null, why: now && !isSetupBill(now) ? 'staff' : '', leftCents: 0 } };
  }
  const p = await prisma.courseEventPayment.findUniqueOrThrow({ where: { id: made.value.id } });
  return { ok: true, value: { state: open || opts.owned ? 'remade' : 'made', bill: view(p), why: '', leftCents: 0 } };
}

/** What the organizer's pay page shows. Null unless the token matches. */
export async function paymentForPayPage(paymentId: string, token: string) {
  if (!token) return null;
  const p = await prisma.courseEventPayment.findUnique({
    where: { id: paymentId },
    include: { event: { select: { name: true, date: true, status: true,
      // Event terms (lib/event-terms): what the payer agrees to before paying, once the terms are live.
      paymentsOn: true, refunds: true, refundDaysBefore: true, weatherPlan: true, rainDate: true, weatherRefunds: true, termsNote: true,
      course: { select: { name: true, brandColor: true, bookingLook: true, bookingAccent: true, logoUrl: true, heroImageUrl: true, stripeAccountId: true, stripeAccountActive: true } } } } },
  });
  if (!p || !p.payToken || p.payToken !== token) return null;
  return p;
}

/**
 * Event terms (Cam 2026-12-02): once the terms are live, the payer agrees to
 * them before paying. The agreement (when, and the wording) is kept on the
 * payment, conditional on it still being open. Null = fine to charge.
 */
export async function acceptPaymentTerms(paymentId: string, token: string, accepted: unknown, now: Date = new Date()): Promise<string | null> {
  const p = await paymentForPayPage(paymentId, token);
  if (!p || !eventTermsLive() || !hasTerms(p.event) || p.termsAcceptedAt) return null;
  if (accepted !== true) return 'Agree to the terms first.';
  await prisma.courseEventPayment.updateMany({ where: { id: p.id, status: 'open', termsAcceptedAt: null }, data: { termsAcceptedAt: now, termsText: eventTermsText(p.event) } });
  return null;
}

/** The organizer pays a link with a card or wallet. See the header for why this can't double-charge. */
export async function chargeEventPayment(paymentId: string, token: string, paymentMethodId: string, expectedTotalCents: number): Promise<Result<{ status: 'paid' | 'processing' }>> {
  const p = await paymentForPayPage(paymentId, token);
  if (!p) return fail(404, 'This pay link is not valid any more. Ask the course for a new one.');
  if (p.status === 'paid') return fail(409, 'This is already paid. Thank you!');
  // W2-9d: a sign-up's payment only while its spots are held.
  const held = await holdProblem(p.groupKey);
  if (held) return fail(409, held);
  if (p.status === 'void') return fail(409, 'The course cancelled this pay link.');
  if (p.event.status !== 'planned') return fail(409, 'This event was cancelled — nothing can be paid toward it.');
  // Event setup, simpler: with payments off nothing is paid through GreenReserve (a link left open is refused too).
  if (!p.event.paymentsOn) return fail(409, 'The course isn\u2019t taking payments for this event online. Ask the course how to pay.');
  const course = p.event.course;
  if (!course.stripeAccountId || !course.stripeAccountActive) return fail(409, 'This course can’t take card payments yet — please pay the course directly.');
  const total = p.amountCents + p.feeCents;
  if (Number(expectedTotalCents) !== total) return fail(409, 'The amount changed since this page loaded — refresh to see it.');
  if (typeof paymentMethodId !== 'string' || !paymentMethodId.startsWith('pm_')) return fail(400, 'Card details are missing — try again.');
  const account = course.stripeAccountId;

  const now = new Date();
  const claimed = await prisma.courseEventPayment.updateMany({
    where: { id: paymentId, payToken: token, OR: [{ status: 'open' }, { status: 'paying', chargeStartedAt: { lt: new Date(now.getTime() - STALE_CHARGE_MS) } }] },
    data: { status: 'paying', chargeStartedAt: now },
  });
  if (claimed.count === 0) return fail(409, 'A payment is already going through — wait a moment and refresh.');
  // A sign-up's spots stay held while the card goes through.
  if (p.groupKey) {
    const until = new Date(now.getTime() + STALE_CHARGE_MS);
    await prisma.courseEventPlayer.updateMany({ where: { groupKey: p.groupKey, status: 'held', holdUntil: { lt: until } }, data: { holdUntil: until } });
  }
  const release = () => prisma.courseEventPayment.updateMany({ where: { id: paymentId, status: 'paying', chargeStartedAt: now }, data: { status: 'open', chargeStartedAt: null } });
  const unsure = fail(502, 'We couldn’t confirm the payment. Please don’t pay again — wait a few minutes and reopen this link, or call the course.');

  let pi;
  try {
    pi = await paymentIntent(paymentId, p.paymentIntentId, p.amountCents, p.feeCents, `${course.name} - ${p.event.name} - ${p.label}`, account);
  } catch (err) {
    console.error(JSON.stringify({ ev: 'event_payment.intent.fail', paymentId, error: err instanceof Error ? err.message : String(err) }));
    await release();
    return fail(502, 'Card payments are not working right now — try again later, or pay the course directly.');
  }
  if (pi.status === 'succeeded') { await markPaid(paymentId, now, pi.id); return { ok: true, value: { status: 'paid' } }; }
  if (pi.status === 'processing') return { ok: true, value: { status: 'processing' } };
  if (pi.status === 'canceled') { await release(); return fail(409, 'The course closed this pay link — ask them for a new one.'); }

  let clonedId: string;
  try {
    const customer = await stripe.customers.create({ email: p.payerEmail || undefined, name: p.payerName || undefined, metadata: { eventPaymentId: paymentId, source: 'event_payment' } });
    await stripe.paymentMethods.attach(paymentMethodId, { customer: customer.id });
    const cloned = await stripe.paymentMethods.create({ customer: customer.id, payment_method: paymentMethodId }, { stripeAccount: account, idempotencyKey: `${pi.id}-${paymentMethodId}-pm` });
    clonedId = cloned.id;
  } catch (err) {
    await release();
    return fail(402, err instanceof Stripe.errors.StripeCardError ? (err.message || 'That card can’t be used — try another.') : 'That card can’t be used — try another.');
  }

  try {
    console.log(JSON.stringify({ ev: 'event_payment.charge.attempt', paymentId, paymentIntentId: pi.id, amountCents: total }));
    const done = await stripe.paymentIntents.confirm(pi.id, { payment_method: clonedId, off_session: true }, { stripeAccount: account, idempotencyKey: `${pi.id}-${paymentMethodId}-confirm` });
    if (done.status === 'succeeded') { await markPaid(paymentId, now, done.id); return { ok: true, value: { status: 'paid' } }; }
    if (done.status === 'requires_payment_method' || done.status === 'canceled') { await release(); return fail(402, 'The card was declined — try another card.'); }
    if (done.status === 'processing') return { ok: true, value: { status: 'processing' } };
    await release();
    return fail(402, 'This card needs a step this page can’t do — try another card.');
  } catch (err) {
    if (err instanceof Stripe.errors.StripeCardError) {
      await release();
      return fail(402, err.message ? `The card was declined: ${err.message}` : 'The card was declined — try another card.');
    }
    console.error(JSON.stringify({ ev: 'event_payment.charge.unsure', paymentId, paymentIntentId: pi.id, error: err instanceof Error ? err.message : String(err) }));
    return unsure;
  }
}

/** The payment's single PaymentIntent on the course's account: made once, then reused. */
async function paymentIntent(paymentId: string, existingId: string, amountCents: number, feeCents: number, description: string, account: string) {
  if (existingId) return stripe.paymentIntents.retrieve(existingId, {}, { stripeAccount: account });
  const pi = await stripe.paymentIntents.create({
    amount: amountCents + feeCents, currency: 'usd', payment_method_types: ['card'],
    application_fee_amount: feeCents > 0 ? feeCents : undefined,
    description: description.slice(0, 200),
    metadata: { eventPaymentId: paymentId },
  }, { stripeAccount: account, idempotencyKey: `event-payment-intent-${paymentId}` });
  await prisma.courseEventPayment.update({ where: { id: paymentId }, data: { paymentIntentId: pi.id } });
  return pi;
}

async function markPaid(paymentId: string, stamp: Date, paymentIntentId: string) {
  const done = await prisma.courseEventPayment.updateMany({ where: { id: paymentId, status: 'paying', chargeStartedAt: stamp }, data: { status: 'paid', paidAt: new Date(), paymentIntentId } });
  if (done.count) { await ledgerPaid(paymentId, 'golfer'); await confirmGroupOf(paymentId); return; }
  // The money is taken; record it even if the claim went stale.
  console.error(JSON.stringify({ ev: 'event_payment.charge.claim_lost', paymentId, paymentIntentId }));
  await prisma.courseEventPayment.updateMany({ where: { id: paymentId, status: { in: ['open', 'paying'] } }, data: { status: 'paid', paidAt: new Date(), paymentIntentId } });
  await ledgerPaid(paymentId, 'golfer');
  await confirmGroupOf(paymentId);
}

/** Settle a link left 'paying' by a request that never finished: read its intent. Called when the event page loads. */
export async function reconcileStuckPayments(courseId: string, eventId: string): Promise<void> {
  const stuck = await prisma.courseEventPayment.findMany({ where: { eventId, courseId, status: 'paying', chargeStartedAt: { lt: new Date(Date.now() - STALE_CHARGE_MS) } } });
  if (!stuck.length) return;
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { stripeAccountId: true } });
  for (const p of stuck) {
    try {
      if (!p.paymentIntentId) {
        await prisma.courseEventPayment.updateMany({ where: { id: p.id, status: 'paying', chargeStartedAt: p.chargeStartedAt, paymentIntentId: '' }, data: { status: 'open', chargeStartedAt: null } });
        continue;
      }
      if (!course?.stripeAccountId) continue;
      const pi = await stripe.paymentIntents.retrieve(p.paymentIntentId, {}, { stripeAccount: course.stripeAccountId });
      if (pi.status === 'succeeded') await markPaid(p.id, p.chargeStartedAt!, pi.id);
      else if (pi.status === 'requires_payment_method' || pi.status === 'canceled' || pi.status === 'requires_action') {
        await prisma.courseEventPayment.updateMany({ where: { id: p.id, status: 'paying', chargeStartedAt: p.chargeStartedAt }, data: { status: 'open', chargeStartedAt: null } });
      }
    } catch (err) {
      console.error(JSON.stringify({ ev: 'event_payment.reconcile.fail', paymentId: p.id, error: err instanceof Error ? err.message : String(err) }));
    }
  }
}

/**
 * Refund all or part of a paid payment, when the course decides to (its own
 * terms). A card payment is refunded through Stripe on the course's account;
 * one taken at the course is recorded as refunded (the course hands the money
 * back itself). GreenReserve's fee, when there is one, is not refunded here.
 */
export async function refundPayment(courseId: string, paymentId: string, input: { amount?: unknown; reason?: unknown }, actor: string, drawer = ''): Promise<Result<{ status: 'done' | 'pending' }>> {
  const p = await prisma.courseEventPayment.findFirst({ where: { id: paymentId, courseId } });
  if (!p) return fail(404, 'Payment not found.');
  if (p.status !== 'paid') return fail(409, 'Only a paid payment can be refunded.');
  if (p.method === 'cash') { const off = await cashRefused(courseId, drawer); if (off) return fail(409, off); } // Takes cash off: a cash refund is cash out of the drawer
  const left = p.amountCents - p.refundedCents;
  const amountCents = toCents(input.amount);
  if (!amountCents) return fail(400, 'Enter the amount to refund.');
  if (amountCents > left) return fail(400, `At most $${(left / 100).toFixed(2)} can still be refunded on this payment.`);
  // Reserve it: only if that much is still left (two refunds at once can't both take the last of it).
  const refund = await prisma.$transaction(async tx => {
    const reserved = await tx.courseEventPayment.updateMany({ where: { id: paymentId, status: 'paid', refundedCents: { lte: p.amountCents - amountCents } }, data: { refundedCents: { increment: amountCents } } });
    if (!reserved.count) return null;
    return tx.courseEventRefund.create({ data: { paymentId, amountCents, reason: str(input.reason, 300), createdBy: actor } });
  });
  if (!refund) return fail(409, 'Someone else just refunded part of this — refresh and try again.');
  if (p.method !== 'link') {
    await prisma.courseEventRefund.update({ where: { id: refund.id }, data: { status: 'done' } });
    await recordMove({ courseId, what: 'event', direction: 'out', method: ledgerMethod(p.method), account: 'course', amountCents, eventPaymentId: paymentId, actor: 'staff', note: str(input.reason, 300), drawer: p.method === 'cash' ? drawer : '' });
    return { ok: true, value: { status: 'done' } };
  }
  return sendRefund(courseId, refund.id);
}

/** Ask Stripe for a card refund (first time, or again after an unsure answer — the same key, so never twice). */
export async function sendRefund(courseId: string, refundId: string): Promise<Result<{ status: 'done' | 'pending' }>> {
  const r = await prisma.courseEventRefund.findFirst({ where: { id: refundId, payment: { courseId } }, include: { payment: true } });
  if (!r) return fail(404, 'Refund not found.');
  if (r.status === 'done') return { ok: true, value: { status: 'done' } };
  if (r.status === 'failed') return fail(409, 'This refund didn’t go through — start a new one.');
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { stripeAccountId: true } });
  if (!course?.stripeAccountId || !r.payment.paymentIntentId) {
    await giveBack(r.id, r.paymentId, r.amountCents, 'This course has no Stripe account to refund from.');
    return fail(409, 'This course has no Stripe account to refund from.');
  }
  try {
    // Stripe forgets an idempotency key after 24 hours, so a "Try again" the next
    // day would refund twice. Ask Stripe first whether this refund already exists
    // (every refund carries its row id in its metadata).
    const earlier = await stripe.refunds.list({ payment_intent: r.payment.paymentIntentId, limit: 100 }, { stripeAccount: course.stripeAccountId });
    const found = earlier.data.find(x => x.metadata?.eventRefundId === r.id && x.status !== 'failed' && x.status !== 'canceled');
    if (found) {
      await prisma.courseEventRefund.update({ where: { id: r.id }, data: { status: 'done', stripeRefundId: found.id, error: '' } });
      await recordMove({ courseId, what: 'event', direction: 'out', method: 'card', account: 'course', amountCents: found.amount, stripeId: found.id, eventPaymentId: r.paymentId, actor: 'staff', note: r.reason });
      return { ok: true, value: { status: 'done' } };
    }
    const sr = await refundOnConnectedAccount({ paymentIntentId: r.payment.paymentIntentId, connectedAccountId: course.stripeAccountId, amountCents: r.amountCents, platformFee: 'keep', metadata: { eventRefundId: r.id, eventPaymentId: r.paymentId }, idempotencyKey: `event-refund-${r.id}` });
    await prisma.courseEventRefund.update({ where: { id: r.id }, data: { status: 'done', stripeRefundId: sr.id, error: '' } });
    await recordMove({ courseId, what: 'event', direction: 'out', method: 'card', account: 'course', amountCents: sr.amount, stripeId: sr.id, eventPaymentId: r.paymentId, actor: 'staff', note: r.reason });
    return { ok: true, value: { status: 'done' } };
  } catch (err) {
    if (err instanceof Stripe.errors.StripeInvalidRequestError || err instanceof Stripe.errors.StripeCardError) {
      // A definite no from Stripe: nothing was refunded, so the amount is free again.
      await giveBack(r.id, r.paymentId, r.amountCents, err.message || 'Stripe refused the refund.');
      return fail(402, `Stripe refused the refund: ${err.message || 'no reason given'}. Nothing was refunded.`);
    }
    console.error(JSON.stringify({ ev: 'event_refund.unsure', refundId: r.id, error: err instanceof Error ? err.message : String(err) }));
    await prisma.courseEventRefund.update({ where: { id: r.id }, data: { error: 'Stripe didn’t answer.' } });
    return { ok: true, value: { status: 'pending' } };
  }
}

/** A definite no: mark the refund failed and free its amount — once, by whichever call marks it. */
async function giveBack(refundId: string, paymentId: string, amountCents: number, error: string) {
  await prisma.$transaction(async tx => {
    const marked = await tx.courseEventRefund.updateMany({ where: { id: refundId, status: 'pending' }, data: { status: 'failed', error } });
    if (marked.count) await tx.courseEventPayment.update({ where: { id: paymentId }, data: { refundedCents: { decrement: amountCents } } });
  });
}
