'use client';
// SETUP-COUNTERS-FORMS (Cam 2026-12-07), step 4 of the setup frame: Your counters (the form, and the saved answers
// with Change) and What each counter shows (read from those answers). See ./CounterPages.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SaveButton, useSaveFeedback } from '@/components/ui/SaveButton';
import { FIELD, LINK, PRIMARY } from '@/components/dashboard/settings/ui';
import {
  CLOSE_OUTS, CLOSE_OUT_LABEL, CLOSE_OUT_OTHER_MAX, MAX_REGISTERS, PAYMENTS, PAYMENTS_LABEL, RUNS, RUNS_LABEL, SAVED_FOR_COUNTER_MODE, SAY, TABS_COME_LATER, COUNTERS_ON,
  centsToDollars, closeOutLine, counterTabs, dollarsToCents, floatLine, hasProShop, hasSnackBar, parseCountersAnswers, runsLine,
  type CloseOut, type CountersAnswers, type Payments, type Runs,
} from '@/lib/setup-counters';
import { Answered, LABEL, NOTE, NotAnswered, ROW, Sheet, type SaveRef, type SetupAct } from './CounterParts';
import type { FrameView, FramePageId } from './setup-pages';

/** One answered question: the question, what was answered (or why it doesn't apply), and its state. */
function AnswerRow({ q, a, why }: { q: string; a: string; why?: string }) {
  return (
    <div className={ROW}>
      <span className="min-w-0"><span className={LABEL}>{q}</span><span className={'block mt-0.5 [overflow-wrap:anywhere] ' + (a ? 'text-ink' : 'text-ink-soft')}>{a || why}</span></span>
      {a ? <Answered /> : <span className="text-[13px] text-ink-muted whitespace-nowrap">Doesn’t apply</span>}
    </div>
  );
}

/** Pick one (radio buttons drawn as tiles). */
function Pick<T extends string>({ name, value, options, onChange, cols = 4 }: { name: string; value: T | null; options: readonly { key: T; label: string }[]; onChange: (v: T) => void; cols?: 2 | 4 }) {
  return (
    <div role="radiogroup" aria-label={name} className={'grid grid-cols-2 gap-2 ' + (cols === 4 ? 'sm:grid-cols-4' : '')}>
      {options.map(o => {
        const on = o.key === value;
        return (
          <button key={o.key} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.key)}
            className={'flex items-center gap-2.5 min-h-[44px] px-3 py-2 rounded-[10px] border text-left text-[13.5px] font-medium ' + (on ? 'border-ink text-ink bg-ink/5' : 'border-line text-ink-soft hover:border-ink-muted')}>
            <i aria-hidden="true" className={'shrink-0 w-4 h-4 rounded-full ' + (on ? 'border-[5px] border-ink' : 'border-[1.5px] border-ink-muted')} />
            <span className="min-w-0">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** One question of the form: the question, its state from what is SAVED, and its fields under it. */
function Question({ q, hint, state, children }: { q: string; hint?: string; state: ReactNode; children: ReactNode }) {
  return (
    <div className="px-4 py-3.5 border-t border-line flex flex-col gap-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="min-w-0"><span className={LABEL}>{q}</span>{hint && <span className={'block mt-0.5 ' + NOTE}>{hint}</span>}</span>
        {state}
      </div>
      {children}
    </div>
  );
}

type Draft = { runs: Runs | null; pro: number; snack: number; payments: Payments | null; float: string; closeOut: CloseOut | null; other: string };
const draftOf = (a: CountersAnswers | null): Draft => ({
  runs: a?.runs ?? null, pro: a?.proShopRegisters || 1, snack: a?.snackBarRegisters || 1, payments: a?.payments ?? null,
  float: a?.floatCents != null ? centsToDollars(a.floatCents) : '', closeOut: a?.closeOut ?? null, other: a?.closeOutOther ?? '',
});
const REGISTERS = Array.from({ length: MAX_REGISTERS }, (_, i) => i + 1);

// ── Your counters ──
export function CountersPage({ view, act, saveRef, owner = true }: { view: FrameView; act: SetupAct; saveRef: SaveRef; owner?: boolean }) {
  const saved = view.counters;
  const on = !!view.progress.countersBuilt; // #778: counter mode is on, so never "when counter mode turns on"
  const made = on && (view.counterGaps?.counters ?? 0) > 0; // counters exist: these answers no longer make them
  // Only the owner's save makes counters (the route's rule); a manager's only records the answers.
  // The counters card shows only to the owner, so only the owner is pointed at it (#778 review).
  const savedLine = !on ? SAVED_FOR_COUNTER_MODE : !owner ? (made ? COUNTERS_ON.savedStaffMade : COUNTERS_ON.savedStaff) : made ? COUNTERS_ON.savedMade : saved?.runs === 'neither' ? COUNTERS_ON.savedNone : COUNTERS_ON.saved;
  const setUpLine = !on ? SAY.setUpLater : !owner ? (made ? COUNTERS_ON.setUpStaffMade : COUNTERS_ON.setUpStaff) : made ? COUNTERS_ON.setUpMade : COUNTERS_ON.setUp;
  const [editing, setEditing] = useState(!saved);
  const [d, setD] = useState<Draft>(() => draftOf(saved));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fb = useSaveFeedback();
  const flight = useRef<Promise<string | null> | null>(null);
  const set = (p: Partial<Draft>) => { setD(x => ({ ...x, ...p })); setErr(''); };

  /** Checks the form and sends it: the refusal to show, or null once it is saved. */
  async function submit(): Promise<string | null> {
    const cents = dollarsToCents(d.float);
    if (d.runs && d.runs !== 'neither' && d.payments === 'cash_card' && cents == null) return SAY.floatNeeded;
    const answers = { runs: d.runs, proShopRegisters: d.pro, snackBarRegisters: d.snack, payments: d.payments, floatCents: cents, closeOut: d.closeOut, closeOutOther: d.other };
    const checked = parseCountersAnswers(answers);
    if (!checked.ok) return checked.error;
    // Save pressed, then Continue before the answer: the second press waits for the first, never sends it again.
    if (flight.current) return flight.current;
    setBusy(true);
    const p = act({ action: 'counters', answers: checked.value }).finally(() => { flight.current = null; setBusy(false); });
    flight.current = p;
    return p;
  }
  /** Cancel: back to what is saved (the saved answers, or the empty form of a page never answered), so an owner
   *  who picked a tile on this optional page can always leave it. */
  function cancel() {
    setD(draftOf(saved)); setErr('');
    if (saved) setEditing(false);
  }
  async function save() {
    if (busy) return;
    setErr('');
    const e = await submit();
    if (e) { setErr(e); fb.fail(); return; }
    fb.ok();
    if (await fb.pause()) setEditing(false);
  }
  // Continue saves a form that was started (and says what is missing), so pressing it never drops what was typed.
  const changed = JSON.stringify(d) !== JSON.stringify(draftOf(saved));
  const dirty = editing && d.runs != null && changed;
  useEffect(() => {
    saveRef.current = dirty ? submit : null;
    return () => { saveRef.current = null; };
  });

  if (saved && !editing) {
    const none = saved.runs === 'neither';
    const cardOnly = saved.payments === 'card_only';
    const noCash = none ? SAY.noCounter : SAY.cardOnly;
    return (
      <Sheet title="How your counters work" status={<button type="button" className={LINK + ' min-h-[44px] -my-3 px-1'} onClick={() => { setD(draftOf(saved)); setEditing(true); }}>Change</button>}>
        <AnswerRow q="What do you run?" a={runsLine(saved)} />
        <AnswerRow q="What do you take there?" a={saved.payments ? PAYMENTS_LABEL[saved.payments] : ''} why={SAY.noCounter} />
        <AnswerRow q="Cash left in each register overnight" a={floatLine(saved)} why={noCash} />
        <AnswerRow q="How the rest leaves at close" a={closeOutLine(saved)} why={noCash} />
        <p role="status" className="px-4 py-3 border-t border-line text-[13px] font-medium text-ok">{savedLine}</p>
        {cardOnly && <p className={NOTE + ' px-4 pb-3'}>{SAY.cashSwitch}</p>}
      </Sheet>
    );
  }

  const runs = d.runs;
  const counters = !!runs && runs !== 'neither';
  const cash = counters && d.payments === 'cash_card';
  const st = (answered: boolean) => (answered ? <Answered /> : <NotAnswered />);
  return (
    <Sheet title="How your counters work" note={SAY.countersNote}>
      <Question q="Do you have a pro shop, a snack bar, or both?" state={st(!!saved)}>
        <Pick name="What you run" value={runs} options={RUNS.map(k => ({ key: k, label: RUNS_LABEL[k] }))} onChange={v => set({ runs: v })} />
        {counters && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {hasProShop(runs) && (
              <label className="flex flex-col gap-1.5 text-[12.5px] text-ink-muted">Registers at the pro shop
                <select value={d.pro} onChange={e => set({ pro: Number(e.target.value) })} className={FIELD}>{REGISTERS.map(n => <option key={n} value={n}>{n}</option>)}</select>
              </label>
            )}
            {hasSnackBar(runs) && (
              <label className="flex flex-col gap-1.5 text-[12.5px] text-ink-muted">Registers at the snack bar
                <select value={d.snack} onChange={e => set({ snack: Number(e.target.value) })} className={FIELD}>{REGISTERS.map(n => <option key={n} value={n}>{n}</option>)}</select>
              </label>
            )}
          </div>
        )}
      </Question>
      {counters && (
        <Question q="Do you take cash and card, or card only?" state={st(!!saved?.payments)}>
          <Pick name="What you take" cols={2} value={d.payments} options={PAYMENTS.map(k => ({ key: k, label: PAYMENTS_LABEL[k] }))} onChange={v => set({ payments: v })} />
        </Question>
      )}
      {cash && (
        <Question q="How much cash do you leave in each register overnight?" hint={SAY.floatHint} state={st(saved?.floatCents != null)}>
          <label className="flex items-center gap-2 max-w-[220px] text-[14px] text-ink">
            <span aria-hidden="true" className="text-ink-soft">$</span>
            <input aria-label="Dollars left in each register overnight" inputMode="decimal" autoComplete="off" value={d.float} onChange={e => set({ float: e.target.value })} maxLength={10} className={FIELD + ' tabular-nums'} />
          </label>
        </Question>
      )}
      {cash && (
        <Question q="How do you take the rest out at close?" state={st(!!saved?.closeOut)}>
          <Pick name="How the rest leaves at close" value={d.closeOut} options={CLOSE_OUTS.map(k => ({ key: k, label: CLOSE_OUT_LABEL[k] }))} onChange={v => set({ closeOut: v })} />
          {d.closeOut === 'other' && (
            <label className="flex flex-col gap-1.5 text-[12.5px] text-ink-muted">In a few words
              <input value={d.other} onChange={e => set({ other: e.target.value })} maxLength={CLOSE_OUT_OTHER_MAX} autoComplete="off" className={FIELD} />
            </label>
          )}
        </Question>
      )}
      <div className="px-4 pt-3 pb-2.5 border-t border-line flex flex-wrap items-center gap-3">
        {err ? <p role="alert" className="flex-1 min-w-[200px] text-[13px] text-bad">{err}</p> : <span className={'flex-1 min-w-[200px] ' + NOTE}>{setUpLine}</span>}
        {(saved || changed) && <button type="button" className={LINK + ' min-h-[44px] px-1'} disabled={busy} onClick={cancel}>Cancel</button>}
        <SaveButton type="button" onClick={save} busy={busy} state={fb.state} className={PRIMARY + ' min-w-[110px] min-h-[44px]'}>Save</SaveButton>
      </div>
    </Sheet>
  );
}

// ── What each counter shows ──
export function TabsPage({ view, onGo, owner = true }: { view: FrameView; onGo: (id: FramePageId) => void; owner?: boolean }) {
  const a = view.counters;
  if (!a) return (
    <Sheet title="By counter" status={<NotAnswered />}>
      <div className={ROW}>
        <span className={NOTE}>{SAY.tabsFirst}</span>
        <button type="button" className={LINK + ' min-h-[44px] -my-3 px-1 justify-self-start'} onClick={() => onGo('counters')}>Your counters</button>
      </div>
    </Sheet>
  );
  const rows = counterTabs(a, { hasMemberships: view.hasMemberships, runsEvents: view.runsEvents });
  return (
    <Sheet title="By counter" status={<Answered />} note={rows.length ? (view.progress.countersBuilt ? (owner && (view.counterGaps?.counters ?? 0) > 0 ? COUNTERS_ON.tabs : COUNTERS_ON.tabsStart) : TABS_COME_LATER) : undefined}>
      {rows.length === 0 && <div className={ROW}><span className={NOTE}>{SAY.tabsNone}</span></div>}
      {rows.map(r => (
        <div key={r.counter} className={ROW}>
          <span className={LABEL}>{r.counter}</span>
          <span className="text-ink sm:text-right">{r.tabs.join(' · ')}</span>
        </div>
      ))}
      {rows.length > 0 && <div className={ROW}><span className={LABEL}>Managers and owners</span><span className="text-ink sm:text-right">Every tab, at any counter</span></div>}
    </Sheet>
  );
}

