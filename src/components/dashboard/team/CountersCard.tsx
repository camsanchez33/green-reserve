'use client';
// COUNTER-MODE part 3 (Cam 2026-12-07): Team → Counters, the owner's alone. Each counter with what it shows, its
// shared PIN and its tablets; then the people with their own PIN. PINs are given and reset here and shown once
// (COUNTER-PINS); tablets are paired from the tablet itself ("Make this a counter tablet", #802: the same full-screen
// flow as setup's Set up your devices, install explained first, then the counter's PIN) and removed here
// (COUNTER-DEVICES-OWNER). The first visit makes the counters from setup's answers when there are none.
// Data: /api/operator/counters.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { dfetch } from '@/lib/dashboard-fetch';
import { toast } from '@/components/dashboard/Toast';
import { LINK, LINK_BAD, PlusButton, whenShort } from './shared';
import { AddCounterPopup, AddPersonPopup, PinPopup, counterAction, tabsLine, type Candidate, type CounterRow } from './CounterPopups';
import { DeviceSetupFlow } from '@/components/dashboard/setup/DeviceSetupFlow';
import { useDashboardAccess } from '@/lib/use-dashboard-access';

type Device = { id: string; name: string; pairedAt: string; lastUsedAt: string; current: boolean };
type Counter = CounterRow & { tabs: string[]; takesCash: boolean; shared: { personId: string; pinSetAt: string | null } | null; devices: Device[]; removedForGuessing: { id: string; name: string; at: string }[] };
type Person = { id: string; name: string; counterId: string | null; login: 'staff' | 'owner' | null; pinSetAt: string | null };
type Data = { counters: Counter[]; people: Person[]; candidates: Candidate[]; madeFromSetup: number; tabletsOn?: boolean };
type Open = null | { kind: 'counter' } | { kind: 'person' } | { kind: 'pair'; counter: CounterRow } | { kind: 'pin'; name: string; pin: string };

const ROW = 'flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3.5 py-1.5 min-h-[44px] border-t border-line text-[13.5px] text-ink';

/** `onChange`: called after each change made here (setup's frame re-reads its own view, #778). `pairLinks`: show
 *  "Make this a counter tablet" (off on setup's Set up your devices, which asks "What is this device?" itself). */
export function CountersCard({ onChange, pairLinks = true }: { onChange?: () => void; pairLinks?: boolean } = {}) {
  const access = useDashboardAccess();
  const courseCashOff = access.loaded && !access.takesCash; // CASH-OFF-WORDS: every counter reads "Card only" when the course doesn't take cash
  const [data, setData] = useState<Data | null>(null);
  const onChangeRef = useRef(onChange); onChangeRef.current = onChange; // the first load can make counters too
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Open>(null);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    const r = await dfetch<Data>('/api/operator/counters');
    if (r.ok && Array.isArray(r.data?.counters)) {
      setData(r.data); setError('');
      if (r.data.madeFromSetup > 0) { toast('Counters made from your setup answers.', 'ok'); onChangeRef.current?.(); }
      return;
    }
    setError(r.ok ? 'The counters came back empty.' : r.error);
  }, []);
  useEffect(() => { load(); }, [load]);
  const reload = async () => { await load(); onChange?.(); };
  // #778: setup's "Open Team → Counters" lands here (/dashboard/team#counters) once the card has loaded.
  const loaded = !!data;
  useEffect(() => {
    if (loaded && window.location.hash === '#counters') document.getElementById('counters')?.scrollIntoView({ block: 'start' });
  }, [loaded]);

  async function run(id: string, body: Record<string, unknown>, ask: string, done: string, name = '') {
    if (busy || !confirm(ask)) return;
    setBusy(id);
    const r = await counterAction(body);
    setBusy('');
    if (r.error) { toast(r.error); return; }
    if (r.pin) setOpen({ kind: 'pin', name, pin: r.pin }); else toast(done, 'ok');
    await reload();
  }
  const reset = (id: string, name: string) => run(id, { action: 'reset_pin', personId: id }, `Give ${name} a new PIN? The old one stops at once.`, '', name);
  const remove = (id: string, name: string) => run(id, { action: 'remove_pin', personId: id }, `Take ${name}’s PIN away?`, 'PIN removed.');
  const counterName = (id: string | null) => (id ? data?.counters.find(c => c.id === id)?.name ?? '' : 'Any counter');

  return (
    <Card id="counters" className="pt-1 pb-1.5 scroll-mt-4">
      <div className="flex items-center gap-2.5 px-3.5 py-2">
        <b className="text-[14px] font-semibold text-ink">Counters</b>
        <span className="flex-1" />
        {data && <PlusButton label="Add a counter" onClick={() => setOpen({ kind: 'counter' })} />}
      </div>
      {error && <p role="alert" className="px-3.5 py-2 border-t border-line text-[12.5px] text-bad">{error}</p>}
      {!data && !error && <p className="px-3.5 py-2 border-t border-line text-[12.5px] text-ink-muted">Loading…</p>}
      {data && !data.counters.length && <p className="px-3.5 py-2 border-t border-line text-[12.5px] text-ink-muted">None yet. Add one for each register.</p>}
      {data?.counters.map(c => (
        <section key={c.id} className="border-t border-line pb-1">
          <div className="flex flex-wrap items-center gap-x-3 px-3.5 pt-2 min-h-[44px]">
            <span className="min-w-0 flex-1"><b className="block font-semibold text-[13.5px] text-ink">{c.name}</b><small className="block text-[12px] text-ink-muted">{tabsLine(c.tabs)} · {c.takesCash && !courseCashOff ? 'Cash and card' : 'Card only'}</small></span>
            <button type="button" className={LINK_BAD} disabled={busy === c.id} onClick={() => run(c.id, { action: 'archive_counter', counterId: c.id }, `Archive ${c.name}? Its tablets and shared PIN stop at once.`, 'Counter archived.')}>Archive</button>
          </div>
          <div className={ROW}>
            <span className="flex-1 min-w-0">Shared PIN<small className="ml-2 text-[12px] text-ink-muted">{c.shared ? (c.shared.pinSetAt ? whenShort(c.shared.pinSetAt) : '') : 'None'}</small></span>
            {c.shared ? (
              <span className="flex items-center gap-3">
                <button type="button" className={LINK} disabled={!!busy} onClick={() => reset(c.shared!.personId, c.name)}>Reset</button>
                <button type="button" className={LINK_BAD} disabled={!!busy} onClick={() => remove(c.shared!.personId, c.name)}>Remove</button>
              </span>
            ) : (
              <button type="button" className={LINK} disabled={!!busy} onClick={() => run(c.id, { action: 'add_pin', kind: 'shared', counterId: c.id }, `Give ${c.name} one PIN everyone at it shares?`, '', c.name)}>Give one</button>
            )}
          </div>
          {c.devices.map(d => (
            <div key={d.id} className={ROW}>
              <span className="flex-1 min-w-0 truncate">{d.name || 'Tablet'}{d.current && <em className="not-italic text-[12px] text-ink-muted ml-1">this one</em>}<small className="ml-2 text-[12px] text-ink-muted">{whenShort(d.lastUsedAt)}</small></span>
              <button type="button" className={LINK_BAD} disabled={busy === d.id} onClick={() => run(d.id, { action: 'remove_device', deviceId: d.id }, `Remove ${d.name || 'this tablet'}? It stops at once.`, 'Tablet removed.')}>Remove</button>
            </div>
          ))}
          {c.removedForGuessing.map(d => (
            <p key={d.id} className="px-3.5 py-1.5 border-t border-line text-[12.5px] text-bad">{d.name || 'A tablet'} was removed after too many wrong PINs, {whenShort(d.at)}.</p>
          ))}
          {pairLinks && data.tabletsOn && !c.devices.some(d => d.current) && (
            <div className={ROW}><button type="button" className={LINK} onClick={() => setOpen({ kind: 'pair', counter: c })}>Make this a counter tablet</button></div>
          )}
        </section>
      ))}
      {data && (
        <section className="border-t border-line">
          <div className="flex items-center gap-2.5 px-3.5 pt-2">
            <b className="flex-1 text-[13.5px] font-semibold text-ink">People with their own PIN</b>
            <PlusButton label="Add a person" onClick={() => setOpen({ kind: 'person' })} />
          </div>
          {data.people.map(p => (
            <div key={p.id} className={ROW}>
              <span className="flex-1 min-w-0 truncate">{p.name}<small className="ml-2 text-[12px] text-ink-muted">{[p.login === 'owner' ? 'Owner' : p.login === 'staff' ? 'Their login' : '', counterName(p.counterId)].filter(Boolean).join(' · ')}</small></span>
              <span className="flex items-center gap-3">
                <button type="button" className={LINK} disabled={!!busy} onClick={() => reset(p.id, p.name)}>Reset</button>
                <button type="button" className={LINK_BAD} disabled={!!busy} onClick={() => remove(p.id, p.name)}>Remove</button>
              </span>
            </div>
          ))}
        </section>
      )}
      {open?.kind === 'counter' && <AddCounterPopup onClose={() => setOpen(null)} onSaved={() => { setOpen(null); toast('Counter added.', 'ok'); reload(); }} />}
      {open?.kind === 'person' && data && <AddPersonPopup counters={data.counters} candidates={data.candidates} onClose={() => setOpen(null)} onPin={(name, pin) => { setOpen({ kind: 'pin', name, pin }); reload(); }} />}
      {open?.kind === 'pair' && data && (
        <DeviceSetupFlow counters={data.counters.map(c => ({ id: c.id, name: c.name, hasPin: !!c.shared }))} tabletsOn={!!data.tabletsOn}
          start={{ kind: 'counter', counter: { id: open.counter.id, name: open.counter.name, hasPin: !!data.counters.find(c => c.id === open.counter.id)?.shared } }}
          onClose={() => setOpen(null)} />
      )}
      {open?.kind === 'pin' && <PinPopup name={open.name} pin={open.pin} onClose={() => setOpen(null)} />}
    </Card>
  );
}
