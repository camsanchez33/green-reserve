// Course events: the pure helpers the event pages also run in the browser (checklist defaults,
// the shotgun window, group labels). Client-safe: this file must never import prisma, Stripe or
// a secret (scripts/client-bundle-test.ts checks). lib/course-events re-exports every one.

/** The default prep checklist (Cam 2026-10-22), due N days before the event (negative = after). */
export const DEFAULT_TASKS: { label: string; daysBefore: number }[] = [
  { label: 'Confirm the headcount', daysBefore: 7 },
  { label: 'Order the food', daysBefore: 5 },
  { label: 'Make the pairings', daysBefore: 2 },
  { label: 'Cart signs, scorecards and rules sheet', daysBefore: 1 },
  { label: 'Send the final invoice', daysBefore: -1 },
];

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m: number) => { const c = Math.max(0, Math.min(23 * 60 + 59, m)); return `${String(Math.floor(c / 60)).padStart(2, '0')}:${String(c % 60).padStart(2, '0')}`; };

/**
 * A shotgun holds every tee from an hour before the start (groups get to their
 * holes) to the end of the round: 4½ hours for 18, 2¼ for 9 (Cam 2026-10-22).
 */
export function shotgunWindow(start: string, holes: number): { from: string; to: string } {
  const s = toMin(start);
  return { from: toTime(s - 60), to: toTime(s + (holes <= 9 ? 135 : 270)) };
}

/** The default checklist item a guarantee answers. */
export const HEADCOUNT_TASK = 'Confirm the headcount';

/**
 * Revamp 3 fix 10 (Cam 2026-10-29): a shotgun with more groups than holes puts two
 * groups on a hole — they read 1A, 1B (by group number), never two "hole 1"s.
 * A hole with one group reads just its number.
 */
export function shotgunLabels(groups: { groupNo: number; startHole: number | null }[]): Map<number, string> {
  const byHole = new Map<number, number[]>();
  for (const g of groups) if (g.startHole != null) byHole.set(g.startHole, [...new Set([...(byHole.get(g.startHole) ?? []), g.groupNo])]);
  const out = new Map<number, string>();
  for (const [hole, gs] of byHole) {
    const sorted = [...gs].sort((a, b) => a - b);
    sorted.forEach((g, i) => out.set(g, sorted.length > 1 ? `${hole}${String.fromCharCode(65 + Math.min(i, 25))}` : String(hole)));
  }
  return out;
}

/**
 * Revamp 3 fix 10: a tee-times event's group N starts at the Nth time it holds — or
 * nowhere, when a booking in the window left it fewer times than groups. Never the
 * first time again, which may be a public booking's.
 */
export function groupStartTime(groupNo: number, heldTimes: string[]): string | null {
  return heldTimes[groupNo - 1] ?? null;
}

/**
 * "Bill at Save" (#751). The organizer's bill made by event setup carries who saved it plus this ending in its
 * createdBy, so setup (and the Payments tab) can tell it from a link staff sent themselves.
 */
export const SETUP_BILL_BY = ' at setup';
export const isSetupBill = (p: { createdBy: string }) => p.createdBy.endsWith(SETUP_BILL_BY);
/** The note a setup bill gets when staff cancel it on the Payments tab (#768). A stored marker: never reword it, or bills
 * already cancelled stop counting as cancelled and Change details would make them again. */
export const STAFF_VOID_NOTE = 'Cancelled by staff.';
/**
 * Cam 2026-12-17 (#768, "No, only from the Payments tab"): once staff cancel setup's bill, Change details never makes it
 * again; a new bill comes only from the Payments tab. True when the organizer's latest setup bill is one staff cancelled.
 * `pays` in the order they were made.
 */
export const setupBillCancelled = (pays: { playerId: string | null; groupKey: string; kind: string; status: string; createdBy: string; note: string }[]) => {
  const last = pays.filter(p => !p.playerId && !p.groupKey && p.kind !== 'player' && isSetupBill(p)).at(-1);
  return !!last && last.status === 'void' && last.note === STAFF_VOID_NOTE;
};

/**
 * Cam 2026-12-13 (#751): "Players expected if it's being ran by an organization and if the course is hosting it then
 * it is by player." The organizer's bill is for the players expected, or the organizer's guarantee once they give
 * one, and grows only when more are on the list. It never shrinks to a list still being filled in.
 * (An event the course hosts, where players pay, has no organizer bill: each player pays their own.)
 */
export function organizerBillHeadcount(e: { players: number; guaranteedPlayers?: number | null }, entrants: number): number {
  return Math.max(e.guaranteedPlayers ?? e.players, entrants, 0);
}

/** Cam 2026-12-13 (#751): the organizer pays in one payment, or a deposit now (an amount or a percent of the bill) and the rest later. */
export type BillPlan = { kind: 'one' } | { kind: 'deposit'; cents?: number; percent?: number };

/** The deposit a plan asks for on a bill of `totalCents` (0 for one payment). */
export function depositCentsOf(plan: BillPlan, totalCents: number): number {
  if (plan.kind !== 'deposit') return 0;
  if (plan.percent != null) return Math.round(totalCents * plan.percent / 100);
  return plan.cents ?? 0;
}
