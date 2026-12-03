'use client';
// The settings switch (the kit styles every [role="switch"]), named by its visible label through aria-labelledby
// rather than aria-label: globals.css gives every aria-labelled button in <main> a 44px square on a phone, which
// stretches a 40×24 switch (the row around it is the 44px tap target).
export function SetupSwitch({ on, onChange, labelledBy, disabled }: { on: boolean; onChange: (v: boolean) => void; labelledBy: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-labelledby={labelledBy} disabled={disabled} onClick={() => onChange(!on)}
      className={'relative inline-block flex-none w-10 h-6 rounded-lg transition-colors motion-reduce:transition-none disabled:opacity-50 ' + (on ? 'bg-[var(--op-on)]' : 'bg-[var(--op-track)]')}>
      <i aria-hidden="true" className={'absolute left-[3px] top-[3px] w-[18px] h-[18px] rounded-md transition-transform motion-reduce:transition-none ' + (on ? 'translate-x-4 bg-[var(--op-knob)]' : 'bg-[var(--op-knob-off)]')} />
    </button>
  );
}
