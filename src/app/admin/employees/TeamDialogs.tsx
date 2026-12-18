'use client';
// Settings → Team (Cam approved the mockup 2026-11-16): the glass pieces the page opens — the confirm that replaces the
// browser's confirm box (same question, same outcome), the role and area tiles, and Add someone. Built to match My
// profile's useConfirm (PR #416, not on main yet); fold together once both are merged.
// #769 (Cam 2026-12-17): Add someone never shows a password. It shows the setup email the person will
// get, then adds them and sends it; the outcome is said either way, with Send again when the email didn't go.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { stepUpFetch } from '@/lib/step-up-client';
import { ADMIN_AREAS, type AdminArea } from '@/lib/admin-areas';
import g from '../admin-glass.module.css';
import s from './team.module.css';
import { ROLES, toggleArea, addProblem, TEAM_WORDS } from './logic';
import { Scrim } from '@/components/ui/Scrim';

function Portal({ children }: { children: ReactNode }) {
  // Into the admin shell: it carries the --g-* tokens, and a glass card's backdrop-filter would trap a fixed overlay.
  const host = typeof document !== 'undefined' ? (document.querySelector('[data-admin-shell]') ?? document.body) : null;
  return host ? createPortal(children, host) : null;
}

type Ask = { title: string; body: string; ok: string; red: boolean; resolve: (yes: boolean) => void };

/** `const [dialog, ask] = useConfirm()` — render `dialog`; `await ask(...)` is true only on the confirm button. */
export function useConfirm(): [ReactNode, (title: string, body: string, ok: string, red?: boolean) => Promise<boolean>] {
  const [q, setQ] = useState<Ask | null>(null);
  const okRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const ask = useCallback((title: string, body: string, ok: string, red = true) => new Promise<boolean>(resolve => setQ({ title, body, ok, red, resolve })), []);
  const done = useCallback((yes: boolean) => { setQ(cur => { cur?.resolve(yes); return null; }); }, []);
  useEffect(() => {
    if (!q) return;
    const prev = document.activeElement as HTMLElement | null;
    // Focus starts on Cancel, so a held or repeated Enter never lands on the confirm button.
    cancelRef.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); done(false); return; }
      if (e.key === 'Tab') {
        e.preventDefault();
        (document.activeElement === cancelRef.current ? okRef.current : cancelRef.current)?.focus();
      }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); prev?.focus?.(); };
  }, [q, done]);
  const dialog = q ? (
    <Portal>
      <div className={s.ov}>
        <Scrim onDismiss={() => done(false)} />
        <div className={`${g.glass} ${s.modal}`} role="alertdialog" aria-modal="true" aria-labelledby="tm-confirm-t" aria-describedby="tm-confirm-b">
          <h4 id="tm-confirm-t">{q.title}</h4>
          <p id="tm-confirm-b">{q.body}</p>
          <div className={s.line}>
            <button ref={okRef} type="button" className={`${s.btn} ${q.red ? s.solid : s.pri}`} onClick={() => done(true)}>{q.ok}</button>
            <button ref={cancelRef} type="button" className={s.lnk} onClick={() => done(false)}>Cancel</button>
          </div>
        </div>
      </div>
    </Portal>
  ) : null;
  return [dialog, ask];
}

export function RoleTiles({ value, onPick, disabled, label }: { value: string; onPick: (role: string) => void; disabled?: boolean; label: string }) {
  return (
    <div className={s.tiles} role="radiogroup" aria-label={label}>
      {ROLES.map(r => (
        <button key={r.value} type="button" role="radio" aria-checked={value === r.value} className={s.tile} disabled={disabled}
          onClick={() => { if (value !== r.value) onPick(r.value); }}>
          <i aria-hidden="true" /><span><b>{r.label}</b><small>{r.desc}</small></span>
        </button>
      ))}
    </div>
  );
}

export function AreaTiles({ value, onChange, disabled, idPrefix }: { value: AdminArea[]; onChange: (v: AdminArea[]) => void; disabled?: boolean; idPrefix: string }) {
  return (
    <div className={s.areas}>
      {ADMIN_AREAS.map(a => (
        <label key={a.key} htmlFor={`${idPrefix}-${a.key}`} className={s.ck}>
          <input id={`${idPrefix}-${a.key}`} type="checkbox" disabled={disabled} checked={value.includes(a.key)}
            onChange={e => onChange(toggleArea(value, a.key, e.target.checked))} />
          <span><b>{a.label}</b><small>{a.help}</small></span>
        </label>
      ))}
    </div>
  );
}

type Draft = { name: string; email: string; role: string; areas: AdminArea[] };
type Mail = { to: string; toName: string; from: string; subject: string; html: string };
type Added = { id: string; name: string; email: string; sent: boolean };
const JSON_POST = { 'Content-Type': 'application/json' };

/**
 * Add someone (owner only), in three steps: name, email, role and areas (at least one) → the setup email exactly as
 * it will be sent (drawn by the server with the builder the send uses) → "Add and send", then what happened. The add
 * is the same POST through stepUpFetch (step-up and the reason box as before); it answers with no password.
 */
export function AddDialog({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('support');
  const [areas, setAreas] = useState<AdminArea[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState<{ draft: Draft; mail: Mail } | null>(null);
  const [done, setDone] = useState<Added | null>(null);
  const first = useRef<HTMLInputElement>(null);
  const back = useRef<HTMLButtonElement>(null);

  useEffect(() => { first.current?.focus(); }, []);
  // On the email step focus starts on Back, so a held Enter from the form never lands on Add and send.
  useEffect(() => { if (review) back.current?.focus(); }, [review]);
  useEffect(() => {
    // Escape steps back or closes, but never mid-request (the step-up and reason boxes answer Escape too).
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || busy || done) return;
      if (review) { setReview(null); setError(''); } else onClose();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [busy, done, review, onClose]);

  /** Step 1 → 2: check the fields, then ask the server for the email it would send. Nothing is saved or sent. */
  async function toReview(e: React.FormEvent) {
    e.preventDefault();
    const problem = addProblem({ name, email, areas });
    if (problem) { setError(problem); return; }
    const draft: Draft = { name: name.trim(), email: email.trim().toLowerCase(), role, areas };
    setError(''); setBusy(true);
    try {
      const res = await fetch('/api/admin/employees/preview', { method: 'POST', headers: JSON_POST, body: JSON.stringify(draft) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.html !== 'string') { setError(data.error || `Couldn’t show the email (${res.status}). Nobody was added.`); return; }
      setReview({ draft, mail: data as Mail });
    } catch { setError('Network error — nobody was added. Try again.'); }
    finally { setBusy(false); }
  }

  /** Step 2 → 3: add exactly the person the email was drawn for, and send it. */
  async function add() {
    if (!review || busy) return;
    setError(''); setBusy(true);
    try {
      const res = await stepUpFetch('/api/admin/employees', { method: 'POST', headers: JSON_POST, body: JSON.stringify(review.draft) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error || `Couldn’t add them (${res.status}).`); return; }
      setDone({ id: String(data.id), name: review.draft.name, email: review.draft.email, sent: data.emailSent === true });
      onAdded();
    } catch { setError('Network error. Look for them on Team before trying again.'); onAdded(); }
    finally { setBusy(false); }
  }

  /** The email didn't go: send it again (a new link) without leaving the dialog. */
  async function sendAgain() {
    if (!done || busy) return;
    setError(''); setBusy(true);
    try {
      const res = await stepUpFetch('/api/admin/employees', { method: 'PATCH', headers: JSON_POST, body: JSON.stringify({ id: done.id, action: 'setup_email' }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error || `The email still didn’t send (${res.status}).`); return; }
      setDone({ ...done, sent: true });
    } catch { setError('Network error — the email was not sent. Try again.'); }
    finally { setBusy(false); onAdded(); }
  }

  const problem = error && <p className={`${s.msg} ${s.msgBad}`} role="alert">{error}</p>;
  let body: ReactNode;
  if (done) {
    body = (
      <>
        <h4 id="tm-add-t">{TEAM_WORDS.added(done.name)}</h4>
        {done.sent
          ? <p role="status">{TEAM_WORDS.addedSent(done.email)}</p>
          : <p role="alert" className={`${s.msg} ${s.msgBad}`}><span className={`${s.dot} ${s.bad}`} aria-hidden="true" />{TEAM_WORDS.addedNotSent(done.email)}</p>}
        {problem}
        <div className={s.line}>
          {!done.sent && <button type="button" className={s.btn} onClick={sendAgain} disabled={busy}>{busy ? 'Sending…' : 'Send again'}</button>}
          <span className={s.spring} />
          <button type="button" className={`${s.btn} ${s.pri}`} onClick={onClose} disabled={busy} autoFocus>Done</button>
        </div>
      </>
    );
  } else if (review) {
    const m = review.mail;
    body = (
      <>
        <h4 id="tm-add-t">{TEAM_WORDS.reviewTitle(review.draft.name)}</h4>
        <div className={s.mail}>
          <dl className={s.mailhead}>
            <dt>To</dt><dd>{m.toName} · {m.to}</dd>
            <dt>From</dt><dd>GreenReserve · {m.from}</dd>
            <dt>Subject</dt><dd><b>{m.subject}</b></dd>
          </dl>
          {/* The server's own email, drawn in a sandbox: no scripts, nothing it links to runs here. */}
          <iframe title="The setup email" sandbox="" srcDoc={m.html} className={s.frame} />
        </div>
        <p>{TEAM_WORDS.reviewNote}</p>
        {problem}
        <div className={s.line}>
          <button ref={back} type="button" className={s.lnk} onClick={() => { setReview(null); setError(''); }} disabled={busy}>Back</button>
          <span className={s.spring} />
          <button type="button" className={`${s.btn} ${s.pri}`} onClick={add} disabled={busy}>{busy ? 'Adding…' : 'Add and send'}</button>
        </div>
      </>
    );
  } else {
    body = (
      <form onSubmit={toReview} className={s.modalForm} noValidate>
        <h4 id="tm-add-t">Add someone</h4>
        <div className={s.two}>
          <label>Name<input ref={first} className={s.fld} value={name} onChange={e => setName(e.target.value)} maxLength={120} autoComplete="off" /></label>
          <label>Email<input className={s.fld} type="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={200} autoComplete="off" /></label>
        </div>
        <div className={s.lab}>Role</div>
        <RoleTiles value={role} onPick={setRole} disabled={busy} label="Role" />
        <div className={s.lab}>Can open</div>
        <AreaTiles idPrefix="new" value={areas} onChange={setAreas} disabled={busy} />
        {problem}
        <div className={s.line}>
          <button type="button" className={s.lnk} onClick={onClose} disabled={busy}>Cancel</button>
          <span className={s.spring} />
          <button type="submit" className={`${s.btn} ${s.pri}`} disabled={busy}>{busy ? 'One moment…' : 'See the email'}</button>
        </div>
      </form>
    );
  }

  return (
    <Portal>
      <div className={s.ov}>
        {/* A click outside never loses what was typed: on the email step it goes back to the fields, as Escape does. */}
        <Scrim onDismiss={() => { if (done) return; if (review) { setReview(null); setError(''); } else onClose(); }} busy={busy} />
        <div className={`${g.glass} ${s.modal} ${s.wideModal}`} role="dialog" aria-modal="true" aria-labelledby="tm-add-t">
          {body}
        </div>
      </div>
    </Portal>
  );
}
