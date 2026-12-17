'use client';
// CONTRACT-PLANS (Cam 2026-12-17): the course's contract plan, in setup beside the agreements (and on the old
// onboarding's Sign step). Read only: GreenReserve records the plan with the course until CONTRACT_PLANS_LIVE. Shows
// nothing to a staff login or when it can't be read (the agreements below still work).
import { useEffect, useState } from 'react';
import { CONTRACT_PLANS, PLAN_WORDS, planLabel, isContractPlan } from '@/lib/contract-plan-terms';

type Data = { live: boolean; plan: string; startedAt: string | null; trialEndsAt: string | null; contractEndsAt: string | null; bonusCents: number | null; slotsLeft: number | null };
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }) : '');
const usd = (c: number) => `$${(c / 100).toLocaleString('en-US')}`;

export function ContractPlanNotice() {
  const [d, setD] = useState<Data | null>(null);
  useEffect(() => {
    let live = true;
    fetch('/api/operator/contract-plan', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).then(b => { if (live) setD(b); }).catch(() => {});
    return () => { live = false; };
  }, []);
  if (!d) return null;
  const chosen = isContractPlan(d.plan) ? d.plan : null;
  // Review of #786: until the agreement that offers the plans is live, a course with no plan recorded sees nothing
  // here, so the plans never sit above an agreement that still says 30 days' notice.
  if (!chosen && !d.live) return null;
  return (
    <section aria-labelledby="contract-plan" className="mb-6 rounded-lg border border-line p-5">
      <h3 id="contract-plan" className="text-[15px] font-semibold text-ink">Your plan: {planLabel(d.plan)}</h3>
      <p className="mt-1 text-sm text-ink-soft">
        {chosen === 'trial' && <>Your free month ends {day(d.trialEndsAt)}. Before then, choose one year or month-to-month with us; if you don&apos;t choose, you move to month-to-month.</>}
        {chosen === 'one_year' && <>One year, {day(d.startedAt)} to {day(d.contractEndsAt)}.{d.bonusCents ? ` Includes a ${usd(d.bonusCents)} launch signing bonus.` : ''}</>}
        {chosen === 'month_to_month' && <>Since {day(d.startedAt)}. Cancel anytime.</>}
        {!chosen && <>Pick one with us on your call. Courses pay GreenReserve no software fees on any plan.</>}
      </p>
      {!chosen && (
        <ul className="mt-3 space-y-1.5 text-sm">
          {CONTRACT_PLANS.map(p => <li key={p}><span className="text-ink font-medium">{PLAN_WORDS[p].label}.</span> <span className="text-ink-soft">{PLAN_WORDS[p].line}{p === 'one_year' && d.slotsLeft != null ? ` ${d.slotsLeft} of 10 left.` : ''}</span></li>)}
        </ul>
      )}
    </section>
  );
}
