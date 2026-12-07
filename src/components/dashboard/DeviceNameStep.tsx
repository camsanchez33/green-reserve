'use client';
// DEVICE-NAMES (Cam 2026-12-07): the one-time "Name this device" step after the first sign-in on a computer or tablet,
// and the same field to rename it later (tap the name in the ribbon; owner or staff, this device only).
// One field. Skip stores the browser ("Chrome on Mac") or "This device". It never blocks the dashboard: Skip, Escape
// and a click outside all close it, and a failed save closes it too (the first-time step asks again on the next load).
import { useState } from 'react';
import { Popup, FIELD, LINK, PRIMARY } from '@/components/dashboard/settings/ui';
import { dfetch } from '@/lib/dashboard-fetch';

export const DEVICE_NAME_MAX = 40;

export function DeviceNameStep({ suggestion, current, onDone }: {
  suggestion: string;
  /** Set when renaming a device that already has a name; left out for the first-time step. */
  current?: string;
  onDone: (name: string) => void;
}) {
  const renaming = current !== undefined;
  const [name, setName] = useState(current ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function send(body: { name: string } | { skip: true }) {
    if (busy) return;
    setBusy(true); setErr('');
    const r = await dfetch<{ name: string }>('/api/operator/devices/current', { method: 'POST', body: JSON.stringify(body) });
    setBusy(false);
    // A name the server refused (too long, odd characters, too many changes) stays here to say so; anything else closes the step.
    if (!r.ok && (r.status === 400 || r.status === 429) && 'name' in body) { setErr(r.error); return; }
    onDone(r.ok && r.data?.name ? r.data.name : (current ?? ''));
  }
  const close = renaming ? () => onDone(current ?? '') : () => send({ skip: true });
  const title = renaming ? 'Rename this device' : 'Name this device';

  return (
    <Popup label={title} onClose={close} busy={busy}>
      <form className="contents" onSubmit={e => { e.preventDefault(); if (name.trim()) send({ name: name.trim() }); }}>
        <div>
          <h3 className="text-[18px] font-semibold text-ink">{title}</h3>
          <p className="mt-0.5 text-[13px] text-ink-soft">The name shows at the top of the dashboard on this computer or tablet.</p>
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-semibold text-ink-soft">Device name</span>
          <input value={name} onChange={e => setName(e.target.value)} maxLength={DEVICE_NAME_MAX} autoComplete="off" autoFocus
            placeholder="Front desk iPad" className={FIELD} />
        </label>
        {!renaming && suggestion && <p className="-mt-2 text-[12.5px] text-ink-muted">Skip and it’s called “{suggestion}”. Tap the name at the top to change it later.</p>}
        {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
        <div className="flex items-center gap-3 border-t border-line pt-3">
          <button type="button" className={LINK} onClick={close} disabled={busy}>{renaming ? 'Cancel' : 'Skip'}</button>
          <span className="flex-1" />
          <button type="submit" className={PRIMARY} disabled={busy || !name.trim()}>Save</button>
        </div>
      </form>
    </Popup>
  );
}
