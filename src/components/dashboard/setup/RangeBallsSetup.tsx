'use client';
// Onboarding v2 (lanes/build.md "Course onboarding and counter mode — APPROVED", the Range balls paragraph; Cam
// 2026-12-03, "range balls are important"): the short Range balls section under Rates and tee times in the setup frame.
// "Do you sell range balls?" Yes shows the course's one bucket list (the real RangeBuckets, in its setup mode) and the
// switch "Offer them on your booking page with tee times" (Course.sellRangeOnline), turned on when they answer Yes.
// Buckets show online only with a range, balls not included and the switch on (lib/range-buckets onlineRangeOn), so
// Yes also saves hasDrivingRange and rangeBallsFree:false. The switch is the owner's (the settings route refuses staff).
// No (they don't sell range balls): the online switch goes off (owner), and with no bucket on sale the course has no
// range for golfers (hasDrivingRange false). Buckets already on sale are never hidden here: they stay on the register,
// only not online, and the section says so. An answer shows only once its save went through.
// No reads the bucket list again first, so a bucket added a moment ago is never hidden. Only the owner can take buckets
// off the booking page: a manager's No while they are online changes nothing and says so. A course that hasn't
// answered (no range, nothing on sale) shows neither answer chosen.
import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { dfetch } from '@/lib/dashboard-fetch';
import { RangeBuckets } from '@/components/dashboard/settings/RangeBuckets';
import { SetupSwitch } from './SetupSwitch';

export type Flags = { hasDrivingRange: boolean; rangeBallsFree: boolean; sellRangeOnline: boolean; ownerLogin: boolean; buckets: { active: boolean }[] };

/** What an answer saves. Yes: a range whose balls are sold, offered online when the owner answers. No: not online
 *  (owner), and no range at all only when no bucket is on sale. */
export function answerBody(yes: boolean, f: Flags): Record<string, unknown> {
  if (yes) return { hasDrivingRange: true, rangeBallsFree: false, ...(f.ownerLogin ? { sellRangeOnline: true } : {}) };
  return { ...(f.ownerLogin && f.sellRangeOnline ? { sellRangeOnline: false } : {}), ...(f.buckets.some(b => b.active) ? {} : { hasDrivingRange: false }) };
}

/** Buckets are on the booking page now (lib/range-buckets onlineRangeOn's three facts). */
export const onlineNow = (f: Pick<Flags, 'hasDrivingRange' | 'sellRangeOnline' | 'rangeBallsFree'>) => f.hasDrivingRange && f.sellRangeOnline && !f.rangeBallsFree;
export const OWNER_ONLY_OFFLINE = 'Only the owner can take them off your booking page.';

/** What No does, from the list as it is now: a manager can't take online buckets offline (nothing is saved and Yes
 *  stays); otherwise answerBody(false). */
export function planNo(f: Flags): { blocked: true } | { blocked: false; body: Record<string, unknown> } {
  if (!f.ownerLogin && onlineNow(f)) return { blocked: true };
  return { blocked: false, body: answerBody(false, f) };
}

/** No, against a fresh read of the bucket list (never the one loaded with the page). */
export async function answerNo(read: () => Promise<Flags | string>): Promise<{ error: string } | { fresh: Flags; plan: ReturnType<typeof planNo> }> {
  const fresh = await read();
  if (typeof fresh === 'string') return { error: fresh };
  return { fresh, plan: planNo(fresh) };
}

/** The answer the saved course gives: Yes for a range whose balls are sold, No for balls included with a round, and
 *  none yet for a course with no range. */
export const initialAnswer = (f: Pick<Flags, 'hasDrivingRange' | 'rangeBallsFree'>): boolean | null =>
  sellsRangeBalls(f) ? true : f.hasDrivingRange && f.rangeBallsFree ? false : null;

const pick = (on: boolean) => 'min-h-[44px] px-5 rounded-[8px] text-[13.5px] ' + (on ? 'bg-[var(--op-sel)] text-ink font-semibold' : 'text-ink-soft');

/** What the course has saved means: Yes only for a range whose balls are sold (not included with a round). */
export const sellsRangeBalls = (f: { hasDrivingRange: boolean; rangeBallsFree: boolean }) => f.hasDrivingRange && !f.rangeBallsFree;

export function RangeBallsSetup({ onSaved }: { onSaved?: (fields: Record<string, unknown>) => void }) {
  const [f, setF] = useState<Flags | null>(null);
  const [sells, setSells] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    dfetch<Flags>('/api/operator/range-buckets').then(r => {
      if (!r.ok) { setErr(r.error); return; }
      setF(r.data);
      setSells(initialAnswer(r.data));
    });
  }, []);

  async function save(body: Record<string, unknown>): Promise<boolean> {
    setBusy(true); setErr('');
    const r = await dfetch('/api/operator/settings', { method: 'PATCH', body: JSON.stringify(body) });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return false; }
    onSaved?.(body);
    return true;
  }
  async function answer(yes: boolean) {
    if (!f || busy || sells === yes) return;
    setNote(''); setErr('');
    let cur = f, body: Record<string, unknown>;
    if (yes) body = answerBody(true, f);
    else {
      setBusy(true);
      const r = await answerNo(async () => { const x = await dfetch<Flags>('/api/operator/range-buckets'); return x.ok ? x.data : x.error; });
      setBusy(false);
      if ('error' in r) { setErr(r.error); return; }
      cur = r.fresh; setF(r.fresh);
      if (r.plan.blocked) { setNote(OWNER_ONLY_OFFLINE); return; } // nothing saved, the answer stays as it was
      body = r.plan.body;
    }
    if (Object.keys(body).length && !(await save(body))) return; // nothing changes on screen when the save failed
    setF({ ...cur, ...body });
    setSells(yes);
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
      {sells === false && f?.buckets.some(b => b.active) && <p className="px-3 py-[11px] border-t border-line text-[13px] text-ink-soft">Your buckets stay on the register. They aren’t offered online.</p>}
      {note && <p className="px-3 py-[11px] border-t border-line text-[13px] text-ink-soft">{note}</p>}
      {err && <p role="alert" className="px-3 pb-2 text-[12.5px] text-bad">{err}</p>}
    </Card>
  );
}
