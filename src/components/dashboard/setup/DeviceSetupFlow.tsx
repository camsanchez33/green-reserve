'use client';
// #802 (Beast 2026-12-18): setting up a device, on the device itself, full screen. The owner says what the device is
// (setup's "What is this device?", or Team → Counters' "Make this a counter tablet"), then: Install, explained before
// the live site → Pair and its PIN → the PIN pad. Which install each browser gets and every word are lib/device-setup.
//   - Pairing is POST /api/counter/pair (owner only; it signs the owner out of THIS browser). A counter with no shared
//     PIN: the owner chooses "Give it a shared PIN" (preselected) or "No shared PIN, staff use their own" (COUNTER-MODE
//     decision 1: one PIN per person or one per counter, the course's choice); only the first asks the pair call for
//     one. The PIN lives only in this screen's state until it closes: never stored, never logged. From the moment the
//     pair request goes, nothing else may take this browser to the PIN pad (components/dashboard/pad-hold), and once
//     paired the screen can only go to the PIN pad, and nothing behind it is read again (every read would be a 401).
//   - "My own computer or phone": the install screen, then this browser's dashboard device is recorded as the app
//     (POST /api/operator/devices/current { installed: true }) when the browser's install is accepted here, or when it
//     already runs as the app; the dashboard's ribbon read records it too whenever it runs as the app.
//   - On iPhone, iPad and Mac Safari, and with the Windows download, the installed app keeps its own sign-in, so the
//     screen says to finish inside the app; "Use it in the browser for now" pairs here without installing.
//   - A full-screen surface like the till's (CheckoutScreen, `h-full`: opaque, not the floating glass dialog): portalled
//     into the look wrapper (.op-look, dark) with everything else on the page `inert` while it is open, so Tab and Enter never reach the page
//     behind (the once-only PIN can't be lost to the setup frame's Back); the shared scroll lock (FOCUS-1); focus on the
//     screen's heading and back where it was when it closes; Escape closes until pairing starts.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Card } from '@/components/ui/Card';
import { dfetch } from '@/lib/dashboard-fetch';
import { FIELD } from '@/components/dashboard/settings/ui';
import { LINK, Field } from '@/components/dashboard/team/shared';
import { useScrollLock } from '@/components/ui/Scrim';
import { isStandalone, safariKind, useInstallApp } from '@/components/pwa/install-store';
import { holdPad } from '@/components/dashboard/pad-hold';
import { DEVICE_WORDS as W, flowHost, inertAround, installPath, isWindows, type InstallPath } from '@/lib/device-setup';

export type FlowCounter = { id: string; name: string; hasPin: boolean };
export type FlowChoice = { kind: 'counter'; counter: FlowCounter } | { kind: 'own' };
type PairAnswer = { counter?: string; pin?: string; pinKept?: boolean; pinError?: string };
type Stage = { at: 'install' } | { at: 'pair'; counter: FlowCounter; installed: boolean }
  | { at: 'paired'; counter: FlowCounter; answer: PairAnswer; asked: boolean } | { at: 'own-done'; installed: boolean };

const SUB = 'text-[14px] leading-snug text-ink-soft';
/** A text link with a 44px target. */
const TAP = LINK + ' min-h-[44px] px-1';
const BIG = 'inline-flex items-center justify-center min-h-[48px] px-5 rounded-[10px] bg-pine hover:bg-pine-hover text-white text-[14.5px] font-semibold disabled:opacity-40';
const GHOST_BIG = 'inline-flex items-center justify-center min-h-[48px] px-5 rounded-[10px] border border-line-strong text-[14.5px] font-semibold text-ink hover:bg-[var(--op-field)]';
const CARD = 'p-4 flex flex-col gap-3';
const H1 = 'font-serif text-[30px] font-semibold leading-tight';

/** `windowsDownload`: GreenReserve's own download address for the signed Windows app, null when none is offered; left
 *  out, the flow asks the server. `from`: where it was opened, so "finish inside the app" names that place. */
export function DeviceSetupFlow({ choice, windowsDownload, from = 'setup', onClose, onChanged }: {
  choice: FlowChoice; windowsDownload?: string | null; from?: 'setup' | 'team'; onClose: () => void; onChanged?: () => void;
}) {
  const [stage, setStage] = useState<Stage>({ at: 'install' });
  const [busy, setBusy] = useState(false);
  const [download, setDownload] = useState<string | null>(windowsDownload ?? null);
  useEffect(() => {
    if (windowsDownload !== undefined) { setDownload(windowsDownload); return; }
    let live = true;
    dfetch<{ windowsDownload?: string | null }>('/api/operator/devices/setup').then(r => { if (live && r.ok) setDownload(typeof r.data?.windowsDownload === 'string' ? r.data.windowsDownload : null); });
    return () => { live = false; };
  }, [windowsDownload]);

  // Once the pair request goes the owner is (about to be) signed out of this browser: nothing goes back from here.
  const locked = busy || stage.at === 'paired';
  const lockedRef = useRef(locked); lockedRef.current = locked;
  const onCloseRef = useRef(onClose); onCloseRef.current = onClose;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !lockedRef.current) { e.preventDefault(); onCloseRef.current(); } };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  const box = useRef<HTMLDivElement>(null);
  const headId = useId();
  const [host, setHost] = useState<HTMLElement | null>(null);
  // Inside .op-look (the charcoal look's tokens), like CheckoutScreen; lib/device-setup flowHost.
  useEffect(() => { setHost(flowHost<HTMLElement>(document)); }, []);
  useScrollLock(box, !!host, false);
  // Everything else on the page is inert while this is open, the look wrapper's other children and the body's alike:
  // no Tab, click or Enter reaches it (lib/device-setup inertAround).
  useEffect(() => {
    if (!host || !box.current) return;
    const before = document.activeElement as HTMLElement | null;
    const undo = inertAround(box.current, document.body);
    box.current.focus();
    return () => { undo(); before?.focus?.(); };
  }, [host]);
  // Each step starts at its own heading, unless one of the step's own controls already has the focus (an autoFocus
  // button): a button that moved the flow on is gone, so the focus would otherwise sit on the body or the bare screen.
  useEffect(() => {
    if (!host) return;
    const t = setTimeout(() => {
      const b = box.current; if (!b) return;
      const at = document.activeElement;
      if (at && at !== b && b.contains(at)) return;
      ((b.querySelector('h1') as HTMLElement | null) ?? b).focus();
    }, 0);
    return () => clearTimeout(t);
  }, [stage.at, host]);

  const afterInstall = useCallback(async (installed: boolean) => {
    if (choice.kind === 'counter') { setStage({ at: 'pair', counter: choice.counter, installed }); return; }
    if (installed) await dfetch('/api/operator/devices/current', { method: 'POST', body: JSON.stringify({ installed: true }) });
    onChanged?.();
    setStage({ at: 'own-done', installed });
  }, [choice, onChanged]);

  if (!host) return null;
  return createPortal(
    // h-full: the opaque full screen (ui-kit-v4's dialog rule leaves .h-full alone: no glass, radius or spring).
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={headId}
      className="h-full fixed inset-0 z-50 bg-page overflow-y-auto outline-none">
      <div className="w-full max-w-[560px] mx-auto px-5 py-8 sm:py-12 flex flex-col gap-5 text-ink">
        {!locked && stage.at !== 'own-done' && (
          <div className="flex justify-end -mb-2"><button type="button" className={TAP + ' min-w-[44px] justify-center'} onClick={onClose}>{W.close}</button></div>
        )}
        {stage.at === 'install' && <Install choice={choice} download={download} from={from} headId={headId} onDone={afterInstall} />}
        {stage.at === 'pair' && <Pair counter={stage.counter} installed={stage.installed} busy={busy} setBusy={setBusy} headId={headId} onPaired={(answer, asked) => setStage({ at: 'paired', counter: stage.counter, answer, asked })} />}
        {stage.at === 'paired' && <Paired counter={stage.counter} answer={stage.answer} asked={stage.asked} headId={headId} />}
        {stage.at === 'own-done' && (
          <>
            <h1 id={headId} tabIndex={-1} className={H1 + ' outline-none'}>{W.ownDone}</h1>
            <p className={SUB}>{stage.installed ? W.ownDoneApp : W.ownDoneBrowser}</p>
            <div><button type="button" className={BIG} onClick={onClose} autoFocus>{W.close}</button></div>
          </>
        )}
      </div>
    </div>,
    host,
  );
}

/** The install screen. Running as the app already (the browser's installed app, or the Windows desktop app): on. */
function Install({ choice, download, from, headId, onDone }: { choice: FlowChoice; download: string | null; from: 'setup' | 'team'; headId: string; onDone: (installed: boolean) => void }) {
  const { state, install } = useInstallApp();
  const [path, setPath] = useState<InstallPath | null>(null);
  const [windows, setWindows] = useState(false);
  // Chrome offers its dialog once: after it was shown, this stays Chrome's screen (never "open it in Chrome").
  const [prompted, setPrompted] = useState(false);
  const [asking, setAsking] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [phone, setPhone] = useState(false);
  const installed = useRef(false);
  const done = useRef(false);
  const onDoneRef = useRef(onDone); onDoneRef.current = onDone;
  const finish = useCallback((app: boolean) => { if (done.current) return; done.current = true; onDoneRef.current(app); }, []);
  useEffect(() => {
    setWindows(isWindows(navigator.userAgent));
    setPhone(window.matchMedia('(max-width: 767px)').matches);
    setPath(installPath({ standalone: isStandalone(), canPrompt: state === 'prompt' || prompted, safari: safariKind(navigator.userAgent, navigator.maxTouchPoints || 0) }));
  }, [state, prompted]);
  useEffect(() => { if (path === 'app') finish(true); }, [path, finish]);
  useEffect(() => {
    // The browser's own install went through (Chrome and Edge): the app shares this browser's sign-in, so go on here.
    const ok = () => { installed.current = true; finish(true); };
    window.addEventListener('appinstalled', ok);
    return () => window.removeEventListener('appinstalled', ok);
  }, [finish]);
  async function runPrompt() {
    setPrompted(true); setAsking(true); setDeclined(false);
    await install();
    // appinstalled comes a moment after the dialog's Install; nothing within a few seconds means it was not installed.
    await new Promise(r => setTimeout(r, 3000));
    setAsking(false);
    if (!installed.current && !isStandalone()) setDeclined(true);
  }
  const counter = choice.kind === 'counter' ? choice.counter.name : null;
  const showDownload = !!download && windows && path !== 'app';
  if (!path || path === 'app') return <h1 id={headId} tabIndex={-1} className={SUB + ' outline-none'} aria-busy="true">One moment.</h1>;
  return (
    <>
      <h1 id={headId} tabIndex={-1} className={H1 + ' outline-none'}>{W.installTitle}</h1>
      <p className={SUB}>{W.installNote}</p>
      {showDownload && (
        <Card className={CARD}>
          <b className="text-[15px] font-semibold">{W.windowsCard}</b>
          <p className={SUB}>{downloaded ? W.windowsAfter(counter, from) : W.windowsNote}</p>
          {/* The desktop app (lib/desktop-download): only once a signed installer is published and pinned; the link is
              GreenReserve's own /download/windows, which sends the browser to that exact installer. A new tab, so a
              404 (switched off meanwhile) never replaces this screen. */}
          <div><a href={download!} target="_blank" rel="noopener" className={BIG} onClick={() => setDownloaded(true)}>{W.windowsTitle}</a></div>
        </Card>
      )}
      {path === 'prompt' && (
        <Card className={CARD}>
          {showDownload && <b className="text-[15px] font-semibold">{W.orBrowser}</b>}
          {state === 'prompt' ? (
            <>
              <p className={SUB}>{W.promptNote}</p>
              <div><button type="button" className={showDownload ? GHOST_BIG : BIG} disabled={asking} onClick={runPrompt}>{W.installButton}</button></div>
            </>
          ) : <p role="status" className={SUB}>{asking ? W.promptWaiting : declined ? W.promptDeclined(phone) : W.promptLater(phone)}</p>}
        </Card>
      )}
      {(path === 'ios' || path === 'mac-safari') && (
        <Card className={CARD}>
          <ol className="flex flex-col gap-3">
            {(path === 'ios' ? W.iosSteps : W.macSteps).map((s, i) => (
              <li key={s} className="flex gap-3 items-start text-[14.5px] text-ink">
                <span className="shrink-0 w-7 h-7 rounded-full ring-1 ring-line-strong grid place-items-center text-[13px] font-semibold tabular-nums">{i + 1}</span>
                <span className="pt-1">{s}{path === 'ios' && i === 0 && <ShareGlyph />}</span>
              </li>
            ))}
          </ol>
          <p className={SUB}>{W.finishInApp(counter, from)}</p>
        </Card>
      )}
      {path === 'other' && !showDownload && <p className="text-[14.5px] text-ink">{W.other}</p>}
      <div><button type="button" className={TAP} disabled={asking} onClick={() => finish(false)}>{W.inBrowser}</button></div>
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

function Pair({ counter, installed, busy, setBusy, headId, onPaired }: { counter: FlowCounter; installed: boolean; busy: boolean; setBusy: (b: boolean) => void; headId: string; onPaired: (a: PairAnswer, asked: boolean) => void }) {
  const [name, setName] = useState(counter.name);
  const [fresh, setFresh] = useState(false);
  // A counter with no shared PIN: give it one (preselected), or none (staff use their own PINs, COUNTER-MODE decision 1).
  const [shared, setShared] = useState(true);
  const [err, setErr] = useState('');
  const pin: 'shared' | 'new' | null = counter.hasPin ? (fresh ? 'new' : 'shared') : shared ? 'shared' : null;
  async function pair() {
    if (busy) return;
    setBusy(true); setErr('');
    holdPad(true); // from here only "Open the PIN pad" leaves (pad-hold)
    const r = await dfetch<PairAnswer>('/api/counter/pair', { method: 'POST', body: JSON.stringify({ counterId: counter.id, name: name.trim(), installed, ...(pin ? { pin } : {}) }) });
    setBusy(false);
    if (!r.ok) { holdPad(false); setErr(r.error); return; }
    onPaired(r.data ?? {}, !!pin);
  }
  return (
    <form className="contents" onSubmit={e => { e.preventDefault(); pair(); }}>
      <h1 id={headId} tabIndex={-1} className={H1 + ' outline-none'}>{W.pairTitle(counter.name)}</h1>
      <p className={SUB}>{W.pairNote(counter.name)}</p>
      <Field label={W.nameLabel}><input value={name} onChange={e => setName(e.target.value)} maxLength={40} autoComplete="off" className={FIELD} /></Field>
      {counter.hasPin ? (
        <p className="text-[14px] text-ink">
          {fresh ? W.newPinChosen : W.keepPin(counter.name)}{' '}
          <button type="button" className={TAP} disabled={busy} onClick={() => setFresh(f => !f)}>{fresh ? W.keepPinLink : W.newPinLink}</button>
        </p>
      ) : (
        <fieldset className="flex flex-col gap-2.5">
          <legend className="text-[13px] text-ink-muted mb-1.5">{W.sharedQuestion(counter.name)}</legend>
          <label className="flex items-start gap-2.5 min-h-[44px] text-[14px] text-ink">
            <input type="radio" name="shared-pin" checked={shared} onChange={() => setShared(true)} className="mt-0.5 w-[17px] h-[17px] accent-pine" />
            <span>{W.giveShared}<small className="block text-[13px] text-ink-soft">{W.giveSharedNote(counter.name)}</small></span>
          </label>
          <label className="flex items-start gap-2.5 min-h-[44px] text-[14px] text-ink">
            <input type="radio" name="shared-pin" checked={!shared} onChange={() => setShared(false)} className="mt-0.5 w-[17px] h-[17px] accent-pine" />
            <span>{W.noShared}<small className="block text-[13px] text-ink-soft">{W.noSharedNote}</small></span>
          </label>
        </fieldset>
      )}
      {err && <p role="alert" className="text-[13.5px] text-bad">{err}</p>}
      <div><button type="submit" className={BIG} disabled={busy}>{W.pairButton}</button></div>
    </form>
  );
}

/** Paired: the counter's PIN once (or which PIN to use, or that staff use their own), then only the PIN pad. */
function Paired({ counter, answer, asked, headId }: { counter: FlowCounter; answer: PairAnswer; asked: boolean; headId: string }) {
  const name = answer.counter || counter.name;
  // "Open the PIN pad" takes the focus as the screen shows (the dialog's own focus runs first, then this).
  const pad = useRef<HTMLButtonElement>(null);
  useEffect(() => { const t = setTimeout(() => pad.current?.focus(), 10); return () => clearTimeout(t); }, []);
  const head = (text: string) => <h1 id={headId} tabIndex={-1} className={H1 + ' outline-none'}>{text}</h1>;
  return (
    <>
      {answer.pin ? (
        <>
          {head(W.pinTitle(name))}
          <p className="text-[56px] font-semibold leading-none tabular-nums tracking-[0.08em] text-ink">
            <span aria-hidden="true">{answer.pin}</span><span className="sr-only">{answer.pin.split('').join(' ')}</span>
          </p>
          <p className={SUB}>{W.pinNote}</p>
        </>
      ) : answer.pinKept ? (
        <>
          {head(W.usePin(name))}
          <p className={SUB}>{W.usePinNote}</p>
        </>
      ) : !asked ? (
        <>
          {head(W.pairedNoShared(name))}
          <p className={SUB}>{W.noSharedNote}</p>
        </>
      ) : (
        <>
          {head(W.pairedNoShared(name))}
          <p role="alert" className="text-[14.5px] text-bad">{answer.pinError || W.pinNotMade}</p>
        </>
      )}
      <div><button ref={pad} type="button" className={BIG} onClick={() => window.location.assign('/dashboard/counter')}>{W.openPad}</button></div>
    </>
  );
}
