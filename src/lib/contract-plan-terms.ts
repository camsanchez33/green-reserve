// CONTRACT-PLANS and LAUNCH-BONUS (Cam 2026-12-17). Pure and browser-safe: the plan names, the bonus tiers and the
// words every surface uses for them. The writes are lib/contract-plans.ts (server only).
//
// Plans: a free one-month trial; a one-year contract, which qualifies for a launch bonus while slots remain; or
// month-to-month, cancel anytime, with no bonus. A trial that ends with no choice made moves to month-to-month
// (Cam 2026-12-17).

export type ContractPlan = 'trial' | 'one_year' | 'month_to_month';
export const CONTRACT_PLANS: ContractPlan[] = ['trial', 'one_year', 'month_to_month'];
export const isContractPlan = (v: unknown): v is ContractPlan => typeof v === 'string' && (CONTRACT_PLANS as string[]).includes(v);

export const PLAN_WORDS: Record<ContractPlan, { label: string; line: string }> = {
  trial: { label: 'Free one-month trial', line: 'Try GreenReserve free for one month, then choose one year or month-to-month.' },
  one_year: { label: 'One-year contract', line: 'A one-year term. Qualifies for a launch signing bonus while slots remain, paid quarterly.' },
  month_to_month: { label: 'Month-to-month', line: 'Cancel anytime; it ends at the end of that month. No signing bonus.' },
};

/** '' is a course with no plan recorded yet (every course made before CONTRACT-PLANS). */
export function planLabel(plan: string): string {
  return isContractPlan(plan) ? PLAN_WORDS[plan].label : 'No plan recorded';
}

export const TRIAL_DAYS = 30;

export type BonusTier = 'first' | 'next';
/** The order slots are handed out in: the first tier's one slot, then the next tier's nine. */
export const BONUS_TIERS: { tier: BonusTier; label: string; slots: number; amountCents: number }[] = [
  { tier: 'first', label: 'First course', slots: 1, amountCents: 1_000_000 },
  { tier: 'next', label: 'Next 9 courses', slots: 9, amountCents: 600_000 },
];
export const bonusTier = (t: string) => BONUS_TIERS.find(b => b.tier === t);

/** The operator agreement version that offers the plans. Plans are live once it is the current, published version
 *  (`contractPlansLive()` in lib/contract-plans, server only); there is no other switch (#795). */
export const PLANS_AGREEMENT_VERSION = '2027-01-01';

/** The one sentence a course reads about bonus places (agreement §8: GreenReserve confirms them in its own order, Cam
 *  2026-12-18), on the signing step and the plan notice alike. */
export const bonusPlacesLine = (nextCents: number) =>
  `GreenReserve confirms launch bonus places once courses are live, in the order it confirms them (next open: $${(nextCents / 100).toLocaleString('en-US')}).`;

/** #795: what a course owner may move to on its own. A course with no plan picks any (at signing); a trial picks one
 *  year or month-to-month; month-to-month may take one year. Leaving one year is never the owner's (a commitment). */
export function ownerMayChoose(from: string, to: ContractPlan): boolean {
  if (!isContractPlan(from)) return true;
  if (from === 'trial') return to === 'one_year' || to === 'month_to_month';
  if (from === 'month_to_month') return to === 'one_year';
  return false;
}
