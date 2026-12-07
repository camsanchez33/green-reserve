'use client';

// The structured call form (Cam 2026-12-07: "the call form for when they first do the call should be a lot more
// structured and better for the admin"). The page's ONE call guide, run from top to bottom:
//   Layout (Cam 2026-12-07): a sticky section list (top bar on a phone), each topic its own card, Enter to the next field.
//   Before the call   the brief, compact: who and their role, the course, town, website, what they wrote, the
//                     Cal.com booking.
//   During the call   the approved 11-topic agenda (lib/inquiry-call AGENDA, in order). Each topic: a tick when
//                     covered, a few quick fields (lib/call-form TOPIC_FIELDS: chips, picks, short inputs) and one
//                     short note. Every field is optional. A draft saves as you go, so nothing is lost mid-call.
//   Outcome           how it went, with the next step that result needs, then Log the call.
// CallSummary is the logged call read back, topic by topic.
// Routes: POST /api/admin/course-path save_call (the autosave) and log_call (manager+, pipeline area). This only
// hides what a login can't do; what a login below support may read is decided by the server (lib/call-form redactForm).
import { useCallback, useEffect, useRef, useState } from 'react';
import { easternToIso } from '@/lib/inquiry-call';
import { BOOKING_NOTE_AUTHOR } from '@/lib/calcom-answers';
import { ADMIN_EMAIL } from '@/lib/contact';
import { StatusDot } from '@/components/ui/StatusDot';
import type { CoursePath as PathData } from '@/lib/course-path-server';
import { FORM_TOPICS, FORM_RESULTS, NOT_FIT_REASONS, RECHECK_REASON, DAY_LABELS, FORM_TEXT_MAX, type FormField, type FormValue, type FormResult } from '@/lib/call-form';
import x from '../../onboarding/setup.module.css';
import { Card, Row } from '../../onboarding/SetupCourse';
import { api, whenLabel, directionLabel, dateInputToIso, todayInput } from '../shared';
import { P } from './path-terms';
import g from '../../admin-glass.module.css';
import c from './call-form.module.css';

type Call = PathData['calls'][number];
type Fields = Record<string, Record<string, FormValue>>;
type Dirty = { topics: Record<string, { covered?: boolean; fields?: Record<string, FormValue | null> }>; agendaNotes: Record<string, string>; notes?: string };
const PRI = `bg-pine text-white rounded-lg ${x.btn}`;
const API = '/api/admin/course-path';
const site = (w: string) => (/^https?:/.test(w) ? w : `https://${w}`);
const noDirt = (): Dirty => ({ topics: {}, agendaNotes: {} });
const hasDirt = (d: Dirty) => Object.keys(d.topics).length > 0 || Object.keys(d.agendaNotes).length > 0 || d.notes !== undefined;
/** What failed to save, under what was changed since: the newer change wins. */
function mergeDirt(old: Dirty, now: Dirty): Dirty {
  const topics = { ...old.topics };
  for (const [k, t] of Object.entries(now.topics)) topics[k] = { ...topics[k], ...t, fields: { ...topics[k]?.fields, ...t.fields } };
  return { topics, agendaNotes: { ...old.agendaNotes, ...now.agendaNotes }, notes: now.notes ?? old.notes };
}

/** A typed amount or count: kept as typed while it is being typed, sent when it reads as a value. */
function Typed({ f, value, disabled, onSet }: { f: FormField; value: FormValue | undefined; disabled: boolean; onSet: (v: FormValue | null) => void }) {
  const isMoney = f.type === 'money';
  const [raw, setRaw] = useState(() => (typeof value === 'number' ? (isMoney ? String(value / 100) : String(value)) : ''));
  const change = (v: string) => {
    setRaw(v);
    const t = v.replace(/[$,\s]/g, '');
    if (!t) { onSet(null); return; }
    if (isMoney ? /^\d{1,5}(\.\d{1,2})?$/.test(t) : /^\d{1,6}$/.test(t)) onSet(isMoney ? Math.round(Number(t) * 100) : Number(t));
  };
  const input = <input type="text" inputMode={isMoney ? 'decimal' : 'numeric'} value={raw} disabled={disabled} maxLength={9} onChange={e => change(e.target.value)} />;
  return <label className={c.fl}>{f.label}{isMoney ? <span className={c.money}><span aria-hidden="true">$</span>{input}</span> : input}</label>;
}

function Field({ f, value, disabled, onSet, onBlur }: { f: FormField; value: FormValue | undefined; disabled: boolean; onSet: (v: FormValue | null) => void; onBlur: () => void }) {
  if (f.type === 'money' || f.type === 'int') return <Typed f={f} value={value} disabled={disabled} onSet={onSet} />;
  if (f.type === 'time' || f.type === 'date') return <label className={c.fl}>{f.label}<input type={f.type} value={typeof value === 'string' ? value : ''} disabled={disabled} onChange={e => onSet(e.target.value || null)} /></label>;
  if (f.type === 'text') return <label className={`${c.fl} ${c.two}`}>{f.label}<input type="text" value={typeof value === 'string' ? value : ''} disabled={disabled} maxLength={FORM_TEXT_MAX} onChange={e => onSet(e.target.value || null)} onBlur={onBlur} /></label>;
  const opts = f.options ?? [];
  if (f.type === 'pick' && opts.length > 6) {
    return <label className={c.fl}>{f.label}<select value={typeof value === 'string' ? value : ''} disabled={disabled} onChange={e => onSet(e.target.value || null)}><option value="">Not asked</option>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
  }
  // Chips: yes or no, one of a few, or several. Pressing the one that is on turns it off.
  const many = f.type === 'chips' || f.type === 'days';
  const list: [string | number | boolean, string][] = f.type === 'yn' ? [[true, 'Yes'], [false, 'No']] : f.type === 'days' ? DAY_LABELS.map((d, i) => [i, d]) : opts.map(([v, l]) => [v, f.unit ? `${l} ${f.unit}` : l]);
  const on = (v: string | number | boolean) => (many ? Array.isArray(value) && (value as (string | number)[]).includes(v as string | number) : value === v);
  const press = (v: string | number | boolean) => {
    if (!many) { onSet(value === v ? null : v as FormValue); return; }
    const cur = Array.isArray(value) ? value as (string | number)[] : [];
    const next = cur.includes(v as string | number) ? cur.filter(i => i !== v) : [...cur, v as string | number];
    onSet(next.length ? next as FormValue : null);
  };
  return (
    <div className={`${c.fl} ${many || opts.length > 3 ? c.span : f.type === 'pick' ? c.two : ''}`}>
      <span>{f.label}</span>
      <div className={c.chips} role="group" aria-label={f.label}>
        {list.map(([v, l]) => <button key={String(v)} type="button" aria-pressed={on(v)} disabled={disabled} onClick={() => press(v)}>{l}</button>)}
      </div>
    </div>
  );
}

function Before({ path, call }: { path: PathData; call: Call }) {
  const b = path.brief;
  if (!b) return null;
  const who = b.contacts[0];
  const booking = path.notes?.list.find(n => n.authorName === BOOKING_NOTE_AUTHOR)?.body;
  const known = [b.course.currentBookingMethod ? `Books by ${b.course.currentBookingMethod}` : '', b.course.greenFeeRange ? `Rates ${b.course.greenFeeRange}` : ''].filter(Boolean).join(' · ');
  return (
    <dl className={c.brief}>
      <div><dt>Who</dt><dd>{[call.attendee || who?.name, who?.role].filter(Boolean).join(' · ') || 'Not known'}{who?.decides ? <small> · decides</small> : null}</dd></div>
      <div><dt>Course</dt><dd>{[path.name, path.town || null, b.course.kind || null].filter(Boolean).join(' · ')}</dd></div>
      <div><dt>Website</dt><dd>{b.course.website ? <a href={site(b.course.website)} target="_blank" rel="noopener noreferrer">{b.course.website}</a> : 'Not known'}</dd></div>
      <div><dt>Known</dt><dd>{known || 'Nothing yet'}</dd></div>
      <div className={c.wide}><dt>They wrote</dt><dd className={c.quote}>{path.seesContact ? b.wrote ?? P.wroteNothing : P.wroteNeedsRole}</dd></div>
      {(call.bookedByCourse || booking) && <div className={c.wide}><dt>Cal.com</dt><dd className={c.quote}>{call.bookedByCourse ? 'They booked this time.' : ''}{booking ? ` ${booking}` : ''}</dd></div>}
    </dl>
  );
}

export function CallForm({ path, call, canWrite, onDone }: { path: PathData; call: Call; canWrite: boolean; onDone: (m: string) => void }) {
  const inquiryId = path.id!;
  const [fields, setFields] = useState<Fields>(() => Object.fromEntries(FORM_TOPICS.map(t => [t.key, { ...(call.form.topics[t.key]?.fields ?? {}) }])));
  const [covered, setCovered] = useState<Record<string, boolean>>(() => Object.fromEntries(FORM_TOPICS.map(t => [t.key, !!call.form.topics[t.key]?.covered])));
  const [notes, setNotes] = useState<Record<string, string>>(() => Object.fromEntries(call.agenda.map(a => [a.key, a.note])));
  const [other, setOther] = useState(call.notes);
  const [result, setResult] = useState<FormResult | ''>(call.form.outcome.result ?? '');
  const [reason, setReason] = useState(call.form.outcome.reason ?? '');
  const [reasonNote, setReasonNote] = useState(call.form.outcome.reasonNote ?? '');
  const [nextStep, setNextStep] = useState('');
  const [day, setDay] = useState(todayInput(7));
  const [time, setTime] = useState('10:00');
  const [len, setLen] = useState('30');
  const [dir, setDir] = useState('we_call');
  const [email, setEmail] = useState('');
  const [needEmail, setNeedEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [save, setSave] = useState<{ state: 'idle' | 'saving' | 'saved' | 'error'; msg?: string }>({ state: 'idle' });

  // What's changed but not yet sent. One save runs at a time (the server merges under the call's row lock), and a save
  // that finds more waiting when it returns runs again; "Saved" shows only when nothing is waiting. A save that fails
  // keeps what it carried and tries again. Leaving the page (a link, Back, closing the tab) sends what's waiting with
  // keepalive, so nothing typed mid-call is dropped.
  const dirty = useRef<Dirty>(noDirt());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef(false);
  const inFlight = useRef<Promise<void> | null>(null);
  const pending = () => hasDirt(dirty.current);
  const body = useCallback((d: Dirty) => ({ action: 'save_call', inquiryId, callId: call.id, patch: { topics: d.topics }, agendaNotes: d.agendaNotes, ...(d.notes !== undefined ? { notes: d.notes } : {}) }), [inquiryId, call.id]);
  const flush = useCallback(async () => {
    if (running.current || !pending()) return;
    running.current = true;
    let landed = () => {};
    inFlight.current = new Promise<void>(r => { landed = r; });
    const d = dirty.current; dirty.current = noDirt();
    setSave({ state: 'saving' });
    const res = await api(API, { method: 'POST', body: body(d) });
    running.current = false; inFlight.current = null; landed();
    if (!res.ok) {
      dirty.current = mergeDirt(d, dirty.current);
      setSave({ state: 'error', msg: res.error });
      // A dropped connection mid-call: try again shortly. A refusal (4xx) would only be refused again.
      if (res.status === 0 || res.status >= 500) { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(flush, 5000); }
      return;
    }
    if (pending()) { flush(); return; }
    setSave({ state: 'saved' });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body]);
  const queue = () => { if (timer.current) clearTimeout(timer.current); setSave(v => (v.state === 'saved' ? { state: 'idle' } : v)); timer.current = setTimeout(flush, 1000); };
  useEffect(() => {
    const leave = () => {
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      if (!pending()) return;
      const d = dirty.current; dirty.current = noDirt();
      try { fetch(API, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body(d)) }); } catch { /* the tab is closing */ }
    };
    window.addEventListener('pagehide', leave);
    return () => { window.removeEventListener('pagehide', leave); leave(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body]);

  const tick = (key: string, v: boolean) => { setCovered(m => ({ ...m, [key]: v })); dirty.current.topics[key] = { ...dirty.current.topics[key], covered: v }; queue(); };
  const setField = (key: string, fk: string, v: FormValue | null) => {
    setFields(m => { const t = { ...m[key] }; if (v === null) delete t[fk]; else t[fk] = v; return { ...m, [key]: t }; });
    const d = dirty.current.topics[key] ?? {};
    // An answer under a topic means it was covered: the tick follows the first one.
    const auto = v !== null && !covered[key];
    if (auto) setCovered(m => ({ ...m, [key]: true }));
    dirty.current.topics[key] = { ...d, ...(auto ? { covered: true } : {}), fields: { ...d.fields, [fk]: v } };
    queue();
  };
  const editNote = (key: string, v: string) => {
    setNotes(n => ({ ...n, [key]: v })); dirty.current.agendaNotes[key] = v;
    if (v.trim() && !covered[key]) { setCovered(m => ({ ...m, [key]: true })); dirty.current.topics[key] = { ...dirty.current.topics[key], covered: true }; }
    queue();
  };
  const editOther = (v: string) => { setOther(v); dirty.current.notes = v; queue(); };

  const nextCallAt = result === 'follow_up_call' ? easternToIso(day, time) : null;
  const missing = !result ? 'Pick how it went.' : result === 'follow_up_call' && !nextCallAt ? 'Pick the follow-up call’s date and time.' : result === 'thinking' && !day ? 'Pick the day to check back.' : result === 'not_a_fit' && !reason ? 'Pick why it isn’t a fit.' : '';
  const log = async () => {
    setBusy(true); setErr('');
    // No autosave may land after the log with older values: the one waiting is cancelled, the one already on its way
    // is waited for. The log then carries the whole form, so nothing set a moment ago is left behind it.
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (inFlight.current) await inFlight.current;
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const unsent = dirty.current; dirty.current = noDirt();
    const topics = Object.fromEntries(FORM_TOPICS.map(t => [t.key, { covered: !!covered[t.key], fields: Object.fromEntries(t.fields.map(f => [f.key, fields[t.key]?.[f.key] ?? null])) }]));
    const r = await api<{ handoff: { ok: boolean; error?: string } | null; next: { ok: boolean; error?: string } | null; summary: { sent: boolean; error?: string } }>(API, { method: 'POST', body: {
      action: 'log_call', inquiryId, callId: call.id, result, nextStep, patch: { topics }, agendaNotes: notes, notes: other,
      ...(result === 'follow_up_call' ? { nextCallAt, nextCallMin: Number(len), nextCallDirection: dir } : {}),
      ...(result === 'thinking' ? { checkBackAt: dateInputToIso(day) } : {}),
      ...(result === 'not_a_fit' ? { reason, reasonNote, ...(reason === RECHECK_REASON && day ? { recheckAt: dateInputToIso(day) } : {}) } : {}),
      ...(result === 'no_answer' && day ? { tryAgainAt: dateInputToIso(day) } : {}),
      ...(needEmail ? { email: email.trim() } : {}),
    } });
    setBusy(false);
    if (!r.ok) {
      // Refused or not reached: what was waiting to save is put back and saved as a draft, so nothing is lost.
      dirty.current = mergeDirt(unsent, dirty.current);
      if (pending()) queue();
      if (r.body.code === 'email_needed') setNeedEmail(true);
      setErr(r.error); return;
    }
    const snag = r.data.handoff && !r.data.handoff.ok ? r.data.handoff.error : r.data.next && !r.data.next.ok ? `The next call wasn’t booked (${r.data.next.error}).` : '';
    const mail = r.data.summary.sent ? '' : ` The summary email didn’t send (${r.data.summary.error ?? 'unknown error'}).`;
    onDone((snag ? `Call logged. ${snag}` : r.data.next?.ok ? 'Call logged. Next call booked.' : 'Call logged.') + mail);
  };

  const done = FORM_TOPICS.filter(t => covered[t.key]).length;
  const dateWord = result === 'thinking' ? 'Check back on' : result === 'not_a_fit' ? 'Recheck on' : result === 'no_answer' ? 'Try again on' : 'Date';
  const showDate = result === 'follow_up_call' || result === 'thinking' || result === 'no_answer' || (result === 'not_a_fit' && reason === RECHECK_REASON);

  // Layout only: the section list (sticky left column, top bar on a phone), the current section as you scroll, Enter to
  // the next field, and Next topic. None of it touches the form's values or the save.
  const form = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState('before');
  const sections: { id: string; name: string; done: boolean | null }[] = [
    { id: 'before', name: 'Before the call', done: null },
    ...FORM_TOPICS.map(t => ({ id: t.key, name: t.short, done: !!covered[t.key] })),
    ...(canWrite ? [{ id: 'outcome', name: 'Outcome', done: !!result }] : []),
  ];
  useEffect(() => {
    const root = form.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const seen = new Set<string>();
    const order = Array.from(root.querySelectorAll<HTMLElement>('[data-sec]'));
    const io = new IntersectionObserver(es => {
      for (const e of es) { const id = (e.target as HTMLElement).dataset.sec!; if (e.isIntersecting) seen.add(id); else seen.delete(id); }
      const first = order.find(el => seen.has(el.dataset.sec!));
      if (first) setActive(first.dataset.sec!);
    }, { rootMargin: '-110px 0px -55% 0px' });
    order.forEach(el => io.observe(el));
    return () => io.disconnect();
  }, [canWrite]);
  const jump = (id: string) => {
    setActive(id);
    const el = document.getElementById(`cf-${id}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  // Fields in reading order: inputs, selects, notes, and the first chip of each group. Enter on a field goes to the next.
  const stops = () => Array.from(form.current?.querySelectorAll<HTMLElement>('input:not([type="checkbox"]):not(:disabled), select:not(:disabled), textarea:not(:disabled), [role="group"] > button:first-child:not(:disabled)') ?? []);
  const onEnter = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    if (e.key !== 'Enter' || e.shiftKey || (t.tagName !== 'INPUT' && t.tagName !== 'SELECT')) return;
    if ((t as HTMLInputElement).type === 'checkbox') return;
    const all = stops();
    const i = all.indexOf(t);
    if (i < 0 || i === all.length - 1) return;
    e.preventDefault();
    all[i + 1].focus();
  };
  const nextTopic = (i: number) => {
    const id = i + 1 < FORM_TOPICS.length ? FORM_TOPICS[i + 1].key : canWrite ? 'outcome' : null;
    if (!id) return;
    jump(id);
    const first = document.getElementById(`cf-${id}`)?.querySelector<HTMLElement>('input:not([type="checkbox"]):not(:disabled), select:not(:disabled), textarea:not(:disabled), [role="group"] > button:first-child:not(:disabled)');
    first?.focus({ preventScroll: true });
  };

  return (
    <div className={c.wrap}>
      <Card title="Call guide" sum={<span>{[whenLabel(call.scheduledAt), `${call.durationMin} min`, directionLabel(call.direction), call.phone].filter(Boolean).join(' · ')}</span>}
        foot={call.joinUrl || call.calcom ? <>
          {call.joinUrl && <a className={x.ghost} href={call.joinUrl} target="_blank" rel="noopener noreferrer">Join the call</a>}
          {call.calcom && <a className={x.lnk} href={call.calcom.reschedule} target="_blank" rel="noopener noreferrer">Reschedule or cancel on Cal.com</a>}
        </> : undefined}>
        <div className={c.prog}>
          <span>{done} of {FORM_TOPICS.length} topics covered</span>
          <span className={c.bar} aria-hidden="true"><i style={{ width: `${(done / FORM_TOPICS.length) * 100}%` }} /></span>
          <span aria-live="polite">{save.state === 'saving' ? 'Saving…' : save.state === 'saved' ? <span className={x.okc}>Draft saved</span> : save.state === 'error' ? <span className={x.badc} role="alert">Not saved: {save.msg}</span> : null}</span>
        </div>
      </Card>
      <div className={c.body}>
        <nav className={c.nav} aria-label="Call sections">
          {sections.map(sec => (
            <button key={sec.id} type="button" className={c.navb} aria-current={active === sec.id ? 'true' : undefined} onClick={() => jump(sec.id)}>
              <span className={c.mark} data-done={sec.done ? 'yes' : 'no'} role="img" aria-label={sec.done === null ? '' : sec.done ? 'Done' : 'Not done'} />
              <span>{sec.name}</span>
            </button>
          ))}
        </nav>
        <div className={c.main} ref={form} onKeyDown={onEnter}>
          <section id="cf-before" data-sec="before" className={`${g.glass} ${c.sec}`} aria-label="Before the call">
            <div className={x.chd}><h2>Before the call</h2></div>
            <Before path={path} call={call} />
          </section>
          {FORM_TOPICS.map((t, i) => (
            <section key={t.key} id={`cf-${t.key}`} data-sec={t.key} className={`${g.glass} ${c.sec}`} aria-label={t.short}>
              <fieldset className={c.topic} disabled={!canWrite}>
                <legend className="sr-only">{t.short}</legend>
                <div className={c.th}>
                  <h2>{t.short}</h2>
                  <label className={c.tick}><input type="checkbox" checked={!!covered[t.key]} onChange={e => tick(t.key, e.target.checked)} />Covered</label>
                </div>
                <p className={c.ask}>{t.label}</p>
                <div className={c.grid}>{t.fields.map(f => <Field key={f.key} f={f} value={fields[t.key]?.[f.key]} disabled={!canWrite} onSet={v => setField(t.key, f.key, v)} onBlur={flush} />)}</div>
                <label className={c.nt}>Note<input type="text" value={notes[t.key] ?? ''} maxLength={4000} aria-label={`Note for ${t.short}`} onChange={e => editNote(t.key, e.target.value)} onBlur={flush} /></label>
                {(i + 1 < FORM_TOPICS.length || canWrite) && <div className={c.nx}><button type="button" className={x.ghost} onClick={() => nextTopic(i)}>Next topic</button></div>}
              </fieldset>
            </section>
          ))}
          <section className={`${g.glass} ${c.sec}`} aria-label="Other notes">
            <fieldset className={c.topic} disabled={!canWrite}>
              <legend className="sr-only">Other notes</legend>
              <label className={c.fl}>Other notes<textarea rows={2} value={other} aria-label="Other notes" onChange={e => editOther(e.target.value)} onBlur={flush} /></label>
            </fieldset>
          </section>
          {canWrite && <section id="cf-outcome" data-sec="outcome" className={`${g.glass} ${c.sec}`} aria-label="Outcome">
            <div className={x.chd}><h2>Outcome</h2></div>
            <div className={c.out}>
              <div className={c.chips} role="group" aria-label="How it went">{FORM_RESULTS.map(o => <button key={o.key} type="button" aria-pressed={result === o.key} onClick={() => setResult(o.key)}>{o.label}</button>)}</div>
              {result === 'not_a_fit' && (
                <div className={x.two}>
                  <label className={x.f}>Why<select value={reason} onChange={e => setReason(e.target.value)}><option value="">Pick a reason</option>{NOT_FIT_REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                  <label className={x.f}>In a few words<input type="text" value={reasonNote} maxLength={FORM_TEXT_MAX} onChange={e => setReasonNote(e.target.value)} /></label>
                </div>
              )}
              {result && result !== 'said_yes' && (
                <div className={x.two}>
                  {showDate && <label className={x.f}>{dateWord}<input type="date" value={day} onChange={e => setDay(e.target.value)} /></label>}
                  {result === 'follow_up_call' && <>
                    <label className={x.f}>Time (Eastern)<input type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
                    <label className={x.f}>Length<select value={len} onChange={e => setLen(e.target.value)}>{['15', '30', '45', '60'].map(m => <option key={m} value={m}>{m} min</option>)}</select></label>
                    <label className={x.f}>Who calls<select value={dir} onChange={e => setDir(e.target.value)}><option value="we_call">I call them</option><option value="they_call">They call me</option></select></label>
                  </>}
                  <label className={x.f}>Next step<input type="text" value={nextStep} maxLength={300} onChange={e => setNextStep(e.target.value)} /></label>
                </div>
              )}
              {needEmail && <label className={x.f}>{P.emailNeeded}<input type="email" value={email} onChange={e => setEmail(e.target.value)} /></label>}
              <div className={x.acts}>
                <button type="button" className={PRI} disabled={!!missing || busy || !call.due} onClick={log}>{busy ? 'Saving…' : 'Log the call'}</button>
                <p className={c.need}>{!call.due ? P.guideNotYet : missing}</p>
              </div>
              {err && <p className={x.badc} role="alert" style={{ margin: 0, fontSize: 12.5 }}>{err}</p>}
            </div>
          </section>}
        </div>
      </div>
    </div>
  );
}

/** The last logged call, read back: how it went, then one row per topic covered. */
export function CallSummary({ call, mail }: { call: Call; mail: PathData['summaryEmail'] }) {
  return (
    <Card title="Call summary" sum={<span>{[whenLabel(call.scheduledAt), call.resultLabel, `${call.covered} of ${FORM_TOPICS.length} topics covered`].filter(Boolean).join(' · ')}</span>}>
      {mail && <Row k="Summary email" className={x.wide}>{mail.sent ? <StatusDot plain status="ok" label={`Sent to ${ADMIN_EMAIL}`} /> : <><StatusDot plain status="bad" label="Didn’t send" />{mail.error ? <small> · {mail.error}</small> : null}</>}</Row>}
      {call.reason && <Row k="Not a fit" className={x.wide}><span className={c.sline}>{call.reason}{call.reasonNote ? <small>{call.reasonNote}</small> : null}</span></Row>}
      {call.nextStep && <Row k="Next step" className={x.wide}>{call.nextStep}</Row>}
      {call.lines.map(l => <Row key={l.key} k={l.short} className={x.wide}><span className={c.sline}>{l.text || (l.note ? '' : 'Covered')}{l.note ? <small>{l.note}</small> : null}</span></Row>)}
      {call.notes && <Row k="Other notes" className={x.wide}><span className={x.pre}>{call.notes}</span></Row>}
      {call.lines.length === 0 && !call.notes && <p className={`${x.msg} ${x.muted}`} style={{ paddingTop: 10 }}>Nothing was captured on this call.</p>}
    </Card>
  );
}
