'use client';
// SAVE-1 (Cam 2026-12-02: "anytime someone's saving something ... they should feel like a visual animation
// confirmation ... a little check mark should pop up in the button that they click"). The confirmation lives in the
// button that was pressed:
//   idle   → the button as it was;
//   saving → a small spinner in place of the words, same width, disabled;
//   saved  → a check pops in with a small bounce (~250ms), holds ~1.5s, then back to idle;
//   error  → one short shake (~300ms); the page's own error message still shows (never swallowed here).
// Reduced motion: no bounce, no shake; the check still shows. Presentation only: the hook never sends anything, it is
// told how the page's own save went (ok / fail).
// Money actions (charge, refund, take payment) keep their own confirmation flows and don't use this.
import { useCallback, useEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';

export type SaveState = 'idle' | 'saved' | 'error';
/** How long the check stays. */
export const SAVED_HOLD_MS = 1500;
/** In a pop-up that closes on success: how long the check shows before it closes. */
export const SAVED_CLOSE_MS = 700;
export const ERROR_MS = 400;
/** After `ok()`, in a pop-up that closes on success: wait for the check to show, then carry on. A caller that closes
 *  after it closes by identity (only the item it saved), since the person may have moved on in the meantime. */
export const savedPause = () => new Promise<void>(r => setTimeout(r, SAVED_CLOSE_MS));

type Timers = { set: (fn: () => void, ms: number) => unknown; clear: (id: unknown) => void };

/** The state machine behind useSaveFeedback, without React (scripts/focus-save-test.ts drives it with fake timers).
 *  ok(then) shows the check and runs `then` (a close) after SAVED_CLOSE_MS; fail() shakes; reset() goes back to idle
 *  and cancels both the return to idle and a pending close; dispose() (unmount) cancels everything and arm() (mount)
 *  makes it live again, so React Strict Mode's mount, unmount, mount leaves it working. */
export function saveMachine(onState: (s: SaveState) => void, t: Timers = { set: (f, ms) => setTimeout(f, ms), clear: id => clearTimeout(id as ReturnType<typeof setTimeout>) }) {
  let back: unknown = null, close: unknown = null, live = true;
  // pause() waiters: each resolves true after SAVED_CLOSE_MS, or false at once on reset() or unmount.
  const waits = new Map<unknown, (still: boolean) => void>();
  const cancel = () => {
    if (back != null) t.clear(back); if (close != null) t.clear(close); back = close = null;
    waits.forEach((done, id) => { t.clear(id); done(false); }); waits.clear();
  };
  const to = (s: SaveState, ms: number) => {
    if (back != null) t.clear(back);
    onState(s);
    back = t.set(() => { back = null; if (live) onState('idle'); }, ms);
  };
  return {
    ok(then?: () => void, wait = SAVED_CLOSE_MS) {
      if (!live) return;
      if (close != null) t.clear(close);
      to('saved', SAVED_HOLD_MS);
      close = then ? t.set(() => { close = null; if (live) then(); }, wait) : null;
    },
    fail() { if (live) { if (close != null) { t.clear(close); close = null; } to('error', ERROR_MS); } },
    /** Wait for the check to show; true only if nothing closed or changed the surface meanwhile (reset, unmount). */
    pause(wait = SAVED_CLOSE_MS): Promise<boolean> {
      if (!live) return Promise.resolve(false);
      return new Promise<boolean>(res => {
        const id: unknown = t.set(() => { waits.delete(id); res(live); }, wait);
        waits.set(id, res);
      });
    },
    reset() { cancel(); if (live) onState('idle'); },
    arm() { live = true; },
    dispose() { live = false; cancel(); },
  };
}

export type SaveFeedback = {
  state: SaveState;
  /** The save went through. `then` (closing a pop-up) runs after the check has shown, unless the pop-up unmounted or
   *  reset() was called first (an Esc close never fires a stale close). */
  ok: (then?: () => void, wait?: number) => void;
  /** The save was refused or failed: shake once. Show the error as before. */
  fail: () => void;
  /** Back to idle now (the edited item changed): cancels the check and any pending close. */
  reset: () => void;
  /** `if (await fb.pause()) close()`: waits for the check, and says whether this surface is still the one that was
   *  saved (false after an unmount or a reset, so a stale close never shuts another pop-up). */
  pause: () => Promise<boolean>;
};

export function useSaveFeedback(): SaveFeedback {
  const [state, setState] = useState<SaveState>('idle');
  const m = useRef<ReturnType<typeof saveMachine> | null>(null);
  if (!m.current) m.current = saveMachine(setState);
  // Armed on every mount, disarmed on every unmount (Strict Mode runs both twice in development).
  useEffect(() => { const x = m.current!; x.arm(); return () => x.dispose(); }, []);
  const ok = useCallback((then?: () => void, wait?: number) => m.current!.ok(then, wait), []);
  const fail = useCallback(() => m.current!.fail(), []);
  const reset = useCallback(() => m.current!.reset(), []);
  const pause = useCallback(() => m.current!.pause(), []);
  return useMemo(() => ({ state, ok, fail, reset, pause }), [state, ok, fail, reset, pause]);
}

/** For a save whose handler lives elsewhere and reports only through page state (a busy flag and a message): when
 *  `busy` ends, read how it went and show it. Nothing about the save itself changes. */
export function useSaveOutcome(fb: SaveFeedback, busy: boolean, outcome: () => 'ok' | 'fail' | null) {
  const was = useRef(busy);
  const read = useRef(outcome); read.current = outcome;
  const { ok, fail } = fb;
  useEffect(() => {
    if (was.current && !busy) {
      const o = read.current();
      if (o === 'ok') ok(); else if (o === 'fail') fail();
    }
    was.current = busy;
  }, [busy, ok, fail]);
}

/** Whether a press while the check shows is swallowed. Only a surface that closes on success holds (it is about to
 *  close, so a second press would send the same thing twice); a form that stays open always sends a second save. */
export const swallowPress = (s: SaveState | 'saving', holdWhileSaved: boolean) => holdWhileSaved && s === 'saved';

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
 *  ("Save", not "Saving…"): the spinner and the check take its place at the same width, and the button's accessible
 *  name says which. `holdWhileSaved` only on a surface that closes on success. */
export function SaveButton({ busy = false, state = 'idle', savedLabel = 'Saved', holdWhileSaved = false, children, className = '', disabled, onClick, type = 'button', ...rest }: {
  busy?: boolean; state?: SaveState; savedLabel?: string; holdWhileSaved?: boolean; children: ReactNode;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>) {
  const s = busy ? 'saving' : state;
  return (
    <>
      <button {...rest} type={type} disabled={disabled || busy} aria-busy={busy || undefined} data-save={s}
        aria-label={s === 'saving' ? 'Saving…' : s === 'saved' ? savedLabel : rest['aria-label']}
        className={'gr-save ' + className}
        onClick={e => { if (swallowPress(s, holdWhileSaved)) { e.preventDefault(); return; } onClick?.(e); }}>
        <span className="gr-save-label">{children}</span>
        {s === 'saving' && <span className="gr-save-mark"><Spinner /></span>}
        {s === 'saved' && <span className="gr-save-mark"><SaveCheck /></span>}
      </button>
      <span className="sr-only" role="status" aria-live="polite">{s === 'saved' ? savedLabel : ''}</span>
    </>
  );
}
