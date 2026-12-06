'use client';

// RETIRE-OLD-INQUIRY (Cam 2026-12-06: "Retire it"): a course of the old setup-sheet era on the one page per course
// (CoursePath), where a course of the new setup has its Setup stage (onboarding/SetupCourse). Two parts:
//   OldSetup       where the old setup stands (status, the sheet, the page the course approved or asked changes to, the
//                  go-live gate it really has) with Set live, the same approval as every course, offered (as on the
//                  Setup stage) only once nothing blocks: the same button, the
//                  same confirm box words and the same request as the Setup stage's (PATCH /api/admin/course-detail
//                  { courseId, active: true } through step-up, the shared goLive() gate). The old "Send reminder" for a
//                  blocking check (POST /api/admin/send-golive-reminder), Send dashboard access (PATCH
//                  /api/admin/inquiries send_dashboard_access) and See the page (GET /api/admin/course-look) are kept,
//                  each the route it always was.
//   SheetAnswers   what they wrote on the old setup sheet, read-only, as plain rows (lib/old-sheet), with Open course.
// Reads come with the page (GET /api/admin/course-path, `old`). Gates are the routes': this only hides what a login
// can't do and shows the server's own words when it refuses.
import { useState } from 'react';
import Link from 'next/link';
import { StatusDot } from '@/components/ui/StatusDot';
import { Modal, ModalActions } from '@/components/ui/Modal';
import { useAdminSession } from '@/lib/admin-session-context';
import { MANAGER_PLUS } from '@/lib/admin-roles';
import { fmtWhen } from '@/lib/course-path';
import type { CoursePath as PathData } from '@/lib/course-path-server';
import g from '../../admin-glass.module.css';
import x from '../../onboarding/setup.module.css';
import { Card, Row } from '../../onboarding/SetupCourse';
import { send } from '../../onboarding/SetupDialogs';
import { D, liveSaid } from '../../onboarding/setup-terms';
import { firstName } from '../../setup-v2';
import { dayLabel } from '../shared';
import { O } from './old-terms';

type Old = NonNullable<PathData['old']>;
type Gate = NonNullable<Old['gate']>;
const courseHref = (id: string) => `/admin/courses/${encodeURIComponent(id)}`;

/** The two checks goLive() makes of a course with no CourseSetup (the v2 checklist's own labels), then what never blocks. */
export function oldGoLiveChecks(gate: Gate, old: Old): { checks: { key: 'agreement' | 'stripe'; label: string; ready: boolean }[]; canWait: string[] } {
  return {
    checks: [
      { key: 'agreement', label: 'Agreements signed', ready: gate.agreement },
      { key: 'stripe', label: 'Stripe connected', ready: gate.stripe },
    ],
    canWait: [
      old.sheet.state !== 'in' ? 'Setup sheet returned' : '',
      old.preview?.decision !== 'approved' ? 'Page approved by the course' : '',
      !gate.emailConfirmed ? 'Owner email confirmed' : '',
    ].filter(Boolean),
  };
}

function OldSetLiveDialog({ path, old, gate, onClose, onLive }: { path: PathData; old: Old; gate: Gate; onClose: () => void; onLive: (answer: Record<string, unknown>) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { checks, canWait } = oldGoLiveChecks(gate, old);
  const ready = checks.every(c => c.ready);
  const who = firstName(path.owner?.name ?? null) || 'The owner';
  const confirm = async () => {
    setBusy(true); setErr(null);
    const r = await send('/api/admin/course-detail', 'PATCH', { courseId: path.course!.id, active: true }, true);
    setBusy(false);
    if (r.ok) { onLive(r.body); return; }
    setErr(String(r.body.error)); // the server's own words ("Stripe must be connected …")
  };
  return (
    <Modal title={`Set ${path.name} live?`} onClose={() => !busy && onClose()} dismissable={!busy} size="lg">
      <p className={x.dp}>{D.liveBook(path.course?.slug ?? null)}</p>
      <div className={x.chk}>
        {checks.map(c => <div key={c.key} className={x.crow}><span>{c.label}</span><StatusDot plain status={c.ready ? 'ok' : 'bad'} label={c.ready ? 'Ready' : 'Blocking'} /></div>)}
      </div>
      {canWait.length > 0 && <p className={`${x.dp} ${x.small}`}>Can wait: {canWait.join(' · ')}.</p>}
      {ready && !err && <p className={x.dp}>{D.liveThen(who)}</p>}
      {!ready && !err && <p className={x.err}>{D.liveBlocked}</p>}
      {err && <p className={x.err} role="alert">{err}</p>}
      <ModalActions onCancel={onClose} onConfirm={confirm} confirmLabel="Set live" working={busy} disabled={!ready} />
    </Modal>
  );
}

function AccessDialog({ path, onClose, onSent }: { path: PathData; onClose: () => void; onSent: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const confirm = async () => {
    setBusy(true); setErr(null);
    const r = await send('/api/admin/inquiries', 'PATCH', { id: path.id, action: 'send_dashboard_access' });
    setBusy(false);
    if (!r.ok) { setErr(String(r.body.error)); return; }
    onSent(O.accessSent(String(r.body.sentTo ?? path.owner?.email ?? 'the owner'), r.body.alreadySetUp === true));
  };
  return (
    <Modal title="Send dashboard access?" onClose={() => !busy && onClose()} dismissable={!busy}>
      <p className={x.dp}>{O.accessBody(path.owner?.email ?? null)}</p>
      {err && <p className={x.err} role="alert">{err}</p>}
      <ModalActions onCancel={onClose} onConfirm={confirm} confirmLabel="Send access" working={busy} />
    </Modal>
  );
}

/** Where the old setup stands, and Set live. */
export function OldSetup({ path, onDone }: { path: PathData; onDone: (m: string) => void }) {
  const session = useAdminSession();
  const manager = MANAGER_PLUS.includes(session.role);
  const courses = session.areas.includes('courses');
  const canSetLive = manager && courses; // PATCH course-detail's gate
  const [dialog, setDialog] = useState<'live' | 'access' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [reminded, setReminded] = useState<Set<string>>(new Set());
  // A go-live email that didn't send stays on screen until dismissed (never a passing toast).
  const [liveNote, setLiveNote] = useState<string | null>(null);
  const old = path.old!;
  const course = path.course;
  const gate = old.gate;
  const open = !path.closed;
  const live = !!course?.live;
  const nextCall = path.calls.find(c => c.upcoming) ?? null;
  const who = firstName(path.owner?.name ?? null) || 'The owner';

  const remind = async (missing: 'agreement' | 'stripe') => {
    if (!course) return;
    setBusy(missing); setErr(null);
    const r = await send('/api/admin/send-golive-reminder', 'POST', { courseId: course.id, missing });
    setBusy(null);
    if (!r.ok) { setErr(String(r.body.error)); return; }
    setReminded(s => new Set(s).add(missing));
    onDone(O.reminded(missing));
  };
  const look = async () => {
    if (!course || busy) return;
    setBusy('look'); setErr(null);
    const tab = window.open('', '_blank'); // opened inside the click, so a pop-up blocker allows it
    try {
      const r = await fetch(`/api/admin/course-look?courseId=${encodeURIComponent(course.id)}`, { cache: 'no-store' });
      const d = await r.json().catch(() => ({} as Record<string, unknown>));
      if (r.ok && typeof d.url === 'string') { if (tab) tab.location.href = d.url; else window.location.href = d.url; }
      else { tab?.close(); setErr(String(d.error || O.lookFailed(r.status))); }
    } catch { tab?.close(); setErr(D.networkError); }
    setBusy(null);
  };

  const { checks } = gate ? oldGoLiveChecks(gate, old) : { checks: [] };
  const blocking = checks.filter(c => !c.ready);
  const sheetLine = old.sheetBackAt ? O.sheetBack(old.sheetSentAt ? dayLabel(old.sheetSentAt) : null, dayLabel(old.sheetBackAt))
    : old.sheetSentAt ? O.sheetOut(dayLabel(old.sheetSentAt)) : old.sheet.state === 'in' ? O.sheetIn : O.sheetNone;
  const pv = old.preview;
  const page = !pv ? null
    : pv.decision === 'approved' ? <StatusDot plain status="ok" label={O.approved(pv.approvedAt ? dayLabel(pv.approvedAt) : null)} />
    : pv.decision === 'changes_requested' ? <StatusDot plain status="warn" label={O.changesAsked(pv.changes.map(c => c.label))} />
    : pv.sentAt ? <>{O.previewSent(dayLabel(pv.sentAt))}</> : <span className={x.muted}>{O.noPreview}</span>;

  return (
    <>
      {course && !live && open && gate && (
        <section className={`${g.glass} ${x.card} ${x.now}`} aria-label="Go live">
          <p className={x.nowline}><StatusDot status={gate.canGoLive ? 'ok' : 'bad'} /><b>{gate.canGoLive ? O.nothingBlocking : O.blocking(blocking.map(c => c.label))}</b></p>
          {canSetLive && gate.canGoLive && <div className={x.pha}><button type="button" className={`bg-pine text-white rounded-lg ${x.btn}`} onClick={() => setDialog('live')}>Set live</button></div>}
        </section>
      )}

      <Card title="Old setup" sum={<StatusDot plain status={path.closed ? 'warn' : live ? 'ok' : 'neutral'} label={old.statusLabel} />}
        foot={<>
          {course && courses && <Link className={x.ghost} href={courseHref(course.id)}>Open course</Link>}
          {course && !live && <button type="button" className={x.ghost} disabled={busy === 'look'} onClick={look}>{busy === 'look' ? 'Opening…' : 'See the page'}</button>}
          {course && courses && <Link className={x.lnk} href={`${courseHref(course.id)}?tab=contact`}>Messages</Link>}
          {course && !live && open && manager && <button type="button" className={x.lnk} onClick={() => setDialog('access')}>Send dashboard access</button>}
          <p className={x.note}>{course ? O.footBuilt : O.footNoCourse}</p>
        </>}>
        <Row k="Where it is">{path.closed || live ? old.statusLabel : O.inStage(old.statusLabel, old.daysInStage)}</Row>
        {old.snoozedUntil && <Row k="Snoozed until" end={<StatusDot plain status="warn" label="Snoozed" />}>{dayLabel(old.snoozedUntil)}</Row>}
        {nextCall && path.stage !== 'call' && <Row k="Next call">{fmtWhen(nextCall.scheduledAt)}</Row>}
        <Row k="Setup sheet">{sheetLine}</Row>
        {page && <Row k="Their page">{page}</Row>}
        {pv?.decision === 'changes_requested' && pv.changes.map(c => <Row key={c.label} k={c.label} className={x.sub}>{c.detail === null ? <span className={x.muted}>{O.detailNeedsRole}</span> : c.detail || <span className={x.muted}>{O.noDetail}</span>}</Row>)}
        {gate && checks.map(c => (
          <Row key={c.key} k={c.label} end={<>
            <StatusDot plain status={c.ready ? 'ok' : 'bad'} label={c.ready ? 'Ready' : 'Blocking'} />
            {!c.ready && manager && open && <button type="button" className={x.lnk} disabled={busy === c.key || reminded.has(c.key)} onClick={() => remind(c.key)}>{busy === c.key ? 'Sending…' : reminded.has(c.key) ? 'Reminder sent' : 'Send a reminder'}</button>}
          </>}>{c.ready ? '' : O.checkWhy[c.key]}</Row>
        ))}
        {gate && <Row k="Owner email confirmed" end={<StatusDot plain status={gate.emailConfirmed ? 'ok' : 'neutral'} label={gate.emailConfirmed ? 'Ready' : 'Can wait'} />} />}
        {live && course?.firstWentLiveAt && <Row k="Live since">{dayLabel(course.firstWentLiveAt)}</Row>}
        {err && <p className={`${x.msg} ${x.badc}`} role="alert" style={{ paddingTop: 10 }}>{err}</p>}
        {liveNote && <p className={`${x.msg} ${x.badc}`} role="alert" style={{ paddingTop: 10 }}>{liveNote} <button type="button" className={x.lnk} onClick={() => setLiveNote(null)}>Dismiss</button></p>}
      </Card>

      {dialog === 'live' && gate && <OldSetLiveDialog path={path} old={old} gate={gate} onClose={() => setDialog(null)} onLive={answer => { setDialog(null); const o = liveSaid(path.name, who, answer); if (o.failed) { setLiveNote(o.text); onDone('Set live.'); } else onDone(o.text); }} />}
      {dialog === 'access' && <AccessDialog path={path} onClose={() => setDialog(null)} onSent={m => { setDialog(null); onDone(m); }} />}
    </>
  );
}

/** What they wrote on the old setup sheet, read-only. */
export function SheetAnswers({ path }: { path: PathData }) {
  const session = useAdminSession();
  const old = path.old!;
  const s = old.sheet;
  const course = path.course;
  if (s.state === 'none' && !old.sheetSentAt) return null;
  const missing = s.checks.filter(c => c.state === 'missing').map(c => c.label);
  const thin = s.checks.filter(c => c.state === 'thin').map(c => c.label);
  return (
    <Card title="Sheet answers"
      sum={s.state !== 'in' ? undefined : missing.length || thin.length ? <StatusDot plain status="warn" label={O.sheetGaps(missing.length + thin.length)} /> : <StatusDot plain status="ok" label={O.sheetWhole} />}
      foot={course && s.state === 'in' ? <>
        <p className={x.note}>{O.builtInto}</p>
        {session.areas.includes('courses') && <Link className={x.lnk} href={courseHref(course.id)}>Open course <span aria-hidden="true">›</span></Link>}
      </> : undefined}>
      {s.state !== 'in' && <p className={`${x.msg} ${x.muted}`} style={{ paddingTop: 10 }}>{s.state === 'empty' ? O.sheetEmpty : O.sheetNotBack}</p>}
      {s.sections.map(sec => (
        <div key={sec.title}>
          <Row k={sec.title} className={x.wide} />
          {sec.rows.map((r, i) => <Row key={`${r.k}-${i}`} k={r.k} className={x.sub} end={r.missing ? <StatusDot plain status="warn" label="Not provided" /> : null}>{r.missing ? '' : <span className={x.pre}>{r.v}</span>}</Row>)}
        </div>
      ))}
      {s.scorecards.length > 0 && <Row k="Scorecard" className={x.wide}>{s.scorecards.map((u, i) => <span key={u}>{i > 0 && ' · '}<a href={u} target="_blank" rel="noopener noreferrer">{O.scorecard(i + 1)}</a></span>)}<br /><small>{O.scorecardNote}</small></Row>}
      {s.photos.length > 0 && <Row k="Photos" className={x.wide}>{s.photos.map((u, i) => <span key={u}>{i > 0 && ' · '}<a href={u} target="_blank" rel="noopener noreferrer">{O.photo(i + 1)}</a></span>)}</Row>}
      {s.state === 'in' && (missing.length > 0 || thin.length > 0) && (
        <Row k="Still missing" className={x.wide}>
          {missing.length > 0 && <>{missing.join(', ')}</>}
          {thin.length > 0 && <>{missing.length > 0 && <br />}<small>{O.thin(thin)}</small></>}
        </Row>
      )}
    </Card>
  );
}
