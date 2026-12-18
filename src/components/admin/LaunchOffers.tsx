'use client';
// LAUNCH-BONUS and CONTRACT-PLANS (Cam 2026-12-17): the launch offers on admin's Golf courses page. How many signing
// bonus slots are left in each tier, which course claimed which, how many real courses are on each plan, and the
// free trials ending in the next two weeks. Reads GET /api/admin/contract-plans (viewer or above, Courses area). The
// owner can free a claimed slot, with a reason (POST action 'release'). Nothing here pays a bonus: GreenReserve pays
// it outside the app.
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import g from '@/app/admin/admin-glass.module.css';
import { useAdminSession } from '@/lib/admin-session-context';
import { stepUpFetch } from '@/lib/step-up-client';

type Tier = { tier: string; label: string; slots: number; amountCents: number; claimed: number; remaining: number };
type Claim = { id: string; courseId: string; courseName: string; tier: string; slot: number; amountCents: number; claimedAt: string; claimedBy: string; releasedAt: string | null; releasedBy: string; releaseNote: string };
type Data = { tiers: Tier[]; claims: Claim[]; plans: Record<string, number>; trialsEnding: { id: string; name: string; trialEndsAt: string | null }[]; waiting?: { id: string; name: string; since: string | null }[] };

const usd = (c: number) => `$${(c / 100).toLocaleString('en-US')}`;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }) : '');
// Claimed and freed are moments, shown on this browser's day; term dates (above) are calendar days stored at 00:00 UTC.
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');

export function LaunchOffers() {
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const owner = useAdminSession().role === 'owner';

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const r = await fetch('/api/admin/contract-plans', { cache: 'no-store' });
      if (r.status === 403) { setD(null); return; } // a login without the Courses area sees nothing here
      if (!r.ok) { setFailed(true); return; }
      setD(await r.json() as Data);
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function release(c: Claim) {
    // The reason box comes from stepUpFetch (the server answers reason_required), as for every reason-taking action.
    setBusy(c.id); setMsg('');
    try {
      const r = await stepUpFetch('/api/admin/contract-plans', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'release', claimId: c.id }) });
      const b = await r.json().catch(() => ({})) as { error?: string };
      setMsg(r.ok ? (c.tier === 'first' ? 'Freed. The $10,000 slot is one-time, so it is not offered again.' : 'Slot freed.') : b.error || 'That didn’t save. Try again.');
      if (r.ok) await load();
    } catch { setMsg('That didn’t save. Try again.'); }
    setBusy('');
  }

  if (failed) return <div className={`${g.glass} ${g.note}`} role="alert"><span>Launch offers didn’t load.</span><button type="button" onClick={load}>Try again</button></div>;
  if (!d) return null;
  const live = d.claims.filter(c => !c.releasedAt);
  const waiting = d.waiting ?? [];
  const placesLeft = d.tiers.reduce((n, t) => n + t.remaining, 0);
  return (
    <section aria-label="Launch offers" style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 16 }}>
      <div className={g.kpis}>
        {d.tiers.map(t => (
          <div key={t.tier} className={`${g.glass} ${g.kpi}`}>
            <span className={g.kpiL}>{t.label} bonus, {usd(t.amountCents)}</span>
            <span className={g.kpiV}>{t.remaining} of {t.slots} left</span>
            <span className={g.kpiC}>{t.claimed} claimed</span>
          </div>
        ))}
        <div className={`${g.glass} ${g.kpi}`}>
          <span className={g.kpiL}>Contract plans</span>
          <span className={g.kpiV}>{d.plans.one_year ?? 0} one-year</span>
          <span className={g.kpiC}><b>{d.plans.trial ?? 0}</b> on trial · <b>{d.plans.month_to_month ?? 0}</b> month-to-month · <b>{d.plans.none ?? 0}</b> none recorded</span>
        </div>
      </div>
      {(live.length > 0 || d.trialsEnding.length > 0 || d.claims.length > 0 || waiting.length > 0) && (
        <div className={`${g.glass} ${g.note}`} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
          {waiting.length > 0 && (
            <p>{placesLeft > 0 ? 'Waiting for a bonus place, earliest one-year start first: ' : 'Live on one year with no bonus place (none are left): '}{waiting.map((w, i) => <span key={w.id}>{i > 0 && ', '}<Link href={`/admin/courses/${w.id}`}>{w.name}</Link>{w.since ? ` ${day(w.since)}` : ''}</span>)}.{placesLeft > 0 && owner ? ' Claim each on its plan card.' : ''}</p>
          )}
          {d.trialsEnding.length > 0 && (
            <p>Trials ending soon: {d.trialsEnding.map((t, i) => <span key={t.id}>{i > 0 && ', '}<Link href={`/admin/courses/${t.id}`}>{t.name}</Link> {day(t.trialEndsAt)}</span>)}. A trial that ends with no choice moves to month-to-month.</p>
          )}
          {d.claims.length > 0 && <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} style={{ alignSelf: 'flex-start' }}>{open ? 'Hide who claimed' : `Who claimed (${live.length})`}</button>}
          {open && (
            <table style={{ width: '100%', fontSize: 13 }}>
              <thead><tr><th style={{ textAlign: 'left' }}>Course</th><th style={{ textAlign: 'left' }}>Bonus</th><th style={{ textAlign: 'left' }}>Claimed</th><th /></tr></thead>
              <tbody>
                {d.claims.map(c => (
                  <tr key={c.id} style={c.releasedAt ? { opacity: 0.6 } : undefined}>
                    <td><Link href={`/admin/courses/${c.courseId}`}>{c.courseName}</Link></td>
                    <td>{usd(c.amountCents)} · {c.tier === 'first' ? 'first course' : `slot ${c.slot} of 9`}</td>
                    <td>{when(c.claimedAt)}{c.claimedBy ? `, by ${c.claimedBy}` : ''}{c.releasedAt ? ` · freed ${when(c.releasedAt)} (${c.releaseNote})` : ''}</td>
                    <td style={{ textAlign: 'right' }}>{owner && !c.releasedAt && <button type="button" onClick={() => release(c)} disabled={busy === c.id}>{busy === c.id ? 'Freeing…' : 'Free slot'}</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {msg && <p aria-live="polite">{msg}</p>}
        </div>
      )}
    </section>
  );
}
