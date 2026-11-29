'use client';
// UI-KIT-4 (Cam 2026-11-26): "players: minus/plus stepper on staff screens". A plain number the page already holds: the minus
// and plus buttons hand the page the next number through onChange, within min and max, exactly as typing into the number
// field did. Nothing is saved here; the page's own button still does that. The look is the v4 .step: a soft field, two 44px buttons.

export default function PlayerStepper({ value, min = 1, max, onChange, label, id }: {
  value: number; min?: number; max: number; onChange: (n: number) => void; label: string; id?: string;
}) {
  const n = Number.isFinite(value) ? value : min;
  const btn = 'w-11 h-11 rounded-lg inline-flex items-center justify-center text-ink hover:bg-ink/10 active:scale-[.92] transition-transform duration-[120ms] disabled:opacity-40 disabled:active:scale-100';
  return (
    <div role="group" aria-label={label} className="inline-flex items-center rounded-lg bg-[var(--op-field)]">
      <button type="button" aria-label="One fewer" disabled={n <= min} onClick={() => onChange(Math.max(min, n - 1))} className={btn}><span aria-hidden="true" className="text-[18px] leading-none">−</span></button>
      <output id={id} aria-live="polite" className="min-w-9 text-center text-[15px] font-medium tabular-nums text-ink">{n}</output>
      <button type="button" aria-label="One more" disabled={n >= max} onClick={() => onChange(Math.min(max, n + 1))} className={btn}><span aria-hidden="true" className="text-[18px] leading-none">+</span></button>
    </div>
  );
}
