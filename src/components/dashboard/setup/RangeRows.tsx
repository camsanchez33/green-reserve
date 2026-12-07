'use client';
// Setup's "Range balls": the course's one bucket list (name, balls, price), the same data and route Settings →
// Amenities uses (/api/operator/range-buckets, lib/range-buckets; AMENITIES-2). Each row saves itself when you leave
// it; a bucket that is removed is stopped ("active: false"), as Settings' Stop selling does. Range balls are never
// included with a round, so there is no such question here.
import { useEffect, useId, useRef, useState } from 'react';
import { dfetch } from '@/lib/dashboard-fetch';
import { FIELD } from '@/components/dashboard/settings/ui';
import { Money, useGate } from './SetupRows';

export type Bucket = { id: string; name: string; rangeBalls: number | null; priceCents: number; active: boolean };
const dollars = (c: number) => (c / 100).toFixed(2);
export const cents = (v: string) => Math.round(Number(v) * 100);

const PRICE_ERR = 'Enter the price as a number, like 9.00';
const BALLS_ERR = 'Enter the number of balls';
const HALF_ERR = 'Finish or remove this bucket';

function BucketRow({ b, disabled, onSaved }: { b: Bucket | null; disabled: boolean; onSaved: (b: Bucket) => void }) {
  const gate = useGate();
  const key = useId();
  const [name, setName] = useState(b?.name ?? '');
  const [balls, setBalls] = useState(b ? String(b.rangeBalls ?? '') : '');
  const [price, setPrice] = useState(b ? dollars(b.priceCents) : '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const idRef = useRef(b?.id ?? '');
  const savedRef = useRef<Bucket | null>(b);
  const inFlight = useRef(false);
  const again = useRef(false);
  const removeAfter = useRef(false);
  // The newest boxes, for a save that runs after an earlier one finishes.
  useEffect(() => () => gate.forget(key), [gate, key]);
  const vals = useRef({ name, balls, price });
  vals.current = { name, balls, price };

  /** One save of what is in the boxes now. null when saved or nothing to save; the refusal otherwise (also shown). */
  async function once(): Promise<string | null> {
    const v = vals.current;
    const filled = [v.name, v.balls, v.price].filter(x => x.trim()).length;
    if (filled === 0 && !savedRef.current) { setErr(''); return null; } // an empty new row is nothing to save
    // Half filled (a new bucket, or a saved one with a box cleared) is never dropped silently.
    if (filled < 3) { setErr(HALF_ERR); return HALF_ERR; }
    // Never skipped silently: a box that isn't a plain number says so under the row (a "$9" would otherwise show 9 and charge 8).
    if (!/^\d+$/.test(v.balls.trim()) || Number(v.balls) <= 0) { setErr(BALLS_ERR); return BALLS_ERR; }
    if (!/^\d+(\.\d{1,2})?$/.test(v.price.trim())) { setErr(PRICE_ERR); return PRICE_ERR; }
    const s = savedRef.current;
    if (s && v.name.trim() === s.name && Number(v.balls) === s.rangeBalls && cents(v.price) === s.priceCents) { setErr(''); return null; }
    setErr('');
    const r = s
      ? await dfetch<{ bucket: Bucket }>('/api/operator/range-buckets', { method: 'PATCH', body: JSON.stringify({ id: idRef.current, name: v.name, balls: Number(v.balls), priceCents: cents(v.price) }) })
      : await dfetch<{ bucket: Bucket }>('/api/operator/range-buckets', { method: 'POST', body: JSON.stringify({ name: v.name, balls: Number(v.balls), priceCents: cents(v.price) }) });
    if (!r.ok) { setErr(r.error); return r.error; }
    idRef.current = r.data.bucket.id; savedRef.current = r.data.bucket; onSaved(r.data.bucket);
    return null;
  }
  async function leave() {
    if (disabled) return;
    // An edit while a save is in flight is saved after it, from the boxes as they are then.
    if (inFlight.current) { again.current = true; return; }
    inFlight.current = true; setBusy(true);
    await gate.run(key, async () => {
      let e: string | null = null;
      do { again.current = false; e = await once(); } while (again.current && !e);
      return e;
    });
    inFlight.current = false; setBusy(false);
    if (removeAfter.current) { removeAfter.current = false; remove(); }
  }
  async function remove() {
    // A removal asked for during a save waits for it (the button stays enabled, so no click is swallowed).
    if (inFlight.current) { removeAfter.current = true; return; }
    const s = savedRef.current;
    if (!s) { gate.mark(key, false); onSaved({ id: '', name: '', rangeBalls: null, priceCents: 0, active: false }); return; }
    inFlight.current = true; setBusy(true); setErr('');
    const r = await gate.run(key, async () => {
      const x = await dfetch<{ bucket: Bucket }>('/api/operator/range-buckets', { method: 'PATCH', body: JSON.stringify({ id: idRef.current, active: false }) });
      if (!x.ok) { setErr(x.error); return x.error; }
      onSaved(x.data.bucket);
      return null;
    });
    inFlight.current = false; setBusy(false);
    return r;
  }
  return (
    <div onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) leave(); }}>
      <div className="grid grid-cols-[minmax(0,1fr)_72px_104px_44px] min-[821px]:grid-cols-[minmax(0,1fr)_90px_130px_44px] gap-2 items-center">
        <input value={name} onChange={e => setName(e.target.value)} aria-label="Bucket name" disabled={disabled} className={FIELD} />
        <input value={balls} onChange={e => setBalls(e.target.value)} aria-label="Balls" inputMode="numeric" disabled={disabled} className={FIELD} />
        <Money value={price} onChange={setPrice} label="Price" disabled={disabled} />
        <button type="button" onClick={remove} disabled={disabled} aria-label="Remove this bucket" className="min-h-[44px] text-[20px] text-ink-muted hover:text-ink disabled:opacity-50">×</button>
      </div>
      {busy && <p className="mt-1 text-[13px] text-ink-muted">Saving, not saved yet…</p>}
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
