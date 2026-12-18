'use client';
// CONTRACT-PLANS (Cam 2026-12-17): the course's contract plan, in setup beside the agreements (and on the old
// onboarding's Sign step). #795: once the plans are live, a course with no plan picks one in the signing step below,
// and a trial (or month-to-month) course can move on here. Shows nothing to a staff login or when it can't be read.
import { useEffect, useState } from 'react';
import { CONTRACT_PLANS, PLAN_WORDS, planLabel, isContractPlan, type ContractPlan } from '@/lib/contract-plan-terms';

type Data = { live: boolean; liveNow?: boolean; termAtGoLive?: boolean; plan: string; startedAt: string | null; trialEndsAt: string | null; contractEndsAt: string | null; bonusCents: number | null; slotsLeft: number | null; nextBonusCents: number | null; canChoose: ContractPlan[] };
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }) : '');
const usd = (c: number) => `$${(c / 100).toLocaleString('en-US')}`;

export function ContractPlanNotice() {
  const [d, setD] = useState<Data | null>(null);
  const [tick, setTick] = useState(0);
  const [confirm, setConfirm] = useState<ContractPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    let live = true;
    fetch('/api/operator/contract-plan', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).then(b => { if (live) setD(b); }).catch(() => {});
    return () => { live = false; };
  }, [tick]);
  async function choose(p: ContractPlan) {
    setBusy(true); setMsg('');
    try {
      // One year sends the figure on screen; it is checked if the course claims at the click (409 if it changed).
      const quoted = p === 'one_year' && d ? { quotedCents: d.nextBonusCents } : {};
      const r = await fetch('/api/operator/contract-plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan: p, ...quoted }) });
      const b = await r.json().catch(() => ({})) as { error?: string; bonus?: { claimed: boolean; amountCents?: number } | null };
      if (!r.ok) { setMsg(b.error || 'That didn’t save. Try again.'); setConfirm(null); setTick(t => t + 1); return; }
      setConfirm(null); setTick(t => t + 1);
      if (b.bonus?.claimed && b.bonus.amountCents) setMsg(`Saved. Your ${usd(b.bonus.amountCents)} launch bonus place is held.`);
    } catch { setMsg('That didn’t save. Check your connection and try again.'); } finally { setBusy(false); }
  }
  if (!d) return null;
  const chosen = isContractPlan(d.plan) ? d.plan : null;
  // Review of #786: until the agreement that offers the plans is live, a course with no plan recorded sees nothing
  // here, so the plans never sit above an agreement that still says 30 days' notice.
  // #795: a course with no plan picks it in the signing step below; one that signed but has no plan picks it here.
  if (!chosen && d.canChoose.length === 0) return null;
  return (
    <section aria-labelledby="contract-plan" className="mb-6 rounded-lg border border-line p-5">
      <h3 id="contract-plan" className="text-[15px] font-semibold text-ink">Your plan: {planLabel(d.plan)}</h3>
      <p className="mt-1 text-sm text-ink-soft">
        {chosen === 'trial' && <>Your free month ends {day(d.trialEndsAt)}. Before then, choose one year or month-to-month with us; if you don&apos;t choose, you move to month-to-month.</>}
        {chosen === 'one_year' && <>{d.termAtGoLive ? 'One year, starting the day you go live.' : `One year, ${day(d.startedAt)} to ${day(d.contractEndsAt)}.`}{d.bonusCents ? ` Includes a ${usd(d.bonusCents)} launch signing bonus.` : d.nextBonusCents && !d.liveNow ? ` A launch bonus (next: ${usd(d.nextBonusCents)}) is claimed when you go live, if a place is still open.` : ''}</>}
        {chosen === 'month_to_month' && <>Since {day(d.startedAt)}. Cancel anytime by email; it ends at the end of that month.</>}
      </p>
      {d.canChoose.length > 0 && (
        <div className="mt-3 space-y-2 text-sm">
          {CONTRACT_PLANS.filter(p => d.canChoose.includes(p)).map(p => (
            <div key={p} className="flex flex-wrap items-center gap-2">
              {confirm === p ? (
                <>
                  <span className="text-ink">Move to the {PLAN_WORDS[p].label.toLowerCase()}{p === 'one_year' ? ', a twelve-month commitment' : ''}?</span>
                  <button type="button" disabled={busy} onClick={() => choose(p)} className="rounded-md bg-pine px-3 py-1.5 text-white">{busy ? 'Saving…' : 'Confirm'}</button>
                  <button type="button" disabled={busy} onClick={() => setConfirm(null)} className="underline text-ink-soft">Cancel</button>
                </>
              ) : (
                <button type="button" onClick={() => { setConfirm(p); setMsg(''); }} className="rounded-md border border-line px-3 py-1.5 text-ink">
                  Choose {PLAN_WORDS[p].label.toLowerCase()}{p === 'one_year' && d.nextBonusCents ? ` (${usd(d.nextBonusCents)} bonus${d.liveNow ? '' : ' at go-live'})` : ''}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {msg && <p role="alert" className={'mt-2 text-sm ' + (msg.startsWith('Saved.') ? 'text-ok' : 'text-bad')}>{msg}</p>}
    </section>
  );
}
