'use client';
// #802 (Beast 2026-12-18): setting up a device, on the device itself, full screen: What is this device? → Install,
// explained before the live site → Pair and its PIN → the PIN pad. Which install each browser gets and every word are
// lib/device-setup. Opened from setup's Set up your devices and from Team → Counters' "Make this a counter tablet".
//   - Pairing is POST /api/counter/pair (owner only; it signs the owner out of THIS browser and answers the counter's
//     shared PIN once, lib/setup-devices pairedCounterPin). The PIN lives only in this screen's state until it closes:
//     never stored, never logged. Once paired the screen can only go to the PIN pad (the owner is signed out here),
//     and nothing behind it is read again (every read would be a 401 now; the setup page under it is left as it is).
//   - "My own computer or phone": the install screen, then this browser's dashboard device is recorded as the app
//     (POST /api/operator/devices/current { installed: true }) when the browser's install is accepted here, or when it
//     already runs as the app; the dashboard's ribbon read records it too whenever it runs as the app.
//   - On iPhone, iPad and Mac Safari, and with the Windows download, the installed app keeps its own sign-in, so the
//     screen says to finish inside the app; "Use it in the browser for now" pairs here without installing.
import { useCallback, useEffect, useRef, useState } from 'react';
import { dfetch } from '@/lib/dashboard-fetch';
import { FIELD } from '@/components/dashboard/settings/ui';
import { LINK, PRIMARY, Field } from '@/components/dashboard/team/shared';
import { isStandalone, safariKind, useInstallApp } from '@/components/pwa/install-store';
import { DEVICE_WORDS as W, installPath, isWindows, type InstallPath } from '@/lib/device-setup';

export type FlowCounter = { id: string; name: string; hasPin: boolean };
export type FlowChoice = { kind: 'counter'; counter: FlowCounter } | { kind: 'own' };
type PairAnswer = { counter?: string; pin?: string; pinKept?: boolean; pinError?: string };
type Stage = { at: 'pick' } | { at: 'install'; choice: FlowChoice } | { at: 'pair'; counter: FlowCounter; installed: boolean }
  | { at: 'paired'; counter: FlowCounter; answer: PairAnswer } | { at: 'own-done'; installed: boolean };

const SUB = 'text-[14px] leading-snug text-ink-soft';
const CHOICE = 'w-full text-left flex flex-col gap-0.5 min-h-[56px] px-4 py-3 border-t border-line hover:bg-[var(--op-field)] disabled:opacity-50';
const BIG = 'inline-flex items-center justify-center min-h-[48px] px-5 rounded-[10px] bg-pine hover:bg-pine-hover text-white text-[14.5px] font-semibold disabled:opacity-40';

/** `windowsDownload`: the signed installer's address, null when none is offered; left out, the flow asks the server. */
export function DeviceSetupFlow({ counters, tabletsOn, start, windowsDownload, onClose, onChanged }: {
  counters: FlowCounter[]; tabletsOn: boolean; start?: FlowChoice; windowsDownload?: string | null; onClose: () => void; onChanged?: () => void;
}) {
  const [stage, setStage] = useState<Stage>(start ? { at: 'install', choice: start } : { at: 'pick' });
  const [busy, setBusy] = useState(false);
  const [download, setDownload] = useState<string | null>(windowsDownload ?? null);
  useEffect(() => {
    if (windowsDownload !== undefined) { setDownload(windowsDownload); return; }
    let live = true;
    dfetch<{ windowsDownload?: string | null }>('/api/operator/devices/setup').then(r => { if (live && r.ok) setDownload(typeof r.data?.windowsDownload === 'string' ? r.data.windowsDownload : null); });
    return () => { live = false; };
  }, [windowsDownload]);

  // Once paired the owner is signed out of this browser: nothing goes back to the dashboard from here.
  const locked = busy || stage.at === 'paired';
  const lockedRef = useRef(locked); lockedRef.current = locked;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !lockedRef.current) onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => { panel.current?.focus(); }, [stage.at]);

  const afterInstall = useCallback(async (choice: FlowChoice, installed: boolean) => {
    if (choice.kind === 'counter') { setStage({ at: 'pair', counter: choice.counter, installed }); return; }
    if (installed) await dfetch('/api/operator/devices/current', { method: 'POST', body: JSON.stringify({ installed: true }) });
    onChanged?.();
    setStage({ at: 'own-done', installed });
  }, [onChanged]);

  return (
    <div className="fixed inset-0 z-50 bg-page overflow-y-auto">
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={W.pickTitle} className="outline-none w-full max-w-[560px] mx-auto px-5 py-8 sm:py-12 flex flex-col gap-5 text-ink">
        {!locked && (
          <div className="flex justify-end -mb-2"><button type="button" className={LINK} onClick={onClose}>{W.close}</button></div>
        )}
        {stage.at === 'pick' && <Pick counters={tabletsOn ? counters : []} onPick={choice => setStage({ at: 'install', choice })} />}
        {stage.at === 'install' && <Install choice={stage.choice} download={download} onDone={installed => afterInstall(stage.choice, installed)} />}
        {stage.at === 'pair' && <Pair counter={stage.counter} installed={stage.installed} busy={busy} setBusy={setBusy} onPaired={answer => setStage({ at: 'paired', counter: stage.counter, answer })} />}
        {stage.at === 'paired' && <Paired counter={stage.counter} answer={stage.answer} />}
        {stage.at === 'own-done' && (
          <>
            <h1 className="font-serif text-[30px] font-semibold leading-tight">{W.ownDone}</h1>
            <p className={SUB}>{stage.installed ? W.ownDoneApp : W.ownDoneBrowser}</p>
            <div><button type="button" className={BIG} onClick={onClose} autoFocus>{W.close}</button></div>
          </>
        )}
      </div>
    </div>
  );
}

function Pick({ counters, onPick }: { counters: FlowCounter[]; onPick: (c: FlowChoice) => void }) {
  return (
    <>
      <h1 className="font-serif text-[30px] font-semibold leading-tight">{W.pickTitle}</h1>
      <p className={SUB}>{W.pickNote}</p>
      <div className="bg-card rounded-[10px] shadow-card border-b border-line overflow-hidden [&>button:first-child]:border-t-0">
        {counters.map(c => (
          <button key={c.id} type="button" className={CHOICE} onClick={() => onPick({ kind: 'counter', counter: c })}>
            <span className="text-[15px] font-semibold text-ink">{c.name}</span>
            <span className="text-[13px] text-ink-soft">{W.counterNote(c.hasPin)}</span>
          </button>
        ))}
        <button type="button" className={CHOICE} onClick={() => onPick({ kind: 'own' })}>
          <span className="text-[15px] font-semibold text-ink">{W.own}</span>
          <span className="text-[13px] text-ink-soft">{W.ownNote}</span>
        </button>
      </div>
    </>
  );
}

/** The install screen. Running as the app already: straight on. */
function Install({ choice, download, onDone }: { choice: FlowChoice; download: string | null; onDone: (installed: boolean) => void }) {
  const { state, install } = useInstallApp();
  const [path, setPath] = useState<InstallPath | null>(null);
  const [windows, setWindows] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const installed = useRef(false);
  const done = useRef(false);
  const finish = useCallback((app: boolean) => { if (done.current) return; done.current = true; onDone(app); }, [onDone]);
  useEffect(() => {
    setWindows(isWindows(navigator.userAgent));
    setPath(installPath({ standalone: isStandalone(), canPrompt: state === 'prompt', safari: safariKind(navigator.userAgent, navigator.maxTouchPoints || 0) }));
  }, [state]);
  useEffect(() => { if (path === 'app') finish(true); }, [path, finish]);
  useEffect(() => {
    // The browser's own install went through (Chrome and Edge): the app shares this browser's sign-in, so go on here.
    const ok = () => { installed.current = true; finish(true); };
    window.addEventListener('appinstalled', ok);
    return () => window.removeEventListener('appinstalled', ok);
  }, [finish]);
  async function runPrompt() {
    await install();
    // appinstalled comes a moment after the dialog's Install; nothing within a few seconds means it was not installed.
    await new Promise(r => setTimeout(r, 3000));
    if (!installed.current && !isStandalone()) setDeclined(true);
  }
  const counter = choice.kind === 'counter' ? choice.counter.name : null;
  const showDownload = !!download && windows && path !== 'app';
  if (!path || path === 'app') return <p className={SUB} aria-busy="true">One moment.</p>;
  return (
    <>
      <h1 className="font-serif text-[30px] font-semibold leading-tight">{W.installTitle}</h1>
      <p className={SUB}>{W.installNote}</p>
      {showDownload && (
        <div className="bg-card rounded-[10px] shadow-card p-4 flex flex-col gap-3">
          <b className="text-[15px] font-semibold">{W.windowsTitle}</b>
          <p className={SUB}>{downloaded ? W.windowsAfter(counter) : W.windowsNote}</p>
          {/* A slot for the desktop app (lib/desktop-download): shown only once a signed installer is published. */}
          <div><a href={download!} download className={BIG} onClick={() => setDownloaded(true)}>{W.windowsTitle}</a></div>
        </div>
      )}
      {path === 'prompt' && (
        <div className="bg-card rounded-[10px] shadow-card p-4 flex flex-col gap-3">
          {showDownload && <b className="text-[15px] font-semibold">{W.orBrowser}</b>}
          <p className={SUB}>{W.promptNote}</p>
          <div><button type="button" className={showDownload ? 'inline-flex items-center justify-center min-h-[48px] px-5 rounded-[10px] border border-line-strong text-[14.5px] font-semibold text-ink' : BIG} onClick={runPrompt}>{W.installButton}</button></div>
        </div>
      )}
      {(path === 'ios' || path === 'mac-safari') && (
        <div className="bg-card rounded-[10px] shadow-card p-4 flex flex-col gap-3">
          <ol className="flex flex-col gap-3">
            {(path === 'ios' ? W.iosSteps : W.macSteps).map((s, i) => (
              <li key={s} className="flex gap-3 items-start text-[14.5px] text-ink">
                <span className="shrink-0 w-7 h-7 rounded-full ring-1 ring-line-strong grid place-items-center text-[13px] font-semibold tabular-nums">{i + 1}</span>
                <span className="pt-1">{s}{path === 'ios' && i === 0 && <ShareGlyph />}</span>
              </li>
            ))}
          </ol>
          <p className={SUB}>{W.finishInApp(counter)}</p>
        </div>
      )}
      {path === 'other' && !showDownload && <p className="text-[14.5px] text-ink">{W.other}</p>}
      {declined && path === 'prompt' && <p role="status" className={SUB}>Not installed. You can use it in the browser for now.</p>}
      <div><button type="button" className={LINK} onClick={() => finish(false)}>{W.inBrowser}</button></div>
    </>
  );
}

/** Safari's Share symbol, so the owner knows which button to tap (an instruction, not decoration). */
function ShareGlyph() {
  return (
    <svg role="img" aria-label="the Share button" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="inline-block align-[-3px] ml-1.5">
      <path d="M12 3v12M8 7l4-4 4 4" /><path d="M7 10H5v11h14V10h-2" />
    </svg>
  );
}

function Pair({ counter, installed, busy, setBusy, onPaired }: { counter: FlowCounter; installed: boolean; busy: boolean; setBusy: (b: boolean) => void; onPaired: (a: PairAnswer) => void }) {
  const [name, setName] = useState(counter.name);
  const [fresh, setFresh] = useState(false);
  const [err, setErr] = useState('');
  async function pair() {
    if (busy) return;
    setBusy(true); setErr('');
    const r = await dfetch<PairAnswer>('/api/counter/pair', { method: 'POST', body: JSON.stringify({ counterId: counter.id, name: name.trim(), installed, pin: fresh ? 'new' : 'shared' }) });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    onPaired(r.data ?? {});
  }
  return (
    <form className="contents" onSubmit={e => { e.preventDefault(); pair(); }}>
      <h1 className="font-serif text-[30px] font-semibold leading-tight">{W.pairTitle(counter.name)}</h1>
      <p className={SUB}>{W.pairNote(counter.name)}</p>
      <Field label={W.nameLabel}><input value={name} onChange={e => setName(e.target.value)} maxLength={40} autoComplete="off" className={FIELD} /></Field>
      {counter.hasPin ? (
        <p className="text-[14px] text-ink">
          {fresh ? W.newPinChosen : W.keepPin(counter.name)}{' '}
          <button type="button" className={LINK} disabled={busy} onClick={() => setFresh(f => !f)}>{fresh ? W.keepPinLink : W.newPinLink}</button>
        </p>
      ) : <p className="text-[14px] text-ink">{W.firstPin(counter.name)}</p>}
      {err && <p role="alert" className="text-[13.5px] text-bad">{err}</p>}
      <div><button type="submit" className={BIG} disabled={busy}>{W.pairButton}</button></div>
    </form>
  );
}

/** Paired: the counter's PIN once (or which PIN to use), then only the PIN pad. */
function Paired({ counter, answer }: { counter: FlowCounter; answer: PairAnswer }) {
  const name = answer.counter || counter.name;
  return (
    <>
      {answer.pin ? (
        <>
          <h1 className="font-serif text-[30px] font-semibold leading-tight">{W.pinTitle(name)}</h1>
          <p className="text-[56px] font-semibold leading-none tabular-nums tracking-[0.08em] text-ink" aria-label={answer.pin.split('').join(' ')}>{answer.pin}</p>
          <p className={SUB}>{W.pinNote}</p>
        </>
      ) : answer.pinKept ? (
        <>
          <h1 className="font-serif text-[30px] font-semibold leading-tight">{W.usePin(name)}</h1>
          <p className={SUB}>{W.usePinNote}</p>
        </>
      ) : (
        <p role="alert" className="text-[14.5px] text-bad">{answer.pinError || 'Paired, but the PIN didn’t come through. Give this counter a PIN from Team, Counters on your own device.'}</p>
      )}
      <div><button type="button" className={BIG} autoFocus onClick={() => window.location.assign('/dashboard/counter')}>{W.openPad}</button></div>
    </>
  );
}
