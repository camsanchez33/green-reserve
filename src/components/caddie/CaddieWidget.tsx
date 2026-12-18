'use client';
// CADDIE (Cam 2026-12-07): the course dashboard's assistant, in the same place and with the same behaviour as before
// (W2-1: the 56px corner circle on every screen, the › beside it that tucks it to an edge tab, remembered per
// browser; Escape closes; "Ask the assistant" links on other pages open it with the question typed in). Its name is
// Caddie and its picture is CaddieIcon. Answers stream in; a drafted change is the same confirm card as before
// (ConfirmCard), whose button calls the page's own route; Caddie itself never changes anything.
//
// Fallback: while CADDIE_AGENT_ID is unset, GET /api/operator/caddie says { caddie: false } and this renders the
// current assistant (BirdieWidget) unchanged. Links: dashboard pages only, as before (lib/caddie-links); any other
// address stays plain text. Nothing is stored by us: the conversation lives here and at Anthropic until "+" deletes it.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import BirdieWidget from '@/components/birdie/BirdieWidget';
import { ConfirmCard, type ConfirmCardOutcome } from '@/components/birdie/ConfirmCard';
import CaddieIcon from './CaddieIcon';
import CaddieFigure, { type CaddieMood } from './CaddieFigure';
import css from './CaddieWidget.module.css';
import { confirmLeave } from '@/lib/unsaved-guard';
import { isProposalCard, type ProposalCard } from '@/lib/birdie/proposal-types';
import { ASK_EVENT, markBirdieReady } from '@/lib/birdie/ask';
import { parseReply, type Run } from './reply-format';
import { CardOutcomes, NOTE_ROOM, withNotes } from './card-outcomes';
import { WENT_WRONG } from '@/lib/caddie-words';

type Reads = { key: string; label: string; on: boolean };
// CADDIE-ACCEPT: until the course owner accepts the notice once, the owner sees it with Accept and staff a plain line.
type Meta = { caddie: true; enabled: boolean; greeting: string; chips: string[]; readsLine: string; reads: Reads[]; accepted: boolean; owner: boolean; notice: string | null };
type Ev = { t?: string; id?: string; text?: string; card?: unknown; state?: string };
// A card remembers the conversation it was drafted in (`sid`), so its outcome is stored under that conversation.
type Answer = { order: string[]; texts: Record<string, string>; cards: { id: string; sid: string | null; card: ProposalCard }[]; errors: { id: string; text: string }[]; status: string };
type Turn = { role: 'user'; text: string } | { role: 'assistant'; answer: Answer; pending: boolean; note?: string };

const OPEN_KEY = 'birdie:open';
const TUCK_KEY = 'birdie:tucked';
const HELLO_KEY = 'caddie:hello'; // sessionStorage: the wave plays once per browser session, not on every page
const MAX_CHARS = 1500; // MAX_MESSAGE_CHARS in lib/caddie
/** What the person may type: the rest is kept for the confirmed / not applied notes (card-outcomes), so the whole
 *  message stays within MAX_MESSAGE_CHARS. */
const MAX_INPUT = MAX_CHARS - NOTE_ROOM;
/** The same change twice in one answer (two identical draft_change calls) is one card. */
const cardSig = (c: ProposalCard) => JSON.stringify([c.title, c.call, (c as { calls?: unknown }).calls ?? null]);
const emptyAnswer = (): Answer => ({ order: [], texts: {}, cards: [], errors: [], status: '' });

// CADDIE-ALIVE (#752, Cam 2026-12-17: "a better animation for when the chat opens up so the big guy is in the middle
// and when it closes"): he flies between his three places (the corner button, the middle of an empty chat, the header
// slot). A flight is one fixed overlay figure animated from where he was to where he lands (transform only); the
// figure at the landing spot stays hidden until he arrives. prefers-reduced-motion: no flights.
type Spot = 'big' | 'head' | 'corner';
type Flight = { n: number; from: DOMRect; to: Spot };
const FLY_MS: Record<Spot, number> = { big: 640, head: 460, corner: 520 };
const stillMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Where an element sits once laid out. Inside the panel this ignores the panel's grow and shrink (a scale from its
 *  bottom-right corner, which stays put), so a flight can aim at the middle while the panel is still growing. */
function settledRect(el: HTMLElement, panel: HTMLElement | null, list: HTMLElement | null): DOMRect {
  if (!panel || !panel.contains(el)) return el.getBoundingClientRect();
  let x = 0, y = 0;
  let n: HTMLElement | null = el;
  while (n && n !== panel) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent as HTMLElement | null; }
  if (n !== panel) return el.getBoundingClientRect();
  if (list && list.contains(el)) y -= list.scrollTop;
  const pr = panel.getBoundingClientRect();
  return new DOMRect(pr.right - panel.offsetWidth + panel.clientLeft + x, pr.bottom - panel.offsetHeight + panel.clientTop + y, el.offsetWidth, el.offsetHeight);
}

const ENDED: Record<string, string> = {
  budget: 'This conversation reached its limit. Start a new one with +.',
  failed: WENT_WRONG,
  ended: 'This conversation has ended. Start a new one with +.',
};

// SD-8d: in-app links bypass beforeunload, so ask first (a new-tab click leaves nothing behind).
function guardLink(e: React.MouseEvent) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (!confirmLeave()) e.preventDefault();
}

const LINK_CLS = 'font-medium text-pine hover:underline';
function renderRuns(runs: Run[], key: string) {
  return runs.map((r, i) => {
    let n: React.ReactNode = r.text; // a plain text node: React escapes it
    if (r.italic) n = <em>{n}</em>;
    if (r.bold) n = <strong>{n}</strong>;
    if (r.href) n = <Link href={r.href} onClick={guardLink} className={LINK_CLS}>{n}</Link>;
    return <span key={`${key}${i}`}>{n}</span>;
  });
}
const renderLines = (lines: Run[][], key: string) => lines.map((l, i) => <span key={`${key}${i}`}>{i > 0 ? <br /> : null}{renderRuns(l, `${key}${i}r`)}</span>);
function renderReply(text: string) {
  return parseReply(text).map((b, i) => {
    if (b.kind === 'p') return <p key={i}>{renderLines(b.lines, `p${i}`)}</p>;
    if (b.kind === 'src') return <p key={i} className="text-[12px] text-ink-muted">{renderRuns(b.runs, `s${i}`)}</p>;
    const items = b.items.map((it, j) => <li key={j}>{renderLines(it, `l${i}${j}`)}</li>);
    return b.kind === 'ol' ? <ol key={i} start={b.start && b.start > 1 ? b.start : undefined}>{items}</ol> : <ul key={i}>{items}</ul>;
  });
}

export default function CaddieWidget() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [fallback, setFallback] = useState(false);
  const [open, setOpen] = useState(false);
  const [tucked, setTucked] = useState(false);
  /** True while he hops back to his corner and the panel shrinks into him; prefers-reduced-motion skips it. */
  const [leaving, setLeaving] = useState(false);
  const askRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // CADDIE reactions (Cam 2026-12-08): whole-image transforms in CSS, each fired once per event (a key or class toggle).
  const [hello, setHello] = useState(false);
  const [react, setReact] = useState<{ kind: 'bounce' | 'jump'; n: number } | null>(null);
  const reactN = useRef(0);
  const fire = useCallback((kind: 'bounce' | 'jump') => { reactN.current += 1; setReact({ kind, n: reactN.current }); }, []);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [flight, setFlight] = useState<Flight | null>(null);
  const flightN = useRef(0);
  const [cheer, setCheer] = useState(false); // the smile and wave after he lands in the panel
  const [landed, setLanded] = useState(false); // the small squash when he lands back in his corner
  const [typing, setTyping] = useState(false);
  const [greetOn, setGreetOn] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const bigRef = useRef<HTMLSpanElement>(null);
  const headRef = useRef<HTMLSpanElement>(null);
  const peekRef = useRef<HTMLButtonElement>(null);
  const flyRef = useRef<HTMLDivElement>(null);
  const arcRef = useRef<HTMLSpanElement>(null);
  const leavingRef = useRef(false);
  const openRef = useRef(false);
  const emptyRef = useRef(false); // the chat shows the big guy in the middle (accepted, no turns yet)
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [acceptErr, setAcceptErr] = useState('');
  const sessionRef = useRef<string | null>(null);
  /** CADDIE confirm-once: each card's outcome for the life of the conversation (survives the panel closing), and the
   *  notes the next message carries. Final outcomes are mirrored to sessionStorage; "+" clears them. */
  const outcomes = useRef<CardOutcomes | null>(null);
  if (!outcomes.current) outcomes.current = new CardOutcomes(() => (typeof window === 'undefined' ? null : window.sessionStorage));
  const [, setOutcomeTick] = useState(0);
  const busyRef = useRef(false); // a second submit before the re-render is ignored
  /** Event ids already shown in earlier turns: a poll returns the whole conversation, and those stay where they are. */
  const shown = useRef(new Set<string>());
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/operator/caddie', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then((d: (Meta | { caddie: false }) | null) => {
        if (cancelled || !d) return;
        if (d.caddie === false) setFallback(true);
        else if (d.enabled) setMeta(d);
      })
      .catch(() => { /* no assistant is a valid state; nothing to show */ });
    try { if (localStorage.getItem(OPEN_KEY) === '1') setOpen(true); if (localStorage.getItem(TUCK_KEY) === '1') setTucked(true); } catch { /* storage unavailable */ }
    return () => { cancelled = true; };
  }, []);

  // Hello: once per sign-in (browser session), the first time he is on screen. Storage that throws means no wave.
  useEffect(() => {
    if (!meta) return;
    let first = false;
    try { if (!sessionStorage.getItem(HELLO_KEY)) { sessionStorage.setItem(HELLO_KEY, '1'); first = true; } } catch { /* no storage: nothing special */ }
    if (!first) return;
    setHello(true);
    const t = setTimeout(() => setHello(false), 1000);
    return () => clearTimeout(t);
  }, [meta]);
  // A reaction is over after a moment; clearing it keeps a reopened panel from replaying it.
  useEffect(() => {
    if (!react) return;
    const t = setTimeout(() => setReact(null), 1000);
    return () => clearTimeout(t);
  }, [react]);
  // Confirmed: ConfirmCard (shared) shows "Done — saved." only after its change went through, so a rise in that count
  // inside the chat list is the signal for the happy jump. A card remounted already done is counted at mount: no jump.
  useEffect(() => {
    const el = listRef.current;
    if (!open || !el) return;
    const count = () => (el.textContent?.match(/Done — saved\./g) ?? []).length;
    let last = count();
    const mo = new MutationObserver(() => { const n = count(); if (n > last) fire('jump'); last = n; });
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  }, [open, fire]);

  // To the newest message; an empty chat stays at the top so the big guy in the middle stays in view (and a flight
  // aimed at him lands where he is).
  useEffect(() => { if (turns.length) listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); }, [turns, open]);

  const close = useCallback(() => {
    try { localStorage.removeItem(OPEN_KEY); } catch { /* ignore */ }
    if (stillMotion()) { setOpen(false); return; }
    if (leavingRef.current) return; // already on his way back (Escape twice)
    // He hops back to his corner first; the panel shrinks into him just behind (.panelLeaving waits 140 ms). Mid-flight
    // (closing while he is still flying in) he turns back from where he is.
    const src = flyRef.current ?? bigRef.current ?? headRef.current;
    if (src) setFlight({ n: ++flightN.current, from: src.getBoundingClientRect(), to: 'corner' });
    setLeaving(true);
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    // The landing closes the panel (see the flight effect); this is the fallback when there is no flight.
    leaveTimer.current = setTimeout(() => { setOpen(false); setLeaving(false); }, src ? FLY_MS.corner + 200 : 320);
  }, []);
  useEffect(() => () => { if (leaveTimer.current) clearTimeout(leaveTimer.current); }, []);
  // Closing hands focus back to him (when he is on screen; a tucked tab has no button to focus).
  useEffect(() => {
    if (wasOpen.current && !open) askRef.current?.focus();
    wasOpen.current = open;
  }, [open]);
  // Opening (CADDIE-ALIVE): he hops from where he stands (the corner button, or the peeking tab) to the middle of an
  // empty chat, or to the header slot when a conversation is already there, while the panel grows out of his corner.
  const flyIn = useCallback((from: DOMRect | undefined) => {
    if (!from || !from.width || stillMotion()) return;
    setFlight({ n: ++flightN.current, from, to: emptyRef.current ? 'big' : 'head' });
  }, []);
  const show = () => { if (leaveTimer.current) clearTimeout(leaveTimer.current); const from = (tucked ? peekRef.current : askRef.current)?.getBoundingClientRect(); setLeaving(false); setOpen(true); setTucked(false); flyIn(from); try { localStorage.setItem(OPEN_KEY, '1'); localStorage.removeItem(TUCK_KEY); } catch { /* ignore */ } };
  const tuck = () => { setTucked(true); try { localStorage.setItem(TUCK_KEY, '1'); } catch { /* ignore */ } };

  // AN-3: "Ask the assistant" links on other pages open the panel with the question typed in (not sent).
  useEffect(() => {
    if (!meta) return;
    markBirdieReady();
    const onAsk = (e: Event) => {
      const q = (e as CustomEvent<{ question?: string }>).detail?.question;
      if (typeof q !== 'string') return;
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
      // Already open (it stays open across pages): no flight, he is already there. Tucked: he flies from the tab.
      const from = openRef.current && !leavingRef.current ? undefined : (flyRef.current ?? peekRef.current ?? askRef.current)?.getBoundingClientRect();
      setLeaving(false); setOpen(true); setTucked(false); flyIn(from); try { localStorage.setItem(OPEN_KEY, '1'); localStorage.removeItem(TUCK_KEY); } catch { /* ignore */ }
      if (q.trim()) setInput(q.slice(0, MAX_INPUT));
      setTimeout(() => inputRef.current?.focus(), 0);
    };
    window.addEventListener(ASK_EVENT, onAsk);
    return () => window.removeEventListener(ASK_EVENT, onAsk);
  }, [meta, flyIn]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  // A flight: the overlay figure is placed where he lands and animated from where he was, along a small arc.
  useLayoutEffect(() => {
    if (!flight) return;
    const box = flyRef.current, arc = arcRef.current;
    const target = flight.to === 'corner' ? askRef.current : flight.to === 'big' ? bigRef.current : headRef.current;
    const to = target ? settledRect(target, panelRef.current, listRef.current) : null;
    if (!box || !arc || !to || !to.width || !flight.from.width) { setFlight(null); return; }
    const { from, n } = flight;
    box.style.left = `${to.left}px`; box.style.top = `${to.top}px`; box.style.width = `${to.width}px`; box.style.height = `${to.height}px`;
    const dx = from.left - to.left, dy = from.top - to.top, k = from.width / to.width, ms = FLY_MS[flight.to];
    const lift = Math.min(90, Math.max(24, Math.hypot(dx, dy) * 0.3)) / Math.max(k, 1);
    const move = box.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${k})` }, { transform: 'none' }], { duration: ms, easing: 'cubic-bezier(0.45, 0.05, 0.25, 1)', fill: 'both' });
    const tilt = flight.to === 'corner' ? 10 : -12;
    const hop = arc.animate([{ transform: 'translateY(0) rotate(0)' }, { transform: `translateY(${-lift}px) rotate(${tilt}deg) scale(0.96, 1.06)`, offset: 0.45 }, { transform: 'translateY(0) rotate(0)' }], { duration: ms, easing: 'ease-in-out' });
    const kind = flight.to;
    if (kind === 'big') setGreetOn(true);
    move.onfinish = () => {
      setFlight(f => (f && f.n === n ? null : f));
      if (kind === 'corner') {
        // He is home: the panel finishes closing now, in the same update, so he is never missing from both places.
        if (leaveTimer.current) clearTimeout(leaveTimer.current);
        setOpen(false); setLeaving(false); setLanded(true);
      } else setCheer(true); // while busy, thinking wins over the smile
    };
    return () => { move.cancel(); hop.cancel(); };
  }, [flight]);
  useEffect(() => { if (!cheer) return; const t = setTimeout(() => setCheer(false), 1100); return () => clearTimeout(t); }, [cheer]);
  useEffect(() => { if (!greetOn) return; const t = setTimeout(() => setGreetOn(false), 1100); return () => clearTimeout(t); }, [greetOn]);
  useEffect(() => { if (!landed) return; const t = setTimeout(() => setLanded(false), 360); return () => clearTimeout(t); }, [landed]);
  // Typing: he leans in once while the box has focus and holds text, and stays leaned in until it is sent or left.
  const typed = (v: string) => { setInput(v); setTyping(true); };

  /** "+": a new conversation. The old one is deleted at Anthropic first. */
  const fresh = useCallback(async () => {
    if (busy) return;
    const old = sessionRef.current;
    // He hops from the header back down to the middle of the now empty chat.
    if (panelRef.current) panelRef.current.style.minHeight = '';
    if (headRef.current && meta?.accepted && !stillMotion()) setFlight({ n: ++flightN.current, from: headRef.current.getBoundingClientRect(), to: 'big' });
    listRef.current?.scrollTo({ top: 0 }); // the empty chat starts at the top, so the big guy is in view
    sessionRef.current = null; shown.current = new Set(); setTurns([]);
    outcomes.current?.clear(old); setOutcomeTick(n => n + 1);
    if (!old) return;
    try { await fetch('/api/operator/caddie', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: old }) }); }
    catch { /* a conversation that couldn't be deleted now is deleted after a day, when the course next starts one */ }
  }, [busy, meta?.accepted]);

  const ask = useCallback(async (raw: string) => {
    const q = raw.trim().slice(0, MAX_INPUT);
    if (!q || busy || busyRef.current) return;
    busyRef.current = true;
    // The first question sends him from the middle of the chat up into the header slot.
    // The panel keeps its height (the empty state goes away), so the header stays put and he goes UP inside the chat.
    // Capped by the phone's own panel limit, so a turned phone or a shorter window never pushes the header off screen.
    if (bigRef.current && panelRef.current) panelRef.current.style.minHeight = `min(${panelRef.current.offsetHeight}px, calc(100dvh - 6.5rem - env(safe-area-inset-bottom)))`;
    if (bigRef.current && !stillMotion()) setFlight({ n: ++flightN.current, from: bigRef.current.getBoundingClientRect(), to: 'head' });
    setInput(''); setTyping(false);
    const answer = emptyAnswer();
    const ids = new Set<string>();
    const paint = (pending: boolean, note?: string) => setTurns(t => {
      const copy = t.slice();
      copy[copy.length - 1] = { role: 'assistant', answer: { ...answer, order: [...answer.order], texts: { ...answer.texts }, cards: [...answer.cards], errors: [...answer.errors] }, pending, note };
      return copy;
    });
    setTurns(t => [...t, { role: 'user', text: q }, { role: 'assistant', answer: emptyAnswer(), pending: true }]);
    setBusy(true);
    const apply = (e: Ev) => {
      const id = typeof e.id === 'string' ? e.id : '';
      if (!id || shown.current.has(id)) return;
      // CADDIE-CLEAN: only the turn's final text is shown. The server sends no preview ('delta' is ignored) and no text
      // written before a tool call; if any text is here when a lookup starts, it was thinking aloud and is dropped.
      if (e.t === 'text' && typeof e.text === 'string') { if (!answer.order.includes(id)) answer.order.push(id); answer.texts[id] = e.text; ids.add(id); answer.status = ''; }
      else if (e.t === 'status' && typeof e.text === 'string') { for (const x of answer.order) ids.delete(x); answer.order = []; answer.texts = {}; answer.status = e.text; }
      else if (e.t === 'card' && isProposalCard(e.card)) {
        const card = e.card;
        if (!answer.cards.some(c => c.id === id || cardSig(c.card) === cardSig(card))) answer.cards.push({ id, sid: sessionRef.current, card });
        ids.add(id);
      }
      else if (e.t === 'error' && typeof e.text === 'string' && !answer.errors.some(x => x.id === id)) { answer.errors.push({ id, text: e.text }); ids.add(id); }
    };
    let finished = false;
    let note: string | undefined;
    const ended = (state: string) => {
      if (ENDED[state]) { note = ENDED[state]; sessionRef.current = null; shown.current = new Set(); outcomes.current?.dropNotes(); }
    };
    try {
      let id = sessionRef.current;
      if (!id) {
        const r = await fetch('/api/operator/caddie', { method: 'POST' });
        const d = await r.json().catch(() => null);
        if (!r.ok || typeof d?.sessionId !== 'string') { note = d?.error || 'Caddie couldn’t start. Try again.'; finished = true; return; }
        id = sessionRef.current = d.sessionId as string;
      }
      // The cards confirmed or dismissed since the last message ride on this one, so Caddie knows (never shown in the bubble).
      const notes = outcomes.current?.notes() ?? [];
      const r = await fetch('/api/operator/caddie/turn', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: id, text: withNotes(notes, q) }) });
      if (!r.ok || !r.body) {
        const d = await r.json().catch(() => null);
        note = d?.error || `Caddie couldn’t answer (${r.status}).`;
        if (d?.code === 'gone') { sessionRef.current = null; shown.current = new Set(); outcomes.current?.dropNotes(); }
        finished = true;
        return;
      }
      outcomes.current?.sent(notes); // accepted: each note is sent once
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
          let e: Ev | null = null;
          try { e = JSON.parse(line) as Ev; } catch { continue; }
          if (e.t === 'end') { finished = e.state !== 'working'; if (finished) ended(e.state ?? ''); }
          else apply(e);
        }
        paint(true);
      }
      // The stream stopped early (time limit or a dropped link): ask for the conversation until the turn is over.
      for (let i = 0; !finished && i < 120 && alive.current; i++) {
        await new Promise(res => setTimeout(res, 2500));
        try {
          const p = await fetch(`/api/operator/caddie/turn?sessionId=${encodeURIComponent(id)}`, { cache: 'no-store' });
          const d = await p.json().catch(() => null);
          if (!p.ok) { note = d?.error || 'Lost the conversation. Start a new one with +.'; finished = true; break; }
          for (const e of (d.events ?? []) as Ev[]) apply(e);
          paint(true);
          if (d.state !== 'working') { finished = true; ended(d.state); }
        } catch { /* a dropped check: try again on the next tick */ }
      }
      if (!finished) note = WENT_WRONG;
    } catch {
      note = 'Network error. Check your connection and try again.';
    } finally {
      for (const x of ids) shown.current.add(x);
      // The server sends only a turn's final text, so text here is the answer: it stands, and WENT_WRONG is shown only
      // when there is none (a failed or timed-out turn, or one that brought nothing back).
      if (answer.order.length) { answer.errors = answer.errors.filter(x => x.text !== WENT_WRONG); if (note === WENT_WRONG) note = undefined; }
      if (!note && !answer.order.length && !answer.cards.length && !answer.errors.length) note = WENT_WRONG;
      if (note === WENT_WRONG && answer.errors.some(x => x.text === WENT_WRONG)) note = undefined; // said once
      answer.status = '';
      paint(false, note);
      setBusy(false);
      busyRef.current = false;
      if (answer.order.length && alive.current) fire('bounce');
    }
  }, [busy, fire]);

  const accept = async () => {
    setAccepting(true); setAcceptErr('');
    try {
      const r = await fetch('/api/operator/caddie/accept', { method: 'POST' });
      const d = await r.json().catch(() => null);
      if (r.ok && d?.accepted) setMeta(m => (m ? { ...m, accepted: true, notice: null } : m));
      else setAcceptErr(d?.error || 'Couldn’t turn Caddie on. Try again.');
    } catch { setAcceptErr('Network error. Try again.'); }
    finally { setAccepting(false); }
  };

  if (fallback) return <BirdieWidget />;
  if (!meta) return null;
  const empty = meta.accepted && turns.length === 0;
  leavingRef.current = leaving;
  openRef.current = open;
  emptyRef.current = empty;
  // His mood, for the big guy in the middle and the header face (the corner button only breathes and blinks).
  const mood: CaddieMood = busy ? 'thinking' : cheer || react?.kind === 'bounce' ? 'answering' : typing && input.trim() ? 'typing' : 'idle';
  const look = Math.min(input.length, 36) / 36;
  // The greeting and suggestions fade in only while he is landing in the middle (not on a restored or accepted panel).
  const greetCls = greetOn ? css.greet : '';
  const away = (spot: Spot) => (flight && (flight.to === spot || (flight.to === 'corner' && spot !== 'corner')) ? { visibility: 'hidden' as const } : undefined);

  return (
    <>
      {!open && tucked && (
        // Tucked (Cam 2026-12-08: "have it be the little icon like peaking around the corner"): he peeks in from the
        // right edge where the tab was, about 44px of him showing, now and then leaning out a little further.
        <button ref={peekRef} type="button" onClick={show} aria-label="Open Caddie" title="Open Caddie" className={css.peek}>
          <span className={css.peekIn}><CaddieIcon crop="full" className="w-full h-full" /></span>
        </button>
      )}
      {!tucked && (
        // The wrapper stays mounted (no layout shift, focus can return to him); while the chat is open he is folded away.
        // He is hidden (not shrunk) while the chat is open and until he lands back here, so a flight starts and ends
        // exactly on him.
        <div className={`${open ? css.wrapAway : ''} fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-2 md:bottom-5 md:right-3 z-40 flex items-end`}
          aria-hidden={open ? true : undefined} inert={open}>
          <button ref={askRef} type="button" onClick={show} aria-label="Ask Caddie" className={`${css.mascot} text-pine`}>
            <span className={css.bob}><span className={`${css.hello} ${hello ? css.helloOn : ''} ${landed ? css.landOn : ''}`}><CaddieFigure mood="idle" className="w-full h-full" /></span></span>
          </button>
          <button type="button" onClick={tuck} aria-label="Tuck Caddie away" title="Tuck Caddie away" className={css.tuck}>
            <svg viewBox="0 0 14 14" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 2.5 9.5 7 5 11.5" /></svg>
          </button>
        </div>
      )}
      {open && (
        // UI-KIT-4: the panel floats, so it is glass (.op-glass) in both looks; 8px corners.
        <div ref={panelRef} role="dialog" aria-label="Caddie" className={`${css.panel} ${leaving ? css.panelLeaving : ''} op-glass fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-2 md:bottom-5 md:right-5 z-40 w-[min(400px,calc(100vw-1rem))] md:w-[min(400px,calc(100vw-2.5rem))] max-h-[min(640px,calc(100dvh-6.5rem-env(safe-area-inset-bottom)))] md:max-h-[min(640px,calc(100dvh-2.5rem))] bg-white rounded-lg flex flex-col overflow-hidden`}>
          <div className="flex items-center gap-3 px-4 py-3 border-b border-line">
            {/* The header slot: empty while the big guy is in the middle; the confirmed-change jump stays. */}
            <span ref={empty ? undefined : headRef} key={react?.kind === 'jump' ? react.n : 0} className={`${css.face} shrink-0 w-10 h-10 ${react?.kind === 'jump' ? css.jump : ''}`} style={away('head')}>
              {!empty && <CaddieFigure mood={mood} look={look} className="w-10 h-10" />}
            </span>
            <div className="min-w-0">
              <div className="font-serif text-[22px] leading-none text-ink">Caddie</div>
              <div className="mt-1 text-[12px] text-ink-muted truncate">Ask in plain words.</div>
            </div>
            <div className="ml-auto flex items-center gap-1">
              <button type="button" onClick={fresh} disabled={busy} aria-label="New conversation" title="New conversation" className={css.iconBtn}>
                <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>
              </button>
              <button type="button" onClick={close} aria-label="Close" title="Close" className={css.iconBtn}>
                <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
              </button>
            </div>
          </div>
          <div ref={listRef} aria-live="polite" aria-atomic="false" className="flex-1 overflow-y-auto px-4 py-3 space-y-3 min-h-[200px]">
            {!meta.accepted && (
              <div className="text-sm text-ink">
                <p>{meta.notice}</p>
                {meta.owner && <button type="button" onClick={accept} disabled={accepting} className="mt-2.5 h-9 px-3 rounded-lg bg-pine hover:bg-pine-hover disabled:opacity-50 text-white text-[13px] font-semibold transition-colors">{accepting ? 'Turning on…' : 'Accept'}</button>}
                {acceptErr && <p className="mt-2 text-bad">{acceptErr}</p>}
              </div>
            )}
            {meta.accepted && turns.length === 0 && (
              <div className="flex flex-col items-center text-center pt-1">
                <span ref={bigRef} className="block w-[120px] h-[120px]" style={away('big')}><CaddieFigure mood={mood} look={look} className="w-[120px] h-[120px]" /></span>
                <div className={`${greetCls} mt-2 text-[15px] leading-snug text-ink`}>{meta.greeting}</div>
                <div className={`${greetCls} mt-1.5 max-w-[300px] text-[12.5px] leading-relaxed text-ink-soft`}>It reads your course&apos;s live numbers and can draft a change for you to confirm. It never changes anything or moves money by itself.</div>
              </div>
            )}
            {meta.accepted && turns.length === 0 && (
              <div className={`${greetCls} ${css.greetLate} flex flex-col gap-1.5`}>
                {meta.chips.map(c => (
                  <button key={c} type="button" onClick={() => ask(c)} className={css.suggest}>{c}</button>
                ))}
              </div>
            )}
            {turns.map((t, i) => t.role === 'user' ? (
              <div key={i} className="flex justify-end"><div className="max-w-[85%] text-sm whitespace-pre-wrap leading-relaxed rounded-lg px-3 py-2 bg-pine text-white">{t.text}</div></div>
            ) : (
              <div key={i} className="flex items-start gap-2">
                <span className={`${css.face} shrink-0 mt-0.5 ${t.pending ? css.think : ''}`}><CaddieIcon className="w-6 h-6" /></span>
                <div className={`${css.reply} min-w-0 max-w-[85%] text-sm leading-[1.55] rounded-lg px-3 py-2 bg-line-soft text-ink`}>
                  {t.answer.order.length === 0 && t.pending ? (
                    <span className="inline-flex items-center gap-2 text-ink-muted">
                      <span className={css.dots} aria-hidden="true"><i /><i /><i /></span>
                      {t.answer.status ? t.answer.status : <span className="sr-only">Thinking…</span>}
                    </span>
                  ) : renderReply(t.answer.order.map(id => t.answer.texts[id]).join('\n\n'))}
                  {t.pending && t.answer.order.length > 0 && t.answer.status ? <span className="block mt-1 text-ink-muted">{t.answer.status}</span> : null}
                  {t.answer.cards.map(c => (
                    <ConfirmCard key={c.id} card={c.card} initialState={outcomes.current?.get(c.id, c.sid) as ConfirmCardOutcome | undefined}
                      onOutcome={o => { outcomes.current?.set(c.id, c.sid, c.card.title, o); if (alive.current) setOutcomeTick(n => n + 1); }} />
                  ))}
                  {t.answer.errors.map(x => <span key={x.id} className="block mt-1 text-bad">{x.text}</span>)}
                  {t.note ? <span className={'block ' + (t.answer.order.length ? 'mt-1 ' : '') + 'text-bad'}>{t.note}</span> : null}
                </div>
              </div>
            ))}
          </div>
          {meta.accepted && <form className="px-3 pt-2 pb-3" onSubmit={e => { e.preventDefault(); ask(input); }}>
            <div className={css.composer}>
              <input ref={inputRef} value={input} onChange={e => typed(e.target.value)} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} className="flex-1 min-w-0 bg-transparent outline-none text-sm text-ink placeholder-ink-faint py-2 pl-3" maxLength={MAX_INPUT} disabled={busy} aria-label="Message Caddie" />
              <button type="submit" disabled={busy || !input.trim()} className={`${css.send} h-8 px-3 mr-1 rounded-md text-white text-[13px] font-semibold transition-colors`}>Send</button>
            </div>
          </form>}
        </div>
      )}
      {flight && (
        <div ref={flyRef} className={css.flyer} aria-hidden="true">
          <span ref={arcRef} className={css.arc}><CaddieFigure mood="rest" className="w-full h-full" /></span>
        </div>
      )}
    </>
  );
}
