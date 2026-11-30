'use client';
// BIRDIE_AI_SPEC B1 — Birdie's chat panel for the operator dashboard, and its
// launcher in the bottom corner on every screen (W2-1, Cam 2026-10-19). Renders nothing until GET /api/birdie/chat says the
// assistant is on. Replies stream in; links the model writes as
// [Open Schedule](/dashboard/schedules) become deep-link buttons.
import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { X, Send, ArrowRight } from 'lucide-react';
import { confirmLeave } from '@/lib/unsaved-guard';
import { ConfirmCard } from './ConfirmCard';
import { isProposalCard, type ProposalCard } from '@/lib/birdie/proposal-types';
import { ASK_EVENT, markBirdieReady } from '@/lib/birdie/ask';

type Turn = { role: 'user' | 'assistant'; content: string; pending?: boolean; error?: boolean; status?: string; cards?: ProposalCard[] };
type KnowsSection = { key: string; label: string; count: string };
/** COURSE-READY: what the assistant reads for THIS login (lib/birdie/access readsFor), from the server. */
type Reads = { key: string; label: string; on: boolean };
type Meta = { enabled: boolean; greeting: string; chips: string[]; helpsWith: string; knows?: { courseName: string; sections: KnowsSection[]; builtAt: string; readsLine?: string; reads?: Reads[] } | null };

/** ASSIST-2 "What it knows": one line saying what the brief holds, and when it last changed. */
function knowsLine(k: NonNullable<Meta['knows']>): string {
  const notes = k.sections.find(s => s.key === 'notes')?.count ?? '0';
  const n = Number(notes) || 0;
  const at = new Date(k.builtAt);
  const sameDay = Number.isFinite(at.getTime()) && at.toDateString() === new Date().toDateString();
  const time = !Number.isFinite(at.getTime()) ? '' : sameDay ? at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : at.toLocaleDateString([], { month: 'short', day: 'numeric' });
  const has = (key: string) => k.sections.some(s => s.key === key);
  const what = ['settings', has('rates') && 'rates', 'policies', has('closures') && 'closures', 'events'].filter(Boolean).join(', ');
  return `Knows ${k.courseName}'s ${what} and your ${n} note${n === 1 ? '' : 's'}.${time ? ` Updated ${time}.` : ''}`;
}

const OPEN_KEY = 'birdie:open';
// Cam 2026-10-19: Birdie can be tucked into a small tab on the screen's edge and
// stays tucked (this browser) until opened again.
const TUCK_KEY = 'birdie:tucked';
const iCls = 'flex-1 min-w-0 bg-paper border border-line rounded-md px-3 py-2 text-sm text-ink placeholder-ink-faint focus:border-pine/40 focus:ring-2 focus:ring-pine/10 focus:outline-none transition-colors';

// SD-8d: these are client-side <Link>s, so they bypass beforeunload the same
// way the sidebar did. Ask first — except for a new-tab click, which leaves
// nothing behind.
function guardLink(e: React.MouseEvent) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (!confirmLeave()) e.preventDefault();
}

// Only same-origin dashboard paths become links; anything else stays text.
const LINK_RE = /\[([^\]]+)\]\((\/dashboard[^)\s]*)\)/g;
// COURSE-READY (Cam's mockup review): a money answer ends "From [Revenue](/dashboard/money)" — its source, shown as a
// small muted line with the page as a plain link.
const SOURCE_RE = /(^|\n)(From \[[^\n]*)$/;
function renderLinks(text: string, key: string, plain = false) {
  const parts: React.ReactNode[] = [];
  let last = 0; let m: RegExpExecArray | null; let i = 0;
  LINK_RE.lastIndex = 0;
  while ((m = LINK_RE.exec(text))) {
    if (m.index > last) parts.push(<span key={`${key}t${i++}`}>{text.slice(last, m.index)}</span>);
    parts.push(plain ? (
      <Link key={`${key}l${i++}`} href={m[2]} onClick={guardLink} className="font-medium text-pine hover:underline">{m[1]}</Link>
    ) : (
      <Link key={`${key}l${i++}`} href={m[2]} onClick={guardLink} className="inline-flex items-center gap-1 mt-1 text-xs font-medium text-pine border border-pine/30 hover:bg-pine/5 rounded-lg px-2.5 py-1 transition-colors">
        {m[1]} <ArrowRight className="w-3 h-3" />
      </Link>
    ));
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(<span key={`${key}t${i++}`}>{text.slice(last)}</span>);
  return parts;
}
function renderReply(text: string) {
  const src = SOURCE_RE.exec(text);
  if (!src) return renderLinks(text, 'b');
  return [
    ...renderLinks(text.slice(0, src.index), 'b'),
    <span key="src" className="block mt-1.5 text-[12px] text-ink-muted">{renderLinks(src[2], 's', true)}</span>,
  ];
}

export default function BirdieWidget() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [open, setOpen] = useState(false);
  const [tucked, setTucked] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [showKnows, setShowKnows] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/birdie/chat', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then((d: Meta | null) => { if (!cancelled && d && d.enabled) setMeta(d); })
      .catch(() => { /* no Birdie is a valid state; nothing to show */ });
    // The dashboard is multi-page: this component remounts on every navigation.
    // Carry the open panel across that so a link click doesn't shut Birdie.
    try { if (localStorage.getItem(OPEN_KEY) === '1') setOpen(true); if (localStorage.getItem(TUCK_KEY) === '1') setTucked(true); } catch { /* storage unavailable */ }
    return () => { cancelled = true; };
  }, []);

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); }, [turns, open]);

  const close = useCallback(() => { setOpen(false); try { localStorage.removeItem(OPEN_KEY); } catch { /* ignore */ } }, []);
  const show = () => { setOpen(true); setTucked(false); try { localStorage.setItem(OPEN_KEY, '1'); localStorage.removeItem(TUCK_KEY); } catch { /* ignore */ } };
  const tuck = () => { setTucked(true); try { localStorage.setItem(TUCK_KEY, '1'); } catch { /* ignore */ } };

  // AN-3 (Cam 2026-10-19): "Ask Birdie" links on other pages open the panel with
  // the question typed in (askBirdie() in lib/birdie/ask.ts). Nothing is sent
  // until the person presses Send, and pages only show the link once Birdie says it's on.
  useEffect(() => {
    if (!meta) return;
    markBirdieReady();
    const onAsk = (e: Event) => {
      const q = (e as CustomEvent<{ question?: string }>).detail?.question;
      if (typeof q !== 'string') return;
      setOpen(true); setTucked(false); try { localStorage.setItem(OPEN_KEY, '1'); localStorage.removeItem(TUCK_KEY); } catch { /* ignore */ }
      // An empty question just opens the panel, keeping any draft.
      if (q.trim()) setInput(q.slice(0, 1500)); // MAX_USER_CHARS in guardrails.ts
      setTimeout(() => inputRef.current?.focus(), 0);
    };
    window.addEventListener(ASK_EVENT, onAsk);
    return () => window.removeEventListener(ASK_EVENT, onAsk);
  }, [meta]);

  // Escape closes the panel, and opening it puts the caret where you type.
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  const ask = useCallback(async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setInput('');
    const history = [...turns.filter(t => !t.error && !t.pending), { role: 'user' as const, content: q }];
    setTurns([...history, { role: 'assistant', content: '', pending: true }]);
    setBusy(true);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const r = await fetch('/api/birdie/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history.map(t => ({ role: t.role, content: t.content })) }),
        signal: ac.signal,
      });
      if (!r.ok || !r.body) {
        const d = await r.json().catch(() => ({}));
        setTurns([...history, { role: 'assistant', content: String(d.error || `The assistant could not answer (${r.status}).`), error: true }]);
        return;
      }
      // B4a: the reply is NDJSON — one {"t","d"} event per line. "text" is reply
      // text; "status" is a short note while Birdie looks something up.
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let acc = '';
      let buf = '';
      let status = '';
      const cards: ProposalCard[] = [];
      const apply = (line: string) => {
        if (!line.trim()) return;
        try {
          const ev = JSON.parse(line) as { t?: string; d?: unknown };
          // B4b: a drafted change — rendered as a confirm card, never applied here.
          if (ev.t === 'card') { if (isProposalCard(ev.d)) cards.push(ev.d); return; }
          if (typeof ev.d !== 'string') return;
          if (ev.t === 'text') { acc += ev.d; status = ''; }
          else if (ev.t === 'status') status = ev.d;
        } catch { /* a malformed line is skipped, never shown raw */ }
      };
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() ?? '';
        lines.forEach(apply);
        setTurns([...history, { role: 'assistant', content: acc, status, pending: true, cards: [...cards] }]);
      }
      apply(buf + dec.decode());
      setTurns([...history, { role: 'assistant', content: acc || (cards.length ? '' : "…I didn't get a reply. Ask again?"), error: !acc && !cards.length, cards }]);
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') return;
      setTurns([...history, { role: 'assistant', content: 'Network error — the assistant could not answer. Check your connection and try again.', error: true }]);
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }, [busy, turns]);

  if (!meta) return null;

  return (
    <>
      {!open && tucked && (
        <button type="button" onClick={show} aria-label="Open the assistant"
          className="fixed right-0 top-1/2 -translate-y-1/2 z-40 bg-white border border-r-0 border-line rounded-l-md px-1.5 py-3 text-[12px] font-semibold text-pine hover:bg-paper [writing-mode:vertical-rl]">
          Assistant
        </button>
      )}
      {!open && !tucked && (
        <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 md:bottom-5 md:right-5 z-40 flex items-end gap-1.5">
          <button type="button" onClick={tuck} aria-label="Tuck the assistant away" title="Tuck the assistant away"
            className="mb-1 w-9 h-9 rounded-full bg-white border border-line text-ink-muted hover:text-ink text-[13px] leading-none flex items-center justify-center">›</button>
          {/* Cam 2026-10-19: "it must be obvious that this is where you ask
              questions" — the circle says "Ask" so it doesn't read as a logo.
              W2-1: back in the corner on every screen (it reverses #143's top-bar
              button); the › beside it tucks it to an edge tab when it is in the way. */}
          <button type="button" onClick={show} aria-label="Ask the assistant"
            className="w-14 h-14 rounded-full bg-white border border-pine/30 hover:border-pine/60 transition-colors flex flex-col items-center justify-center gap-0.5"
            style={{ boxShadow: '0 1px 2px rgba(0,0,0,.08)' }}>
            <Image src="/brand/golfer-bold.svg" unoptimized alt="" width={18} height={22} className="h-[22px] w-auto" />
            <span className="text-[11px] font-semibold text-pine leading-none">Ask</span>
          </button>
        </div>
      )}
      {open && (
        // UI-KIT-4: the panel floats, so it is glass (.op-glass, ui-kit-v4.css) in both looks; 8px corners.
        <div role="dialog" aria-label="Assistant" className="op-glass fixed bottom-5 right-5 z-40 w-[min(380px,calc(100vw-2rem))] max-h-[min(600px,calc(100vh-2.5rem))] bg-white rounded-lg flex flex-col">
          <div className="flex items-center gap-2.5 px-4 py-3 border-b border-line">
            <Image src="/brand/golfer-bold.svg" unoptimized alt="" width={22} height={27} className="h-7 w-auto" />
            <div className="min-w-0">
              <div className="text-[15px] font-semibold text-ink leading-tight">Assistant</div>
              <div className="text-[12px] text-ink-soft truncate">Your course&apos;s assistant. Ask in plain words.</div>
            </div>
            <button type="button" onClick={() => { if (!busy) setTurns([]); }} disabled={busy} aria-label="New question" title="New question" className="ml-auto text-ink-muted hover:text-ink disabled:opacity-40 transition-colors text-[18px] leading-none w-5">+</button>
            <button type="button" onClick={close} aria-label="Close" className="text-ink-muted hover:text-ink transition-colors"><X className="w-4 h-4" /></button>
          </div>
          {meta.knows && (
            <div className="px-4 py-2 border-b border-line text-[12px] text-ink-soft">
              <div className="flex items-start gap-2">
                <span className="min-w-0 flex-1">{meta.knows.readsLine || knowsLine(meta.knows)}</span>
                <button type="button" onClick={() => setShowKnows(v => !v)} aria-expanded={showKnows} className="shrink-0 font-medium text-pine hover:underline">What it knows</button>
              </div>
              {showKnows && (
                <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
                  {meta.knows.reads?.map(r => (
                    <div key={`r-${r.key}`} className="contents"><dt className="text-ink">{r.label}</dt><dd className={'text-right ' + (r.on ? '' : 'text-ink-muted')}>{r.on ? 'read when asked' : r.key === 'other' ? 'never' : 'not your access'}</dd></div>
                  ))}
                  {meta.knows.sections.map(sec => (
                    <div key={sec.key} className="contents"><dt className="text-ink">{sec.label}</dt><dd className="text-right tabular-nums">{sec.count}</dd></div>
                  ))}
                  {!meta.knows.reads && <div className="contents"><dt className="text-ink">Live numbers</dt><dd className="text-right">read when asked</dd></div>}
                </dl>
              )}
            </div>
          )}
          <div ref={listRef} aria-live="polite" aria-atomic="false" className="flex-1 overflow-y-auto px-4 py-3 space-y-3 min-h-[200px]">
            <div className="text-sm text-ink">{meta.greeting}</div>
            {turns.length === 0 && <div className="text-[12.5px] text-ink-soft">It reads your course&apos;s live numbers and can draft a change for you to confirm. It never changes anything or moves money by itself. Try one:</div>}
            {turns.length === 0 && (
              <div className="flex flex-wrap gap-1.5">
                {meta.chips.map(c => (
                  <button key={c} type="button" onClick={() => ask(c)} className="text-xs text-ink border border-line hover:border-pine/40 hover:bg-paper rounded-md px-2.5 py-1.5 transition-colors text-left">{c}</button>
                ))}
              </div>
            )}
            {turns.map((t, i) => (
              <div key={i} className={t.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                <div className={'max-w-[88%] text-sm whitespace-pre-wrap leading-relaxed rounded-lg px-3 py-2 ' + (t.role === 'user' ? 'bg-pine text-white' : t.error ? 'bg-bad/5 border border-bad/20 text-bad' : 'bg-paper border border-line text-ink')}>
                  {t.role === 'assistant' && !t.content && t.pending ? <span className="text-ink-muted">{t.status || 'Thinking…'}</span> : t.role === 'assistant' ? <>{renderReply(t.content)}{t.pending && t.status ? <span className="block mt-1 text-ink-muted">{t.status}</span> : null}{t.cards?.map(c => <ConfirmCard key={c.id} card={c} />)}</> : t.content}
                </div>
              </div>
            ))}
          </div>
          <form className="flex items-center gap-2 px-3 py-3 border-t border-line" onSubmit={e => { e.preventDefault(); ask(input); }}>
            <input ref={inputRef} value={input} onChange={e => setInput(e.target.value)} placeholder="Ask a question…" className={iCls} maxLength={1500} disabled={busy} aria-label="Message the assistant" />
            <button type="submit" disabled={busy || !input.trim()} aria-label="Send" className="w-9 h-9 flex items-center justify-center rounded-lg bg-pine hover:bg-pine-hover disabled:opacity-50 text-white transition-colors"><Send className="w-4 h-4" /></button>
          </form>
        </div>
      )}
    </>
  );
}
