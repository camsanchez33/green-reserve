'use client';
// SAVE-1 (Cam 2026-12-02: "anytime someone's saving something ... they should feel like a visual animation
// confirmation ... a little check mark should pop up in the button that they click"). The confirmation lives in the
// button that was pressed:
//   idle   → the button as it was;
//   saving → a small spinner in place of the words, same width, disabled;
//   saved  → a check pops in with a small bounce (~250ms), holds ~1.5s, then back to idle;
//   error  → one short shake (~300ms); the page's own error message still shows (never swallowed here).
// Reduced motion: no bounce, no shake; the check still shows. Presentation only: the hook never sends anything, it is
// told how the page's own save went (ok / fail), or wraps the page's own promise without touching what it sends.
// Money actions (charge, refund, take payment) keep their own confirmation flows and don't use this.
import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';

export type SaveState = 'idle' | 'saved' | 'error';
/** How long the check stays. */
export const SAVED_HOLD_MS = 1500;
/** In a pop-up that closes on success: how long the check shows before it closes. */
export const SAVED_CLOSE_MS = 700;
const ERROR_MS = 400;
/** After `ok()`, in a pop-up that closes on success: wait for the check to show, then carry on (close, refresh). */
export const savedPause = () => new Promise<void>(r => setTimeout(r, SAVED_CLOSE_MS));

export type SaveFeedback = {
  state: SaveState;
  /** The save went through. `then` (closing a pop-up, telling the page) runs after the check has shown. */
  ok: (then?: () => void, wait?: number) => void;
  /** The save was refused or failed: shake once. Show the error as before. */
  fail: () => void;
  /** Wrap the page's own promise (unchanged): `failed(result)` says whether it is a refusal. Rethrows. */
  track: <T>(p: Promise<T>, failed?: (r: T) => boolean) => Promise<T>;
};

export function useSaveFeedback(): SaveFeedback {
  const [state, setState] = useState<SaveState>('idle');
  const timer = useRef<number | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; if (timer.current) clearTimeout(timer.current); }; }, []);
  const back = useCallback((ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { if (live.current) setState('idle'); }, ms);
  }, []);
  // `then` is never cancelled: it is the page's own follow-up (close, refresh), so it runs even if the pop-up was
  // closed by hand in the meantime.
  const ok = useCallback((then?: () => void, wait = SAVED_CLOSE_MS) => {
    setState('saved'); back(SAVED_HOLD_MS);
    if (then) window.setTimeout(then, wait);
  }, [back]);
  const fail = useCallback(() => { setState('error'); back(ERROR_MS); }, [back]);
  const track = useCallback(async <T,>(p: Promise<T>, failed?: (r: T) => boolean): Promise<T> => {
    try {
      const r = await p;
      if (failed?.(r)) fail(); else ok();
      return r;
    } catch (e) { fail(); throw e; }
  }, [ok, fail]);
  return { state, ok, fail, track };
}

/** For a save whose handler lives elsewhere and reports only through page state (a busy flag and a message): when
 *  `busy` ends, read how it went and show it. Nothing about the save itself changes. */
export function useSaveOutcome(fb: SaveFeedback, busy: boolean, outcome: () => 'ok' | 'fail' | null) {
  const was = useRef(busy);
  const read = useRef(outcome); read.current = outcome;
  useEffect(() => {
    if (was.current && !busy) {
      const o = read.current();
      if (o === 'ok') fb.ok(); else if (o === 'fail') fb.fail();
    }
    was.current = busy;
  }, [busy, fb]);
}

const Spinner = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"
    className="animate-spin motion-reduce:animate-none"><path d="M21 12a9 9 0 1 1-6.2-8.56" /></svg>
);
/** The check: a plain stroke (a functional confirmation, not decoration). */
export const SaveCheck = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    className="gr-save-check"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
);

/** A save button. `busy` is the page's own in-flight flag; `state` comes from useSaveFeedback. Keep the label constant
 *  ("Save", not "Saving…"): the spinner and the check take its place at the same width. */
export function SaveButton({ busy = false, state = 'idle', savedLabel = 'Saved', children, className = '', disabled, onClick, type = 'button', ...rest }: {
  busy?: boolean; state?: SaveState; savedLabel?: string; children: ReactNode;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>) {
  const s = busy ? 'saving' : state;
  return (
    <>
      <button {...rest} type={type} disabled={disabled || busy} aria-busy={busy || undefined} data-save={s}
        className={'gr-save ' + className}
        onClick={e => { if (s === 'saved') { e.preventDefault(); return; } onClick?.(e); }}>
        <span className="gr-save-label">{children}</span>
        {s === 'saving' && <span className="gr-save-mark"><Spinner /></span>}
        {s === 'saved' && <span className="gr-save-mark"><SaveCheck /></span>}
      </button>
      <span className="sr-only" role="status" aria-live="polite">{s === 'saved' ? savedLabel : ''}</span>
    </>
  );
}
