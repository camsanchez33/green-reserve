'use client';
// Setup's "Range balls": the course's one bucket list (name, balls, price), the same data and route Settings →
// Amenities uses (/api/operator/range-buckets, lib/range-buckets; AMENITIES-2). Each row saves itself when you leave
// it; a bucket that is removed is stopped ("active: false"), as Settings' Stop selling does. Range balls are never
// included with a round, so there is no such question here.
import { useEffect, useState } from 'react';
import { dfetch } from '@/lib/dashboard-fetch';
import { FIELD } from '@/components/dashboard/settings/ui';
import { Money } from './SetupRows';

export type Bucket = { id: string; name: string; rangeBalls: number | null; priceCents: number; active: boolean };
const dollars = (c: number) => (c / 100).toFixed(2);
export const cents = (v: string) => Math.round(Number(v) * 100);

function BucketRow({ b, disabled, onSaved }: { b: Bucket | null; disabled: boolean; onSaved: (b: Bucket) => void }) {
  const [name, setName] = useState(b?.name ?? '');
  const [balls, setBalls] = useState(b ? String(b.rangeBalls ?? '') : '');
  const [price, setPrice] = useState(b ? dollars(b.priceCents) : '');
  const [id, setId] = useState(b?.id ?? '');
  const [saved, setSaved] = useState<Bucket | null>(b);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function leave() {
    if (busy || disabled) return;
    const whole = name.trim() && Number(balls) > 0 && price.trim() !== '' && cents(price) >= 0;
    if (!whole) return;
    const changed = !saved || name.trim() !== saved.name || Number(balls) !== saved.rangeBalls || cents(price) !== saved.priceCents;
    if (!changed) return;
    setBusy(true); setErr('');
    const r = saved
      ? await dfetch<{ bucket: Bucket }>('/api/operator/range-buckets', { method: 'PATCH', body: JSON.stringify({ id, name, balls: Number(balls), priceCents: cents(price) }) })
      : await dfetch<{ bucket: Bucket }>('/api/operator/range-buckets', { method: 'POST', body: JSON.stringify({ name, balls: Number(balls), priceCents: cents(price) }) });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    setId(r.data.bucket.id); setSaved(r.data.bucket); onSaved(r.data.bucket);
  }
  async function remove() {
    if (!saved) { onSaved({ id: '', name: '', rangeBalls: null, priceCents: 0, active: false }); return; }
    setBusy(true); setErr('');
    const r = await dfetch<{ bucket: Bucket }>('/api/operator/range-buckets', { method: 'PATCH', body: JSON.stringify({ id, active: false }) });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    onSaved(r.data.bucket);
  }
  return (
    <div>
      <div className="grid grid-cols-[minmax(0,1fr)_72px_104px_44px] min-[821px]:grid-cols-[minmax(0,1fr)_90px_130px_44px] gap-2 items-center">
        <input value={name} onChange={e => setName(e.target.value)} onBlur={leave} aria-label="Bucket name" disabled={disabled} className={FIELD} />
        <input value={balls} onChange={e => setBalls(e.target.value)} onBlur={leave} aria-label="Balls" inputMode="numeric" disabled={disabled} className={FIELD} />
        <Money value={price} onChange={setPrice} onBlur={leave} label="Price" disabled={disabled} />
        <button type="button" onClick={remove} disabled={busy || disabled} aria-label="Remove this bucket" className="min-h-[44px] text-[20px] text-ink-muted hover:text-ink disabled:opacity-50">×</button>
      </div>
      {err && <p role="alert" className="mt-1 text-[13px] text-bad">{err}</p>}
    </div>
  );
}

export function RangeRows({ disabled }: { disabled: boolean }) {
  const [list, setList] = useState<{ key: string; b: Bucket | null }[] | null>(null);
  const [loadErr, setLoadErr] = useState('');
  useEffect(() => {
    dfetch<{ buckets: Bucket[] }>('/api/operator/range-buckets').then(r => {
      if (r.ok) setList(r.data.buckets.filter(b => b.active).map(b => ({ key: b.id, b })));
      else setLoadErr(r.error);
    });
  }, []);
  if (loadErr) return <p role="alert" className="text-[13px] text-bad">Range buckets didn’t load — {loadErr}</p>;
  if (!list) return <p className="text-[13px] text-ink-muted">Loading…</p>;
  return (
    <div className="grid gap-2">
      {list.map(x => (
        <BucketRow key={x.key} b={x.b} disabled={disabled}
          onSaved={b => setList(l => (l ?? []).flatMap(y => (y.key !== x.key ? [y] : b.active ? [{ ...y, b }] : [])))} />
      ))}
      <button type="button" disabled={disabled} onClick={() => setList(l => [...(l ?? []), { key: 'new' + Date.now(), b: null }])}
        className="min-h-[44px] rounded-lg border border-dashed border-line text-[14px] text-ink-soft hover:text-ink disabled:opacity-50">Add a bucket</button>
    </div>
  );
}
