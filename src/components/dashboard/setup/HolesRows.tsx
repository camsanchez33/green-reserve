'use client';
// Setup's Holes and tees card: the same shape, names, par and rounds as Settings → Your course → Holes, nines and tees
// (CourseLayoutTab step 1), laid out as rows. The same requests: POST /api/operator/course-shape with
// { shape, names, par, rounds: [{ key, on, label }] } (first with preview: true, the list of what changes), and
// PATCH /api/operator/nines { id, par } for a nine's own par. Tees are not asked in setup (Cam 2026-12-07); they stay
// in Settings.
import { useEffect, useState } from 'react';
import { dfetch } from '@/lib/dashboard-fetch';
import { sameNines } from '@/lib/course-rounds';
import { SHAPES, shapeDef, shapeNines, shapeRounds, guessShape, isStockLabel, type ShapeDef, type ShapeKey } from '@/lib/course-shape';
import type { SetupPreview } from '@/lib/course-shape-setup';
import { FIELD } from '@/components/dashboard/settings/ui';
import { SaveButton, useSaveFeedback } from '@/components/ui/SaveButton';
import { QRow, Seg, Chips, SHORT, useGate } from './SetupRows';

export type Nine = { id: string; name: string; par: number; sortOrder: number };
export type Product = { id: string; label: string; holes: number; nineIds: string[]; active: boolean; sortOrder: number };
export type Layout = { nines: Nine[]; products: Product[] };
type Pick = { key: string; on: boolean; label: string };

const SHORT_LABEL: Record<ShapeKey, string> = { nine: '9', eighteen: '18', eighteen_plus_nine: '18 + 9', three_nines: '27', two_eighteens: '36' };

export async function loadLayout(): Promise<Layout | string> {
  const [n, p] = await Promise.all([dfetch<Nine[]>('/api/operator/nines'), dfetch<Product[]>('/api/operator/course-products')]);
  if (!n.ok) return n.error;
  if (!p.ok) return p.error;
  return { nines: n.data, products: p.data };
}

const startingNames = (shape: ShapeDef, nines: Nine[]) => shape.namesAreCourses
  ? shape.nameFields.map((f, i) => (nines[i * 2]?.name ?? '').replace(/ front$/i, '') || f.default)
  : shape.nameFields.map((f, i) => nines[i]?.name || f.default);

function startingRounds(shape: ShapeDef, names: string[], nines: Nine[], products: Product[]): Pick[] {
  const ids = shapeNines(shape, names).map((_, i) => nines[i]?.id);
  return shapeRounds(shape, names).map(r => {
    const want = r.nines.map(i => ids[i]);
    const p = want.every(Boolean) ? products.find(x => x.active && x.holes === r.holes && x.nineIds.length === want.length && sameNines(x.nineIds, want as string[])) : undefined;
    return { key: r.key, on: products.length ? !!p : r.on, label: p && !isStockLabel(p.label, nines.map(x => x.name)) ? p.label : '' };
  });
}

function previewLines(pv: SetupPreview): string[] {
  const out: string[] = [];
  const list = (xs: string[]) => xs.length < 3 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
  if (pv.ninesAdded.length) out.push(`Adds ${list(pv.ninesAdded)}.`);
  for (const r of pv.ninesRenamed) out.push(`Renames ${r.from} to ${r.to}.`);
  for (const r of pv.roundsRenamed ?? []) out.push(`Golfers will see ${r.from} as ${r.to}.`);
  if (pv.ninesRemoved.length) out.push(`Removes ${list(pv.ninesRemoved)}, and the tee yardages set for ${pv.ninesRemoved.length === 1 ? 'it' : 'them'}.`);
  if (pv.roundsStarted.length) out.push(`Golfers can book ${list(pv.roundsStarted)}.`);
  if (pv.roundsStopped.length) out.push(`Stops selling ${list(pv.roundsStopped)}.${pv.schedulesPaused ? ` ${pv.schedulesPaused === 1 ? 'Its schedule is' : `${pv.schedulesPaused} schedules are`} paused, so no new times are made.` : ''}`);
  if (pv.bookedTimesKept) out.push(`${pv.bookedTimesKept} booked tee time${pv.bookedTimesKept === 1 ? ' stays' : 's stay'} booked — nobody loses a booking.`);
  if (pv.schedulesMoved) out.push(`${pv.schedulesMoved === 1 ? 'Your schedule moves' : `Your ${pv.schedulesMoved} schedules move`} onto ${list(pv.schedulesMovedTo)}, so your tee sheet keeps its times. Change their hours on Schedule.`);
  return out;
}

/** The rows. `holes` and `par` are the course's saved ones; `onSaved` hears the save (the page reloads the layout). */
export function HolesRows({ holes, par, layout, readOnly, onSaved }: {
  holes: number | null; par: number | null; layout: Layout; readOnly: boolean; onSaved: (p: { holes: number; par: number }) => Promise<void>;
}) {
  const { products } = layout;
  const sorted = [...layout.nines].sort((a, b) => a.sortOrder - b.sortOrder);
  const [shapeKey, setShapeKey] = useState<ShapeKey>(() => {
    const third = sorted[2]?.id;
    const alone = !!third && products.some(x => x.active && x.holes === 9 && x.nineIds.length === 1 && x.nineIds[0] === third)
      && !products.some(x => x.active && x.holes === 18 && x.nineIds.includes(third));
    return guessShape(holes, layout.nines.length, alone);
  });
  const shape = shapeDef(shapeKey)!;
  const [names, setNames] = useState<string[]>(() => startingNames(shape, sorted));
  const [p, setP] = useState(par ? String(par) : '');
  const [picks, setPicks] = useState<Pick[]>(() => startingRounds(shape, startingNames(shape, sorted), sorted, products));
  const [preview, setPreview] = useState<SetupPreview | null>(null);
  const [edited, setEdited] = useState(false);
  const [busy, setBusy] = useState<'' | 'preview' | 'save'>('');
  const [err, setErr] = useState('');
  const fb = useSaveFeedback();
  useEffect(() => { if (par && !p) setP(String(par)); }, [par]); // eslint-disable-line react-hooks/exhaustive-deps

  const rounds = shapeRounds(shape, names);
  const pickOf = (key: string) => picks.find(x => x.key === key);
  const isOn = (key: string) => pickOf(key)?.on ?? rounds.find(r => r.key === key)?.on ?? false;
  const touch = () => { setPreview(null); setEdited(true); setErr(''); };
  const body = () => ({ shape: shapeKey, names, par: Number(p), rounds: rounds.map(r => ({ key: r.key, on: isOn(r.key), label: pickOf(r.key)?.label || undefined })) });

  function pickShape(k: ShapeKey) {
    const s = shapeDef(k)!; const nm = startingNames(s, sorted);
    setShapeKey(k); setNames(nm); setPicks(startingRounds(s, nm, sorted, products)); touch();
  }
  async function review() {
    setBusy('preview'); setErr('');
    const r = await dfetch<SetupPreview>('/api/operator/course-shape', { method: 'POST', body: JSON.stringify({ ...body(), preview: true }) });
    setBusy('');
    if (!r.ok) { setErr(r.error || 'Could not check that. Nothing was changed.'); return; }
    setPreview(r.data);
  }
  async function save() {
    setBusy('save'); setErr('');
    const r = await dfetch<SetupPreview>('/api/operator/course-shape', { method: 'POST', body: JSON.stringify(body()) });
    if (!r.ok) { setBusy(''); setErr(r.error || 'Could not save. Nothing was changed.'); fb.fail(); return; }
    await onSaved({ holes: r.data.holes, par: r.data.par });
    setBusy(''); fb.ok(); setPreview(null); setEdited(false);
  }

  const askNames = shape.nameFields.length > 2 || !!shape.namesAreCourses;
  const lines = preview ? previewLines(preview) : [];
  const showReview = edited || !(holes && par);
  return (
    <>
      <QRow label="Your course" help={shape.example} unanswered={!holes}>
        <Seg name="Your course" value={shapeKey} disabled={readOnly} options={SHAPES.map(s => ({ key: s.key, label: SHORT_LABEL[s.key] }))} onChange={pickShape} />
      </QRow>
      {askNames && shape.nameFields.map((f, i) => (
        <QRow key={`${shapeKey}-${i}`} label={f.label} labelFor={`shape-name-${i}`}>
          <input id={`shape-name-${i}`} value={names[i] ?? ''} disabled={readOnly} className={FIELD}
            onChange={e => { const v = e.target.value; setNames(ns => ns.map((x, j) => (j === i ? v : x))); touch(); }} />
        </QRow>
      ))}
      <QRow label={shape.holes === 9 ? 'Par for the nine holes' : 'Par for 18 holes'} labelFor="shape-par" unanswered={!par}>
        <input id="shape-par" inputMode="numeric" value={p} disabled={readOnly} className={SHORT} onChange={e => { setP(e.target.value); touch(); }} />
      </QRow>
      <QRow label="What golfers can book" help="Each round you tick gets its own tab on Schedule, with its own hours and prices." unanswered={!products.some(x => x.active)}>
        <Chips name="What golfers can book" disabled={readOnly} options={rounds.map(r => ({ key: r.key, label: pickOf(r.key)?.label || r.label }))} on={isOn}
          onToggle={(k, v) => { setPicks(ps => (ps.some(x => x.key === k) ? ps.map(x => (x.key === k ? { ...x, on: v } : x)) : [...ps, { key: k, on: v, label: '' }])); touch(); }} />
      </QRow>
      {!readOnly && showReview && (
        <QRow label="Save these changes" error={err}
          more={preview ? (
            <>
              <p className="text-[13.5px] font-semibold text-ink">{lines.length ? 'Saving this:' : 'That’s how your course is set up already.'}</p>
              {lines.length > 0 && <ul className="text-[13.5px] text-ink list-disc pl-5 grid gap-1">{lines.map(l => <li key={l}>{l}</li>)}</ul>}
            </>
          ) : undefined}>
          {preview ? (
            <>
              <SaveButton holdWhileSaved type="button" onClick={save} busy={busy === 'save'} state={fb.state} disabled={busy !== ''}
                className="bg-pine hover:bg-pine-hover text-white rounded-[10px] text-[13px] font-semibold px-3.5 min-h-[44px] disabled:opacity-40">Save</SaveButton>
              <button type="button" onClick={() => setPreview(null)} disabled={busy !== ''} className="min-h-[44px] px-3 text-[13px] font-semibold text-ink underline underline-offset-[3px]">Keep editing</button>
            </>
          ) : (
            <button type="button" onClick={review} disabled={busy !== '' || !p}
              className="bg-pine hover:bg-pine-hover text-white rounded-[10px] text-[13px] font-semibold px-3.5 min-h-[44px] disabled:opacity-40">{busy === 'preview' ? 'Checking…' : 'Review changes'}</button>
          )}
        </QRow>
      )}
    </>
  );
}

/** A nine's own par (27 and 36 holes): saved as you leave the box, as Settings does. */
export function NineParRows({ nines, readOnly, onChange }: { nines: Nine[]; readOnly: boolean; onChange: (n: Nine[]) => void }) {
  const [err, setErr] = useState<Record<string, string>>({});
  const gate = useGate();
  useEffect(() => () => { for (const n of nines) gate.forget('nine-' + n.id); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const sorted = [...nines].sort((a, b) => a.sortOrder - b.sortOrder);
  async function update(nine: Nine, v: number) {
    setErr(e => ({ ...e, [nine.id]: '' }));
    const key = 'nine-' + nine.id;
    const msg = await gate.run(key, async () => {
      const r = await dfetch<Nine>('/api/operator/nines', { method: 'PATCH', body: JSON.stringify({ id: nine.id, par: v }) });
      if (!r.ok) return r.error || 'Could not save that par.';
      onChange(nines.map(x => (x.id === nine.id ? r.data : x)));
      return null;
    });
    if (msg) setErr(e => ({ ...e, [nine.id]: msg }));
  }
  return (
    <>
      {sorted.map(nine => (
        <QRow key={nine.id} label={`${nine.name} par`} labelFor={`nine-${nine.id}`} error={err[nine.id]}>
          <input id={`nine-${nine.id}`} inputMode="numeric" defaultValue={nine.par} disabled={readOnly} className={SHORT}
            onBlur={e => {
              const v = Number(e.target.value);
              if (!v || v === nine.par) { gate.mark('nine-' + nine.id, false); setErr(x => ({ ...x, [nine.id]: '' })); return; }
              if (v < 27 || v > 40) { setErr(x => ({ ...x, [nine.id]: 'Each nine’s par is usually 34 to 37.' })); gate.mark('nine-' + nine.id, true); return; }
              update(nine, v);
            }} />
        </QRow>
      ))}
    </>
  );
}
