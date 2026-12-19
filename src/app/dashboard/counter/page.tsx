'use client';
// COUNTER-MODE part 3 (Cam 2026-12-07; the look is lanes/dashboard/counter-mockup.html's PIN pad): a paired counter
// tablet opens here. "<Course> · <Counter>", Enter your PIN, six dots, the keys. A right PIN opens the dashboard at the
// counter's first tab; every PIN that doesn't open gets the same answer ("That PIN isn’t right."), never saying which
// PINs exist; a lock says "Too many wrong PINs. Try again later.", and a moment's clash with another try just "Try
// again." A device that no longer works says so. Arriving here with a session still open (a Lock that never reached the
// server) locks it: this page means locked. #794: so does an email login on this tablet (lib/paired-login). Public in middleware; GET /api/counter/pad decides what it shows.
// Part 4a (the counter mockup): after Close for the day ("Lock this counter") the pad says "Closed for today" and
// "Online bookings keep running." (`?closed=1` from the lock, or the pad's closedToday while today's register stays
// closed out); the keys still work for the next PIN.
import { useCallback, useEffect, useRef, useState } from 'react';
import { isStandalone } from '@/components/pwa/install-store';

const LEN = 6;
type Pad = { state: 'loading' } | { state: 'unpaired'; gone: boolean } | { state: 'pad'; course: string; counter: string; closed: boolean };

function initials(name: string): string {
  const words = name.split(/\s+/).filter(w => /^[A-Za-z0-9]/.test(w) && !/^(the|golf|club|course|country|cc|gc|of|and|&)$/i.test(w));
  return (words.slice(0, 2).map(w => w[0]).join('') || name.slice(0, 2)).toUpperCase();
}

export default function CounterPadPage() {
  const [pad, setPad] = useState<Pad>({ state: 'loading' });
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  useEffect(() => {
    let live = true;
    // #802: running as the installed app, the pad says so once (the owner's device list shows it as Installed).
    fetch(isStandalone() ? '/api/counter/pad?app=1' : '/api/counter/pad', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(async d => {
        if (!live) return;
        if (!d?.paired) { setPad({ state: 'unpaired', gone: d?.gone === true }); return; }
        if (d.unlocked || d.signedIn) await fetch('/api/counter/lock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'button' }) }).catch(() => {});
        const closed = d.closedToday === true || new URLSearchParams(window.location.search).get('closed') === '1';
        if (live) setPad({ state: 'pad', course: String(d.course ?? ''), counter: String(d.counter ?? ''), closed });
      })
      .catch(() => { if (live) setPad({ state: 'pad', course: '', counter: '', closed: false }); });
    return () => { live = false; };
  }, []);

  // #794 (review of #798): the pad shown again (back button, the tab brought forward) while an email login was opened
  // on this tablet in the meantime ends that login, as arriving here does: the pad means locked. A right PIN ends it too
  // (POST /api/counter/pin), so the person at the pad is never an email login left open behind it.
  useEffect(() => {
    const recheck = () => {
      if (document.visibilityState === 'hidden') return;
      fetch('/api/counter/pad', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).then(d => {
        if (d?.signedIn === true) return fetch('/api/counter/lock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'button' }) });
      }).catch(() => {});
    };
    // Only a page restored from the back-forward cache: a fresh load already runs the arrival check above.
    const shown = (e: PageTransitionEvent) => { if (e.persisted) recheck(); };
    window.addEventListener('pageshow', shown);
    document.addEventListener('visibilitychange', recheck);
    return () => { window.removeEventListener('pageshow', shown); document.removeEventListener('visibilitychange', recheck); };
  }, []);

  const send = useCallback(async (full: string) => {
    if (sending.current) return;
    sending.current = true; setBusy(true);
    try {
      const r = await fetch('/api/counter/pin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: full }) });
      const d = await r.json().catch(() => ({} as Record<string, unknown>));
      if (r.ok && typeof d.landing === 'string' && d.landing.startsWith('/dashboard')) { window.location.assign(d.landing); return; }
      if (r.status === 410) { setPad({ state: 'unpaired', gone: true }); return; }
      setError(typeof d.error === 'string' && d.error ? d.error : 'Something went wrong. Try again.');
    } catch {
      setError('No connection. Try again.');
    } finally {
      setPin(''); sending.current = false; setBusy(false);
    }
  }, []);

  const press = useCallback((k: string) => {
    if (sending.current) return;
    setError('');
    setPin(p => (k === 'del' ? p.slice(0, -1) : p.length >= LEN ? p : p + k));
  }, []);

  // The sixth digit sends it (after a beat, so the last dot shows).
  useEffect(() => {
    if (pin.length !== LEN) return;
    const t = setTimeout(() => send(pin), 120);
    return () => clearTimeout(t);
  }, [pin, send]);

  // A keyboard works too (a counter computer).
  useEffect(() => {
    if (pad.state !== 'pad') return;
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) { e.preventDefault(); press(e.key); }
      else if (e.key === 'Backspace') { e.preventDefault(); press('del'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pad.state, press]);

  if (pad.state === 'loading') return <main className="min-h-screen bg-page" aria-busy="true" />;

  if (pad.state === 'unpaired') {
    return (
      <main className="min-h-screen bg-page grid place-items-center px-4 py-7">
        <div className="w-full max-w-[400px] bg-card rounded-[10px] shadow-card p-6 flex flex-col gap-3">
          <h1 className="font-serif text-[28px] font-semibold leading-none text-ink">{pad.gone ? 'This counter tablet was removed' : 'Not a counter tablet'}</h1>
          <p className="text-[13.5px] text-ink-soft">{pad.gone ? 'This device isn’t set up for a counter any more. Ask the owner to set it up again.' : 'This device isn’t set up for a counter. The owner sets one up from Team, Counters.'}</p>
          <a href="/dashboard/login" className="self-start text-[13px] font-semibold text-ink underline underline-offset-[3px] decoration-ink-muted hover:decoration-ink">Sign in with email</a>
        </div>
      </main>
    );
  }

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  return (
    <main className="min-h-screen bg-page grid place-items-center px-4 py-7">
      <div className="w-[min(320px,100%)] flex flex-col items-center gap-3.5 text-center">
        {(pad.course || pad.counter) && (
          <span className="flex items-center gap-2 text-[14px] font-semibold text-ink">
            {pad.course && <span aria-hidden="true" className="w-6 h-6 rounded-md shrink-0 grid place-items-center bg-pine text-white text-[10px] font-bold">{initials(pad.course)}</span>}
            <span className="truncate">{[pad.course, pad.counter].filter(Boolean).join(' · ')}</span>
          </span>
        )}
        <h1 className="font-serif text-[34px] font-semibold leading-[1.05] text-ink">{pad.closed ? 'Closed for today' : 'Enter your PIN'}</h1>
        {pad.closed && <p className="-mt-1.5 text-[14px] text-ink-soft">Online bookings keep running.</p>}
        <div className="flex gap-3.5 justify-center" aria-label={`${pin.length} of ${LEN} digits entered`} role="status">
          {Array.from({ length: LEN }, (_, i) => (
            <i key={i} className={'w-[13px] h-[13px] rounded-full border-[1.5px] ' + (i < pin.length ? 'bg-ink border-ink' : 'border-ink-muted')} />
          ))}
        </div>
        <p className="min-h-[20px] text-[13.5px] font-semibold text-bad" role="alert">{error}</p>
        <div className="grid grid-cols-3 gap-2.5 w-full">
          {keys.map(k => (
            <button key={k} type="button" disabled={busy} onClick={() => press(k)}
              className="min-h-[62px] rounded-[10px] bg-card ring-1 ring-line text-[22px] font-medium text-ink active:bg-line-soft disabled:opacity-60">{k}</button>
          ))}
          <span />
          <button type="button" disabled={busy} onClick={() => press('0')}
            className="min-h-[62px] rounded-[10px] bg-card ring-1 ring-line text-[22px] font-medium text-ink active:bg-line-soft disabled:opacity-60">0</button>
          <button type="button" disabled={busy} onClick={() => press('del')} aria-label="Delete"
            className="min-h-[62px] rounded-[10px] text-ink-muted grid place-items-center disabled:opacity-60">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 19-7-7 7-7" /><path d="M19 12H5" /></svg>
          </button>
        </div>
        {/* #793 (Beast 2026-12-18): a paired tablet had no way back to the owner's sign-in; the setup link is single-use. */}
        <a href="/dashboard/login" className="mt-2 text-[13px] text-ink-soft underline underline-offset-[3px] decoration-ink-muted hover:text-ink min-h-[44px] inline-flex items-center">Owner or manager? Sign in with email</a>
      </div>
    </main>
  );
}
