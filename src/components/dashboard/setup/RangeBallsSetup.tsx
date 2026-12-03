'use client';
// Onboarding v2 (lanes/build.md "Course onboarding and counter mode — APPROVED", the Range balls paragraph; Cam
// 2026-12-03, "range balls are important"): the short Range balls section under Rates and tee times in the setup frame.
// "Do you sell range balls?" Yes shows the course's one bucket list (the real RangeBuckets, in its setup mode) and the
// switch "Offer them on your booking page with tee times" (Course.sellRangeOnline), turned on when they answer Yes.
// Buckets show online only with a range, balls not included and the switch on (lib/range-buckets onlineRangeOn), so
// Yes also saves hasDrivingRange and rangeBallsFree:false. The switch is the owner's (the settings route refuses staff).
import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { dfetch } from '@/lib/dashboard-fetch';
import { RangeBuckets } from '@/components/dashboard/settings/RangeBuckets';
import { SetupSwitch } from './SetupSwitch';

type Flags = { hasDrivingRange: boolean; rangeBallsFree: boolean; sellRangeOnline: boolean; ownerLogin: boolean; buckets: { active: boolean }[] };

const pick = (on: boolean) => 'min-h-[44px] px-5 rounded-[8px] text-[13.5px] ' + (on ? 'bg-[var(--op-sel)] text-ink font-semibold' : 'text-ink-soft');

export function RangeBallsSetup({ onSaved }: { onSaved?: () => void }) {
  const [f, setF] = useState<Flags | null>(null);
  const [sells, setSells] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    dfetch<Flags>('/api/operator/range-buckets').then(r => {
      if (!r.ok) { setErr(r.error); return; }
      setF(r.data);
      // Answered already: a range whose balls are sold (or a bucket on sale) is Yes; balls included with a round is No.
      setSells(r.data.hasDrivingRange && !r.data.rangeBallsFree ? true : r.data.hasDrivingRange && r.data.rangeBallsFree ? false : r.data.buckets.some(b => b.active) ? true : null);
    });
  }, []);

  async function save(body: Record<string, unknown>): Promise<boolean> {
    setBusy(true); setErr('');
    const r = await dfetch('/api/operator/settings', { method: 'PATCH', body: JSON.stringify(body) });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return false; }
    onSaved?.();
    return true;
  }
  async function answer(yes: boolean) {
    if (!f || busy) return;
    setSells(yes);
    const online = yes && f.ownerLogin;
    const body = yes ? { hasDrivingRange: true, rangeBallsFree: false, ...(online ? { sellRangeOnline: true } : {}) } : (f.ownerLogin && f.sellRangeOnline ? { sellRangeOnline: false } : null);
    if (body && await save(body)) setF({ ...f, ...(yes ? { hasDrivingRange: true, rangeBallsFree: false } : {}), sellRangeOnline: yes ? (online || f.sellRangeOnline) : false });
  }
  async function flipOnline(next: boolean) {
    if (f && await save({ sellRangeOnline: next })) setF({ ...f, sellRangeOnline: next });
  }

  return (
    <Card className="pb-1.5">
      <div className="px-3 pt-3 pb-1.5"><h3 className="text-[15px] font-semibold text-ink">Range balls</h3></div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-[11px] border-t border-line text-[13.5px]">
        <span className="font-medium text-ink">Do you sell range balls?</span>
        <span role="radiogroup" aria-label="Do you sell range balls?" className="inline-flex gap-0.5 p-[3px] rounded-[10px] border border-line op-well">
          <button type="button" role="radio" aria-checked={sells === true} disabled={!f} onClick={() => answer(true)} className={pick(sells === true)}>Yes</button>
          <button type="button" role="radio" aria-checked={sells === false} disabled={!f} onClick={() => answer(false)} className={pick(sells === false)}>No</button>
        </span>
      </div>
      {sells && f && (
        <>
          <div className="px-3 pt-2 border-t border-line">
            <div aria-hidden="true" className="hidden sm:flex gap-2 pt-1 text-[12.5px] text-ink-muted"><span className="w-40">Bucket</span><span className="w-20">Balls</span><span className="w-[58px]" /><span className="w-24">Price</span></div>
            <RangeBuckets setup />
          </div>
          <div className="flex items-center justify-between gap-4 px-3 py-[11px] border-t border-line text-[13.5px]">
            <span id="sw-range-online" className="font-medium text-ink">Offer them on your booking page with tee times</span>
            <SetupSwitch on={f.sellRangeOnline} onChange={flipOnline} labelledBy="sw-range-online" disabled={busy || !f.ownerLogin} />
          </div>
        </>
      )}
      {err && <p role="alert" className="px-3 pb-2 text-[12.5px] text-bad">{err}</p>}
    </Card>
  );
}
