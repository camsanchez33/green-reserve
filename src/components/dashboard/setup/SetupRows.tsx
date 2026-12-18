'use client';
// Setup layout (Cam's approved mockup, 2026-12-07): every setup question is a labelled row (label left, control
// right, stacked on a phone) inside a card with an EB Garamond heading. Pieces shared by the setup-only pages:
// the answered count, the card, the row, segmented buttons, chips, a money box and a note that a save failed.
// Tokens only, so Charcoal and Light both follow. A row's saves are the page's own and send the same bodies as the
// Settings components (scripts/setup-layout-test.ts pins them).
import { createContext, useContext, useId, type ReactNode } from 'react';
import { Card } from '@/components/ui/Card';
import { StatusDot } from '@/components/ui/StatusDot';
import { FIELD } from '@/components/dashboard/settings/ui';
import { SetupSwitch } from './SetupSwitch';

/** "n of N answered" and its bar, at the top of a page. */
export function PageCount({ done, total }: { done: number; total: number }) {
  return (
    <div className="max-w-[760px]">
      <p className="text-[13.5px] text-ink-soft text-right"><b className="font-semibold text-ink">{done}</b> of {total} answered</p>
      <div className="h-1 rounded-sm bg-line overflow-hidden mt-1.5"><i className="block h-full bg-ok transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
    </div>
  );
}

export function SetupCard({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <Card className="max-w-[760px] min-w-0 pb-1">
      <h2 className="font-serif text-[21px] font-semibold leading-tight text-ink px-[18px] pt-4 pb-1">{title}</h2>
      {note && <p className="px-[18px] pb-1.5 text-[13.5px] text-ink-muted">{note}</p>}
      {children}
    </Card>
  );
}

/** One question: label (and help) left, control right; `more` opens under it, in place. `unanswered` adds an amber dot.
 *  `setupKey` marks the row for Go live's Fix (lib/setup-missing scrolls to [data-setup~=key]). */
export function QRow({ label, labelFor, help, unanswered, more, error, setupKey, children }: {
  label: string; labelFor?: string; help?: ReactNode; unanswered?: boolean; more?: ReactNode; error?: string; setupKey?: string; children: ReactNode;
}) {
  const lab = 'text-[14.5px] font-semibold text-ink';
  const dot = unanswered ? <span className="inline-block ml-2 align-[1px]"><StatusDot status="warn" /><span className="sr-only"> Not answered yet</span></span> : null;
  return (
    <div data-setup={setupKey} className="grid grid-cols-1 min-[821px]:grid-cols-[minmax(0,1fr)_minmax(0,300px)] gap-x-5 gap-y-1.5 px-[18px] py-3.5 border-t border-line first-of-type:border-t-0 items-start">
      <div className="min-w-0">
        {labelFor ? <label htmlFor={labelFor} className={lab}>{label}{dot}</label> : <span className={lab}>{label}{dot}</span>}
        {help && <div className="text-[13px] text-ink-muted mt-0.5">{help}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-2 min-w-0">{children}</div>
      {more && <div className="min-[821px]:col-span-2 rounded-lg bg-[var(--op-field)] px-3.5 py-3 grid gap-3">{more}</div>}
      {error && <p role="alert" className="min-[821px]:col-span-2 text-[13px] text-bad">{error}</p>}
    </div>
  );
}

/** A labelled line inside a row's `more` block. `stack` puts the label above the control, for choices too long to
 *  sit beside it (otherwise the auto column squeezes the label to one word a line). */
export function SubRow({ label, stack, children }: { label: string; stack?: boolean; children: ReactNode }) {
  if (stack) return <div className="grid gap-2 text-[13.5px] text-ink"><span>{label}</span><div className="min-w-0">{children}</div></div>;
  return <div className="grid grid-cols-1 min-[821px]:grid-cols-[minmax(0,1fr)_auto] gap-2 items-center text-[13.5px] text-ink"><span>{label}</span><div className="min-w-0">{children}</div></div>;
}

/** Segmented buttons: one choice from a few (used where a dropdown was). `stack` lists them one under another, full
 *  width, for long labels that would otherwise wrap into a broken row. */
export function Seg<T extends string>({ name, value, options, onChange, disabled, stack }: {
  name: string; value: T | null; options: { key: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean; stack?: boolean;
}) {
  const sep = stack ? 'border-t border-line ' : 'border-l border-line ';
  return (
    <div role="radiogroup" aria-label={name} className={(stack ? 'flex flex-col w-full' : 'inline-flex flex-wrap') + ' border border-line rounded-lg overflow-hidden'}>
      {options.map((o, i) => (
        <button key={o.key} type="button" role="radio" aria-checked={value === o.key} disabled={disabled} onClick={() => onChange(o.key)}
          className={'min-h-[44px] md:min-h-[40px] px-3.5 text-[14px] disabled:opacity-50 ' + (stack ? 'text-left py-2 ' : '') + (i ? sep : '') + (value === o.key ? 'bg-pine text-white font-semibold' : 'text-ink-soft hover:text-ink')}>{o.label}</button>
      ))}
    </div>
  );
}

/** A choice you can tick any of. */
export function Chips({ name, options, on, onToggle, disabled }: { name: string; options: { key: string; label: string }[]; on: (k: string) => boolean; onToggle: (k: string, v: boolean) => void; disabled?: boolean }) {
  return (
    <div role="group" aria-label={name} className="flex flex-wrap gap-2">
      {options.map(o => (
        <button key={o.key} type="button" aria-pressed={on(o.key)} disabled={disabled} onClick={() => onToggle(o.key, !on(o.key))}
          className={'min-h-[44px] md:min-h-[40px] px-3 rounded-lg border text-[13.5px] disabled:opacity-50 ' + (on(o.key) ? 'border-ink text-ink font-semibold bg-[var(--op-sel)]' : 'border-line text-ink-soft hover:text-ink')}>{o.label}</button>
      ))}
    </div>
  );
}

/** A dollar amount: the $ sits inside the box. */
export function Money({ value, onChange, onBlur, label, disabled, id }: { value: string; onChange: (v: string) => void; onBlur?: () => void; label: string; disabled?: boolean; id?: string }) {
  return (
    <span className="relative inline-block w-[130px]">
      <span aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted">$</span>
      <input id={id} aria-label={label} inputMode="decimal" value={value} disabled={disabled} onChange={e => onChange(e.target.value)} onBlur={onBlur} className={FIELD + ' !pl-7'} />
    </span>
  );
}

/** A switch with its own label; opens the row's `more` in place. */
export function RowSwitch({ label, on, onChange, disabled }: { label: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return <><span id={id} className="sr-only">{label}</span><SetupSwitch on={on} onChange={onChange} labelledBy={id} disabled={disabled} /></>;
}

export const SHORT = FIELD + ' !w-[110px]';

/**
 * The page's saves, seen by the frame. Rows save when you leave a box; Continue must not outrun a save that is still
 * going or lose one that failed. A row runs its save through `run` (its key says which row) and calls `mark` for an
 * answer it refuses locally. `settle()` waits for every save in flight and says whether every row is clean.
 */
export type SaveGate = {
  run: (key: string, fn: () => Promise<string | null>) => Promise<string | null>;
  mark: (key: string, failed: boolean) => void;
  /** The row is gone: its failure is cleared and a save of it still in flight is ignored when it ends. */
  forget: (key: string) => void;
  settle: () => Promise<boolean>;
  /** A new page: failures are cleared, and a save started before this is ignored when it ends. */
  reset: () => void;
};
export function makeGate(): SaveGate {
  const pending = new Set<Promise<unknown>>();
  const failed = new Set<string>();
  const gone = new Set<string>();
  let gen = 0;
  return {
    run(key, fn) {
      const mine = gen;
      gone.delete(key);
      const note = (e: string | null) => { if (mine === gen && !gone.has(key)) { if (e) failed.add(key); else failed.delete(key); } return e; };
      const p = fn().then(note, () => note('Could not save. Nothing was changed.'));
      pending.add(p); p.finally(() => pending.delete(p));
      return p;
    },
    mark(key, f) { if (f) failed.add(key); else failed.delete(key); },
    forget(key) { failed.delete(key); gone.add(key); },
    async settle() { while (pending.size) await Promise.all([...pending]); return failed.size === 0; },
    reset() { gen++; failed.clear(); gone.clear(); },
  };
}
const NO_GATE: SaveGate = { run: (_k, fn) => fn(), mark: () => undefined, forget: () => undefined, settle: async () => true, reset: () => undefined };
const GateCtx = createContext<SaveGate>(NO_GATE);
export const GateProvider = GateCtx.Provider;
export const useGate = () => useContext(GateCtx);
