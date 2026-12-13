'use client';
// The drawer counted bill by bill and coin by coin (Cam 2026-11-12, approved Close out: "counted by tapping each bill
// and coin"; COUNTER-MODE part 4b, Cam 2026-12-08: "Count by bill and coin" for opening the register too). One grid for
// the opening and the close-out: − and + for each bill and coin, and the number can be typed. The total adds itself up
// (lib/cash-count countTotalCents); the server adds the same count up again and locks that.
import { CASH_DENOMS, MAX_PIECES, type CashCounts } from '@/lib/cash-count';

// Fourth final review (2026-12-09): `typeable` (counter mode) lets the number be typed; without it the close-out is tap
// only, exactly as before 4b (Cam 2026-11-12).
export function CashCount({ counts, onChange, label = '', typeable = true }: { counts: CashCounts; onChange: (next: CashCounts) => void; label?: string; typeable?: boolean }) {
  const set = (key: string, n: number) => onChange({ ...counts, [key]: Math.max(0, Math.min(MAX_PIECES, Math.floor(Number.isFinite(n) ? n : 0))) });
  return (
    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2" role="group" aria-label={label || 'Count by bill and coin'}>
      {CASH_DENOMS.map(({ key, label: l }) => (
        <div key={key} className="flex flex-col gap-1">
          <span className="text-[12px] text-ink-muted tabular-nums">{l}</span>
          <div className="flex items-center justify-between bg-page border border-line rounded-[10px] p-[3px]">
            <button type="button" onClick={() => set(key, (counts[key] ?? 0) - 1)} aria-label={`One less ${l}`} className="w-8 h-8 rounded-[8px] text-[17px] text-ink hover:bg-line">−</button>
            {typeable ? (
              <input value={String(counts[key] ?? 0)} onChange={e => set(key, Number(e.target.value.replace(/\D/g, '') || 0))} onFocus={e => e.target.select()}
                inputMode="numeric" aria-label={`How many ${l}`} className="w-10 min-w-0 bg-transparent text-center text-[15px] font-semibold text-ink tabular-nums outline-none" />
            ) : <b className="text-[15px] font-semibold text-ink tabular-nums">{counts[key] ?? 0}</b>}
            <button type="button" onClick={() => set(key, (counts[key] ?? 0) + 1)} aria-label={`One more ${l}`} className="w-8 h-8 rounded-[8px] text-[17px] text-ink hover:bg-line">+</button>
          </div>
        </div>
      ))}
    </div>
  );
}
