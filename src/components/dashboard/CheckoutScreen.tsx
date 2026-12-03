'use client';
// CHECKOUT-FS (Cam 2026-12-01, approved mockup https://claude.ai/artifact/4m6hYvNPPyAdUZdts8xLCc: "it pops up how many
// people are here and then you continue to add ons and then finally the checkout screen with how much they are paying").
// The tee sheet's check-in steps (CHECKIN-1) fill the whole screen like a register. LOOK ONLY: this is the frame — the
// top bar, the steps, Exit, Esc and the sticky pay bar. Every button inside is the tee-time card's own, calling the same
// handlers in dashboard/page.tsx with the same bodies; nothing here fetches or decides what is charged.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useScrollLock } from '@/components/ui/Scrim';

export const CHECKOUT_STEPS = ['Who’s here', 'Add-ons', 'Pay'] as const;
/** The register's Charge (Cam 2026-12-03: "the same full-screen checkout as the tee sheet's check-in"): how they pay, then
 *  taking it; the finish screen is step 0 (no pills). */
export const REGISTER_STEPS = ['How they pay', 'Take payment'] as const;
/** On account's total line: who and where, never a figure — the sheet can't know a booking fee already paid, so any
 *  amount here could differ from the charge. The finish screen shows the server's real amount. */
export const accountLine = (players: number) => `All ${players} player${players === 1 ? '' : 's'} · goes on the member’s account you pick`;
/** The finish screen's title: paid, or put on a member's account (not paid yet — settled with their statement). */
export const FINISH_TITLE = { paid: 'Checked in and paid', account: 'Checked in · on account' } as const;

/** The big pay button: the brand green in both looks (ui-kit-v4 primary), full width. */
export const PAY_BTN = 'w-full min-h-[64px] px-5 rounded-[10px] bg-pine hover:bg-pine-hover text-white text-[18px] font-semibold disabled:opacity-50';
/** A quiet secondary button (Back, Exit). */
export const QUIET_BTN = 'min-h-[48px] px-4 rounded-[8px] border border-line bg-white text-[14px] font-semibold text-ink hover:bg-paper disabled:opacity-50';
/** A tender or receipt tile: large, a hairline, ink border when picked. */
export const tileCls = (on: boolean, centre = false) =>
  'min-h-[76px] w-full rounded-[10px] border px-4 py-3 ' + (centre ? 'text-center' : 'text-left') + ' text-[16px] font-semibold text-ink transition-colors disabled:opacity-50 '
  + (on ? 'border-ink bg-[var(--op-sel)] shadow-[0_0_0_1px_var(--color-ink)]' : 'border-line bg-white hover:border-line-strong');

export function CheckoutScreen({ time, meta, who, step, steps = CHECKOUT_STEPS, label = 'Check in', busy, blocked, onExit, children }: {
  /** The tee time, e.g. "7:00 AM", or "Register" at the pro shop. */
  time: string;
  /** "Wed, Dec 2 · 18 holes". */
  meta: string;
  /** Whose group and how they booked. */
  who: React.ReactNode;
  /** 1–3 while checking in (1 to steps.length); 0 on the finish screen (no step pills). */
  step: number;
  /** The step names: the tee sheet's check-in by default, REGISTER_STEPS on the register. */
  steps?: readonly string[];
  /** What the screen is, for screen readers ("Check in · 7:00 AM", "Register · …"). */
  label?: string;
  /** A payment (or a send) is in flight: Exit and Esc wait. */
  busy: boolean;
  /** Another window is on top (the card form, the text-consent ask): Esc is theirs, not ours. */
  blocked?: boolean;
  onExit: () => void;
  children: React.ReactNode;
}) {
  // Inside .op-look, so both looks' tokens apply; a portal, so no card or transform above can clip a fixed layer.
  const [host, setHost] = useState<Element | null>(null);
  useEffect(() => { setHost(document.querySelector('.op-look') ?? document.body); }, []);
  const box = useRef<HTMLDivElement>(null);
  const live = useRef({ busy, blocked, onExit });
  live.current = { busy, blocked, onExit };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || live.current.busy || live.current.blocked) return;
      e.preventDefault(); live.current.onExit();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  // The page under it doesn't scroll (the shared lock, FOCUS-1: ref-counted with any dialog over it), and focus starts
  // on the screen and goes back where it was.
  useScrollLock(box, !!host, false);
  useEffect(() => {
    if (!host) return;
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => { before?.focus?.(); };
  }, [host]);
  if (!host) return null;
  return createPortal(
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`${label} · ${time}`} data-checkout-screen=""
      className="h-full fixed inset-0 z-[45] flex flex-col bg-page text-ink outline-none">
      <div className="shrink-0 flex items-center gap-4 px-4 sm:px-6 py-3 border-b border-line bg-white">
        <div className="min-w-0">
          <p className="text-[22px] sm:text-[26px] leading-none font-semibold text-ink tabular-nums">{time}</p>
          <p className="mt-1 text-[13px] text-ink-muted truncate">{meta}</p>
        </div>
        <div className="hidden sm:block min-w-0 text-[14px] text-ink-soft truncate">{who}</div>
        {step > 0 && (
          <ol className="ml-auto hidden md:flex items-center gap-4 text-[13px]" aria-label="Steps">
            {steps.map((l, i) => {
              const n = i + 1;
              return (
                <li key={l} aria-current={n === step ? 'step' : undefined}
                  className={n === step ? 'text-ink font-semibold' : 'text-ink-muted'}>
                  {n}. {l}
                </li>
              );
            })}
          </ol>
        )}
        {step > 0 && <p className="ml-auto md:hidden text-[13px] text-ink-muted whitespace-nowrap">Step {step} of {steps.length}</p>}
        <button type="button" onClick={onExit} disabled={busy} className={QUIET_BTN + (step > 0 ? '' : ' ml-auto')}>{step > 0 ? 'Exit' : 'Close'}</button>
      </div>
      <div className="sm:hidden shrink-0 px-4 py-2 border-b border-line text-[13px] text-ink-soft truncate">{who}</div>
      <div className="flex-1 min-h-0 overflow-y-auto">{children}</div>
    </div>,
    host,
  );
}

/** A centred step (who's here, the finish): the question, its body, and the Next bar that sticks on a phone. */
export function CheckoutStage({ title, hint, children, footer }: { title: string; hint?: React.ReactNode; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div className="min-h-full flex flex-col">
      <div className="flex-1 w-full max-w-[760px] mx-auto px-4 sm:px-6 pt-10 pb-6 flex flex-col items-center justify-center gap-5 text-center">
        <h2 className="font-serif !text-[34px] sm:!text-[44px] !leading-[1.1] text-ink">{title}</h2>
        {hint && <div className="text-[14px] text-ink-muted">{hint}</div>}
        {children}
      </div>
      <div className="sticky bottom-0 bg-page border-t border-line sm:border-0 px-4 sm:px-6 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-8">
        <div className="w-full max-w-[760px] mx-auto flex items-center justify-center gap-3">{footer}</div>
      </div>
    </div>
  );
}

/** Each way to pay, as a tile's name and its one quiet line. Which ones show, and what each does, is the page's. */
const TENDERS = {
  reader: ['Card reader', 'Tap, insert or swipe'],
  readerDay: ['Card reader', 'On the day'],
  readerConnect: ['Card reader', 'Connect a card reader'],
  readerNone: ['Card reader', 'No card reader connected'],
  saved: ['Card on file', 'Saved at booking'],
  typed: ['Type a card', 'Number by hand'],
  typedAgain: ['Type a new card', 'Number by hand'],
  cash: ['Cash', 'Counts the change'],
  split: ['Split', 'Each pays their own'],
  text: ['Text a pay link', 'On their phone'],
  email: ['Email a pay link', 'From their email'],
  account: ['On account', 'A member’s account'],
} as const;
export type TenderKey = keyof typeof TENDERS;
export function TenderText({ k }: { k: TenderKey }) {
  return <>{TENDERS[k][0]}<span className="block text-[13px] font-normal text-ink-muted">{TENDERS[k][1]}</span></>;
}
export function TenderTile({ k, on, disabled, onClick }: { k: TenderKey; on: boolean; disabled?: boolean; onClick: () => void }) {
  return <button type="button" disabled={disabled} aria-pressed={on} onClick={onClick} className={tileCls(on)}><TenderText k={k} /></button>;
}

/** The big centred − n of m + stepper. */
export function BigStepper({ value, of, label, onChange, disabled: off = false }: { value: number; of: number; label: string; onChange: (n: number) => void; disabled?: boolean }) {
  const btn = 'w-16 h-16 sm:w-20 sm:h-20 rounded-[10px] text-[30px] text-ink hover:bg-ink/10 active:scale-[.94] transition-transform duration-[120ms] disabled:opacity-35';
  return (
    <div className="flex items-center gap-2 rounded-[10px] bg-white border border-line p-1.5" role="group" aria-label={label}>
      <button type="button" aria-label="One fewer" disabled={off || value <= 1} onClick={() => onChange(Math.max(1, value - 1))} className={btn}>−</button>
      <span className="min-w-[8rem] text-center tabular-nums text-ink text-[17px]" aria-live="polite"><b className="text-[44px] font-semibold leading-none">{value}</b> <span className="text-ink-muted">of {of}</span></span>
      <button type="button" aria-label="One more" disabled={off || value >= of} onClick={() => onChange(Math.min(of, value + 1))} className={btn}>+</button>
    </div>
  );
}

/** Cash received on a keypad: digits in cents, so 2 0 0 0 is $20.00. Keeps the card's dollars string (cashGiven). */
export function CashKeypad({ dollars, onChange }: { dollars: string; onChange: (dollars: string) => void }) {
  const cents = Math.round((Number(dollars) || 0) * 100);
  const digits = cents > 0 ? String(cents) : '';
  const set = (d: string) => { const c = d ? Number(d) : 0; onChange(c > 0 ? (c / 100).toFixed(2) : ''); };
  const key = 'h-14 rounded-[8px] bg-white border border-line text-[20px] font-semibold text-ink hover:bg-paper active:scale-[.97] transition-transform duration-[120ms]';
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label="Cash received keypad">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0'].map(k => (
        <button key={k} type="button" className={key} onClick={() => set((digits + k).replace(/^0+/, '').slice(0, 7))}>{k}</button>
      ))}
      <button type="button" className={key} aria-label="Delete a digit" onClick={() => set(digits.slice(0, -1))}>⌫</button>
    </div>
  );
}

/** The finish screen's receipt (RECEIPT-1's choices, plus Both). The page passes its own send_receipt handlers; this only
 *  lays them out. `ask` is the typed number or email when none is on file. */
export function ReceiptChoices({ busy, picked, canBoth, ask, done, onPick, onAsk, onSend }: {
  busy: boolean; picked: string; canBoth: boolean;
  ask: { via: 'sms' | 'email'; to: string } | null;
  done: string;
  onPick: (k: 'text' | 'email' | 'both' | 'print' | 'none') => void;
  onAsk: (to: string) => void; onSend: () => void;
}) {
  const choices = [['text', 'Text'], ['email', 'Email'], ['both', 'Both'], ['print', 'Print'], ['none', 'No receipt']] as const;
  return (
    <div className="w-full mt-4 flex flex-col items-center gap-3">
      <p className="text-[13px] font-semibold text-ink-muted">Receipt</p>
      <div className="w-full grid grid-cols-2 sm:grid-cols-5 gap-2.5" role="group" aria-label="Receipt">
        {choices.map(([k, l]) => (
          <button key={k} type="button" disabled={busy || (k === 'both' && !canBoth)} aria-pressed={picked === k} onClick={() => onPick(k)}
            className={tileCls(picked === k, true) + (k === 'none' ? ' col-span-2 sm:col-span-1' : '')}>{l}</button>
        ))}
      </div>
      {ask && (
        <form className="w-full max-w-[520px] flex items-center gap-2" onSubmit={e => { e.preventDefault(); onSend(); }}>
          <input autoFocus aria-label={ask.via === 'sms' ? 'Mobile number' : 'Email'} inputMode={ask.via === 'sms' ? 'tel' : 'email'} value={ask.to}
            onChange={e => onAsk(e.target.value)} className="flex-1 min-w-0 h-12 bg-white border border-line rounded-[8px] px-3 text-[15px] text-ink" />
          <button type="submit" disabled={busy || !ask.to.trim()} className="h-12 px-5 rounded-[8px] bg-pine hover:bg-pine-hover text-white text-[15px] font-semibold disabled:opacity-50">{busy ? 'Sending…' : 'Send'}</button>
        </form>
      )}
      <p role="status" className={'text-[14px] ' + (done ? 'text-ink' : 'text-ink-muted')}>
        {busy ? 'Sending…' : done === 'Printing' ? 'Receipt opened to print.' : done ? `${done}.` : 'Texts only go to golfers who agreed to texts.'}
      </p>
    </div>
  );
}
