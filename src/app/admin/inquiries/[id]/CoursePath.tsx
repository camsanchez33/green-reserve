'use client';

// One page per course (Cam 2026-12-04): the ONE admin page a course is worked on, from first contact to live, with its
// stage across the top: Lead, Call, Follow-up, Said yes, Setup, Live. It replaces the inquiry record, the call page and
// the onboarding course page for every course (RETIRE-OLD-INQUIRY, Cam 2026-12-06: a course of the old setup-sheet era
// opens it too, with its old setup and sheet answers in place of the Setup stage: OldSetup.tsx); Inquiries and
// Onboarding are two lists that open it.
// Top to bottom: the header (name, town, one status line), the stages, the BRIEF (what we should know before a call:
// the course, the contact and their role, how they found us, what they wrote, the outreach research), then the work of
// the stage it is at (CallForm.tsx: the structured call form; PathWork.tsx; the Setup stage is onboarding/SetupCourse's SetupSection), the one notes list, and
// one timeline of every email, call and move.
// Reads GET /api/admin/course-path (lib/course-path-server); a course still in outreach also reads
// /api/admin/outreach/[id] for the outreach panel it embeds. Gates are the routes'.
import { pipelineHref } from '../pipeline';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import AdminSidebar from '@/components/admin/AdminSidebar';
import { StatusDot } from '@/components/ui/StatusDot';
import { stageStates, BASICS, fmtWhen, byNewest, type TimelineItem } from '@/lib/course-path';
import type { CoursePath as PathData } from '@/lib/course-path-server';
import g from '../../admin-glass.module.css';
import x from '../../onboarding/setup.module.css';
import { Card, Row, SetupSection, LaunchRow, type SetupLoaded } from '../../onboarding/SetupCourse';
import { setupActivity } from '../../onboarding/setup-page';
import { CourseDetails } from '../../onboarding/CourseDetails';
import { T } from '../../onboarding/setup-terms';
import { api, useCanWrite, dateLabel, dayLabel, stamp, type Res } from '../shared';
import { OutreachCourse, EditFacts, type Course as OutreachData } from './OutreachCourse';
import { BookCall, EmailComposer, YesAndCreate } from './PathWork';
import { CallForm, CallSummary } from './CallForm';
import { OldSetup, SheetAnswers } from './OldSetup';
import { Resubmit } from './Resubmit';
import { FOCUS_SECTIONS, type PageFocus } from './focus';
import { P } from './path-terms';

const KIND_WORD: Record<TimelineItem['kind'], string> = { inquiry: 'Start', email: 'Email', call: 'Call', touch: 'Outreach', status: 'Update', note: 'Note', setup: 'Setup' };
const site = (w: string) => (/^https?:/.test(w) ? w : `https://${w}`);

function Brief({ path, canWrite, onEdit, onReply }: { path: PathData; canWrite: boolean; onEdit: (() => void) | null; onReply: (() => void) | null }) {
  const b = path.brief!; const c = b.course;
  const missing = b.missing;
  const has = [c.hasResidentPricing ? 'resident rate' : '', c.hasMemberPricing ? 'member rate' : '', c.hasProShop ? 'pro shop' : '', c.hasRange ? 'range' : ''].filter(Boolean);
  const extra = [c.courseType ? `Type: ${c.courseType}` : '', c.teeTimesPerDay ? `${c.teeTimesPerDay} tee times a day` : '', c.currentSoftware ? `Software: ${c.currentSoftware}${c.softwareContractEnds ? `, contract ends ${c.softwareContractEnds}` : ''}` : '', c.roundsPerYear ? `${c.roundsPerYear.toLocaleString('en-US')} rounds a year` : '', c.season ? `Season: ${c.season}` : '', has.length ? `Has a ${has.join(', a ')}` : '', c.hasCaddies ? 'Has caddies' : ''].filter(Boolean);
  const address = [c.address, c.zipCode].filter(Boolean).join(', ');
  const un = <span className={x.muted}>Not known</span>;
  return (
    <Card title="Brief" sum={missing.length ? <StatusDot plain status="warn" label={`${missing.length} of ${BASICS.length} basics missing`} /> : <StatusDot plain status="ok" label="Basics known" />}
      foot={missing.length > 0 || (canWrite && onEdit) ? <>
        {canWrite && onEdit && <button type="button" className={x.ghost} onClick={onEdit}>{missing.length ? 'Fill in the basics' : 'Edit the course'}</button>}
        {missing.length > 0 && <p className={x.note}>{P.briefMissing(missing)}</p>}
      </> : undefined}>
      <Row k="Course">{[path.town || null, c.kind || (c.holes ? `${c.holes} holes` : null)].filter(Boolean).join(' · ') || un}</Row>
      {address && <Row k="Address">{address}</Row>}
      <Row k="Website">{c.website ? <a href={site(c.website)} target="_blank" rel="noopener noreferrer">{c.website}</a> : un}</Row>
      <Row k="Public rates">{c.greenFeeRange || un}</Row>
      <Row k="Books today by">{c.currentBookingMethod || un}</Row>
      {c.pricingNotes && <Row k="Pricing notes" className={x.wide}><span className={x.pre}>{c.pricingNotes}</span></Row>}
      {extra.length > 0 && <Row k="Also known" className={x.wide}>{extra.join(' · ')}</Row>}
      {b.contacts.length === 0 && <Row k="Contact">{un}</Row>}
      {b.contacts.map((p, i) => (
        <Row key={p.id ?? i} k={i === 0 ? 'Contact' : 'Also there'} end={p.decides ? <StatusDot plain status="ok" label="Decides" /> : null}>
          {[p.name, p.role].filter(Boolean).join(' · ') || 'No name'}
          {path.seesContact ? (p.email || p.phone) && <><br /><small>{p.email && <a href={`mailto:${p.email}`}>{p.email}</a>}{p.email && p.phone ? ' · ' : ''}{p.phone}{p.bestTime ? ` · best ${p.bestTime}` : ''}</small></> : i === 0 && <><br /><small>{P.contactNeedsRole}</small></>}
        </Row>
      ))}
      <Row k="Found us through">{b.source ?? un}</Row>
      {b.needs.map(n => <Row key={n.k} k={n.k}>{n.v}</Row>)}
      <Row k="They wrote" className={onReply ? undefined : x.wide} end={onReply ? <button type="button" className={x.lnk} onClick={onReply}>Reply</button> : null}><span className={x.pre}>{path.seesContact ? b.wrote ?? P.wroteNothing : P.wroteNeedsRole}</span>{b.lookingFor.length > 0 && <><br /><small>Looking for: {b.lookingFor.join(', ')}</small></>}</Row>
      <Row k="Why it fits" className={x.wide}>{b.fitTags.length ? <span className={x.tags}>{b.fitTags.map(t => <span key={t}>{t}</span>)}</span> : <span className={x.muted}>{P.briefNoResearch(!path.inOutreach && !/outreach/i.test(b.source ?? ''))}</span>}</Row>
    </Card>
  );
}

/** The one notes list. `launch`: the expected launch row, kept on the inquiry like the notes (a course in setup). */
function Notes({ path, canWrite, onAdded, launch }: { path: PathData; canWrite: boolean; onAdded: () => void; launch?: React.ReactNode }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!path.notes) return <Card title="Notes">{launch}<p className={`${x.msg} ${x.muted}`} style={{ paddingTop: 10 }}>{P.notesRole}</p></Card>;
  const add = async () => {
    if (!text.trim() || busy) return;
    setBusy(true); setErr('');
    const r = await api('/api/admin/course-path', { method: 'POST', body: { action: 'add_note', inquiryId: path.id, body: text } });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    setText(''); onAdded();
  };
  return (
    <Card title="Notes" n={path.notes.list.length}>
      {canWrite && (
        <div className={x.form} style={{ paddingTop: 0 }}>
          <label className={x.f}><span className="sr-only">Add a note</span><textarea rows={2} aria-label="Add a note" value={text} maxLength={4000} onChange={e => setText(e.target.value)} /></label>
          <div className={x.acts}><button type="button" className={x.ghost} disabled={busy || !text.trim()} onClick={add}>{busy ? 'Saving…' : 'Add note'}</button>{err && <span className={x.badc} role="alert">{err}</span>}</div>
        </div>
      )}
      {launch}
      {path.notes.list.map(n => <Row key={n.id} k={<>{dayLabel(n.createdAt)}<br /><small>{n.authorName}</small></>} className={x.wide}><span className={x.pre}>{n.body}</span></Row>)}
      {path.notes.older && <Row k={P.olderNotes} className={x.wide}><span className={x.pre}>{path.notes.older}</span></Row>}
      {path.notes.list.length === 0 && !path.notes.older && <p className={`${x.msg} ${x.muted}`} style={{ paddingTop: canWrite && !launch ? 0 : 10 }}>No notes yet.</p>}
    </Card>
  );
}

function Timeline({ items }: { items: TimelineItem[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 8);
  return (
    <Card title="Timeline" n={items.length} foot={items.length > 8 ? <button type="button" className={x.lnk} aria-expanded={all} onClick={() => setAll(v => !v)}>{all ? 'Show the latest 8' : `Show all ${items.length}`}</button> : undefined}>
      {shown.map((t, i) => (
        <Row key={i} k={<>{dayLabel(t.at)}<br /><small>{KIND_WORD[t.kind]}</small></>} className={x.wide}>
          {t.text}{t.by ? <small> · {t.by}</small> : null}
          {t.lines && t.lines.length > 0 && <ul className={x.lines}>{t.lines.map(l => <li key={l}>{l}</li>)}</ul>}
          {t.detail && (t.kind === 'email' ? <details className={x.more}><summary>{P.showEmail}</summary><small className={x.pre}>{t.detail}</small></details> : <><br /><small className={x.pre}>{t.detail}</small></>)}
        </Row>
      ))}
    </Card>
  );
}

export function CoursePath({ inquiryId, courseId, initial, focus = null }: { inquiryId?: string; courseId?: string; initial?: PathData; focus?: PageFocus | null }) {
  const canWrite = useCanWrite();
  const [res, setRes] = useState<Res<PathData> | null>(initial ? { ok: true, data: initial } : null);
  const [oc, setOc] = useState<OutreachData | null>(null);
  const [editFacts, setEditFacts] = useState(false);
  const [setupLoaded, setSetupLoaded] = useState<SetupLoaded | null>(null);
  // Write to them (the old record's Reply; the new-question alert email opens it with ?reply=1).
  const [writing, setWriting] = useState(focus === 'reply');
  const [toast, setToast] = useState<string | null>(null);
  const toastT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((m: string) => { setToast(m); if (toastT.current) clearTimeout(toastT.current); toastT.current = setTimeout(() => setToast(null), 4200); }, []);
  useEffect(() => () => { if (toastT.current) clearTimeout(toastT.current); }, []);
  const q = inquiryId ? `inquiryId=${encodeURIComponent(inquiryId)}` : `courseId=${encodeURIComponent(courseId ?? '')}`;

  const load = useCallback(async () => {
    const r = await api<PathData>(`/api/admin/course-path?${q}`);
    setRes(r);
    // The outreach panel and the course-facts box read the outreach course (any inquiry has one).
    if (r.ok && r.data.id) { const o = await api<OutreachData>(`/api/admin/outreach/${encodeURIComponent(r.data.id)}`); setOc(o.ok ? o.data : null); }
  }, [q]);
  useEffect(() => { load(); }, [load]);
  const done = useCallback((m: string) => { say(m); load(); }, [say, load]);
  const onLoaded = useCallback((l: SetupLoaded) => setSetupLoaded(l), []);
  const onLaunch = useCallback((launch: string | null) => setRes(r => (r && r.ok ? { ok: true, data: { ...r.data, launch } } : r)), []);

  const path = res?.ok ? res.data : null;
  // An old address (focus.ts): once the page is drawn, go to the part of it that does that job, once.
  const focused = useRef(false);
  useEffect(() => {
    if (!focus || !path || focused.current) return;
    focused.current = true;
    const t = setTimeout(() => {
      const el = FOCUS_SECTIONS[focus].map(l => document.querySelector(`section[aria-label="${l}"]`)).find(Boolean);
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      (el?.querySelector('textarea') as HTMLTextAreaElement | null)?.focus({ preventScroll: true });
    }, 150);
    return () => clearTimeout(t);
  }, [focus, path]);
  const timeline = useMemo(() => !path ? [] : [
    ...path.timeline,
    ...(setupLoaded ? setupActivity(setupLoaded.setup, setupLoaded.nameOf).map((a): TimelineItem => ({ at: a.at, kind: 'setup', text: a.text })) : []),
  ].sort(byNewest), [path, setupLoaded]);

  const inSetup = path ? path.stage === 'setup' || path.stage === 'live' : !!courseId;
  // Pipeline (Cam 2026-12-05): back to the stage the course is in (ready, setting up, talking); a live course has none.
  const back = {
    href: pipelineHref(!path || path.stage === 'live' ? null : setupLoaded?.setup.setup.readyAt ? 'ready' : inSetup || path.stage === 'yes' ? 'setup' : 'talking'),
    label: 'Pipeline',
  };
  const shell = (body: React.ReactNode, busy = false) => (
    <>
      <AdminSidebar active="pipeline" />
      <main className={g.main} aria-busy={busy}>
        <div className={x.col}>
          <Link className={x.back} href={back.href}><span aria-hidden="true">‹</span> {back.label}</Link>
          {body}
        </div>
      </main>
    </>
  );
  if (!res) return shell(<div className={`${g.glass} ${x.skel}`} aria-label="Loading the course" />, true);
  if (!path) return shell(<div className={`${g.glass} ${g.note}`} role="alert"><span>{res.ok ? '' : res.status === 404 ? P.notFound : res.error}</span><button type="button" onClick={load}>Try again</button></div>);

  const nextCall = path.calls.find(c => c.id === path.nextCallId) ?? null;
  const late = nextCall && new Date(nextCall.scheduledAt).getTime() < Date.now() - 12 * 3600_000;
  const say1 = path.closed ? P.closed(path.closed.reason, path.closed.recheckAt ? dateLabel(path.closed.recheckAt) : null)
    : path.stage === 'lead' ? P.say.lead(path.inOutreach, path.brief?.missing.length ?? 0)
    : path.stage === 'call' && nextCall && !nextCall.due && !late && path.followUp ? P.say.followUpThenCall(fmtWhen(nextCall.scheduledAt))
    : path.stage === 'call' && nextCall ? (late ? P.say.callLate(fmtWhen(nextCall.scheduledAt)) : nextCall.due ? P.say.callNow : P.say.callSoon(fmtWhen(nextCall.scheduledAt)))
    : path.stage === 'followup' ? (path.followUp ? P.say.followUpToSend : path.calls.find(c => !c.upcoming && c.outcome !== 'cancelled')?.followUpSent ? P.say.followUpSent : P.say.followUpNone)
    : path.stage === 'yes' ? P.say.yes
    : path.stage === 'setup' && path.old ? (path.old.gate?.canGoLive ? P.say.oldReady : P.say.oldSetup)
    : path.stage === 'setup' ? (setupLoaded?.setup.setup.readyAt ? P.say.ready : P.say.setup) : P.say.live;
  const tone = path.closed ? 'warn' : path.stage === 'live' || (path.stage === 'setup' && (setupLoaded?.setup.setup.readyAt || path.old?.gate?.canGoLive)) ? 'ok' : (path.stage === 'call' && nextCall?.due) || path.stage === 'yes' || path.followUp ? 'warn' : 'neutral';
  const stages = stageStates(path.stage);
  const sub: Partial<Record<string, string>> = {
    call: nextCall ? stamp(nextCall.scheduledAt) : undefined,
    yes: path.saidYesAt ? dayLabel(path.saidYesAt) : undefined,
    live: path.course?.firstWentLiveAt ? dayLabel(path.course.firstWentLiveAt) : undefined,
  };
  const open = !path.closed && !!path.id;
  const preYes = path.stage === 'lead' || path.stage === 'call' || path.stage === 'followup';
  const hasEmail = !!path.owner?.email;

  const callOn = !!nextCall?.due;
  const toGuide = () => document.querySelector('section[aria-label="Call guide"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const guide = open && path.stage === 'call' && nextCall ? <CallForm key={nextCall.id} path={path} call={nextCall} canWrite={canWrite} onDone={done} /> : null;
  // The last logged call read back, topic by topic, until the course is in setup (the timeline keeps it after).
  const lastCall = preYes || path.stage === 'yes' ? path.calls.find(k => !k.upcoming && k.outcome !== 'cancelled') ?? null : null;
  const summary = lastCall ? <CallSummary key={`summary-${lastCall.id}`} call={lastCall} mail={path.summaryEmail} /> : null;
  const email = open && path.followUp && canWrite ? <EmailComposer key={path.followUp.callId} inquiryId={path.id!} callId={path.followUp.callId} to={path.followUp.to} draft={path.followUp} title="Follow-up email" lead={P.emailLead} onSent={done} /> : null;
  const create = open && path.stage === 'yes' ? <YesAndCreate path={path} saidYes onDone={done} /> : null;
  // A plain email from the page (POST course-path send_email): not to a course still in outreach (its emails go from
  // Gmail and are logged), and not while the follow-up composer is already on the page.
  const canReply = open && canWrite && !path.inOutreach && !!path.messageDraft && !path.followUp;
  const reply = canReply && writing ? <EmailComposer inquiryId={path.id!} callId={null} to={path.owner?.email ?? ''} draft={path.messageDraft!} title="Write to them" lead={P.messageLead} onSent={m => { setWriting(false); done(m); }} /> : null;

  return shell(
    <>
      <header className={x.ph}>
        <div className={x.pht}><h1>{path.name}</h1><p className={x.town}>{[path.town || 'Town not known', path.brief?.course.kind, path.brief?.source ? `from ${path.brief.source}` : null].filter(Boolean).join(' · ')}</p></div>
        <p className={x.status}><StatusDot status={tone} /><b>{say1}</b></p>
      </header>
      <ol className={x.stages} aria-label="Stage">
        {stages.map(s => (
          <li key={s.key} className={`${x.stg} ${s.state === 'done' ? x.stgDone : s.state === 'now' ? x.stgNow : ''}`} aria-current={s.state === 'now' ? 'step' : undefined}>
            <b>{s.label}</b><small>{sub[s.key] ?? (s.state === 'now' ? (s.key === 'setup' && path.old ? P.oldSetupHint : P.stageHint[s.key]) : s.state === 'done' ? 'Done' : '')}</small>
          </li>
        ))}
      </ol>

      {path.byHand && <p className={x.closedline}>{P.byHand}</p>}
      {path.brief && <Brief path={path} canWrite={canWrite} onEdit={oc ? () => setEditFacts(true) : null} onReply={canReply && !writing ? () => setWriting(true) : null} />}
      {reply}
      {open && path.resubmit && <Resubmit key={path.resubmit.at} inquiryId={path.id!} r={path.resubmit} canWrite={canWrite} onDone={done} />}

      {/* What to do now comes first: the guide while a call is on, else the follow-up (after Create once they said yes). */}
      {callOn && guide}
      {create}
      {email}
      {!callOn && guide}
      {summary}
      {/* A course still in outreach keeps its outreach actions (Said yes, Not now, Snooze, logging a touch, contacts) at
          every stage before yes, not only before its first call. */}
      {open && path.inOutreach && oc && <OutreachCourse course={oc} reload={load} embedded onSaidYes={load} onOpenCall={toGuide} />}
      {open && canWrite && (path.stage === 'lead' || path.stage === 'followup') && <BookCall inquiryId={path.id!} hasEmail={hasEmail && !path.inOutreach} title={path.stage === 'lead' ? 'Book a call' : 'Book the next call'} onDone={done} />}
      {open && preYes && <YesAndCreate path={path} saidYes={false} onDone={done} />}
      {/* COURSE-IDENTITY (Cam 2026-12-07: "i cant even change it from where i am"): the course's name, address, time
          zone and phone, editable here, above its setup. */}
      {path.course && <CourseDetails courseId={path.course.id} onSaved={load} />}
      {path.course && path.course.hasSetup && (
        <SetupSection courseId={path.course.id} courseName={path.name} inquiryId={path.id} onLoaded={onLoaded} onLive={load} />
      )}
      {/* A course of the old setup-sheet era: where its old setup stands, Set live, and the sheet answers, read-only. */}
      {path.old && <OldSetup path={path} onDone={done} />}
      {path.old && <SheetAnswers path={path} />}

      {path.id && <Notes path={path} canWrite={canWrite && open} onAdded={load} launch={path.course?.hasSetup ? <LaunchRow inquiryId={path.id} launch={path.launch} today={path.today} onSaved={onLaunch} /> : null} />}
      {timeline.length > 0 && <Timeline items={timeline} />}
      <p className={x.pfoot}>{inSetup ? T.pageFoot : P.pageFoot}</p>

      {editFacts && oc && <EditFacts c={oc} onClose={() => setEditFacts(false)} onDone={m => { setEditFacts(false); done(m); }} />}
      {toast && <div className={x.toast} role="status">{toast}</div>}
    </>,
  );
}
