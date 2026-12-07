'use client';
// Course basics, as the approved mockup draws it (Cam 2026-12-07): cards with an EB Garamond heading, each question a
// labelled row, every answer on the page, saved as you leave it. Name and location, Holes and tees, Driving range.
// Facilities is not asked here any more (Cam: "we are not in the business of facilities"): the stored amenities are
// untouched and still editable in Settings. Driving range is No / Yes with the range buckets under Yes (AMENITIES-2,
// the same list and route as Settings). Every save is the Settings component's own body: PATCH /api/operator/settings
// through ctx.save (scripts/setup-layout-test.ts).
import { useEffect, useId, useState } from 'react';
import { US_TIMEZONES } from '@/lib/course-time';
import { amenitiesFrom, amenityPatch, type FacilityFields, type RangeKind } from '@/lib/facilities';
import { US_STATES, TAX_ADDRESS_NOTICE, taxAddressKey } from '@/lib/course-identity';
import { FIELD, type Ctx } from '@/components/dashboard/settings/ui';
import { PageCount, SetupCard, QRow, Seg, useGate } from './SetupRows';
import { HolesRows, NineParRows, loadLayout, type Layout } from './HolesRows';
import { RangeRows } from './RangeRows';

const s = (v: unknown) => (v == null ? '' : String(v));

/** A one-line text answer, saved when you leave the box and only if it changed (sends only that field). */
function TextRow({ ctx, field, label, help, type = 'text', disabled }: { ctx: Ctx; field: string; label: string; help?: string; type?: 'text' | 'tel'; disabled?: boolean }) {
  const [v, setV] = useState(s(ctx.form[field]));
  const [err, setErr] = useState('');
  const gate = useGate();
  const key = useId();
  useEffect(() => () => gate.forget(key), [gate, key]);
  useEffect(() => { setV(s(ctx.form[field])); }, [ctx.form[field]]); // eslint-disable-line react-hooks/exhaustive-deps
  async function leave() {
    if (v === s(ctx.form[field])) return;
    setErr('');
    const e = await gate.run(key, () => ctx.save({ [field]: v }));
    if (e) setErr(e);
  }
  const id = 'f-' + field;
  return (
    <QRow label={label} labelFor={id} help={help} unanswered={!v.trim()} error={err}>
      <input id={id} type={type} value={v} disabled={disabled} onChange={e => setV(e.target.value)} onBlur={leave} className={FIELD} />
    </QRow>
  );
}

/** The full address, saved together once all four parts are there (the settings route checks and records them). With
 *  sales tax on, a new state or ZIP is confirmed first, as Settings does. */
function AddressRow({ ctx, disabled }: { ctx: Ctx; disabled: boolean }) {
  const f = ctx.form;
  const [a, setA] = useState({ address: s(f.address), city: s(f.city), state: s(f.state).toUpperCase(), zipCode: s(f.zipCode) });
  const [asked, setAsked] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [err, setErr] = useState('');
  const gate = useGate();
  const key = useId();
  useEffect(() => () => gate.forget(key), [gate, key]);
  const set = (k: keyof typeof a) => (e: { target: { value: string } }) => setA(x => ({ ...x, [k]: e.target.value }));
  const whole = !!(a.address.trim() && a.city.trim() && a.state && a.zipCode.trim());
  const saved = { address: s(f.address), city: s(f.city), state: s(f.state).toUpperCase(), zipCode: s(f.zipCode) };
  const changed = (Object.keys(a) as (keyof typeof a)[]).some(k => a[k] !== saved[k]);
  const taxMoves = (f.shopTaxOn === true || asked) && (a.state !== saved.state || a.zipCode.trim() !== saved.zipCode.trim());
  async function save(confirmed: boolean) {
    if (!changed) { gate.mark(key, false); setErr(''); return; }
    if (!whole) return;
    if (taxMoves && !confirmed) { setErr('Confirm the new address for sales tax, then it saves.'); gate.mark(key, true); return; }
    setErr('');
    const e = await gate.run(key, () => ctx.save(taxMoves && confirmed ? { ...a, confirmTaxAddress: taxAddressKey(a.state, a.zipCode) } : a));
    if (e === TAX_ADDRESS_NOTICE && !asked) { setAsked(true); setAgreed(false); setErr('Confirm the new address for sales tax, then it saves.'); return; }
    if (e) setErr(e);
  }
  return (
    <QRow label="Address" help="Used for directions and to find courses near a golfer." unanswered={!whole} error={err}
      more={taxMoves ? (
        <label className="flex items-start gap-2.5 text-[13px] text-ink">
          <input type="checkbox" checked={agreed} disabled={disabled} onChange={e => { setAgreed(e.target.checked); if (e.target.checked) save(true); }} className="mt-[3px] accent-pine" />
          <span>{TAX_ADDRESS_NOTICE}</span>
        </label>
      ) : undefined}>
      <div className="grid gap-2 w-full">
        <input value={a.address} onChange={set('address')} onBlur={() => save(agreed)} aria-label="Street address" autoComplete="street-address" maxLength={200} disabled={disabled} className={FIELD} />
        <div className="grid grid-cols-[minmax(0,1fr)_84px_104px] gap-2">
          <input value={a.city} onChange={set('city')} onBlur={() => save(agreed)} aria-label="City" autoComplete="address-level2" maxLength={100} disabled={disabled} className={FIELD} />
          <select value={a.state} onChange={e => { set('state')(e); }} onBlur={() => save(agreed)} aria-label="State" autoComplete="address-level1" disabled={disabled} className={FIELD}>
            <option value="" disabled />
            {US_STATES.map(st => <option key={st} value={st}>{st}</option>)}
          </select>
          <input value={a.zipCode} onChange={set('zipCode')} onBlur={() => save(agreed)} aria-label="ZIP code" inputMode="numeric" autoComplete="postal-code" maxLength={10} disabled={disabled} className={FIELD} />
        </div>
      </div>
    </QRow>
  );
}

export function BasicsPage({ ctx }: { ctx: Ctx }) {
  const f = ctx.form;
  const [layout, setLayout] = useState<Layout | null>(null);
  const [layoutErr, setLayoutErr] = useState('');
  const gate = useGate();
  const rangeKey = useId();
  const tzKey = useId();
  const [rangeErr, setRangeErr] = useState('');
  const load = async () => { const r = await loadLayout(); if (typeof r === 'string') setLayoutErr(r); else { setLayout(r); setLayoutErr(''); } };
  useEffect(() => { load(); }, []);

  const amen = amenitiesFrom(f as FacilityFields);
  const rangeOn = amen.range !== 'none';
  // Read from what is stored: a range of No is the stored state (hasDrivingRange false), so it reads as answered on a later visit.
  const rangeAnswered = typeof f.hasDrivingRange === 'boolean';
  // Driving range: No keeps the stored amenities as they are and only turns the range off; Yes turns it on (a surface
  // the course already had stays). Same fields as Settings' Amenities save (lib/facilities amenityPatch).
  async function setRange(yes: boolean) {
    setRangeErr('');
    const next: RangeKind = yes ? (amen.range === 'none' ? 'yes' : amen.range) : 'none';
    const e = await gate.run(rangeKey, () => ctx.save(amenityPatch({ ...amen, range: next })));
    if (e) setRangeErr(e);
  }

  const multi = (typeof f.holes === 'number' ? f.holes : 0) > 18;
  const layoutDone = !!f.holes && !!f.par;
  const answers = [
    !!s(f.name).trim(), !!(s(f.address).trim() && s(f.city).trim() && s(f.state) && s(f.zipCode).trim()), !!s(f.timezone), !!s(f.phone).trim(),
    !!f.holes, !!f.par, !!layout?.products.some(x => x.active), rangeAnswered,
  ];
  const tzId = s(f.timezone) || 'America/New_York';
  const tzOptions = US_TIMEZONES.some(z => z.id === tzId) ? US_TIMEZONES : [...US_TIMEZONES, { id: tzId, label: tzId }];
  const [tzErr, setTzErr] = useState('');

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <PageCount done={answers.filter(Boolean).length} total={answers.length} />
      <SetupCard title="Name and location">
        <TextRow ctx={ctx} field="name" label="Name" help={ctx.owner ? 'On your booking page, receipts and every email.' : 'On your booking page, receipts and every email. Only the course owner can change this.'} disabled={!ctx.owner} />
        <AddressRow ctx={ctx} disabled={!ctx.owner} />
        <QRow label="Time zone" labelFor="f-timezone" error={tzErr}>
          <select id="f-timezone" value={tzId} disabled={!ctx.owner} className={FIELD}
            onChange={async e => { setTzErr(''); const err = await gate.run(tzKey, () => ctx.save({ timezone: e.target.value })); if (err) setTzErr(err); }}>
            {tzOptions.map(z => <option key={z.id} value={z.id}>{`${z.label} — ${z.id}`}</option>)}
          </select>
        </QRow>
        <TextRow ctx={ctx} field="phone" label="Phone" help="Shown to golfers who need to call you." type="tel" disabled={!ctx.canEdit} />
      </SetupCard>

      <SetupCard title="Holes and tees">
        {layoutErr ? (
          <div role="alert" className="px-[18px] py-3.5 text-[13.5px] text-bad flex flex-wrap items-center gap-3"><span>{layoutErr}</span>
            <button type="button" onClick={load} className="min-h-[44px] text-[13px] font-semibold text-ink underline underline-offset-[3px]">Try again</button></div>
        ) : !layout ? <p className="px-[18px] py-3.5 text-[13.5px] text-ink-muted">Loading…</p> : (
          <>
            <HolesRows holes={typeof f.holes === 'number' ? f.holes : null} par={typeof f.par === 'number' ? f.par : null} layout={layout} readOnly={!ctx.owner}
              onSaved={async p => { ctx.merge(p); await load(); }} />
            {multi && layoutDone && <NineParRows nines={layout.nines} readOnly={!ctx.owner} onChange={n => setLayout({ ...layout, nines: n })} />}
          </>
        )}
      </SetupCard>

      <SetupCard title="Driving range">
        <QRow label="Driving range" unanswered={!rangeAnswered} error={rangeErr}
          more={rangeOn ? (
            <div className="grid gap-2">
              <div><span className="text-[14.5px] font-semibold text-ink">Range balls</span><div className="text-[13px] text-ink-muted">Each size you sell and its price.</div></div>
              <RangeRows disabled={!ctx.canEdit} />
            </div>
          ) : undefined}>
          <Seg name="Driving range" value={rangeOn ? 'yes' : rangeAnswered ? 'no' : null} disabled={!ctx.canEdit} options={[{ key: 'no', label: 'No' }, { key: 'yes', label: 'Yes' }]} onChange={v => setRange(v === 'yes')} />
        </QRow>
      </SetupCard>
    </div>
  );
}
