'use client';
// BIRDIE_AI_SPEC B4b — a change Birdie drafted, waiting on the operator.
// Nothing has happened when this renders. Confirm calls the SAME dashboard
// route the Schedule page uses (its permission check, agreement check and
// validation decide), then reports the outcome to /api/birdie/chat (PUT) so
// every Birdie-drafted change is logged. No-silent-failures: pending → done,
// or the route's own error with a retry.
//
// CADDIE confirm-once (Cam 2026-12-08): the optional `initialState` / `onOutcome` let a parent keep the outcome for
// the life of the conversation, so a remounted card that was confirmed shows "Done — saved.", never Confirm again
// (CaddieWidget, components/caddie/card-outcomes). Without them (BirdieWidget) the card behaves exactly as before.
import { useEffect, useRef, useState } from 'react';
import { StatusDot } from '@/components/ui/StatusDot';
import { isProposalCard, cardCalls, type ProposalCard } from '@/lib/birdie/proposal-types';
import { APPLIED_EVENT } from '@/lib/birdie/ask';

// DUPLICATE-GUARD (Build 2026-12-08): `settled` = the route refused it as a repeat of what was just done (the same
// booking a moment ago, a pay link just sent). Its words are shown with nothing to retry: trying again can't help.
type State = { kind: 'idle' } | { kind: 'applying' } | { kind: 'done' } | { kind: 'error'; message: string; settled?: true } | { kind: 'dismissed' };
const REPEAT_AFTER: Record<string, string> = { duplicate_booking: 'No second booking was made.', just_sent: 'It wasn’t sent again.' };
export type ConfirmCardOutcome = Exclude<State, { kind: 'idle' }>;

export function ConfirmCard({ card, initialState, onOutcome }: { card: ProposalCard; initialState?: ConfirmCardOutcome; onOutcome?: (o: ConfirmCardOutcome) => void }) {
  const [state, setLocal] = useState<State>(initialState ?? { kind: 'idle' });
  // The parent's latest callback, so an apply that finishes after this card unmounted still reports its outcome.
  const report = useRef(onOutcome);
  report.current = onOutcome;
  const setState = (s: State) => { setLocal(s); if (s.kind !== 'idle') report.current?.(s); };
  // A remounted card picks up an outcome reached while it was away (an apply that finished after the panel closed).
  const initialKey = initialState ? `${initialState.kind}:${initialState.kind === 'error' ? initialState.message : ''}` : '';
  useEffect(() => { if (initialState) setLocal(initialState); }, [initialKey]); // eslint-disable-line react-hooks/exhaustive-deps

  async function confirm() {
    // Belt and braces: the server only builds allow-listed calls, and the
    // widget re-checks before it sends anything.
    if (!isProposalCard(card)) { setState({ kind: 'error', message: 'This draft is not one the assistant is allowed to apply.' }); return; }
    if (state.kind === 'applying' || state.kind === 'done' || state.kind === 'dismissed') return; // never applied twice
    setState({ kind: 'applying' });
    let ok = false;
    let message = '';
    let failedStatus: number | null = null;
    let repeat = false;
    // ACT-2: a card may make several calls (one per tee time). They run in
    // order and stop at the first refusal, which is reported with how far it got.
    const calls = cardCalls(card);
    let done = 0;
    try {
      for (const call of calls) {
        const r = await fetch(call.path, {
          method: call.method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(call.body),
        });
        if (!r.ok) {
          failedStatus = r.status;
          const d = await r.json().catch(() => ({}));
          const why = typeof d.error === 'string' ? d.error : `The change was refused (${r.status}).`;
          repeat = calls.length === 1 && r.status === 409 && typeof d.code === 'string' && Object.hasOwn(REPEAT_AFTER, d.code);
          message = repeat ? `${why} ${REPEAT_AFTER[d.code]}`
            : calls.length > 1 ? `${why} Stopped after ${done} of ${calls.length} — the rest were not changed.` : `${why}${typeof d.error === 'string' ? '' : ' Nothing was changed.'}`;
          break;
        }
        done++;
      }
      ok = done === calls.length;
    } catch {
      message = calls.length > 1 && done > 0
        ? `Network error after ${done} of ${calls.length} — the rest were not changed. Check your connection and try again.`
        : 'Network error — nothing was changed. Check your connection and try again.';
    }
    // The log line is best-effort: the change already succeeded or failed on
    // its own route, and that is what the operator is shown.
    fetch('/api/birdie/chat', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ applied: { method: card.call.method, path: card.call.path, ok, status: failedStatus, calls: calls.length, done } }),
    }).catch(() => undefined);
    // A page showing what just changed (Settings' description) re-reads it.
    if (ok) window.dispatchEvent(new CustomEvent(APPLIED_EVENT, { detail: { paths: calls.map(c => c.path) } }));
    setState(ok ? { kind: 'done' } : repeat ? { kind: 'error', message, settled: true } : { kind: 'error', message });
  }

  if (state.kind === 'dismissed') {
    return <div className="mt-2 text-[12px] text-ink-muted">Draft dismissed — nothing was changed.</div>;
  }

  return (
    <div className="mt-2 rounded-md bg-white px-3 py-2.5 shadow-card">
      <div className="text-[13px] font-semibold text-ink">{card.title}</div>
      <div className="mt-1.5 divide-y divide-line">
        {card.changes.map((c, i) => (
          <div key={i} className="py-1.5 text-[12.5px] leading-snug">
            <div className="text-ink-muted">{c.label}</div>
            <div className="text-ink"><span className="line-through decoration-ink-faint">{c.from}</span> → <span className="font-semibold">{c.to}</span></div>
          </div>
        ))}
      </div>
      <p className="mt-1.5 text-[12px] text-ink leading-snug">{card.note}</p>

      {state.kind === 'done' ? (
        <div className="mt-2"><StatusDot status="ok" label="Done — saved." /></div>
      ) : state.kind === 'error' && state.settled ? (
        <p role="status" className="mt-2 text-[12px] text-ink leading-snug">{state.message}</p>
      ) : (
        <>
          {state.kind === 'error' && (
            <div className="mt-2 rounded-md bg-bad/5 border border-bad/20 px-2.5 py-2 text-[12px] text-bad">{state.message}</div>
          )}
          <div className="mt-2.5 flex items-center gap-3">
            <button type="button" onClick={confirm} disabled={state.kind === 'applying'}
              className="px-3 py-1.5 rounded-md bg-pine hover:bg-pine-hover disabled:opacity-50 text-white text-[12.5px] font-semibold transition-colors">
              {state.kind === 'applying' ? 'Saving…' : state.kind === 'error' ? 'Try again' : 'Confirm'}
            </button>
            {state.kind !== 'applying' && (
              <button type="button" onClick={() => setState({ kind: 'dismissed' })} className="text-[12.5px] text-ink-soft hover:text-ink transition-colors">Not now</button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
