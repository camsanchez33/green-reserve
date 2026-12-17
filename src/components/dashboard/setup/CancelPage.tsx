'use client';
// Cancellations and no-shows, as the approved mockup draws it (Cam 2026-12-07): What golfers see on top, then cards
// (Cancelling, Fees, Reminders and weather) of labelled rows; a switch opens its follow-up questions in place. The
// golfers' wording is describePolicy()'s alone (termsOf, as Settings → Payments shows it). Every row saves through
// ctx.save (PATCH /api/operator/settings) with the same field names and shapes as the Settings popups
// (components/dashboard/settings/PaymentsArea.tsx): scripts/setup-layout-test.ts pins them. The policy is the owner's.
import { useEffect, useId, useState } from 'react';
import { LATE_FEE_TIMINGS } from '@/lib/cancel-policy';
import { FIELD, num, type Ctx } from '@/components/dashboard/settings/ui';
import { termsOf } from '@/components/dashboard/settings/BookingArea';
import { PageCount, SetupCard, QRow, SubRow, Seg, Money, RowSwitch, SHORT, useGate } from './SetupRows';

const s = (v: unknown) => (v == null ? '' : String(v));

/** Runs a save and keeps its refusal to show under the row. */
function useRun(ctx: Ctx) {
  const gate = useGate();
  const key = useId();
  const [err, setErr] = useState('');
  useEffect(() => () => gate.forget(key), [gate, key]);
  return [err, async (p: Record<string, unknown>) => { setErr(''); const e = await gate.run(key, () => ctx.save(p)); if (e) setErr(e); return e; }] as const;
}

/** One fee: a switch, and when on its amount, how it is charged and (late fee only) when it is taken. */
function FeeRow({ ctx, label, fee, basis, dflt, help, timing }: {
  ctx: Ctx; label: string; fee: 'lateCancellationFee' | 'noShowFee'; basis: 'lateFeeBasis' | 'noShowFeeBasis'; dflt: number; help?: string; timing?: boolean;
}) {
  const f = ctx.form;
  const [err, run] = useRun(ctx);
  const [on, setOn] = useState(!!f[fee]);
  const [amt, setAmt] = useState(s(f[fee] || dflt));
  const [b, setB] = useState(s(f[basis]) || 'booking');
  const [tm, setTm] = useState(s(f.lateFeeTiming) || 'hold_at_cutoff');
  const body = (o: boolean, a: string, bb: string, t: string) => ({ [fee]: o ? Number(a) || 0 : 0, [basis]: bb, ...(timing && o ? { lateFeeTiming: t } : {}) });
  return (
    <QRow label={label} help={help} error={err} unanswered={false}
      more={on ? (
        <>
          <SubRow label="Fee"><Money label={`${label} fee`} value={amt} onChange={setAmt} disabled={!ctx.owner}
            onBlur={() => { if (Number(amt) !== Number(f[fee])) run(body(true, amt, b, tm)); }} /></SubRow>
          <SubRow label="Charged"><Seg name={`${label} charged`} value={b as 'booking' | 'player'} disabled={!ctx.owner}
            options={[{ key: 'booking', label: 'Per booking' }, { key: 'player', label: 'Per player' }]}
            onChange={v => { setB(v); run(body(true, amt, v, tm)); }} /></SubRow>
          {timing && <SubRow label="When the fee is taken" stack><Seg name="When the fee is taken" value={tm} disabled={!ctx.owner} stack
            options={LATE_FEE_TIMINGS.map(t => ({ key: t.key, label: t.label }))} onChange={v => { setTm(v); run(body(true, amt, b, v)); }} /></SubRow>}
        </>
      ) : undefined}>
      <RowSwitch label={label} on={on} disabled={!ctx.owner}
        onChange={v => { setOn(v); const a = amt || String(dflt); setAmt(a); run(body(v, a, b, tm)); }} />
    </QRow>
  );
}

function AutoRow({ ctx }: { ctx: Ctx }) {
  const [err, run] = useRun(ctx);
  const [on, setOn] = useState(!!ctx.form.autoNoShowMinutes);
  const [m, setM] = useState(s(ctx.form.autoNoShowMinutes || 30));
  return (
    <QRow label="Mark no-shows earlier" help="Optional." error={err}
      more={on ? <SubRow label="Minutes after the tee time with nobody checked in"><input inputMode="numeric" aria-label="Minutes after the tee time with nobody checked in" value={m} disabled={!ctx.owner} className={SHORT}
        onChange={e => setM(e.target.value)} onBlur={() => run({ autoNoShowMinutes: num(m) })} /></SubRow> : undefined}>
      <RowSwitch label="Mark no-shows earlier" on={on} disabled={!ctx.owner} onChange={v => { setOn(v); run({ autoNoShowMinutes: v ? num(m) : null }); }} />
    </QRow>
  );
}

function RepeatRow({ ctx }: { ctx: Ctx }) {
  const f = ctx.form;
  const [err, run] = useRun(ctx);
  const [on, setOn] = useState(!!(f.onlineBlockNoShows || f.onlineBlockLateCancels));
  const [ns, setNs] = useState(s(f.onlineBlockNoShows ?? (on ? '' : 3)));
  const [lc, setLc] = useState(s(f.onlineBlockLateCancels ?? ''));
  const [mo, setMo] = useState(s(f.onlineBlockMonths ?? 12));
  const send = (o: boolean, a = ns, b = lc, c = mo) => run(o ? { onlineBlockNoShows: num(a), onlineBlockLateCancels: num(b), onlineBlockMonths: num(c) ?? 12 } : { onlineBlockNoShows: null, onlineBlockLateCancels: null });
  const box = (label: string, v: string, set: (v: string) => void) => (
    <SubRow label={label}><input inputMode="numeric" aria-label={label} value={v} disabled={!ctx.owner} className={SHORT} onChange={e => set(e.target.value)} onBlur={() => send(true)} /></SubRow>
  );
  return (
    <QRow label="Repeat no-shows" help="Optional." error={err}
      more={on ? <>{box('No-shows', ns, setNs)}{box('Late cancels', lc, setLc)}{box('In months', mo, setMo)}</> : undefined}>
      <RowSwitch label="Repeat no-shows book by phone" on={on} disabled={!ctx.owner} onChange={v => { setOn(v); send(v); }} />
    </QRow>
  );
}

function BoxRow({ ctx, field, label, help, numeric, unanswered }: { ctx: Ctx; field: string; label: string; help: string; numeric?: boolean; unanswered?: boolean }) {
  const [err, run] = useRun(ctx);
  const [v, setV] = useState(s(ctx.form[field]));
  const id = 'c-' + field;
  return (
    <QRow label={label} labelFor={id} help={help} error={err} unanswered={unanswered && !v.trim()}>
      <input id={id} value={v} inputMode={numeric ? 'numeric' : undefined} disabled={!ctx.owner} className={numeric ? SHORT : FIELD} onChange={e => setV(e.target.value)}
        onBlur={() => { if (v !== s(ctx.form[field])) run({ [field]: numeric ? num(v) : v }); }} />
    </QRow>
  );
}

export function CancelPage({ ctx }: { ctx: Ctx }) {
  const f = ctx.form;
  const t = termsOf(f);
  const [cardErr, run] = useRun(ctx);
  const explain = t.cardNeeded ? 'Because you charge a late or no-show fee, golfers save a card when they book.' : !t.cardAtBooking ? 'No fee to charge, so golfers book without a card.' : '';
  const checkin = s(f.checkInWindowHours ?? 3);
  // Answered from what is stored, row by row (only the rows shown).
  const answers = [
    f.lateCancellationFee != null || f.noShowFee != null,
    ...(t.cardNeeded ? [!!s(f.cancellationHours ?? 24).trim(), f.lateCancellationFee != null, f.noShowFee != null] : []),
    !!checkin.trim(),
  ];
  return (
    <div className="flex flex-col gap-4 min-w-0">
      <PageCount done={answers.filter(Boolean).length} total={answers.length} />
      {!ctx.owner && <p className="max-w-[760px] text-[13.5px] text-ink-soft">Only the course owner’s login can change the cancellation policy.</p>}
      {/* describePolicy()'s lines exactly as generated (termsOf), never hand-written. */}
      <div className="max-w-[760px] rounded-lg border-l-[3px] border-ok bg-[var(--op-field)] px-3.5 py-3 text-[14px] text-ink-soft">
        <b className="block mb-1 font-semibold text-ink">What golfers see</b>
        <ul className="flex flex-col gap-1 text-ink">{t.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
        {explain && <p className="mt-2 text-[12.5px] text-ink-soft">{explain}</p>}
      </div>

      <SetupCard title="Cancelling">
        <QRow label="Card at booking" error={cardErr}>
          <Seg name="Card at booking" value={t.cardNeeded ? 'card' : 'none'} disabled={!ctx.owner}
            options={[{ key: 'card', label: 'Ask for a card at booking' }, { key: 'none', label: 'No card at booking' }]}
            // CARD-1: "no card" IS both fees at $0; picking it clears them.
            onChange={v => { if (v === 'none' && t.cardNeeded) run({ lateCancellationFee: 0, noShowFee: 0 }); else if (v === 'card' && !t.cardNeeded) run({ lateCancellationFee: 10 }); }} />
        </QRow>
        {t.cardNeeded && <BoxRow ctx={ctx} field="cancellationHours" label="Free cancellation" help="Hours before the tee time." numeric unanswered />}
      </SetupCard>

      <SetupCard title="Fees" note="Golfers who already booked keep the policy they booked under.">
        {t.cardNeeded && <FeeRow ctx={ctx} label="Late cancellation" fee="lateCancellationFee" basis="lateFeeBasis" dflt={10} timing />}
        {t.cardNeeded && <FeeRow ctx={ctx} label="No-show" fee="noShowFee" basis="noShowFeeBasis" dflt={20} />}
        <AutoRow ctx={ctx} />
        <RepeatRow ctx={ctx} />
      </SetupCard>

      <SetupCard title="Reminders and weather">
        <BoxRow ctx={ctx} field="checkInWindowHours" label={t.cardNeeded ? 'Check-in reminder' : 'Pay link'} help="Hours before the round." numeric unanswered />
        <BoxRow ctx={ctx} field="rainCheckPolicy" label="Rain checks" help="Optional." />
      </SetupCard>
    </div>
  );
}
