// CONTRACT-PLANS and LAUNCH-BONUS (Cam 2026-12-17). Pure and browser-safe: the plan names, the bonus tiers and the
// words every surface uses for them. The writes are lib/contract-plans.ts (server only).
//
// Plans: a free one-month trial; a one-year contract, which qualifies for a launch bonus while slots remain; or
// month-to-month, cancel anytime, with no bonus. A trial that ends with no choice made moves to month-to-month
// (assumption, built 2026-12-17, waiting on Cam's confirmation).

export type ContractPlan = 'trial' | 'one_year' | 'month_to_month';
export const CONTRACT_PLANS: ContractPlan[] = ['trial', 'one_year', 'month_to_month'];
export const isContractPlan = (v: unknown): v is ContractPlan => typeof v === 'string' && (CONTRACT_PLANS as string[]).includes(v);

export const PLAN_WORDS: Record<ContractPlan, { label: string; line: string }> = {
  trial: { label: 'Free one-month trial', line: 'Try GreenReserve free for one month, then choose one year or month-to-month.' },
  one_year: { label: 'One-year contract', line: 'A one-year term. Qualifies for a launch signing bonus while slots remain.' },
  month_to_month: { label: 'Month-to-month', line: 'Cancel anytime. No signing bonus.' },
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

/**
 * CONTRACT-PLANS-LIVE: whether a course may pick its own plan in the dashboard. Off until Cam approves the operator
 * agreement version with these terms (legal/documents/operator-agreement/2027-01-01.md, a draft): until then the plan
 * is recorded by GreenReserve in Admin, and the course only sees it.
 */
export const CONTRACT_PLANS_LIVE = false;
