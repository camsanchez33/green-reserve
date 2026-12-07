'use client';
// SUPPORT-AGENT (Cam 2026-12-07: owner only, read-only, built now): a chat with the Console Managed Agent "GreenReserve
// support agent", which answers from its connectors (Stripe, Resend, Twilio, Notion, GitHub, Slack, Cal.com).
// Owner only: the routes (/api/admin/support-agent, …/turn) refuse everyone else; the menu only hides the link.
// Read-only: the server refuses to start unless the agent passes lib/support-agent-guard, and denies every approval.
// Answers are plain text; the only links rendered are https. Nothing is stored by us: the conversation lives in this
// page and at Anthropic until "Delete this conversation". No-silent-failures: every state says what is happening.
import { useCallback, useEffect, useRef, useState } from 'react';
import AdminSidebar from '@/components/admin/AdminSidebar';
import g from '../admin-glass.module.css';
import s from './support-agent.module.css';
import { renderAnswer, connectorName, endedWords, type Line, type Status } from './logic';

type Ev = { t: string; id: string; text?: string; server?: string; name?: string; refused?: boolean; stop?: string; state?: string };

export default function SupportAgentPage() {
  const [st, setSt] = useState<Status | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState<'' | 'start' | 'turn' | 'delete'>('');
  const [err, setErr] = useState('');
  const seen = useRef(new Set<string>());
  const listRef = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const load = useCallback(async () => {
    setLoadErr('');
    try {
      const r = await fetch('/api/admin/support-agent', { cache: 'no-store' });
      const d = await r.json().catch(() => null);
      if (r.status === 403) { setLoadErr('Owner only. Sign in at /admin/cam.'); return; }
      if (!d || typeof d.note !== 'string') { setLoadErr(d?.error || 'Couldn’t load. Try again.'); return; }
      setSt(d as Status);
    } catch { setLoadErr('Couldn’t load. Check your connection.'); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); }, [lines]);

  const add = useCallback((e: Ev) => {
    if (!e.id || seen.current.has(e.id)) return;
    seen.current.add(e.id);
    if (e.t === 'text' && e.text) setLines(l => [...l, { kind: 'agent', id: e.id, text: e.text! }]);
    else if (e.t === 'tool') setLines(l => [...l, { kind: 'tool', id: e.id, text: `${connectorName(e.server ?? '')} · ${e.name ?? ''}${e.refused ? ' · refused' : ''}` }]);
    else if (e.t === 'error' && e.text) setLines(l => [...l, { kind: 'error', id: e.id, text: e.text! }]);
  }, []);

  const ended = useCallback((state: string) => { const w = endedWords(state); if (w) setErr(w); }, []);

  /** The fallback when a stream stops early: ask for the conversation until the turn is over. */
  const pollUntilDone = useCallback(async (id: string) => {
    for (let i = 0; i < 120 && alive.current; i++) {
      await new Promise(r => setTimeout(r, 2500));
      try {
        const r = await fetch(`/api/admin/support-agent/turn?sessionId=${encodeURIComponent(id)}`, { cache: 'no-store' });
        const d = await r.json().catch(() => null);
        if (!r.ok) { setErr(d?.error || 'Lost the conversation. Try again.'); return; }
        for (const e of (d.events ?? []) as Ev[]) add(e);
        if (d.state !== 'working') { ended(d.state); return; }
      } catch { /* a dropped check: try again on the next tick */ }
    }
    setErr('Still working after a long time. Check again later or start a new conversation.');
  }, [add, ended]);

  async function startNew(): Promise<string | null> {
    setBusy('start'); setErr('');
    try {
      const r = await fetch('/api/admin/support-agent', { method: 'POST' });
      const d = await r.json().catch(() => null);
      if (!r.ok || typeof d?.sessionId !== 'string') { setErr(d?.error || 'Couldn’t start. Try again.'); return null; }
      seen.current = new Set(); setLines([]); setSessionId(d.sessionId);
      return d.sessionId as string;
    } catch { setErr('Couldn’t start. Check your connection.'); return null; }
    finally { setBusy(''); }
  }

  async function ask() {
    const text = input.trim();
    if (!text || busy) return;
    const id = sessionId ?? await startNew();
    if (!id) return;
    setBusy('turn'); setErr('');
    setLines(l => [...l, { kind: 'you', id: `you-${Date.now()}`, text }]);
    setInput('');
    let finished = false;
    try {
      const r = await fetch('/api/admin/support-agent/turn', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: id, text }) });
      if (!r.ok || !r.body) {
        const d = await r.json().catch(() => null);
        setErr(d?.error || 'Couldn’t send that. Try again.');
        if (d?.code === 'gone') setSessionId(null);
        finished = true;
        return;
      }
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const raw = buf.slice(0, nl); buf = buf.slice(nl + 1);
          let e: Ev | null = null;
          try { e = JSON.parse(raw) as Ev; } catch { continue; }
          if (e.t === 'end') { finished = e.state !== 'working'; if (finished) ended(e.state ?? ''); }
          else add(e);
        }
      }
    } catch { /* the link dropped: poll below */ }
    finally {
      if (!finished && alive.current) await pollUntilDone(id);
      setBusy('');
    }
  }

  async function del() {
    if (!sessionId || busy) return;
    if (!window.confirm('Delete this conversation at Anthropic? This can’t be undone.')) return;
    setBusy('delete'); setErr('');
    try {
      const r = await fetch('/api/admin/support-agent', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId }) });
      const d = await r.json().catch(() => null);
      if (!r.ok) { setErr(d?.error || 'Couldn’t delete it. Try again.'); return; }
      seen.current = new Set(); setLines([]); setSessionId(null);
    } catch { setErr('Couldn’t delete it. Check your connection.'); }
    finally { setBusy(''); }
  }

  const ready = st?.ready === true;
  return (
    <>
      <AdminSidebar active="agent" />
      <main className={g.main}>
        <div className={g.head}><h1>Support agent</h1></div>
        {loadErr && (
          <div className={`${g.glass} ${s.problem}`} role="alert">
            <span>{loadErr}</span>
            <button type="button" className={g.btn} onClick={load}>Try again</button>
          </div>
        )}
        {!st && !loadErr && <p className={s.muted} role="status">Checking the agent…</p>}
        {st && (
          <section className={`${g.glass} ${s.card}`} aria-label="Support agent">
            <p className={s.note}>{st.note}</p>
            {!ready && (
              <div className={s.problem} role="alert">
                <span>{st.problem || 'Not set up yet.'}</span>
                <button type="button" className={g.btn} onClick={load}>Check again</button>
              </div>
            )}
            {ready && (
              <>
                <div ref={listRef} className={s.list} aria-live="polite">
                  {lines.map(l => (
                    <div key={l.id} className={l.kind === 'you' ? s.you : l.kind === 'tool' ? s.tool : l.kind === 'error' ? s.error : s.agent}>
                      {l.kind === 'agent' ? renderAnswer(l.text) : l.text}
                    </div>
                  ))}
                  {busy === 'turn' && <div className={s.tool} role="status">Working…</div>}
                </div>
                {err && <p className={s.error} role="alert">{err}</p>}
                <form className={s.form} onSubmit={e => { e.preventDefault(); ask(); }}>
                  <textarea value={input} onChange={e => setInput(e.target.value)} maxLength={4000} rows={2} aria-label="Question" disabled={!!busy}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } }} />
                  <button type="submit" className={s.send} disabled={!!busy || !input.trim()}>{busy === 'start' ? 'Starting…' : 'Send'}</button>
                </form>
                <div className={s.foot}>
                  <button type="button" className={g.btn} onClick={() => { seen.current = new Set(); setLines([]); setSessionId(null); setErr(''); }} disabled={!!busy}>New conversation</button>
                  {sessionId && <button type="button" className={`${g.btn} ${s.danger}`} onClick={del} disabled={!!busy}>{busy === 'delete' ? 'Deleting…' : 'Delete this conversation'}</button>}
                </div>
              </>
            )}
          </section>
        )}
      </main>
    </>
  );
}
