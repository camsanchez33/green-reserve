'use client';
// The refund form's markup, shared by Payments and Cancellations: labelled fields, one summary line, the buttons
// aligned, and each error under the field it belongs to. Presentational only: the tabs own the state and the request.
import { BTN, BTN_GHOST, INPUT } from './ui';

const LABEL = 'text-[12.5px] font-semibold text-ink-soft';
const BAD = ' !border-bad';

export function RefundFields({ amount, onAmount, maxLabel, amountError, reason, onReason, reasonError, summary, busy, submitLabel, onSubmit, onCancel }: {
  /** Omit for a form with no amount (a late fee goes back whole). */
  amount?: string;
  onAmount?: (v: string) => void;
  maxLabel?: string;
  amountError?: string;
  reason: string;
  onReason: (v: string) => void;
  reasonError?: string;
  summary: string;
  busy: boolean;
  submitLabel: string;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-col gap-3.5 mt-3.5 pt-3.5 pb-24 border-t border-line">
      {amount !== undefined && onAmount && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="refund-amount" className={LABEL}>Amount to refund{maxLabel && <span className="font-normal text-ink-muted"> · {maxLabel}</span>}</label>
          <div className="relative">
            <span aria-hidden className="absolute left-[11px] top-1/2 -translate-y-1/2 text-[13.5px] text-ink-muted">$</span>
            <input id="refund-amount" value={amount} onChange={e => onAmount(e.target.value)} inputMode="decimal" aria-invalid={!!amountError} className={INPUT + ' !pl-6 tabular-nums' + (amountError ? BAD : '')} />
          </div>
          {amountError && <p role="alert" className="text-[12.5px] text-bad">{amountError}</p>}
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="refund-reason" className={LABEL}>Reason the golfer will see</label>
        <textarea id="refund-reason" value={reason} onChange={e => onReason(e.target.value)} maxLength={300} rows={3} aria-invalid={!!reasonError} className={INPUT + ' resize-none' + (reasonError ? BAD : '')} />
        {reasonError && <p role="alert" className="text-[12.5px] text-bad">{reasonError}</p>}
      </div>
      <p className="text-[13.5px] text-ink">{summary}</p>
      <div className="flex gap-2 items-center">
        <button type="button" className={BTN} disabled={busy} onClick={onSubmit}>{submitLabel}</button>
        <button type="button" className={BTN_GHOST} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
