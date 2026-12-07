'use client';
// SETUP-COUNTERS-FORMS (Cam 2026-12-07), step 6 of the setup frame: the devices the course will use, today's install
// steps (PWA-INSTALL: the browser's own install; no installer link), Done on this device. Pairing a device to a
// counter comes with counter mode, so that part is one line. See ./CounterPages.
import { useEffect, useRef, useState } from 'react';
import { FIELD, LINK } from '@/components/dashboard/settings/ui';
import { isStandalone, SAFARI_INSTALL_TEXT, useInstallApp } from '@/components/pwa/install-store';
import { DEVICE_NAME_MAX, DEVICE_TYPES, DEVICE_TYPE_LABEL, INSTALL_STEPS, MAX_DEVICES, PAIRING_COMES_LATER, SAY, type DeviceType } from '@/lib/setup-counters';
import { detectInstallKind, INSTALL_KINDS, INSTALL_KIND_LABEL, WindowsInstall, type InstallKind } from './WindowsDownload';
import { StateWord } from './OtherPages';
import { GHOST, LABEL, NOTE, NotAnswered, ROW, Sheet, type SaveRef, type SetupAct } from './CounterParts';
import type { FrameView } from './setup-pages';

const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export function DevicesPage({ view, act, saveRef }: { view: FrameView; act: SetupAct; saveRef: SaveRef }) {
  const devices = view.devices;
  const [name, setName] = useState('');
  const [type, setType] = useState<DeviceType>('computer');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const { state: install, install: runInstall } = useInstallApp();
  const [standalone, setStandalone] = useState(false);
  useEffect(() => { setStandalone(isStandalone()); }, [install]);
  const [kind, setKind] = useState<InstallKind>('computer');
  const [browserOpen, setBrowserOpen] = useState(false);
  useEffect(() => { setKind(detectInstallKind(navigator.userAgent, navigator.maxTouchPoints || 0)); }, []);

  // One request at a time, for the buttons here AND the frame's Continue: `flight` is the request on its way and
  // `typed` the name not added yet (cleared the moment its add succeeds, before anyone waiting on it goes on).
  const flight = useRef<Promise<string | null> | null>(null);
  const typed = useRef('');
  const typeName = (v: string) => { typed.current = v; setName(v); };
  function run(key: string, body: Record<string, unknown>): Promise<string | null> {
    setBusy(key); setErr('');
    const p = act(body)
      .then(e => { if (!e && body.action === 'device_add') typeName(''); return e; })
      .finally(() => { flight.current = null; setBusy(''); });
    flight.current = p;
    return p;
  }
  async function send(key: string, body: Record<string, unknown>) {
    if (flight.current) return false;
    const e = await run(key, body);
    if (e) { setErr(e); return false; }
    return true;
  }
  function add() {
    if (!typed.current.trim()) { setErr(SAY.deviceName); return; }
    send('add', { action: 'device_add', name: typed.current.trim(), type });
  }
  /** Continue adds a device that was typed but not added yet, so pressing it never drops it. Add device pressed and
   *  then Continue before the answer: Continue waits for that add and finds nothing left to add (never twice). */
  async function addTyped(): Promise<string | null> {
    while (flight.current) { const e = await flight.current; if (e) return e; }
    const n = typed.current.trim();
    return n ? run('add', { action: 'device_add', name: n, type }) : null;
  }
  useEffect(() => {
    saveRef.current = name.trim() ? addTyped : null;
    return () => { saveRef.current = null; };
  });
  const installed = devices.filter(d => d.installedAt).length;
  const state = !devices.length ? <NotAnswered />
    : installed ? <StateWord tone="ok">{installed} of {devices.length} installed</StateWord>
    : <StateWord tone="neutral">None installed yet</StateWord>;

  return (
    <>
      <Sheet title="Your devices" status={state} note={SAY.devicesNote}>
        {devices.map(d => (
          <div key={d.id} className={ROW}>
            <span className="min-w-0">
              <span className={LABEL + ' [overflow-wrap:anywhere]'}>{d.name}</span>
              <span className={'block mt-0.5 ' + NOTE}>{DEVICE_TYPE_LABEL[d.type]}{d.installedAt ? ` · Installed ${dayOf(d.installedAt)}` : ''}</span>
            </span>
            <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {d.installedAt
                ? <><StateWord tone="ok">Installed</StateWord><button type="button" className={LINK + ' min-h-[44px] px-1'} disabled={!!busy} onClick={() => send(d.id, { action: 'device_installed', id: d.id, installed: false })}>Undo</button></>
                : <button type="button" className={GHOST} disabled={!!busy} onClick={() => send(d.id, { action: 'device_installed', id: d.id, installed: true })}>Done on this device</button>}
              <button type="button" className={LINK + ' min-h-[44px] px-1'} disabled={!!busy} aria-label={`Remove ${d.name}`} onClick={() => send(d.id, { action: 'device_remove', id: d.id })}>Remove</button>
            </span>
          </div>
        ))}
        {devices.length < MAX_DEVICES && (
          <form className="px-4 pt-3 pb-2.5 border-t border-line grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_170px_auto] gap-3 items-end" onSubmit={e => { e.preventDefault(); add(); }}>
            <label className="flex flex-col gap-1.5 text-[12.5px] text-ink-muted">Device name
              <input value={name} onChange={e => { typeName(e.target.value); setErr(''); }} maxLength={DEVICE_NAME_MAX} autoComplete="off" className={FIELD} />
            </label>
            <label className="flex flex-col gap-1.5 text-[12.5px] text-ink-muted">Kind
              <select value={type} onChange={e => setType(e.target.value as DeviceType)} className={FIELD}>{DEVICE_TYPES.map(t => <option key={t} value={t}>{DEVICE_TYPE_LABEL[t]}</option>)}</select>
            </label>
            <button type="submit" className={GHOST} disabled={!!busy}>Add device</button>
          </form>
        )}
        {err && <p role="alert" className="px-4 pb-3 text-[13px] text-bad">{err}</p>}
      </Sheet>

      <Sheet title="Install the app" note={SAY.appNote}>
        <div className={ROW}>
          <span className={LABEL}>This device</span>
          <span className="sm:text-right">
            {standalone ? <StateWord tone="ok">You’re in the app</StateWord>
              : install === 'prompt' ? <button type="button" className={GHOST} onClick={runInstall}>Install app</button>
              : install === 'ios' || install === 'mac-safari' ? <span className="text-ink">{SAFARI_INSTALL_TEXT[install]}</span>
              : <span className={NOTE}>{SAY.followSteps}</span>}
          </span>
        </div>
        <div className="px-4 py-3 border-t border-line">
          <div role="group" aria-label="Kind of device" className="flex flex-wrap gap-x-4 gap-y-1 mb-2">
            {INSTALL_KINDS.map(k => (
              <button key={k} type="button" aria-pressed={kind === k} className={(kind === k ? LINK : 'text-[13px] text-ink-muted hover:text-ink underline-offset-[3px] hover:underline') + ' min-h-[44px] px-1'} onClick={() => { setKind(k); setBrowserOpen(false); }}>{INSTALL_KIND_LABEL[k]}</button>
            ))}
          </div>
          {kind === 'windows'
            ? <WindowsInstall browserOpen={browserOpen} onBrowser={() => setBrowserOpen(o => !o)}><BrowserSteps t="computer" /></WindowsInstall>
            : <BrowserSteps t={kind} />}
        </div>
      </Sheet>

      <Sheet title="Pairing to counters">
        <div className={ROW}>
          <span className="min-w-0"><span className={LABEL}>Which device sits at which counter</span><span className={'block mt-0.5 ' + NOTE}>{PAIRING_COMES_LATER}</span></span>
          <span className="text-[13px] text-ink-muted whitespace-nowrap">Nothing to do yet</span>
        </div>
      </Sheet>
    </>
  );
}


function BrowserSteps({ t }: { t: DeviceType }) {
  return (
    <div className="mt-1">
      <span className={LABEL}>{INSTALL_STEPS[t].title}</span>
      <ol className={'mt-1.5 pl-5 list-decimal flex flex-col gap-1 ' + NOTE}>{INSTALL_STEPS[t].steps.map(s => <li key={s}>{s}</li>)}</ol>
    </div>
  );
}
