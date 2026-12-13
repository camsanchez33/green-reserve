// COUNTER-MODE part 4a (Cam 2026-12-07, COUNTER-MODE point 4 and COUNTER-STAFF-PERMS: "a return under a regular staff
// PIN needs a manager PIN to approve"): a manager's PIN, typed on the counter tablet, approving ONE action the counter
// session can't do itself. No session is opened for the manager: the person at the counter stays signed in, the
// action is theirs (soldBy / createdBy stay their `counter:<id>`), and the approval row says who approved it.
//
// How it holds together:
//   - Asking (POST /api/counter/approve, requestApproval): the session must be a counter session that LACKS the key
//     (a counter session that holds it just does the thing). The PIN is typed on the same tablet and goes through
//     lib/counter-pin enterCounterPin, so it is counted before it is compared, locks the pad and removes the device
//     exactly as a pad PIN does, and every PIN that doesn't approve gets the pad's one answer ("That PIN isn’t right.")
//     and is counted as wrong: a wrong PIN, counter staff's own PIN, a login without the key, another course's PIN,
//     the asker's own PIN. Who may approve: a PIN that carries a login (a staff login that holds the key now, or the
//     owner), never counter staff. A right one writes `counter_approved`.
//   - The approval is a row (CounterApproval) and a random token (only its SHA-256 is stored), handed to this tablet
//     once. It is bound to the device, the person whose session asked, the action, the sale and the exact terms
//     (approvalTerms: a typed amount, or the items and their counts, and restock), and lasts APPROVAL_TTL_MS.
//   - Using it (useApproval, from the route that does the action): one conditional UPDATE sets usedAt where every one
//     of those matches and it is unused and unexpired, so it works once and only for what was approved: replaying it,
//     another sale, another amount, other items, another tablet or another person's session all miss. Then the
//     approver is checked again (still active, still holds the key). The route does everything that can refuse before
//     using it (permission, register open), and an action that then fails leaves it used: ask again.
//
// Part 4b (Cam 2026-12-08):
//   - "Front desk can void": a void no longer asks (shop.void_cash is never needed; the route voids for any Sell PIN).
//   - "Yes, manager PIN" for the tee sheet at a counter: cancel a booking (and cancel without the late fee), mark or undo
//     a no-show, refund a round and give a kept late fee back, the same way: bound to the device, the asker, the
//     action, THE booking and its terms (the booking's price now, the fee choice, a refund's exact amount). Only at a
//     counter that shows the tee sheet. The approver must hold every key the action needs (as the route checks an email
//     login: cancel without the fee is Cancel bookings and Waive fees). Weather cancel stays out (a whole day's times, not
//     one booking: a manager signs in for it; Build's choice, not yet seen by Cam).
//   - Re-checked at use: the approver's PIN must not have been reset or given again since the approval (pinSetAt).
import { randomBytes } from 'crypto';
import { prisma } from './prisma';
import { hashToken } from './token-hash';
import { enterCounterPin, PIN_WRONG, type CounterActor, type PinEntry } from './counter-pin';
import { can, staffAuthRow, type ResolvedSession } from './session';
import { resolveMemberPermissions } from './team-access';
import type { PermissionKey } from './staff-permissions';

export const APPROVAL_TTL_MS = 2 * 60 * 1000;
export const SHOP_APPROVAL_ACTIONS = ['shop.refund', 'shop.void_cash'] as const;
/** Part 4b: the tee sheet's actions at a counter, named as the bookings route's actions. */
export const BOOKING_APPROVAL_ACTIONS = ['booking.cancel', 'booking.no_show', 'booking.still_coming', 'booking.refund_round', 'booking.waive_late_fee'] as const;
export const APPROVAL_ACTIONS = [...SHOP_APPROVAL_ACTIONS, ...BOOKING_APPROVAL_ACTIONS] as const;
export type ApprovalAction = typeof APPROVAL_ACTIONS[number];
export type BookingApprovalAction = typeof BOOKING_APPROVAL_ACTIONS[number];
export const isBookingAction = (a: string): a is BookingApprovalAction => (BOOKING_APPROVAL_ACTIONS as readonly string[]).includes(a);
/** The bookings route's action → the approval it takes (undefined = never approved at a counter). */
export const BOOKING_ROUTE_ACTION: Record<string, BookingApprovalAction> = {
  cancel: 'booking.cancel', no_show: 'booking.no_show', still_coming: 'booking.still_coming', refund_round: 'booking.refund_round', waive_late_fee: 'booking.waive_late_fee',
};
export const APPROVAL_REASON_MAX = 200;
/** Said when an approval is missing, spent, expired or for something else. */
export const APPROVAL_NEEDED = 'A manager’s PIN is needed for this.';
export const APPROVAL_MISMATCH = 'That approval doesn’t match this. Ask for the manager’s PIN again.';

type Fail = { ok: false; status: 400 | 403 | 404 | 409; error: string };

/** What a booking approval binds besides the action: the booking's price now (and its kept late fee), read server side. */
export type BookingNow = { totalAmount: number; cancellationFeeTotal: number | null };

/**
 * Part 4b: the exact terms of a tee-sheet approval, canonical. Pure. The booking's own figures come from the database
 * at both ends (asking and using), so a booking that changed in between (another party size, a fee kept) misses.
 *   booking.cancel: the price and whether the late fee is waived.  booking.no_show / still_coming: the price.
 *   booking.refund_round: the price and the exact amount (required: never "all of it").  booking.waive_late_fee: the fee.
 */
export function bookingTerms(action: BookingApprovalAction, b: BookingNow, input: { amountCents?: unknown; waiveFee?: unknown }): { ok: true; terms: string; amountCents: number | null; waiveFee: boolean } | { ok: false; error: string } {
  const total = b.totalAmount;
  if (action === 'booking.cancel') { const waiveFee = input.waiveFee === true; return { ok: true, terms: JSON.stringify({ total, waiveFee }), amountCents: total, waiveFee }; }
  if (action === 'booking.refund_round') {
    const amountCents = Number(input.amountCents);
    if (input.amountCents == null || input.amountCents === '' || !Number.isInteger(amountCents) || amountCents < 1 || amountCents > 10_000_000) return { ok: false, error: 'Enter the amount to refund.' };
    return { ok: true, terms: JSON.stringify({ total, amountCents }), amountCents, waiveFee: false };
  }
  if (action === 'booking.waive_late_fee') { const fee = b.cancellationFeeTotal ?? 0; return { ok: true, terms: JSON.stringify({ fee }), amountCents: fee, waiveFee: false }; }
  return { ok: true, terms: JSON.stringify({ total }), amountCents: total, waiveFee: false };
}

/** The keys a booking action needs, every one (as the bookings route checks an email login). */
export function bookingKeys(action: BookingApprovalAction, waiveFee: boolean): PermissionKey[] {
  if (action === 'booking.cancel') return waiveFee ? ['sheet.cancel', 'sheet.waive_fee'] : ['sheet.cancel'];
  if (action === 'booking.refund_round') return ['money.refund_rounds'];
  if (action === 'booking.waive_late_fee') return ['sheet.waive_fee'];
  return ['sheet.no_show'];
}

/** Part 4b: does this session need a manager's PIN for a tee-sheet action? A counter session showing the tee sheet that lacks a key. */
export function needsBookingApproval(session: Pick<ResolvedSession, 'isStaff' | 'permissions' | 'counter'>, action: BookingApprovalAction, waiveFee: boolean): boolean {
  return !!session.counter && session.counter.tabs.includes('teesheet') && !bookingKeys(action, waiveFee).every(k => can(session, k));
}

/**
 * The exact terms an approval covers, as one canonical string (and the amount when it is typed). Pure. The route that
 * uses an approval works its terms out from ITS request the same way, so anything different misses.
 *   shop.refund: by items ({ lines: [{ lineId, quantity }] }, sorted, each once; restock unless false) or a typed
 *     amount ({ amountCents }, required here: an approval never covers "whatever is left"; restock only if true).
 *   shop.void_cash: the sale's own total (the caller passes it from the sale, never from the request).
 */
export function approvalTerms(action: typeof SHOP_APPROVAL_ACTIONS[number], input: { amountCents?: unknown; lines?: unknown; restock?: unknown; saleTotalCents?: number }): { ok: true; terms: string; amountCents: number | null; byItem: boolean } | { ok: false; error: string } {
  if (action === 'shop.void_cash') {
    const t = Number(input.saleTotalCents);
    if (!Number.isInteger(t) || t < 0) return { ok: false, error: 'Sale not found.' };
    return { ok: true, terms: JSON.stringify({ total: t }), amountCents: t, byItem: false };
  }
  if (Array.isArray(input.lines) && input.lines.length > 0) {
    const lines: { lineId: string; quantity: number }[] = [];
    for (const raw of input.lines as { lineId?: unknown; quantity?: unknown }[]) {
      const lineId = typeof raw?.lineId === 'string' ? raw.lineId : '';
      const quantity = Number(raw?.quantity);
      if (!lineId || lineId.length > 64 || !Number.isInteger(quantity) || quantity < 1 || quantity > 10_000) return { ok: false, error: 'Pick what is coming back.' };
      if (lines.some(l => l.lineId === lineId)) return { ok: false, error: 'Each item once, with its count.' };
      lines.push({ lineId, quantity });
    }
    lines.sort((a, b) => (a.lineId < b.lineId ? -1 : a.lineId > b.lineId ? 1 : 0));
    return { ok: true, terms: JSON.stringify({ lines, restock: input.restock !== false }), amountCents: null, byItem: true };
  }
  const amountCents = Number(input.amountCents);
  if (input.amountCents == null || input.amountCents === '' || !Number.isInteger(amountCents) || amountCents < 1 || amountCents > 10_000_000) return { ok: false, error: 'Enter the amount to refund.' };
  return { ok: true, terms: JSON.stringify({ amountCents, restock: input.restock === true }), amountCents, byItem: false };
}

/**
 * The keys that let a person do it themselves, any one of them (as the route checks an email login). A return by
 * items: Return items or Issue refunds; a typed amount: Issue refunds. A void of a paid sale at a counter (Build's
 * choice, part 4a): Return items or Issue refunds, since it hands the money back.
 */
export function approvalKeys(action: typeof SHOP_APPROVAL_ACTIONS[number], byItem: boolean): PermissionKey[] {
  if (action === 'shop.refund') return byItem ? ['shop.return', 'money.refund'] : ['money.refund'];
  return ['shop.return', 'money.refund'];
}

/**
 * Does this session need a manager's PIN for a shop action? Only a counter session that holds none of the keys. Part 4b
 * (Cam 2026-12-08, "Front desk can void"): a void never does.
 */
export function needsApproval(session: Pick<ResolvedSession, 'isStaff' | 'permissions' | 'counter'>, action: typeof SHOP_APPROVAL_ACTIONS[number], byItem: boolean): boolean {
  if (action === 'shop.void_cash') return false;
  return !!session.counter && !approvalKeys(action, byItem).some(k => can(session, k));
}

/** The approver's keys check: any one of `keys` (a shop action), or every one (a tee-sheet action, `all`). */
const holds = (perms: readonly string[], keys: PermissionKey[], all: boolean) => (all ? keys.every(k => perms.includes(k)) : keys.some(k => perms.includes(k)));

/** May the person behind this PIN approve it, now? A login's PIN only: the owner, or a staff login holding the keys. */
async function mayApprove(actor: CounterActor, session: ResolvedSession, keys: PermissionKey[], all = false): Promise<boolean> {
  if (!actor.login || actor.courseId !== session.courseId || actor.personId === session.counter?.personId) return false;
  if (actor.login.type === 'owner') {
    const c = await prisma.course.findUnique({ where: { id: session.courseId }, select: { operatorId: true } });
    return c?.operatorId === actor.login.id;
  }
  const row = await staffAuthRow(actor.login.id);
  if (!row || !row.active || row.removedAt || row.courseId !== session.courseId) return false;
  const disabled = await prisma.courseStaff.findFirst({ where: { id: actor.login.id, disabledAt: { not: null } }, select: { id: true } });
  if (disabled) return false;
  return holds(resolveMemberPermissions(row), keys, all);
}

export type ApprovalAnswer =
  | { ok: true; token: string; expiresAt: Date; approvedBy: string }
  | Fail
  | { ok: false; status: 401 | 410 | 429; error: string; pin: Exclude<PinEntry, { ok: true }> };

/**
 * A manager's PIN for one action, from the counter session on this tablet. The course, device and asker are the
 * SESSION's; the sale must be this course's. Returns the token to send with the action, once.
 */
export async function requestApproval(req: Request | null, session: ResolvedSession, deviceToken: string | null | undefined, input: Record<string, unknown>, now = new Date()): Promise<ApprovalAnswer> {
  const counter = session.counter;
  if (!counter) return { ok: false, status: 403, error: 'A manager’s PIN is asked for only at a counter tablet.' };
  const action = (APPROVAL_ACTIONS as readonly string[]).includes(String(input.action)) ? input.action as ApprovalAction : null;
  if (!action) return { ok: false, status: 400, error: 'Unknown action.' };
  let target: { id: string; what: 'sale' | 'booking'; terms: string; amountCents: number | null; keys: PermissionKey[]; all: boolean };
  if (isBookingAction(action)) {
    // Part 4b: a tee-sheet action, on one of this course's bookings.
    const bookingId = typeof input.bookingId === 'string' ? input.bookingId : '';
    const b = bookingId ? await prisma.booking.findFirst({ where: { id: bookingId, courseId: session.courseId }, select: { id: true, totalAmount: true, cancellationFeeTotal: true } }) : null;
    if (!b) return { ok: false, status: 404, error: 'Booking not found.' };
    const t = bookingTerms(action, b, { amountCents: input.amountCents, waiveFee: input.waiveFee });
    if (!t.ok) return { ok: false, status: 400, error: t.error };
    if (!counter.tabs.includes('teesheet')) return { ok: false, status: 403, error: 'This counter doesn’t show the tee sheet.' };
    if (!needsBookingApproval(session, action, t.waiveFee)) return { ok: false, status: 409, error: 'You can do this yourself — no manager’s PIN needed.' };
    target = { id: b.id, what: 'booking', terms: t.terms, amountCents: t.amountCents, keys: bookingKeys(action, t.waiveFee), all: true };
  } else {
    const saleId = typeof input.saleId === 'string' ? input.saleId : '';
    const sale = saleId ? await prisma.shopSale.findFirst({ where: { id: saleId, courseId: session.courseId }, select: { id: true, totalCents: true } }) : null;
    if (!sale) return { ok: false, status: 404, error: 'Sale not found.' };
    const t = approvalTerms(action, { amountCents: input.amountCents, lines: input.lines, restock: input.restock, saleTotalCents: sale.totalCents });
    if (!t.ok) return { ok: false, status: 400, error: t.error };
    if (!needsApproval(session, action, t.byItem)) return { ok: false, status: 409, error: 'You can do this yourself — no manager’s PIN needed.' };
    target = { id: sale.id, what: 'sale', terms: t.terms, amountCents: t.amountCents, keys: approvalKeys(action, t.byItem), all: false };
  }
  const reason = String(input.reason ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, APPROVAL_REASON_MAX);

  const r = await enterCounterPin(req, deviceToken, input.pin, now, {
    approve: { accept: a => mayApprove(a, session, target.keys, target.all), detail: `${action} on ${target.what} ${target.id} for ${counter.personId}` },
  });
  if (!r.ok) {
    if (r.reason === 'device') return { ok: false, status: 410, error: r.error, pin: r };
    if (r.reason === 'locked') return { ok: false, status: 429, error: r.error, pin: r };
    return { ok: false, status: 401, error: PIN_WRONG, pin: r };
  }
  // The PIN was typed on this session's own tablet (its device cookie): never anyone else's.
  if (r.actor.deviceId !== counter.deviceId) return { ok: false, status: 401, error: PIN_WRONG, pin: { ok: false, reason: 'wrong', error: PIN_WRONG, triesLeft: 0 } };
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + APPROVAL_TTL_MS);
  await prisma.counterApproval.create({ data: {
    courseId: session.courseId, deviceId: counter.deviceId, counterId: counter.counterId,
    requestedById: counter.personId, requestedBy: session.actorLabel,
    approvedById: r.actor.personId, approvedBy: r.actor.actorLabel, approverLogin: `${r.actor.login!.type}:${r.actor.login!.id}`,
    action, targetId: target.id, terms: target.terms, amountCents: target.amountCents, reason, tokenHash: hashToken(token), createdAt: now, expiresAt,
  } });
  return { ok: true, token, expiresAt, approvedBy: r.actor.actorName };
}

/**
 * Use an approval for exactly this action, once. The route calls it after every other check has passed and right
 * before it acts. Returns the approval's id (to record what it was used for) or why not.
 */
export async function useApproval(session: ResolvedSession, token: unknown, action: ApprovalAction, saleId: string, terms: string, now = new Date(), keysNow?: { keys: PermissionKey[]; all: boolean }): Promise<{ ok: true; approvalId: string; approvedBy: string } | Fail> {
  const counter = session.counter;
  if (!counter || typeof token !== 'string' || token.length < 20 || token.length > 200) return { ok: false, status: 403, error: APPROVAL_MISMATCH };
  const tokenHash = hashToken(token);
  const used = await prisma.counterApproval.updateMany({
    where: { tokenHash, courseId: session.courseId, deviceId: counter.deviceId, requestedById: counter.personId, action, targetId: saleId, terms, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  if (used.count !== 1) return { ok: false, status: 403, error: APPROVAL_MISMATCH };
  const a = await prisma.counterApproval.findUniqueOrThrow({ where: { tokenHash }, select: { id: true, approvedById: true, approvedBy: true, approverLogin: true, createdAt: true } });
  // The approver again, now: their PIN still live and the same one they typed (part 4b: a PIN reset or given again
  // after the approval ends it, pinSetAt), their login still on and still holding the key(s).
  const person = await prisma.counterPerson.findFirst({ where: { id: a.approvedById, courseId: session.courseId, active: true, pinHash: { not: null } }, select: { staffId: true, operatorId: true, pinSetAt: true } });
  const { keys, all } = keysNow ?? { keys: approvalKeys(action as typeof SHOP_APPROVAL_ACTIONS[number], JSON.parse(terms)?.lines !== undefined), all: false };
  let still = false;
  if (person?.pinSetAt && person.pinSetAt > a.createdAt) still = false;
  else if (person?.operatorId && a.approverLogin === `owner:${person.operatorId}`) {
    still = (await prisma.course.findUnique({ where: { id: session.courseId }, select: { operatorId: true } }))?.operatorId === person.operatorId;
  } else if (person?.staffId && a.approverLogin === `staff:${person.staffId}`) {
    const row = await staffAuthRow(person.staffId);
    const off = await prisma.courseStaff.findFirst({ where: { id: person.staffId, disabledAt: { not: null } }, select: { id: true } });
    still = !!row && row.active && !row.removedAt && !off && row.courseId === session.courseId && holds(resolveMemberPermissions(row), keys, all);
  }
  if (!still) return { ok: false, status: 403, error: 'The manager who approved this can no longer approve it. Ask another manager.' };
  return { ok: true, approvalId: a.id, approvedBy: a.approvedBy };
}

/**
 * Part 4b: use a tee-sheet approval for exactly this booking and these terms, worked out from the booking as it is NOW
 * (so a booking that changed since the approval misses), with the approver checked for every key the action needs.
 */
export async function useBookingApproval(session: ResolvedSession, token: unknown, action: BookingApprovalAction, bookingId: string, input: { amountCents?: unknown; waiveFee?: unknown }, now = new Date()): Promise<{ ok: true; approvalId: string; approvedBy: string } | Fail> {
  const b = await prisma.booking.findFirst({ where: { id: bookingId, courseId: session.courseId }, select: { totalAmount: true, cancellationFeeTotal: true } });
  if (!b) return { ok: false, status: 404, error: 'Not found' };
  const t = bookingTerms(action, b, input);
  if (!t.ok) return { ok: false, status: 403, error: APPROVAL_MISMATCH };
  return useApproval(session, token, action, bookingId, t.terms, now, { keys: bookingKeys(action, t.waiveFee), all: true });
}

/** What a used approval did (a refund's id, a voided sale's id). Never throws: the approval is already recorded as used. */
export async function recordApprovalResult(approvalId: string, resultId: string): Promise<void> {
  try { await prisma.counterApproval.update({ where: { id: approvalId }, data: { resultId: resultId.slice(0, 64) } }); }
  catch (e) { console.error(JSON.stringify({ ev: 'counter_approval.result.fail', approvalId, error: e instanceof Error ? e.message : String(e) })); }
}
