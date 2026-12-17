// #757 (Cam 2026-12-13): every golfer total shows its fees and taxes as one collapsed "Fees and taxes" row that opens
// to list each line (sales tax, the booking fee, the 1% as "Service fee"). A plain <details>, so it opens without
// JavaScript and server pages ship none for it. Pure: no hooks.
import { FEES_AND_TAXES_LABEL } from '@/lib/booking-fees';

export type FeeTaxRow = { label: string; value: string };

export function FeesAndTaxes({ rows, total, className = '', summaryClassName = '', rowClassName = '', valueClassName = '' }: {
  rows: FeeTaxRow[];
  /** The sum, already formatted. */
  total: string;
  /** On the <details>: borders and padding that match the rows around it. */
  className?: string;
  /** On the summary row (the label and the total). */
  summaryClassName?: string;
  /** On each line inside. */
  rowClassName?: string;
  /** On the summary's amount, to match the surrounding amounts. */
  valueClassName?: string;
}) {
  if (!rows.length) return null;
  return (
    <details className={`group ${className}`}>
      <summary className={`flex justify-between gap-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden ${summaryClassName}`}>
        <span className="inline-flex items-center gap-1.5">
          {FEES_AND_TAXES_LABEL}
          <svg aria-hidden="true" viewBox="0 0 12 12" className="w-3 h-3 shrink-0 transition-transform group-open:rotate-180">
            <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <span className={`shrink-0 tabular-nums ${valueClassName}`}>{total}</span>
      </summary>
      <ul className="mt-1.5 space-y-1">
        {rows.map((r, i) => (
          <li key={i} className={`flex justify-between gap-3 pl-3 text-[13px] text-ink-muted ${rowClassName}`}>
            <span>{r.label}</span><span className="shrink-0 tabular-nums">{r.value}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
