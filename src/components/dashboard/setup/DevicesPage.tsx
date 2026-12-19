'use client';
// SETUP-COUNTERS-FORMS (Cam 2026-12-07), step 6 of the setup frame: Set up your devices. See ./CounterPages.
// #802 (Beast 2026-12-18): built from what is real, not a typed list. "What is this device?" opens the full-screen
// flow on the device itself (./DeviceSetupFlow: install explained, then pair and its PIN). "Your devices" is the
// course's live counter devices and the owner's own (GET /api/operator/devices/setup), read again every few seconds
// while the page is open, so a device set up elsewhere shows up by itself. Remove takes a counter device off at once
// (Team → Counters' own remove_device). The owner's alone: a manager sees one line saying so.
import { useCallback, useEffect, useRef, useState } from 'react';
import { dfetch } from '@/lib/dashboard-fetch';
import { toast } from '@/components/dashboard/Toast';
import { LINK } from '@/components/dashboard/settings/ui';
import { whenShort } from '@/components/dashboard/team/shared';
import { counterAction } from '@/components/dashboard/team/CounterPopups';
import { PAIRING_COMES_LATER } from '@/lib/setup-counters';
import { DEVICE_WORDS as W } from '@/lib/device-setup';
import type { SetupCounter, SetupCounterDevice, SetupOwnDevice } from '@/lib/setup-devices';
import { StateWord } from './OtherPages';
import { GHOST, LABEL, NOTE, ROW, Sheet } from './CounterParts';
import { DeviceSetupFlow, type FlowChoice } from './DeviceSetupFlow';
import type { FrameView } from './setup-pages';

type List = { counters: SetupCounter[]; counterDevices: SetupCounterDevice[]; ownDevices: SetupOwnDevice[]; tabletsOn: boolean; windowsDownload: string | null; madeFromSetup?: number };
/** How often the list is read again while the page is open and in view. */
const EVERY_MS = 5000;

export function DevicesPage({ view, owner, accessLoaded, onChanged }: { view: FrameView; owner: boolean; accessLoaded: boolean; onChanged?: () => void }) {
  const [list, setList] = useState<List | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<FlowChoice | null>(null);
  const [busy, setBusy] = useState('');
  const paused = useRef(false); paused.current = !!open;
  const onChangedRef = useRef(onChanged); onChangedRef.current = onChanged;
  const lastPaired = useRef<string | null>(null);

  const read = useRef(false);
  const load = useCallback(async () => {
    // Until one read succeeds it is the first: that one makes the counters from setup's answers if there are none yet
    // (as Team → Counters' first read does), and the frame reads its own view again when it did.
    const r = await dfetch<List>('/api/operator/devices/setup' + (read.current ? '' : '?first=1'));
    if (!r.ok || !Array.isArray(r.data?.counterDevices)) { setError(r.ok ? 'The device list came back empty.' : r.error); return; }
    read.current = true;
    setList(r.data); setError('');
    if ((r.data.madeFromSetup ?? 0) > 0) { toast('Counters made from your setup answers.', 'ok'); onChangedRef.current?.(); }
    // A device paired or removed (here or on another device): the frame's own view (what is left to go live) follows.
    const paired = r.data.counterDevices.map(d => d.id).join(',');
    if (lastPaired.current !== null && lastPaired.current !== paired) onChangedRef.current?.();
    lastPaired.current = paired;
  }, []);
  const mine = accessLoaded && owner;
  useEffect(() => {
    if (!mine) return;
    load();
    const t = setInterval(() => { if (!paused.current && document.visibilityState === 'visible') load(); }, EVERY_MS);
    const back = () => { if (!paused.current && document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', back);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, [mine, load]);

  async function remove(d: SetupCounterDevice) {
    if (busy || !confirm(`Remove ${d.name}? It stops at once.`)) return;
    setBusy(d.id);
    const r = await counterAction({ action: 'remove_device', deviceId: d.id });
    setBusy('');
    if (r.error) { toast(r.error); return; }
    toast('Device removed.', 'ok');
    await load();
  }

  if (!accessLoaded) return null;
  if (!owner) {
    return (
      <Sheet title="Your devices">
        <p className={NOTE + ' px-4 py-3 border-t border-line'}>The course owner sets up each device from their own login, on the device itself.</p>
      </Sheet>
    );
  }

  const tabletsOn = list?.tabletsOn ?? !!view.progress.countersBuilt;
  const counters = list?.counters ?? [];
  const paired = list?.counterDevices ?? [];
  const own = list?.ownDevices ?? [];
  const installed = paired.filter(d => d.installed).length + own.filter(d => d.installed).length;
  const total = paired.length + own.length;
  const state = !list ? undefined : !total ? <StateWord tone="neutral">None yet</StateWord>
    : <StateWord tone={installed ? 'ok' : 'neutral'}>{installed} of {total} with the app</StateWord>;

  return (
    <>
      <Sheet title={W.pickTitle} note={W.pickNote}>
        {/* Until the list is read, a row holds the counters' place, so nothing moves under the finger when they arrive. */}
        {!list && (error ? (
          <div className={ROW}>
            <p role="alert" className="min-w-0 text-[13px] text-bad">{error}</p>
            <button type="button" className={LINK + ' min-h-[44px] px-1'} onClick={load}>Try again</button>
          </div>
        ) : (
          <div className={ROW}><span className={NOTE} aria-busy="true">Loading your counters…</span></div>
        ))}
        {tabletsOn && counters.map(c => (
          <div key={c.id} className={ROW}>
            <span className="min-w-0"><span className={LABEL}>{c.name}</span><span className={'block mt-0.5 ' + NOTE}>{W.counterNote(c.hasPin)}</span></span>
            <button type="button" className={GHOST} onClick={() => setOpen({ kind: 'counter', counter: c })}>This is {c.name}</button>
          </div>
        ))}
        <div className={ROW}>
          <span className="min-w-0"><span className={LABEL}>{W.own}</span><span className={'block mt-0.5 ' + NOTE}>{W.ownNote}</span></span>
          <button type="button" className={GHOST} onClick={() => setOpen({ kind: 'own' })}>This is mine</button>
        </div>
      </Sheet>

      <div className="mt-4">
        <Sheet title="Your devices" status={state}>
          {error && list && (
            <div className="flex flex-wrap items-center gap-x-4 px-4 py-2 border-t border-line">
              <p role="alert" className="flex-1 text-[13px] text-bad">{error}</p>
              <button type="button" className={LINK + ' min-h-[44px] px-1'} onClick={load}>Try again</button>
            </div>
          )}
          {!list && <p className={NOTE + ' px-4 py-3 border-t border-line'}>{error ? 'Not read yet.' : 'Loading…'}</p>}
          {list && !total && <p className={NOTE + ' px-4 py-3 border-t border-line'}>Nothing set up yet. Set up each device on the device itself, above.</p>}
          {paired.map(d => (
            <div key={d.id} className={ROW}>
              <span className="min-w-0">
                <span className={LABEL + ' [overflow-wrap:anywhere]'}>{d.name}{d.current && <em className="not-italic text-[12px] font-normal text-ink-muted ml-1.5">this one</em>}</span>
                <span className={'block mt-0.5 ' + NOTE}>{d.counter} · Paired {whenShort(d.pairedAt)} · Last used {whenShort(d.lastUsedAt)}</span>
              </span>
              <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <StateWord tone={d.installed ? 'ok' : 'neutral'}>{d.installed ? 'Installed' : 'In browser'}</StateWord>
                <button type="button" className={LINK + ' min-h-[44px] px-1'} disabled={!!busy} aria-label={`Remove ${d.name}`} onClick={() => remove(d)}>Remove</button>
              </span>
            </div>
          ))}
          {own.map(d => (
            <div key={d.id} className={ROW}>
              <span className="min-w-0">
                <span className={LABEL + ' [overflow-wrap:anywhere]'}>{d.label}{d.current && <em className="not-italic text-[12px] font-normal text-ink-muted ml-1.5">this one</em>}</span>
                <span className={'block mt-0.5 ' + NOTE}>Your own · Last used {whenShort(d.lastSeenAt)}</span>
              </span>
              <StateWord tone={d.installed ? 'ok' : 'neutral'}>{d.installed ? 'Installed' : 'In browser'}</StateWord>
            </div>
          ))}
        </Sheet>
      </div>

      {/* #778: with counter mode on, the status and counters card above say what is left, not "nothing to do yet". */}
      {!tabletsOn && (
        <div className="mt-4">
          <Sheet title="Pairing to counters">
            <div className={ROW}>
              <span className="min-w-0"><span className={LABEL}>Which device sits at which counter</span><span className={'block mt-0.5 ' + NOTE}>{PAIRING_COMES_LATER}</span></span>
              <span className="text-[13px] text-ink-muted whitespace-nowrap">Nothing to do yet</span>
            </div>
          </Sheet>
        </div>
      )}

      {/* Opens whether or not the list has loaded (a failed read never traps "This is mine"): without the list the flow
          asks for the Windows download itself. */}
      {open && (
        <DeviceSetupFlow choice={open} windowsDownload={list ? list.windowsDownload : undefined}
          onClose={() => { setOpen(null); load(); }} onChanged={() => { onChanged?.(); }} />
      )}
    </>
  );
}
