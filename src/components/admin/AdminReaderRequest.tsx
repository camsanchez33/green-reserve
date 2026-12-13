'use client';
// READER-LEND (Cam 2026-12-08: "every single course"): admin asks for a lent card reader on a course's behalf, from
// the course page's Setup tab (lib/reader-orders requestReader, audited). For a course set up the old way, which has
// no setup page for the owner to ask from. Nothing is charged. Starts from the course's own address.
import { useState } from 'react';
import { INPUT_COMPACT as INPUT } from '@/components/ui/field';

export type ShipTo = { name: string; line1: string; line2: string; city: string; state: string; zip: string };
const FIELDS: { k: keyof ShipTo; label: string; w: string; max: number }[] = [
  { k: 'name', label: 'Send it to', w: 'w-56', max: 100 }, { k: 'line1', label: 'Street address', w: 'w-56', max: 120 },
  { k: 'line2', label: 'Suite or unit', w: 'w-28', max: 120 }, { k: 'city', label: 'City', w: 'w-36', max: 80 },
  { k: 'state', label: 'State', w: 'w-14', max: 2 }, { k: 'zip', label: 'ZIP', w: 'w-24', max: 10 },
];
const act = 'text-xs font-medium text-pine hover:underline disabled:opacity-50 disabled:no-underline';

export function AdminReaderRequest({ start, busy, onSend }: { start: ShipTo; busy: boolean; onSend: (model: 's700' | 's710', shipTo: ShipTo) => Promise<boolean> }) {
  const [model, setModel] = useState<'s700' | 's710'>('s700');
  const [ship, setShip] = useState<ShipTo>(start);
  return (
    <div className="px-5 py-3 border-t border-line-soft flex flex-col gap-2">
      <span className="text-xs text-ink-muted">No reader requested. Ask for one for this course.</span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <select value={model} onChange={e => setModel(e.target.value === 's710' ? 's710' : 's700')} aria-label="Reader" className={INPUT + ' w-48'}>
          <option value="s700">Stripe Reader S700 (Wi-Fi)</option>
          <option value="s710">Stripe Reader S710 (cellular)</option>
        </select>
        {FIELDS.map(f => (
          <input key={f.k} value={ship[f.k]} onChange={e => setShip(s => ({ ...s, [f.k]: e.target.value }))} maxLength={f.max} aria-label={f.label} placeholder={f.label} className={INPUT + ' ' + f.w} />
        ))}
        <button type="button" className={act} disabled={busy} onClick={() => onSend(model, ship)}>Request a reader</button>
      </span>
    </div>
  );
}
