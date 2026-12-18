'use client';
// CONTRACT-PLANS and LAUNCH-BONUS (Cam 2026-12-17): the course's contract plan on its admin page (Setup tab). Shows
// the plan, its dates and any launch-bonus slot the course holds, and lets a manager or the owner record a plan: a
// free one-month trial, a one-year contract (the owner's alone) or month-to-month. Recording never takes a bonus
// place; the owner's "Claim bonus place" does, for a live one-year course (Cam 2026-12-18). A trial is converted here by recording the plan the course chose; one that ends with no
// choice moves to month-to-month on its own (the hourly cron). Reads and writes /api/admin/contract-plans.
import { useCallback, useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { StatusDot } from '@/components/ui/StatusDot';
import { CONTRACT_PLANS, PLAN_WORDS, planLabel, type ContractPlan } from '@/lib/contract-plan-terms';
import { useAdminSession } from '@/lib/admin-session-context';
import { stepUpFetch } from '@/lib/step-up-client';

type Claim = { tier: string; slot: number; amountCents: number; claimedAt: string; releasedAt: string | null };
type Tier = { tier: string; label: string; remaining: number; slots: number; amountCents: number };
type Data = { course: { isTest: boolean; archived?: boolean; liveNow?: boolean; termAtGoLive?: boolean; plan: string; startedAt: string | null; trialEndsAt: string | null; contractEndsAt: string | null; today?: string; bonusChoiceUntil?: string | null; bonusWindowOk?: boolean }; claim: Claim | null; tiers: Tier[] };

const usd = (c: number) => `$${(c / 100).toLocaleString('en-US')}`;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }) : '');
// Claimed and freed are moments, shown on this browser's day; term dates are calendar days stored at 00:00 UTC.
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const today = () => new Date().toISOString().slice(0, 10);
const whyWords = (why?: string) => why === 'none_left' ? 'No launch bonus slots are left.'
  : why === 'test_course' ? 'A test course never claims a launch bonus.'
  : why === 'archived' ? 'An archived course never claims a launch bonus.'
  : why === 'not_live' ? 'Claim the launch bonus here once the course is live.'
  : why === 'not_one_year' ? 'Only a one-year course claims a launch bonus.'
  : why === 'already_claimed' ? 'This course already has its bonus on record.'
  : why === 'chosen_late' ? 'Chose one year too late for a bonus.' : '';

export function ContractPlanCard({ courseId }: { courseId: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState('');
  const [plan, setPlan] = useState<ContractPlan | ''>('');
  const [start, setStart] = useState(today());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const role = useAdminSession().role;
  const canEdit = role === 'owner' || role === 'manager';
  // A one-year contract is a twelve-month commitment: the owner's alone (the server says so too).
  const plans = CONTRACT_PLANS.filter(p => p !== 'one_year' || role === 'owner');

  const load = useCallback(async () => {
    setFailed('');
    try {
      const r = await fetch(`/api/admin/contract-plans?courseId=${encodeURIComponent(courseId)}`, { cache: 'no-store' });
      if (r.status === 403) { setD(null); return; }
      if (!r.ok) { setFailed('The contract plan didn’t load.'); return; }
      const b = await r.json() as Data;
      // The Starts field opens on the course's own today (Cam 2026-12-18: term dates are the course's own day).
      setD(b); setPlan(''); if (b.course?.today) setStart(b.course.today);
    } catch { setFailed('The contract plan didn’t load.'); }
  }, [courseId]);
  useEffect(() => { load(); }, [load]);

  // Cam 2026-12-18: Set live never takes a bonus place; he claims it here for a live one-year course.
  async function claim() {
    if (busy) return;
    setBusy(true); setMsg(null);
    try {
      const r = await stepUpFetch('/api/admin/contract-plans', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'claim', courseId }) });
      const b = await r.json().catch(() => ({})) as { error?: string; bonus?: { claimed: boolean; why?: string; amountCents?: number } };
      if (!r.ok) setMsg({ ok: false, text: b.error || 'That didn’t save. Try again.' });
      else {
        setMsg(b.bonus?.claimed ? { ok: true, text: `Claimed the ${usd(b.bonus.amountCents ?? 0)} launch bonus.` } : { ok: false, text: whyWords(b.bonus?.why) || 'Nothing was claimed.' });
        await load();
      }
    } catch { setMsg({ ok: false, text: 'That didn’t save. Try again.' }); }
    setBusy(false);
  }

  async function save() {
    if (!plan || busy) return;
    setBusy(true); setMsg(null);
    try {
      const r = await stepUpFetch('/api/admin/contract-plans', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'set', courseId, plan, startedAt: start }) });
      const b = await r.json().catch(() => ({})) as { error?: string; bonus?: { claimed: boolean; why?: string; amountCents?: number; tier?: string } | null };
      if (!r.ok) setMsg({ ok: false, text: b.error || 'That didn’t save. Try again.' });
      else {
        const bonus = b.bonus;
        const note = !bonus ? '' : bonus.claimed ? ` Claimed the ${usd(bonus.amountCents ?? 0)} launch bonus.` : whyWords(bonus.why) ? ` ${whyWords(bonus.why)}` : '';
        setMsg({ ok: true, text: `Saved.${note}` });
        await load();
      }
    } catch { setMsg({ ok: false, text: 'That didn’t save. Try again.' }); }
    setBusy(false);
  }

  if (failed) return <Card className="p-6"><p className="text-sm text-bad" role="alert">{failed} <button type="button" onClick={load} className="underline">Try again</button></p></Card>;
  if (!d) return null;
  const c = d.course;
  const left = d.tiers.reduce((n, t) => n + t.remaining, 0);
  return (
    <Card className="p-6">
      <h3 className="text-[13px] font-semibold text-ink">Contract plan</h3>
      <p className="mt-1 text-[15px] text-ink">{planLabel(c.plan)}</p>
      <p className="text-sm text-ink-soft">
        {c.plan === 'trial' && <>Started {day(c.startedAt)}. The free month ends {day(c.trialEndsAt)}; with no choice made it moves to month-to-month.</>}
        {c.plan === 'one_year' && (c.termAtGoLive ? <>Starts the day the course first goes live.</> : <>{day(c.startedAt)} to {day(c.contractEndsAt)}.</>)}
        {c.plan === 'month_to_month' && <>Since {day(c.startedAt)}. Cancel anytime, no bonus.</>}
        {c.bonusChoiceUntil && (c.bonusWindowOk ? (c.plan !== 'one_year' && <> Bonus if one year by {day(c.bonusChoiceUntil)}.</>) : c.plan === 'one_year' ? <> {whyWords('chosen_late')}</> : <> Too late for a bonus.</>)}
        {!c.plan && <>Nothing recorded yet.</>}
      </p>
      {d.claim && (
        <p className="mt-2 text-sm flex items-center gap-1.5">
          <StatusDot status={d.claim.releasedAt ? 'neutral' : 'ok'} />
          {d.claim.releasedAt ? `Launch bonus slot freed ${when(d.claim.releasedAt)}` : `Launch bonus ${usd(d.claim.amountCents)} (${d.claim.tier === 'first' ? 'first course' : `slot ${d.claim.slot} of 9`}), claimed ${when(d.claim.claimedAt)}`}
        </p>
      )}
      {role === 'owner' && c.plan === 'one_year' && c.liveNow && !c.isTest && !c.archived && !d.claim && left > 0 && c.bonusWindowOk !== false && (
        <div className="mt-3 flex items-center gap-3">
          <button type="button" onClick={claim} disabled={busy} className="px-4 py-2 border border-line text-sm font-medium text-ink rounded-md disabled:opacity-50">{busy ? 'Claiming…' : 'Claim bonus place'}</button>
          <span className="text-[13px] text-ink-soft">Live on one year, no place yet.</span>
        </div>
      )}
      {/* A manager can't move a course off one year (owner-only on the server), so it gets no form that can only fail. */}
      {canEdit && (role === 'owner' || c.plan !== 'one_year') && (
        <div className="mt-4 space-y-3">
          <fieldset className="space-y-2">
            <legend className="text-[13px] text-ink-soft mb-1">{c.plan === 'trial' ? 'Convert the trial, or change the plan' : 'Record a plan'}</legend>
            {plans.map(p => (
              <label key={p} className="flex items-start gap-2 text-sm cursor-pointer">
                <input type="radio" name={`plan-${courseId}`} value={p} checked={plan === p} onChange={() => setPlan(p)} className="mt-1" />
                <span><span className="text-ink">{PLAN_WORDS[p].label}</span><span className="block text-ink-soft text-[13px]">{PLAN_WORDS[p].line}{p === 'one_year' && !c.isTest && !d.claim ? ` ${left} of 10 slots left.` : ''}</span></span>
              </label>
            ))}
          </fieldset>
          <label className="flex items-center gap-2 text-sm text-ink-soft">Starts
            <input type="date" value={start} onChange={e => setStart(e.target.value)} className="border border-line rounded-md px-2 py-1 text-ink bg-white" />
          </label>
          <div className="flex items-center gap-3">
            <button type="button" onClick={save} disabled={!plan || busy} className="px-4 py-2 bg-pine hover:bg-pine-hover text-white text-sm font-medium rounded-md disabled:opacity-50">{busy ? 'Saving…' : 'Save plan'}</button>
            {msg && <span className={'text-sm ' + (msg.ok ? 'text-ok' : 'text-bad')} aria-live="polite">{msg.text}</span>}
          </div>
        </div>
      )}
    </Card>
  );
}
