'use client';
// COUNTER-MODE part 3: Team → Counters' popups. Every write goes to POST /api/operator/counters (owner only) or, for
// pairing, POST /api/counter/pair; a PIN comes back once and is shown once (PinPopup), never stored in the page.
import { useState } from 'react';
import { dfetch } from '@/lib/dashboard-fetch';
import { Popup, FIELD } from '@/components/dashboard/settings/ui';
import { LINK, PRIMARY, Field } from './shared';
import { useDashboardAccess } from '@/lib/use-dashboard-access';

export type CounterRow = { id: string; name: string };
export type Candidate = { kind: 'staff' | 'owner'; id: string; name: string };

const TABS: [string, string][] = [['teesheet', 'Tee sheet'], ['shop', 'Register'], ['members', 'Memberships'], ['events', 'Events']];
export const tabsLine = (tabs: string[]) => TABS.filter(([k]) => tabs.includes(k)).map(([, l]) => l).join(', ') || 'No tabs';

function Foot({ busy, can, label, onClose }: { busy: boolean; can: boolean; label: string; onClose: () => void }) {
  return (
    <div className="flex items-center gap-3 border-t border-line pt-3">
      <button type="button" className={LINK} onClick={onClose} disabled={busy}>Cancel</button>
      <span className="flex-1" />
      <button type="submit" className={PRIMARY} disabled={busy || !can}>{label}</button>
    </div>
  );
}

/** Send one action; null when it went through, else the route's sentence. */
async function act(body: Record<string, unknown>): Promise<{ error: string | null; pin?: string }> {
  const r = await dfetch<{ pin?: string }>('/api/operator/counters', { method: 'POST', body: JSON.stringify(body) });
  return r.ok ? { error: null, pin: typeof r.data?.pin === 'string' ? r.data.pin : undefined } : { error: r.error };
}

export function AddCounterPopup({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState('');
  const [tabs, setTabs] = useState<string[]>(['teesheet', 'shop']);
  const access = useDashboardAccess();
  // CASH-OFF-WORDS (Cam 2026-12-11): a course that doesn't take cash gets no "Takes cash" box; its counters are card only.
  const courseCashOff = access.loaded && !access.takesCash;
  const [cashBox, setCash] = useState(true);
  const cash = cashBox && !courseCashOff;
  const [left, setLeft] = useState('0');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const cents = Math.round(Number(left.replace(/[$,\s]/g, '')) * 100);
  async function save() {
    setBusy(true); setErr('');
    const r = await act({ action: 'add_counter', name: name.trim(), kind: tabs.includes('teesheet') ? 'pro_shop' : 'snack_bar', tabs, takesCash: cash, overnightCashCents: cash ? cents : 0 });
    setBusy(false);
    if (r.error) { setErr(r.error); return; }
    onSaved();
  }
  return (
    <Popup label="Add a counter" onClose={onClose} busy={busy}>
      <form className="contents" onSubmit={e => { e.preventDefault(); if (!busy) save(); }}>
        <h3 className="text-[18px] font-semibold text-ink">Add a counter</h3>
        <Field label="Name"><input value={name} onChange={e => setName(e.target.value)} maxLength={40} autoComplete="off" autoFocus className={FIELD} /></Field>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-[12.5px] text-ink-muted mb-1.5">What it shows</legend>
          {TABS.map(([k, l]) => (
            <label key={k} className="flex items-center gap-2.5 text-[13.5px] text-ink">
              <input type="checkbox" checked={tabs.includes(k)} onChange={e => setTabs(t => (e.target.checked ? [...t, k] : t.filter(x => x !== k)))} className="w-[17px] h-[17px] accent-pine" />{l}
            </label>
          ))}
        </fieldset>
        {!courseCashOff && <label className="flex items-center gap-2.5 text-[13.5px] text-ink">
          <input type="checkbox" checked={cash} onChange={e => setCash(e.target.checked)} className="w-[17px] h-[17px] accent-pine" />Takes cash
        </label>}
        {cash && <Field label="Cash left in it overnight"><input value={left} onChange={e => setLeft(e.target.value)} inputMode="decimal" autoComplete="off" className={FIELD} /></Field>}
        {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
        <Foot busy={busy} can={!!name.trim() && tabs.length > 0 && (!cash || Number.isFinite(cents))} label="Add counter" onClose={onClose} />
      </form>
    </Popup>
  );
}

export function AddPersonPopup({ counters, candidates, onClose, onPin }: { counters: CounterRow[]; candidates: Candidate[]; onClose: () => void; onPin: (name: string, pin: string) => void }) {
  const [who, setWho] = useState('');
  const [name, setName] = useState('');
  const [counterId, setCounterId] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const picked = candidates.find(c => `${c.kind}:${c.id}` === who);
  async function save() {
    setBusy(true); setErr('');
    const r = await act({ action: 'add_pin', kind: 'person', name: picked ? '' : name.trim(), counterId, staffId: picked?.kind === 'staff' ? picked.id : '', operatorId: picked?.kind === 'owner' ? picked.id : '' });
    setBusy(false);
    if (r.error || !r.pin) { setErr(r.error ?? 'No PIN came back. Try again.'); return; }
    onPin(picked?.name ?? name.trim(), r.pin);
  }
  return (
    <Popup label="Add a person" onClose={onClose} busy={busy}>
      <form className="contents" onSubmit={e => { e.preventDefault(); if (!busy) save(); }}>
        <h3 className="text-[18px] font-semibold text-ink">Add a person</h3>
        <Field label="Who">
          <select value={who} onChange={e => setWho(e.target.value)} className={FIELD}>
            <option value="">Counter staff, no login</option>
            {candidates.map(c => <option key={`${c.kind}:${c.id}`} value={`${c.kind}:${c.id}`}>{c.name}{c.kind === 'owner' ? ' (you)' : ''}</option>)}
          </select>
        </Field>
        {!picked && <Field label="Name"><input value={name} onChange={e => setName(e.target.value)} maxLength={40} autoComplete="off" className={FIELD} /></Field>}
        <Field label="Counter">
          <select value={counterId} onChange={e => setCounterId(e.target.value)} className={FIELD}>
            <option value="">Any counter</option>
            {counters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
        <Foot busy={busy} can={!!picked || !!name.trim()} label="Give a PIN" onClose={onClose} />
      </form>
    </Popup>
  );
}

/** The PIN, once. */
export function PinPopup({ name, pin, onClose }: { name: string; pin: string; onClose: () => void }) {
  return (
    <Popup label="New PIN" onClose={onClose}>
      <h3 className="text-[18px] font-semibold text-ink">{name}’s PIN</h3>
      <p className="text-[36px] font-semibold leading-none tabular-nums text-ink">{pin}</p>
      <p className="text-[13px] text-ink-soft">Give it to them now. It won’t be shown again.</p>
      <div className="flex border-t border-line pt-3"><span className="flex-1" /><button type="button" className={PRIMARY} onClick={onClose} autoFocus>Done</button></div>
    </Popup>
  );
}

/** "Make this a counter tablet": pairs THIS browser, signs the owner out of it, and opens the PIN pad. */
export function PairPopup({ counter, onClose }: { counter: CounterRow; onClose: () => void }) {
  const [name, setName] = useState(counter.name);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function pair() {
    setBusy(true); setErr('');
    const r = await dfetch<{ redirect?: string }>('/api/counter/pair', { method: 'POST', body: JSON.stringify({ counterId: counter.id, name: name.trim() }) });
    if (!r.ok) { setBusy(false); setErr(r.error); return; }
    window.location.assign('/dashboard/counter');
  }
  return (
    <Popup label="Make this a counter tablet" onClose={onClose} busy={busy}>
      <form className="contents" onSubmit={e => { e.preventDefault(); if (!busy) pair(); }}>
        <h3 className="text-[18px] font-semibold text-ink">Make this a counter tablet for {counter.name}?</h3>
        {/* #793 (Beast 2026-12-18): he paired his own computer by mistake in setup and was locked out; say which device this is. */}
        <p className="-mt-2 text-[13px] text-ink-soft">The device you are using right now becomes the {counter.name} tablet. Do this on that counter’s tablet or laptop itself, not your own device. You’ll be signed out here, and it opens to the PIN pad. It works for 90 days, or until it goes 14 days unused.</p>
        <Field label="Tablet name"><input value={name} onChange={e => setName(e.target.value)} maxLength={40} autoComplete="off" className={FIELD} /></Field>
        {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
        <Foot busy={busy} can label="Make it a counter tablet" onClose={onClose} />
      </form>
    </Popup>
  );
}

export { act as counterAction };
