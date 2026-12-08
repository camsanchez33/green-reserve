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
import { randomBytes } from 'crypto';
import { prisma } from './prisma';
import { hashToken } from './token-hash';
import { enterCounterPin, PIN_WRONG, type CounterActor, type PinEntry } from './counter-pin';
import { can, staffAuthRow, type ResolvedSession } from './session';
import { resolveMemberPermissions } from './team-access';
import type { PermissionKey } from './staff-permissions';

export const APPROVAL_TTL_MS = 2 * 60 * 1000;
export const APPROVAL_ACTIONS = ['shop.refund', 'shop.void_cash'] as const;
export type ApprovalAction = typeof APPROVAL_ACTIONS[number];
export const APPROVAL_REASON_MAX = 200;
/** Said when an approval is missing, spent, expired or for something else. */
export const APPROVAL_NEEDED = 'A manager’s PIN is needed for this.';
export const APPROVAL_MISMATCH = 'That approval doesn’t match this. Ask for the manager’s PIN again.';

type Fail = { ok: false; status: 400 | 403 | 404 | 409; error: string };

/**
 * The exact terms an approval covers, as one canonical string (and the amount when it is typed). Pure. The route that
 * uses an approval works its terms out from ITS request the same way, so anything different misses.
 *   shop.refund: by items ({ lines: [{ lineId, quantity }] }, sorted, each once; restock unless false) or a typed
 *     amount ({ amountCents }, required here: an approval never covers "whatever is left"; restock only if true).
 *   shop.void_cash: the sale's own total (the caller passes it from the sale, never from the request).
 */
export function approvalTerms(action: ApprovalAction, input: { amountCents?: unknown; lines?: unknown; restock?: unknown; saleTotalCents?: number }): { ok: true; terms: string; amountCents: number | null; byItem: boolean } | { ok: false; error: string } {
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
export function approvalKeys(action: ApprovalAction, byItem: boolean): PermissionKey[] {
  if (action === 'shop.refund') return byItem ? ['shop.return', 'money.refund'] : ['money.refund'];
  return ['shop.return', 'money.refund'];
}

/** Does this session need a manager's PIN for it? Only a counter session that holds none of the keys. */
export function needsApproval(session: Pick<ResolvedSession, 'isStaff' | 'permissions' | 'counter'>, action: ApprovalAction, byItem: boolean): boolean {
  return !!session.counter && !approvalKeys(action, byItem).some(k => can(session, k));
}

/** May the person behind this PIN approve it, now? A login's PIN only: the owner, or a staff login holding a key. */
async function mayApprove(actor: CounterActor, session: ResolvedSession, keys: PermissionKey[]): Promise<boolean> {
  if (!actor.login || actor.courseId !== session.courseId || actor.personId === session.counter?.personId) return false;
  if (actor.login.type === 'owner') {
    const c = await prisma.course.findUnique({ where: { id: session.courseId }, select: { operatorId: true } });
    return c?.operatorId === actor.login.id;
  }
  const row = await staffAuthRow(actor.login.id);
  if (!row || !row.active || row.removedAt || row.courseId !== session.courseId) return false;
  const disabled = await prisma.courseStaff.findFirst({ where: { id: actor.login.id, disabledAt: { not: null } }, select: { id: true } });
  if (disabled) return false;
  const perms = resolveMemberPermissions(row);
  return keys.some(k => perms.includes(k));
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
  const saleId = typeof input.saleId === 'string' ? input.saleId : '';
  const sale = saleId ? await prisma.shopSale.findFirst({ where: { id: saleId, courseId: session.courseId }, select: { id: true, totalCents: true } }) : null;
  if (!sale) return { ok: false, status: 404, error: 'Sale not found.' };
  const t = approvalTerms(action, { amountCents: input.amountCents, lines: input.lines, restock: input.restock, saleTotalCents: sale.totalCents });
  if (!t.ok) return { ok: false, status: 400, error: t.error };
  if (!needsApproval(session, action, t.byItem)) return { ok: false, status: 409, error: 'You can do this yourself — no manager’s PIN needed.' };
  const keys = approvalKeys(action, t.byItem);
  const reason = String(input.reason ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, APPROVAL_REASON_MAX);

  const r = await enterCounterPin(req, deviceToken, input.pin, now, {
    approve: { accept: a => mayApprove(a, session, keys), detail: `${action} on sale ${sale.id} for ${counter.personId}` },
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
    action, targetId: sale.id, terms: t.terms, amountCents: t.amountCents, reason, tokenHash: hashToken(token), createdAt: now, expiresAt,
  } });
  return { ok: true, token, expiresAt, approvedBy: r.actor.actorName };
}

/**
 * Use an approval for exactly this action, once. The route calls it after every other check has passed and right
 * before it acts. Returns the approval's id (to record what it was used for) or why not.
 */
export async function useApproval(session: ResolvedSession, token: unknown, action: ApprovalAction, saleId: string, terms: string, now = new Date()): Promise<{ ok: true; approvalId: string; approvedBy: string } | Fail> {
  const counter = session.counter;
  if (!counter || typeof token !== 'string' || token.length < 20 || token.length > 200) return { ok: false, status: 403, error: APPROVAL_MISMATCH };
  const tokenHash = hashToken(token);
  const used = await prisma.counterApproval.updateMany({
    where: { tokenHash, courseId: session.courseId, deviceId: counter.deviceId, requestedById: counter.personId, action, targetId: saleId, terms, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  if (used.count !== 1) return { ok: false, status: 403, error: APPROVAL_MISMATCH };
  const a = await prisma.counterApproval.findUniqueOrThrow({ where: { tokenHash }, select: { id: true, approvedById: true, approvedBy: true, approverLogin: true } });
  // The approver again, now: their PIN still live, their login still on and still holding a key.
  const person = await prisma.counterPerson.findFirst({ where: { id: a.approvedById, courseId: session.courseId, active: true, pinHash: { not: null } }, select: { staffId: true, operatorId: true } });
  const byItem = JSON.parse(terms)?.lines !== undefined;
  const keys = approvalKeys(action, byItem);
  let still = false;
  if (person?.operatorId && a.approverLogin === `owner:${person.operatorId}`) {
    still = (await prisma.course.findUnique({ where: { id: session.courseId }, select: { operatorId: true } }))?.operatorId === person.operatorId;
  } else if (person?.staffId && a.approverLogin === `staff:${person.staffId}`) {
    const row = await staffAuthRow(person.staffId);
    const off = await prisma.courseStaff.findFirst({ where: { id: person.staffId, disabledAt: { not: null } }, select: { id: true } });
    still = !!row && row.active && !row.removedAt && !off && row.courseId === session.courseId && keys.some(k => resolveMemberPermissions(row).includes(k));
  }
  if (!still) return { ok: false, status: 403, error: 'The manager who approved this can no longer approve it. Ask another manager.' };
  return { ok: true, approvalId: a.id, approvedBy: a.approvedBy };
}

/** What a used approval did (a refund's id, a voided sale's id). Never throws: the approval is already recorded as used. */
export async function recordApprovalResult(approvalId: string, resultId: string): Promise<void> {
  try { await prisma.counterApproval.update({ where: { id: approvalId }, data: { resultId: resultId.slice(0, 64) } }); }
  catch (e) { console.error(JSON.stringify({ ev: 'counter_approval.result.fail', approvalId, error: e instanceof Error ? e.message : String(e) })); }
}
