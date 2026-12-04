'use client';

// One page per course (Cam 2026-12-04): the parts of the page where the work is done.
//   CallGuide      the ONE call guide: the 11-topic agenda (lib/inquiry-call AGENDA) with a note under each topic,
//                  other notes, how it went, the next step. Notes save as you leave a field; logging is once.
//                  Routes: POST /api/admin/outreach/calls/[id] save_notes and log (unchanged).
//   BookCall       a date and time (Eastern) or the Cal.com link. POST /api/admin/course-path schedule_call;
//                  the link is PATCH /api/admin/inquiries calcom_link (unchanged).
//   EmailComposer  the after-call follow-up, drafted by the server from the call; edited here, then sent.
//                  POST /api/admin/course-path send_email.
//   YesAndCreate   They said yes (POST /api/admin/course-path said_yes), then Create course and send setup link
//                  (POST /api/admin/course-setup create_and_send, unchanged).
// Every write is manager+ on its route; this only hides what a login can't do and shows the server's own words.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAdminSession } from '@/lib/admin-session-context';
import { MANAGER_PLUS } from '@/lib/admin-roles';
import { easternToIso } from '@/lib/inquiry-call';
import type { CoursePath as PathData } from '@/lib/course-path-server';
import g from '../../admin-glass.module.css';
import x from '../../onboarding/setup.module.css';
import { Card } from '../../onboarding/SetupCourse';
import { SETUP_API } from '../../setup-v2';
import { api, whenLabel, directionLabel, dateInputToIso, todayInput } from '../shared';
import { EMAIL_SUBJECT_MAX } from '@/lib/course-path';
import { P, RESULT_OPTIONS } from './path-terms';

type Call = PathData['calls'][number];
const PRI = `bg-pine text-white rounded-lg ${x.btn}`;
const Err = ({ children }: { children: React.ReactNode }) => (children ? <p className={`${x.msg} ${x.badc}`} role="alert">{children}</p> : null);

export function CallGuide({ call, canWrite, onDone }: { call: Call; canWrite: boolean; onDone: (m: string) => void }) {
  const [notes, setNotes] = useState<Record<string, string>>(() => Object.fromEntries(call.agenda.map(a => [a.key, a.note])));
  const [other, setOther] = useState(call.notes);
  const [result, setResult] = useState<string>('');
  const [nextStep, setNextStep] = useState('');
  const [when, setWhen] = useState(todayInput(7));
  const [email, setEmail] = useState('');
  const [needEmail, setNeedEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [save, setSave] = useState<{ state: 'idle' | 'saving' | 'saved' | 'error'; msg?: string }>({ state: 'idle' });
  const url = `/api/admin/outreach/calls/${encodeURIComponent(call.id)}`;
  // What's typed but not yet sent. One save runs at a time (the route rewrites the whole notes blob), and a save that
  // finds more waiting when it returns runs again; "Saved" shows only when nothing is waiting. Leaving the page (a link,
  // Back, closing the tab) sends what's waiting with keepalive, so a note is never dropped.
  const dirty = useRef<{ agenda: Record<string, string>; notes?: string }>({ agenda: {} });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef(false);
  const pending = () => Object.keys(dirty.current.agenda).length > 0 || dirty.current.notes !== undefined;
  const body = (d: { agenda: Record<string, string>; notes?: string }) => ({ action: 'save_notes', agendaNotes: d.agenda, ...(d.notes !== undefined ? { notes: d.notes } : {}) });
  const flush = useCallback(async () => {
    if (running.current || !pending()) return;
    running.current = true;
    const d = dirty.current; dirty.current = { agenda: {} };
    setSave({ state: 'saving' });
    const res = await api(url, { method: 'POST', body: body(d) });
    running.current = false;
    if (!res.ok) {
      dirty.current = { agenda: { ...d.agenda, ...dirty.current.agenda }, notes: dirty.current.notes ?? d.notes };
      setSave({ state: 'error', msg: res.error });
      return;
    }
    if (pending()) { flush(); return; }
    setSave({ state: 'saved' });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
  const queue = () => { if (timer.current) clearTimeout(timer.current); setSave(v => (v.state === 'saved' ? { state: 'idle' } : v)); timer.current = setTimeout(flush, 1000); };
  useEffect(() => {
    const leave = () => {
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      if (!pending()) return;
      const d = dirty.current; dirty.current = { agenda: {} };
      try { fetch(url, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body(d)) }); } catch { /* the tab is closing */ }
    };
    window.addEventListener('pagehide', leave);
    return () => { window.removeEventListener('pagehide', leave); leave(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
  const editNote = (key: string, v: string) => { setNotes(n => ({ ...n, [key]: v })); dirty.current.agenda[key] = v; queue(); };
  const editOther = (v: string) => { setOther(v); dirty.current.notes = v; queue(); };
  const log = async () => {
    setBusy(true); setErr('');
    // The log carries every note, so nothing typed a moment ago is waiting behind it.
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    dirty.current = { agenda: {} };
    const dated = result === 'follow_up' || result === 'no_answer';
    const r = await api<{ result: string; handoff: { ok: boolean; error?: string } | null }>(url, { method: 'POST', body: {
      action: 'log', result, nextStep, agendaNotes: notes, notes: other,
      ...(dated && when ? { followUpAt: dateInputToIso(when) } : {}), ...(result === 'not_now' && when ? { recheckAt: dateInputToIso(when) } : {}),
      ...(needEmail ? { email: email.trim() } : {}),
    } });
    setBusy(false);
    if (!r.ok) { if (r.body.code === 'email_needed') setNeedEmail(true); setErr(r.error); return; }
    if (r.data.handoff && !r.data.handoff.ok) { setErr(r.data.handoff.error ?? ''); }
    onDone('Call logged.');
  };

  return (
    <Card title={call.upcoming ? 'Call guide' : 'The call'} sum={<span>{[whenLabel(call.scheduledAt), `${call.durationMin} min`, directionLabel(call.direction), call.phone].filter(Boolean).join(' · ')}</span>}
      foot={call.upcoming && (call.joinUrl || call.calcom) ? <>
        {call.joinUrl && <a className={x.ghost} href={call.joinUrl} target="_blank" rel="noopener noreferrer">Join the call</a>}
        {call.calcom && <a className={x.lnk} href={call.calcom.reschedule} target="_blank" rel="noopener noreferrer">Reschedule or cancel on Cal.com</a>}
      </> : undefined}>
      <p className={`${x.msg} ${x.muted}`}>{call.upcoming ? P.guideLead : P.guideLogged}{save.state === 'saving' ? ' · Saving…' : save.state === 'saved' ? <> · <span className={x.okc}>Saved</span></> : save.state === 'error' ? <> · <span className={x.badc} role="alert">Not saved: {save.msg}</span></> : null}</p>
      {call.agenda.map(a => (
        <label key={a.key} className={x.topic}>
          <b>{a.label}</b>
          <textarea rows={1} value={notes[a.key] ?? ''} disabled={!canWrite} aria-label={`Notes for ${a.short}`}
            onChange={e => editNote(a.key, e.target.value)} onBlur={flush} />
        </label>
      ))}
      <label className={x.topic}>
        <b>Other notes</b>
        <textarea rows={2} value={other} disabled={!canWrite} aria-label="Other notes" onChange={e => editOther(e.target.value)} onBlur={flush} />
      </label>
      {call.upcoming && canWrite && (
        <div className={x.form} style={{ borderTop: '1px solid var(--g-line)', paddingTop: 14 }}>
          <div className={x.f}><span>How it went</span>
            <div className={x.opts}>{RESULT_OPTIONS.map(o => <button key={o.key} type="button" aria-pressed={result === o.key} onClick={() => setResult(o.key)}>{o.label}</button>)}</div>
          </div>
          {result && result !== 'said_yes' && (
            <div className={x.two}>
              <label className={x.f}>Next step<input type="text" value={nextStep} maxLength={300} onChange={e => setNextStep(e.target.value)} /></label>
              <label className={x.f}>{result === 'not_now' ? 'Recheck on' : 'Follow up on'}<input type="date" value={when} onChange={e => setWhen(e.target.value)} /></label>
            </div>
          )}
          {needEmail && <label className={x.f}>{P.emailNeeded}<input type="email" value={email} onChange={e => setEmail(e.target.value)} /></label>}
          <div className={x.acts}>
            <button type="button" className={PRI} disabled={!result || busy || !call.due} onClick={log}>{busy ? 'Saving…' : 'Log the call'}</button>
            {!call.due && <span className={x.note}>{P.guideNotYet}</span>}
          </div>
        </div>
      )}
      <Err>{err}</Err>
    </Card>
  );
}

export function BookCall({ inquiryId, hasEmail, title, onDone }: { inquiryId: string; hasEmail: boolean; title: string; onDone: (m: string) => void }) {
  const [date, setDate] = useState(todayInput(1));
  const [time, setTime] = useState('10:00');
  const [len, setLen] = useState('30');
  const [dir, setDir] = useState('we_call');
  const [confirm, setConfirm] = useState(hasEmail);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  const book = async () => {
    const scheduledAt = easternToIso(date, time);
    if (!scheduledAt) { setErr('Pick a date and time for the call.'); return; }
    setBusy(true); setErr('');
    const r = await api<{ emailSent: boolean | null; emailError: string | null }>('/api/admin/course-path', { method: 'POST', body: { action: 'schedule_call', inquiryId, scheduledAt, durationMin: Number(len), direction: dir, emailContact: confirm && hasEmail } });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    onDone(P.booked(r.data.emailSent, r.data.emailError));
  };
  const calcom = async () => {
    setErr('');
    const r = await api<{ url: string }>('/api/admin/inquiries', { method: 'PATCH', body: { id: inquiryId, action: 'calcom_link' } });
    if (!r.ok) { setErr(r.error); return; }
    setLink(r.data.url);
    try { await navigator.clipboard.writeText(r.data.url); setCopied(true); } catch { setCopied(false); }
  };
  return (
    <Card title={title}>
      <p className={`${x.msg} ${x.muted}`}>{P.bookLead}</p>
      <div className={x.form}>
        <div className={x.two}>
          <label className={x.f}>Date<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
          <label className={x.f}>Time (Eastern)<input type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
          <label className={x.f}>Length<select value={len} onChange={e => setLen(e.target.value)}>{['15', '30', '45', '60'].map(m => <option key={m} value={m}>{m} min</option>)}</select></label>
          <label className={x.f}>Who calls<select value={dir} onChange={e => setDir(e.target.value)}><option value="we_call">I call them</option><option value="they_call">They call me</option></select></label>
        </div>
        {hasEmail && <label className="flex items-center gap-2 text-[13px] text-ink"><input type="checkbox" checked={confirm} onChange={e => setConfirm(e.target.checked)} />{P.bookConfirm}</label>}
        <div className={x.acts}>
          <button type="button" className={PRI} disabled={busy} onClick={book}>{busy ? 'Booking…' : 'Book the call'}</button>
          <button type="button" className={x.lnk} onClick={calcom}>Copy the Cal.com link</button>
        </div>
        {link && <label className={x.f}>{copied ? P.calcomCopied : 'Cal.com link'}<input type="text" readOnly value={link} onFocus={e => e.target.select()} /></label>}
      </div>
      <Err>{err}</Err>
    </Card>
  );
}

export function EmailComposer({ inquiryId, callId, to, draft, title, lead, onSent }: { inquiryId: string; callId: string | null; to: string; draft: { subject: string; body: string }; title: string; lead: string; onSent: (m: string) => void }) {
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // A new draft (the next call was booked, so its time is in it now) replaces the text only while it is untouched.
  const [touched, setTouched] = useState(false);
  useEffect(() => { if (!touched) { setSubject(draft.subject); setBody(draft.body); } }, [draft.subject, draft.body, touched]);
  const send = async () => {
    setBusy(true); setErr('');
    const r = await api<{ sentTo: string }>('/api/admin/course-path', { method: 'POST', body: { action: 'send_email', inquiryId, subject, body, ...(callId ? { callId } : {}) } });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    setTouched(false);
    onSent(P.emailSent(r.data.sentTo));
  };
  return (
    <Card title={title} sum={to ? <span>To {to}</span> : undefined}>
      <p className={`${x.msg} ${x.muted}`}>{to ? lead : P.emailNoAddress}</p>
      <div className={x.form}>
        <label className={x.f}>Subject<input type="text" value={subject} maxLength={EMAIL_SUBJECT_MAX} onChange={e => { setTouched(true); setSubject(e.target.value); }} /></label>
        <label className={x.f}>Email<textarea rows={12} value={body} onChange={e => { setTouched(true); setBody(e.target.value); }} /></label>
        <div className={x.acts}><button type="button" className={PRI} disabled={busy || !to || !subject.trim() || !body.trim()} onClick={send}>{busy ? 'Sending…' : 'Send'}</button></div>
      </div>
      <Err>{err}</Err>
    </Card>
  );
}

/** They said yes (a button, when no call said so), then the one action that makes the course and emails the link. */
export function YesAndCreate({ path, saidYes, onDone }: { path: PathData; saidYes: boolean; onDone: (m: string) => void }) {
  const session = useAdminSession();
  const manager = MANAGER_PLUS.includes(session.role);
  const canCreate = manager && session.areas.includes('pipeline') && session.areas.includes('courses');
  const c = path.brief?.course;
  const [form, setForm] = useState({ courseName: path.name, city: c?.city ?? '', state: c?.state ?? '', ownerName: path.owner?.name ?? '', ownerEmail: path.owner?.email ?? '' });
  const [email, setEmail] = useState('');
  const [needEmail, setNeedEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const id = path.id!;
  const yes = async () => {
    setBusy(true); setErr('');
    const r = await api('/api/admin/course-path', { method: 'POST', body: { action: 'said_yes', inquiryId: id, ...(needEmail ? { email: email.trim() } : {}) } });
    setBusy(false);
    if (!r.ok) { if (r.body.code === 'email_needed') setNeedEmail(true); setErr(r.error); return; }
    onDone('Marked: they said yes.');
  };
  const create = async () => {
    setBusy(true); setErr('');
    const r = await api<{ courseId: string; emailSent?: boolean; emailError?: string | null; sentTo?: string }>(SETUP_API, { method: 'POST', body: { action: 'create_and_send', inquiryId: id, ...form } });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    onDone(r.data.emailSent === false ? P.createdNoEmail(r.data.emailError ?? 'unknown error') : `Course created. Setup link sent to ${r.data.sentTo ?? form.ownerEmail}.`);
  };
  if (!manager) return null;
  if (!saidYes) {
    return (
      <section className={`${g.glass} ${x.card} ${x.now}`} aria-label="Said yes">
        <p className={x.nowline}>When they say yes, mark it here. Creating the course comes next.</p>
        <div className={x.pha}>
          {needEmail && <input type="email" aria-label={P.emailNeeded} value={email} onChange={e => setEmail(e.target.value)} />}
          <button type="button" className={`${x.ghost} ${x.lg}`} disabled={busy} onClick={yes}>They said yes</button>
        </div>
        <Err>{err}</Err>
      </section>
    );
  }
  const F: [keyof typeof form, string, string][] = [['courseName', 'Course name', 'text'], ['city', 'Town', 'text'], ['state', 'State', 'text'], ['ownerName', 'Owner name', 'text'], ['ownerEmail', 'Owner email', 'email']];
  return (
    <Card title="Create course and send setup link">
      <p className={`${x.msg} ${x.muted}`}>{canCreate ? P.yesLead : P.yesNeedsAreas}</p>
      {canCreate && (
        <div className={x.form}>
          <div className={x.two}>{F.map(([k, label, type]) => <label key={k} className={x.f}>{label}<input type={type} value={form[k]} disabled={busy} maxLength={k === 'ownerEmail' ? 200 : 120} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} /></label>)}</div>
          <div className={x.acts}><button type="button" className={PRI} disabled={busy || F.some(([k]) => !form[k].trim())} onClick={create}>{busy ? 'Creating…' : 'Create and send'}</button></div>
        </div>
      )}
      <Err>{err}</Err>
    </Card>
  );
}
