'use client';
// Event setup, simpler (Cam 2026-12-02): the organizer's page, client side. The organizer sees the event, pays the
// course's bill on the existing pay page (when the organizer pays), and enters their players: typed one by one or
// pasted as a list. They can change or remove only the players they entered; the server
// (lib/event-organizer organizerChange) decides what is allowed and sends back the page as it is now.
// #751 (Cam 2026-12-13): each player can name who they play with ("Plays with", also the list's last column); players
// who name each other go in one group as they are added (lib/event-groups). The course can change the groups.
import { useState } from 'react';
import { INPUT as FIELD } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/StatusDot';
import { AnswerInput, type AnswerQuestion } from '@/components/golfer/AnswerInput';

type Question = AnswerQuestion;
type Player = { id: string; name: string; email: string; phone: string; answers: Record<string, string>; groupNo: number | null; playWith?: string };
export type OrganizerViewJson = {
  id: string; name: string; kind: string; dateLabel: string; startLabel: string; format: string; holes: number; playFormat: string | null;
  cancelled: boolean; past: boolean;
  course: { name: string; phone: string | null };
  questions: Question[]; players: Player[]; othersOnList: number; expected: number;
  pay: { owedCents: number; paidCents: number; links: { label: string; totalCents: number; payUrl: string }[] } | null;
  terms: string[];
};
type Draft = { name: string; email: string; phone: string; answers: Record<string, string>; playWith: string };

const INPUT = `${FIELD} w-full`;
const CARD_L = 'bg-card rounded-lg shadow-card';
const KIND: Record<string, string> = { outing: 'Outing', tournament: 'Tournament', league: 'League', other: 'Event' };
const BTN = 'px-4 py-3 rounded-md font-medium text-sm flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-60';
const GHOST = 'px-3 py-2 rounded-md text-[13px] font-medium bg-card border border-line text-ink hover:bg-paper disabled:opacity-60';
const LINK = 'text-[13px] font-medium text-ink underline underline-offset-[3px] disabled:opacity-60';
const usd = (c: number) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const blank = (): Draft => ({ name: '', email: '', phone: '', answers: {}, playWith: '' });
const filled = (d: Draft) => !!(d.name.trim() || d.email.trim() || d.phone.trim() || d.playWith.trim() || Object.values(d.answers).some(a => a.trim()));
const MAX_AT_ONCE = 200;

/** One comma-separated line, keeping commas inside "quotes" ("Smith, John"). */
function splitCsv(line: string): string[] {
  const out: string[] = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { if (q && line[i + 1] === '"') { cur += '""'; i++; } else { q = !q; cur += ch; } }
    else if (ch === ',' && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

/** A pasted list: one player a line, the columns Name, Email, Phone, the questions in order, then Plays with (tabs or commas). */
export function parsePasted(text: string, questions: Question[]): Draft[] {
  const rows = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const out: Draft[] = [];
  for (const line of rows) {
    const cells = (line.includes('\t') ? line.split('\t') : splitCsv(line)).map(c => c.trim().replace(/^"([\s\S]*)"$/, '$1').replace(/""/g, '"').trim());
    if (!out.length && /^name$/i.test(cells[0] ?? '')) continue; // a header row
    const answers: Record<string, string> = {};
    questions.forEach((q, i) => { const a = cells[3 + i]; if (a) answers[q.id] = a; });
    // Plays with is the last column; names in it can be split by commas without quotes, so the rest of the line is it.
    const playWith = cells.slice(3 + questions.length).filter(Boolean).join(', ');
    out.push({ name: cells[0] ?? '', email: cells[1] ?? '', phone: cells[2] ?? '', answers, playWith });
  }
  return out;
}

export default function OrganizerPanel({ eventId, token, initial }: { eventId: string; token: string; initial: OrganizerViewJson }) {
  const [view, setView] = useState<OrganizerViewJson>(initial);
  const [mode, setMode] = useState<'type' | 'paste'>('type');
  const [rows, setRows] = useState<Draft[]>([blank()]);
  const [pasted, setPasted] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  // Where the last message shows: under the list (edit, remove) or under Add.
  const [at, setAt] = useState<'list' | 'add'>('list');
  const [editing, setEditing] = useState<{ id: string; d: Draft } | null>(null);
  const [removing, setRemoving] = useState('');
  const closed = view.cancelled || view.past;
  const needsTerms = view.terms.length > 0;
  const qs = view.questions;

  async function send(body: Record<string, unknown>, what: string): Promise<boolean> {
    setBusy(what); setError(''); setNote(''); setAt(what === 'add' ? 'add' : 'list');
    try {
      const res = await fetch(`/api/event-organizer/${eventId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, token }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error || 'That didn’t go through. Try again.'); setBusy(''); return false; }
      if (data.view) setView(data.view);
      if (data.added) setNote(`${data.added} player${data.added === 1 ? '' : 's'} added.`);
      if (data.removed) setNote('Player removed.');
      if (data.edited) setNote('Player saved.');
      setBusy('');
      return true;
    } catch {
      setError('Network error. Nothing was saved. Check your connection and try again.');
      setBusy('');
      return false;
    }
  }

  const toAdd = mode === 'paste' ? parsePasted(pasted, qs) : rows.filter(filled);
  async function add(ev: React.FormEvent) {
    ev.preventDefault();
    setAt('add');
    if (!toAdd.length) { setError(mode === 'paste' ? 'Paste at least one player.' : 'Add at least one player.'); return; }
    if (toAdd.length > MAX_AT_ONCE) { setError(`Add up to ${MAX_AT_ONCE} players at a time.`); return; }
    if (needsTerms && !agreed) { setError('Tick the box to agree to the terms first.'); return; }
    const ok = await send({ action: 'add', players: toAdd, termsAccepted: needsTerms ? agreed : undefined }, 'add');
    if (ok) { setRows([blank()]); setPasted(''); }
  }

  const message = <>
    {note && <p className="text-sm text-ink mt-3" role="status">{note}</p>}
    {error && <p className="text-sm text-bad bg-bad/5 border border-bad/20 rounded-md px-3 py-2 mt-3" role="alert">{error}</p>}
  </>;
  const start = view.format === 'shotgun' ? `${view.holes}-hole shotgun start at ${view.startLabel}` : `Tee times from ${view.startLabel}`;
  const setRow = (i: number, p: Partial<Draft>) => setRows(rs => rs.map((r, j) => j === i ? { ...r, ...p } : r));

  // A blank extra row is skipped, so only a row with something in it asks for its required answers.
  const fields = (d: Draft, set: (p: Partial<Draft>) => void, key: string, need = filled(d)) => (
    <div className="space-y-3">
      <label className="block"><span className="block text-[13px] font-medium text-ink mb-1">Name</span>
        <input required={need} maxLength={120} autoComplete="off" className={INPUT} value={d.name} onChange={e => set({ name: e.target.value })} /></label>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block"><span className="block text-[13px] font-medium text-ink mb-1">Email <span className="font-normal text-ink-muted">(optional)</span></span>
          <input type="email" maxLength={200} autoComplete="off" className={INPUT} value={d.email} onChange={e => set({ email: e.target.value })} /></label>
        <label className="block"><span className="block text-[13px] font-medium text-ink mb-1">Phone <span className="font-normal text-ink-muted">(optional)</span></span>
          <input type="tel" maxLength={40} autoComplete="off" className={INPUT} value={d.phone} onChange={e => set({ phone: e.target.value })} /></label>
      </div>
      {qs.map(q => (
        <label key={`${key}-${q.id}`} className="block"><span className="block text-[13px] font-medium text-ink mb-1">{q.label}{!q.required && <span className="font-normal text-ink-muted"> (optional)</span>}</span>
          <AnswerInput q={q} required={need && q.required} className={INPUT} value={d.answers[q.id] ?? ''} onChange={v => set({ answers: { ...d.answers, [q.id]: v } })} /></label>
      ))}
      <label className="block"><span className="block text-[13px] font-medium text-ink mb-1">Who are they playing with? <span className="font-normal text-ink-muted">(optional)</span></span>
        <input maxLength={300} autoComplete="off" className={INPUT} value={d.playWith} onChange={e => set({ playWith: e.target.value })} /></label>
    </div>
  );

  return (
    <>
      <div className={`${CARD_L} p-5`}>
        <h1 className="font-serif text-[30px] font-semibold text-ink leading-tight">{view.name}</h1>
        <p className="text-[14px] text-ink mt-2">{KIND[view.kind] ?? 'Event'}{view.playFormat ? ` · ${view.playFormat}` : ''} · {view.dateLabel} · {start}</p>
        <p className="text-[13.5px] text-ink-soft mt-2">You’re the organizer. Use this page to {view.pay ? 'pay the course and ' : ''}enter your players. Keep the link to yourself: anyone who has it can change your list.</p>
        {view.cancelled && <p className="text-sm text-ink mt-3 border-l-[3px] border-bad pl-3">{view.course.name} cancelled this event.</p>}
        {!view.cancelled && view.past && <p className="text-sm text-ink mt-3">This event has already happened.</p>}
      </div>

      {view.pay && (
        <div className={`${CARD_L} p-5`}>
          <h2 className="font-serif text-[22px] font-semibold text-ink">Your bill</h2>
          <ul className="divide-y divide-line-soft mt-3 text-[14px]">
            <li className="flex justify-between gap-3 py-2"><span className="text-ink-soft">Paid</span><span className="text-ink tabular-nums">{usd(view.pay.paidCents)}</span></li>
            <li className="flex justify-between gap-3 py-2"><span className="text-ink-soft">Still owed</span>
              <span className="text-ink tabular-nums flex items-center gap-2">{view.pay.owedCents > 0 ? <StatusDot status="warn" label={usd(view.pay.owedCents)} /> : <StatusDot status="ok" label="Nothing owed" />}</span></li>
          </ul>
          {view.pay.links.length > 0 ? (
            <div className="mt-3 space-y-2">
              {view.pay.links.map(l => (
                <a key={l.payUrl} href={l.payUrl} rel="noreferrer" className={`${BTN} w-full`} style={{ backgroundColor: 'var(--g-acc)', color: 'var(--g-on-acc)' }}>
                  Pay {l.label ? `${l.label} · ` : ''}{usd(l.totalCents)}
                </a>
              ))}
            </div>
          ) : !closed && view.pay.owedCents > 0 && (
            <p className="text-[13.5px] text-ink-soft mt-3">{view.course.name} hasn’t sent a payment yet. It will show here when they do.</p>
          )}
        </div>
      )}

      <div className={`${CARD_L} p-5`}>
        <h2 className="font-serif text-[22px] font-semibold text-ink">Your players</h2>
        <p className="text-[13.5px] text-ink-soft mt-1 tabular-nums">
          {view.players.length} entered by you{view.othersOnList > 0 ? ` · ${view.othersOnList} more on the list from ${view.course.name}` : ''}{view.expected > 0 ? ` · ${view.expected} expected` : ''}
        </p>
        {view.players.length > 0 && (
          <ul className="divide-y divide-line-soft mt-3 text-[14px]">
            {view.players.map(p => editing?.id === p.id ? (
              <li key={p.id} className="py-3">
                <form onSubmit={async e => { e.preventDefault(); if (await send({ action: 'edit', playerId: p.id, player: editing.d }, 'edit')) setEditing(null); }} className="space-y-3">
                  {fields(editing.d, x => setEditing(s => s && { ...s, d: { ...s.d, ...x } }), `e-${p.id}`, true)}
                  <div className="flex items-center gap-3">
                    <button type="button" className={LINK} onClick={() => setEditing(null)}>Cancel</button>
                    <span className="flex-1" />
                    <button type="submit" className={GHOST} disabled={!!busy}>{busy === 'edit' ? 'Saving…' : 'Save'}</button>
                  </div>
                </form>
              </li>
            ) : (
              <li key={p.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-ink font-medium">{p.name}{p.groupNo ? <span className="font-normal text-ink-soft"> · Group {p.groupNo}</span> : null}</p>
                  <p className="text-[13px] text-ink-soft break-words">{[p.email, p.phone, ...qs.map(q => p.answers[q.id] ? `${q.label}: ${p.answers[q.id]}` : ''), p.playWith ? `Plays with: ${p.playWith}` : ''].filter(Boolean).join(' · ') || 'No details'}</p>
                </div>
                {!closed && (
                  <div className="flex gap-3 shrink-0">
                    {removing === p.id ? <>
                      <button type="button" className={LINK} disabled={!!busy} onClick={() => setRemoving('')}>Keep</button>
                      <button type="button" className={LINK.replace('text-ink', 'text-bad')} disabled={!!busy} aria-label={`Yes, remove ${p.name}`} onClick={async () => { await send({ action: 'remove', playerId: p.id }, 'remove'); setRemoving(''); }}>{busy === 'remove' ? 'Removing…' : 'Yes, remove'}</button>
                    </> : <>
                      <button type="button" className={LINK} disabled={!!busy} aria-label={`Edit ${p.name}`} onClick={() => { setError(''); setRemoving(''); setEditing({ id: p.id, d: { name: p.name, email: p.email, phone: p.phone, answers: { ...p.answers }, playWith: p.playWith ?? '' } }); }}>Edit</button>
                      <button type="button" className={LINK} disabled={!!busy} aria-label={`Remove ${p.name}`} onClick={() => setRemoving(p.id)}>Remove</button>
                    </>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {at === 'list' && message}
      </div>

      {!closed && (
        <form onSubmit={add} className={`${CARD_L} p-5 space-y-4`}>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-serif text-[22px] font-semibold text-ink">Add players</h2>
            <button type="button" className={LINK} onClick={() => { setMode(m => m === 'type' ? 'paste' : 'type'); setError(''); }}>{mode === 'type' ? 'Paste a list instead' : 'Type them in instead'}</button>
          </div>
          {mode === 'type' ? (
            <>
              {rows.map((r, i) => (
                <div key={i} className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-[15px] font-semibold text-ink">Player {i + 1}</h3>
                    {rows.length > 1 && <button type="button" className={LINK} onClick={() => setRows(rs => rs.filter((_, j) => j !== i))}>Remove</button>}
                  </div>
                  {fields(r, p => setRow(i, p), `n-${i}`)}
                </div>
              ))}
              <button type="button" className={GHOST} disabled={rows.length >= 20} onClick={() => setRows(rs => [...rs, blank()])}>Add another player</button>
            </>
          ) : (
            <label className="block"><span className="block text-[13px] font-medium text-ink mb-1">Your list</span>
              <span className="block text-[13px] text-ink-soft mb-2">One player a line: {['Name', 'Email', 'Phone', ...qs.map(q => q.label), 'Plays with'].join(', ')}. Copy the rows from a spreadsheet, or separate them with commas.</span>
              <textarea rows={8} className={`${INPUT} font-mono text-[13px]`} value={pasted} onChange={e => setPasted(e.target.value)} />
              {pasted.trim() && <span className="block text-[13px] text-ink-soft mt-1 tabular-nums">{toAdd.length} player{toAdd.length === 1 ? '' : 's'} found</span>}
            </label>
          )}
          {needsTerms && (
            <div className="space-y-2">
              <p className="text-[13px] font-semibold text-ink">{view.course.name}’s terms</p>
              <ul className="text-[13px] text-ink-soft space-y-1">{view.terms.map((t, i) => <li key={i} className="whitespace-pre-line">{t}</li>)}</ul>
              <label className="flex items-start gap-2.5 text-[13px] text-ink leading-snug cursor-pointer select-none">
                <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0" style={{ accentColor: 'var(--g-acc)' }} />
                <span>I agree to these terms for the players I add.</span>
              </label>
            </div>
          )}
          {at === 'add' && message}
          <button type="submit" disabled={!!busy || (needsTerms && !agreed)} className={`${BTN} w-full`} style={{ backgroundColor: 'var(--g-acc)', color: 'var(--g-on-acc)' }}>
            {busy === 'add' ? 'Adding…' : `Add ${toAdd.length > 1 ? `${toAdd.length} players` : 'player'}`}
          </button>
          <p className="text-[13px] text-ink-soft">Players you say are playing together go in one group when there’s room. {view.course.name} can change the groups. Questions? {view.course.phone ? `Call ${view.course.name} at ${view.course.phone}.` : `Ask ${view.course.name}.`}</p>
        </form>
      )}
    </>
  );
}
