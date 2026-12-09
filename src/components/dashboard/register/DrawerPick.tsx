'use client';
// COUNTER-MODE part 4b (Cam 2026-12-08, "Pick a counter's drawer"): at a course with counters, an email login picks
// which counter's register it is at before taking cash; the server remembers it in this browser for the day and checks
// it on every request (POST /api/operator/register-drawer). Shown by OpenRegister and the close-out.
import { useState } from 'react';
import { dfetch } from '@/lib/dashboard-fetch';

export type DrawerPickData = { counters: { id: string; name: string }[]; current: { id: string; name: string } | null };

export function DrawerPick({ data, onPicked, compact = false }: { data: DrawerPickData; onPicked: () => void; compact?: boolean }) {
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  async function pick(id: string) {
    setBusy(id); setError('');
    const r = await dfetch('/api/operator/register-drawer', { method: 'POST', body: JSON.stringify({ counterId: id }) });
    setBusy('');
    if (!r.ok) { setError(r.error); return; }
    setChanging(false); onPicked();
  }
  if (data.current && !changing) return (
    <p className="text-[13px] text-ink-soft">{data.current.name} register{compact ? '' : ' · '}{!compact && data.counters.length > 1 && <button type="button" onClick={() => setChanging(true)} className="font-medium text-pine hover:underline underline-offset-4">Change</button>}</p>
  );
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[14px] font-semibold text-ink">Which register are you at?</p>
      {data.counters.length === 0
        ? <p className="text-[13px] text-ink-soft">No counter here takes cash.</p>
        : <div className="flex flex-wrap gap-2">{data.counters.map(c => (
          <button key={c.id} type="button" disabled={!!busy} onClick={() => pick(c.id)}
            className={'h-10 px-4 rounded-lg text-[13px] font-semibold border ' + (data.current?.id === c.id ? 'bg-pine text-white border-pine' : 'bg-white text-ink border-line hover:border-pine') + ' disabled:opacity-50'}>{busy === c.id ? '…' : c.name}</button>
        ))}</div>}
      {error && <p role="alert" className="text-[12.5px] text-bad">{error}</p>}
    </div>
  );
}
