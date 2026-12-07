'use client';
// DEVICE-NAMES (Cam 2026-12-07): Team → Devices, the owner's short list of the computers and tablets signed in to the
// course's dashboard: name, who last used it, when. Rename, and Remove (its next sign-in asks for a name again; nobody
// is signed out). Data: /api/operator/devices (owner only, this course only).
import { useCallback, useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { dfetch } from '@/lib/dashboard-fetch';
import { toast } from '@/components/dashboard/Toast';
import { Popup, FIELD } from '@/components/dashboard/settings/ui';
import { LINK, LINK_BAD, PRIMARY, Field, whenShort } from './shared';

type Device = { id: string; name: string; label: string; who: string; lastSeenAt: string; current: boolean };
const NAME_MAX = 40;

function RenamePopup({ device, onClose, onSaved }: { device: Device; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(device.name);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function save() {
    if (busy || !name.trim()) return;
    setBusy(true); setErr('');
    const r = await dfetch(`/api/operator/devices/${encodeURIComponent(device.id)}`, { method: 'PATCH', body: JSON.stringify({ name: name.trim() }) });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    toast('Device renamed.', 'ok');
    onSaved();
  }
  return (
    <Popup label="Rename device" onClose={onClose} busy={busy}>
      <form className="contents" onSubmit={e => { e.preventDefault(); save(); }}>
        <h3 className="text-[18px] font-semibold text-ink">Rename device</h3>
        <Field label="Device name"><input value={name} onChange={e => setName(e.target.value)} maxLength={NAME_MAX} autoComplete="off" autoFocus placeholder="Front desk iPad" className={FIELD} /></Field>
        {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
        <div className="flex items-center gap-3 border-t border-line pt-3">
          <button type="button" className={LINK} onClick={onClose} disabled={busy}>Cancel</button>
          <span className="flex-1" />
          <button type="submit" className={PRIMARY} disabled={busy || !name.trim()}>Save</button>
        </div>
      </form>
    </Popup>
  );
}

export function DevicesCard() {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState<Device | null>(null);
  const [removing, setRemoving] = useState('');

  const load = useCallback(async () => {
    const r = await dfetch<{ devices: Device[] }>('/api/operator/devices');
    if (r.ok && Array.isArray(r.data?.devices)) { setDevices(r.data.devices); setError(''); return; }
    setError(r.ok ? 'The device list came back empty.' : r.error);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function remove(d: Device) {
    if (removing) return;
    if (!confirm(`Remove “${d.label}”? It keeps working, but the next sign-in on it asks for a name again.`)) return;
    setRemoving(d.id);
    const r = await dfetch(`/api/operator/devices/${encodeURIComponent(d.id)}`, { method: 'DELETE' });
    setRemoving('');
    if (!r.ok) { toast(r.error); return; }
    toast('Device removed.', 'ok');
    await load();
  }

  return (
    <Card className="pt-1 pb-1.5">
      <div className="flex items-center gap-2.5 px-3.5 py-2">
        <b className="text-[14px] font-semibold text-ink">Devices</b>
        <span className="text-[12.5px] text-ink-muted">Named the first time each one signs in</span>
      </div>
      {error && <p role="alert" className="px-3.5 py-2 border-t border-line text-[12.5px] text-bad">{error}</p>}
      {!devices && !error && <p className="px-3.5 py-2 border-t border-line text-[12.5px] text-ink-muted">Loading…</p>}
      {devices && !devices.length && <p className="px-3.5 py-2 border-t border-line text-[12.5px] text-ink-muted">None yet. Each computer or tablet shows here after it signs in.</p>}
      {devices?.map(d => (
        <div key={d.id} className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 px-3.5 py-1.5 min-h-[44px] border-t border-line text-[13.5px] text-ink">
          <span className="min-w-0">
            <span className="block truncate">{d.label}{d.current && <em className="not-italic text-[12px] text-ink-muted ml-1">this one</em>}</span>
            <small className="block sm:hidden text-[12px] text-ink-muted truncate">{[d.who, whenShort(d.lastSeenAt)].filter(Boolean).join(' · ')}</small>
          </span>
          <span className="hidden sm:block text-[12.5px] text-ink-muted">{[d.who, whenShort(d.lastSeenAt)].filter(Boolean).join(' · ')}</span>
          <span className="flex items-center gap-3">
            <button type="button" className={LINK} onClick={() => setRenaming(d)}>Rename</button>
            <button type="button" className={LINK_BAD} onClick={() => remove(d)} disabled={removing === d.id}>Remove</button>
          </span>
        </div>
      ))}
      {renaming && <RenamePopup device={renaming} onClose={() => setRenaming(null)} onSaved={() => { setRenaming(null); load(); }} />}
    </Card>
  );
}
