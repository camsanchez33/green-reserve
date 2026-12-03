'use client';

// Onboarding v2, admin (Cam 2026-12-03, lanes/admin/onboarding-v2-admin-mockup.html: "One course's onboarding lives on
// its own page under Onboarding"; "this whole page needs to be more structured and organized"). One course, read top to
// bottom: a header (name, town, one status line, the one action), the seven steps as the backbone with what Set live
// checks under step 7, then Who's setting it up, Reminders, Notes and inquiry, and Activity (last, closed).
// What it reads and the mockup parts the product has no data for: setup-page.ts (GAPS).
// Gates are the routes': this page hides what a login can't do and shows the server's words when it refuses.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import AdminSidebar from '@/components/admin/AdminSidebar';
import { StatusDot } from '@/components/ui/StatusDot';
import { useAdminSession } from '@/lib/admin-session-context';
import { MANAGER_PLUS } from '@/lib/admin-roles';
import g from '../admin-glass.module.css';
import x from './setup.module.css';
import { SESSION_ENDED } from '../courses/terms';
import { LAUNCH_TITLE } from './terms';
import { launchTone, launchDay } from './launch';
import { loadSetupV2, loadSetupList, SETUP_API, day, firstName, reminderBlocked, type SetupV2Status, type SetupListRow, type SetupLinkRow } from '../setup-v2';
import { statusLine, stepLines, ownerLinks, everUsed, workingLink, linkWord, linkSentLine, nextAutomatic, setupActivity, mergeActivity, dayTime, type StepLine } from './setup-page';
import { SetLiveDialog, ResendDialog, RevokeDialog, send } from './SetupDialogs';
import { T } from './setup-terms';

// What this page reads of GET /api/admin/course-detail (Courses area, support+). Optional: without it the owner's
// details, the town, the team's names, the reminder pause and the relationship feed are not shown.
type Detail = {
  course: { name: string; city: string; state: string; slug: string; firstWentLiveAt: string | null; operator: { name: string; email: string; phone: string | null; lastLoginAt: string | null } | null };
  staff: { id: string; name: string; email: string; role: string }[];
  relationship: { feed: { at: string; kind: string; text: string; by?: string }[] };
  timeline: unknown[] | null;
  remindersPaused: boolean;
};
// What this page reads of GET /api/admin/onboarding?key= (Pipeline area): the inquiry the course came from.
type Inquiry = {
  inquiryId: string | null; town: string; source: string | null; notes: string | null; launch: string | null; today: string;
  canNote: boolean; canSetLaunch: boolean; agreement: { version: string; signedAt: string } | null;
};

async function getJson<T>(url: string): Promise<{ status: number; data: T | null }> {
  try {
    const r = await fetch(url, { cache: 'no-store' });
    return { status: r.status, data: r.ok ? ((await r.json().catch(() => null)) as T | null) : null };
  } catch { return { status: 0, data: null }; }
}

const CHECK = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;

function Row({ k, children, end, className = '' }: { k: React.ReactNode; children?: React.ReactNode; end?: React.ReactNode; className?: string }) {
  return <div className={`${x.r} ${className}`}><span className={x.k}>{k}</span><span className={x.v}>{children}</span>{end ? <span className={x.e}>{end}</span> : null}</div>;
}
function Card({ title, sum, children, foot, n }: { title: string; sum?: React.ReactNode; children: React.ReactNode; foot?: React.ReactNode; n?: number }) {
  return (
    <section className={`${g.glass} ${x.card}`} aria-label={title}>
      <div className={x.chd}><h2>{title}</h2>{n !== undefined && <span className={x.n}>{n}</span>}{sum ? <span className={x.sum}>{sum}</span> : null}</div>
      {children}
      {foot ? <div className={x.cfoot}>{foot}</div> : null}
    </section>
  );
}

function Steps({ lines, live }: { lines: StepLine[]; live: boolean }) {
  const done = lines.filter(l => l.done).length;
  const go = lines.find(l => l.key === 'live');
  return (
    <Card title="Setup steps"
      sum={live ? <StatusDot status="ok" label="Live" /> : <><span>{done} of {lines.length} done</span>{go && <StatusDot status={go.tone} label={go.tone === 'ok' ? 'Nothing blocking' : go.word} />}</>}
      foot={<p className={x.note}>{T.stepsFoot(live)}</p>}>
      <ol className={x.steps}>
        {lines.map(l => (
          <li key={l.key} className={`${x.step} ${l.current ? x.cur : ''} ${l.done ? x.done : ''}`}>
            <div className={`${x.r} ${x.srow}`}>
              <span className={x.k}>
                <span className={`${x.sn} ${l.done ? x.dn : l.later ? x.lt : l.current ? x.cu : ''}`}>{l.done ? <>{CHECK}<span className="sr-only">Done</span></> : l.n}</span>
                <span className={x.tt}>{l.label}</span>
              </span>
              <span className={x.v}>{l.note}{l.waitingOn && <> · <span className={x.warnc}>waiting on {l.waitingOn}</span></>}</span>
              <span className={x.e}><StatusDot status={l.tone} label={l.word} /></span>
            </div>
            {l.subs.map(sb => <Row key={sb.key} k={sb.label} className={x.sub} end={<StatusDot status={sb.tone} label={sb.word} />}>{sb.note}</Row>)}
          </li>
        ))}
      </ol>
    </Card>
  );
}

function Notes({ inq, onSaved }: { inq: Inquiry; onSaved: (notes: string) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async () => {
    const note = text.trim();
    if (!note || busy || !inq.inquiryId) return;
    setBusy(true); setMsg(null);
    const r = await send('/api/admin/inquiries', 'PATCH', { id: inq.inquiryId, action: 'add_note', note });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.status === 401 ? SESSION_ENDED : String(r.body.error) }); return; }
    setText(''); setMsg({ ok: true, text: T.noteSaved });
    onSaved(typeof r.body.adminNotes === 'string' ? r.body.adminNotes : note);
  };
  return (
    <span className={x.notes}>
      {inq.notes?.trim() ? <span className={x.nt}>{inq.notes}</span> : <span className={x.muted}>No notes yet.</span>}
      {inq.canNote && (
        <span className={x.addnote}>
          <input type="text" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); save(); } }} aria-label="Add a note" maxLength={2000} disabled={busy} />
          <button type="button" onClick={save} disabled={busy || !text.trim()} aria-label={busy ? 'Saving the note' : 'Save the note'} aria-busy={busy}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        </span>
      )}
      {msg && <span className={msg.ok ? x.okc : x.badc} role={msg.ok ? 'status' : 'alert'}>{msg.text}</span>}
    </span>
  );
}

function Launch({ inq, onSaved }: { inq: Inquiry; onSaved: (launch: string | null) => void }) {
  const [draft, setDraft] = useState(inq.launch ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setDraft(inq.launch ?? ''); }, [inq.launch]);
  const save = async (value: string | null) => {
    if (busy || !inq.inquiryId || (value ?? '') === (inq.launch ?? '')) return;
    setBusy(true); setErr(null);
    const r = await send('/api/admin/inquiries', 'PATCH', { id: inq.inquiryId, action: 'set_expected_launch', expectedLaunchAt: value });
    setBusy(false);
    if (!r.ok) { setErr(r.status === 401 ? SESSION_ENDED : String(r.body.error)); setDraft(inq.launch ?? ''); return; }
    onSaved(typeof r.body.expectedLaunchAt === 'string' ? r.body.expectedLaunchAt.slice(0, 10) : null);
  };
  if (!inq.canSetLaunch) return <>{inq.launch ? launchDay(inq.launch, inq.today) : 'Not set'}</>;
  return (
    <span className={x.launchRow}>
      <input type="date" className="bg-transparent border border-line rounded-lg px-2 py-1 text-[13px] text-ink" aria-label="Expected launch date" title={LAUNCH_TITLE} value={draft} disabled={busy} onChange={e => setDraft(e.target.value)} />
      <button type="button" className={x.ghost} onClick={() => save(draft || null)} disabled={busy || !draft || draft === (inq.launch ?? '')}>{busy ? 'Saving…' : 'Save'}</button>
      {inq.launch && <button type="button" className={x.lnk} onClick={() => save(null)} disabled={busy}>Clear</button>}
      {err && <span className={x.badc} role="alert">{err}</span>}
    </span>
  );
}

type Dialog = { kind: 'setlive' } | { kind: 'resend'; staffId: string | null; who: string; email: string | null; since?: string | null } | { kind: 'revoke'; linkId: string } | null;

export function SetupCourse({ courseId }: { courseId: string }) {
  const session = useAdminSession();
  const manager = MANAGER_PLUS.includes(session.role);
  const canSetLive = manager && session.areas.includes('courses'); // PATCH course-detail's gate
  const [setup, setSetup] = useState<SetupV2Status | null>(null);
  const [state, setState] = useState<'loading' | 'on' | 'missing'>('loading');
  const [row, setRow] = useState<SetupListRow | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailStatus, setDetailStatus] = useState(0);
  const [inq, setInq] = useState<Inquiry | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [busy, setBusy] = useState<'remind' | 'pause' | null>(null);
  const [remindErr, setRemindErr] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((t: string) => { setToast(t); if (toastT.current) clearTimeout(toastT.current); toastT.current = setTimeout(() => setToast(null), 4200); }, []);
  useEffect(() => () => { if (toastT.current) clearTimeout(toastT.current); }, []);

  const loadSetup = useCallback(async () => {
    const [s, list] = await Promise.all([loadSetupV2(courseId), loadSetupList()]);
    setSetup(s); setState(s ? 'on' : 'missing');
    setRow(list?.find(r => r.courseId === courseId) ?? null);
  }, [courseId]);
  const loadDetail = useCallback(async () => {
    const d = await getJson<Detail>(`/api/admin/course-detail?courseId=${encodeURIComponent(courseId)}`);
    setDetailStatus(d.status); setDetail(d.data?.course ? d.data : null);
  }, [courseId]);
  const loadInquiry = useCallback(async () => {
    const list = await getJson<{ rows: { key: string; courseId: string | null }[] }>('/api/admin/onboarding');
    const key = list.data?.rows?.find(r => r.courseId === courseId)?.key;
    if (!key) { setInq(null); return; }
    const p = await getJson<Inquiry>(`/api/admin/onboarding?key=${encodeURIComponent(key)}`);
    setInq(p.data ?? null);
  }, [courseId]);
  const reload = useCallback(() => Promise.all([loadSetup(), loadDetail()]), [loadSetup, loadDetail]);
  useEffect(() => { setState('loading'); loadSetup(); loadDetail(); loadInquiry(); }, [loadSetup, loadDetail, loadInquiry]);

  const op = detail?.course.operator ?? null;
  const ownerLink = setup ? ownerLinks(setup.links)[0] ?? null : null;
  const ownerName = op?.name ?? null;
  const ownerEmail = op?.email ?? ownerLink?.email ?? null;
  const first = firstName(ownerName) || 'The owner';
  // "Waiting on" is the list's (it alone knows when Stripe is reviewing); the owner's first name otherwise.
  const waiting = setup?.live ? null : row?.waitingOn ?? (setup?.progress.next ? firstName(ownerName) || 'the owner' : null);
  const name = detail?.course.name ?? row?.courseName ?? 'This course';
  const town = detail ? [detail.course.city, detail.course.state].filter(Boolean).join(', ') : inq?.town ?? '';
  const staffName = useCallback((l: SetupLinkRow) => (l.staffId ? detail?.staff.find(st => st.id === l.staffId)?.name ?? 'a manager' : firstName(ownerName) || 'the owner'), [detail, ownerName]);
  const activity = useMemo(() => !setup ? [] : mergeActivity(
    setupActivity(setup, staffName),
    (detail?.relationship.feed ?? []).map(f => ({ at: f.at, text: f.by ? `${f.text} · ${f.by}` : f.text })),
  ), [setup, detail, staffName]);

  if (state !== 'on' || !setup) {
    return (
      <>
        <AdminSidebar active="inquiries" />
        <main className={g.main} aria-busy={state === 'loading'}>
          <div className={x.col}>
            <Link className={x.back} href="/admin/onboarding"><span aria-hidden="true">‹</span> Onboarding</Link>
            {state === 'missing' && (
              <div className={`${g.glass} ${g.note}`} role="alert">
                <span>{T.missing}</span>
                <button type="button" onClick={() => { setState('loading'); loadSetup(); }}>Try again</button>
              </div>
            )}
            {state === 'loading' && <div className={`${g.glass} ${x.skel}`} aria-label="Loading the course" />}
          </div>
        </main>
      </>
    );
  }

  const st = statusLine(setup, { owner: ownerName, waiting, liveAt: detail?.course.firstWentLiveAt });
  const lines = stepLines(setup, { owner: ownerName, waiting, signedAt: inq?.agreement?.signedAt });
  const links = ownerLinks(setup.links);
  const used = links.find(l => l.state === 'used') ?? null;
  const working = workingLink(setup.links);
  const managerLinks = [...new Map(setup.links.filter(l => l.staffId).map(l => [l.staffId!, l])).values()]; // newest per person (newest first)
  const blocked = reminderBlocked(setup.setup.lastReminderAt);
  const stopped = setup.live || !setup.progress.next;
  const onStripe = waiting === 'Stripe';
  const remindWhy = setup.live ? T.remindLive : stopped ? T.remindNothingLeft(first) : onStripe ? T.remindStripe(first) : blocked;
  const next = nextAutomatic(setup);
  const hasInquiry = detail ? detail.timeline !== null : !!inq?.inquiryId;
  const paused = !!detail?.remindersPaused;
  const lt = inq ? launchTone(inq.launch, inq.today) : null;

  const remind = async () => {
    setBusy('remind'); setRemindErr(null);
    const r = await send(SETUP_API, 'POST', { action: 'remind', courseId });
    setBusy(null);
    if (!r.ok) setRemindErr(r.status === 401 ? SESSION_ENDED : String(r.body.error));
    else say(T.reminded(String(r.body.sentTo ?? first), !!r.body.newLink));
    await reload();
  };
  const togglePause = async () => {
    setBusy('pause'); setRemindErr(null);
    const r = await send('/api/admin/course-reminders', 'PATCH', { courseId, paused: !paused });
    setBusy(null);
    if (!r.ok) setRemindErr(r.status === 401 ? SESSION_ENDED : String(r.body.error));
    else say(paused ? T.unpaused : T.paused);
    await loadDetail();
  };

  const action = setup.live
    ? (session.areas.includes('courses') ? <Link className={`${x.ghost} ${x.lg}`} href={`/admin/courses/${encodeURIComponent(courseId)}?tab=setup`}>Course page</Link> : null)
    : st.action === 'setlive' && canSetLive ? <button type="button" className={`bg-pine text-white rounded-lg ${x.btn}`} onClick={() => setDialog({ kind: 'setlive' })}>Set live</button>
    : st.action === 'resend' && manager ? <button type="button" className={`bg-pine text-white rounded-lg ${x.btn}`} onClick={() => setDialog({ kind: 'resend', staffId: null, who: first, email: ownerEmail })}>Send a new link</button>
    : null;

  return (
    <>
      <AdminSidebar active="inquiries" />
      <main className={g.main}>
        <div className={x.col}>
          <Link className={x.back} href="/admin/onboarding"><span aria-hidden="true">‹</span> Onboarding</Link>
          <header className={x.ph}>
            <div className={x.pht}><h1>{name}</h1><p className={x.town}>{[town, `started ${day(setup.setup.startedAt)}`].filter(Boolean).join(' · ')}</p></div>
            {action && <div className={x.pha}>{action}</div>}
            <p className={x.status}><StatusDot status={st.tone} /><b>{st.say}</b><span className={x.facts}>{st.facts}</span></p>
          </header>

          <Steps lines={lines} live={setup.live} />

          <Card title="Who’s setting it up"
            sum={used ? <StatusDot status="ok" label="Signs in with a password" /> : working ? <StatusDot status={working.state === 'opened' ? 'ok' : 'warn'} label={`Link works until ${day(working.expiresAt)}`} /> : <StatusDot status="bad" label="No working link" />}
            foot={used ? <p className={x.note}>{T.usedNote(first, day(used.usedAt!))}</p>
              : !manager ? <p className={x.note}>{T.linkNeedsManager}</p>
              : working ? <>
                  <button type="button" className={x.ghost} onClick={() => setDialog({ kind: 'resend', staffId: null, who: first, email: ownerEmail })}>Resend</button>
                  <button type="button" className={`${x.lnk} ${x.red}`} onClick={() => setDialog({ kind: 'revoke', linkId: working.id })}>Revoke</button>
                  <p className={x.note}>{T.resendNote}</p>
                </>
              : <>
                  <button type="button" className={x.ghost} onClick={() => setDialog({ kind: 'resend', staffId: null, who: first, email: ownerEmail })}>Send a new link</button>
                  <p className={x.note}>{T.noLinkNote(first)}</p>
                </>}>
            {op ? <>
              <Row k="Owner">{op.name}</Row>
              <Row k="Email"><a href={`mailto:${op.email}`}>{op.email}</a></Row>
              <Row k="Phone">{op.phone ? <a href={`tel:${op.phone.replace(/[^\d+]/g, '')}`}>{op.phone}</a> : <span className={x.muted}>Not on file</span>}</Row>
              <Row k="Last signed in">{op.lastLoginAt ? dayTime(op.lastLoginAt) : 'Never'}</Row>
            </> : (
              <Row k="Owner">{ownerEmail ? <a href={`mailto:${ownerEmail}`}>{ownerEmail}</a> : <span className={x.muted}>{detailStatus === 403 ? T.ownerNeedsArea : T.ownerNotLoaded}</span>}</Row>
            )}
            {links.length === 0 && <Row k="Setup link" end={<StatusDot status="bad" label="Not sent" />}>None sent</Row>}
            {links.slice(0, 6).map((l, i) => { const w = linkWord(l, i === 0); return <Row key={l.id} k={i === 0 ? 'Setup link' : 'Earlier link'} end={<StatusDot status={w.tone} label={w.text} />}>{linkSentLine(l)}</Row>; })}
            {managerLinks.map(l => {
              const w = linkWord(l, true); const who = detail?.staff.find(s2 => s2.id === l.staffId)?.name ?? 'Manager';
              return (
                <Row key={l.id} k="Manager link" end={<><StatusDot status={w.tone} label={w.text} />{manager && l.state !== 'used' && <button type="button" className={x.lnk} onClick={() => setDialog({ kind: 'resend', staffId: l.staffId, who: firstName(who) || 'them', email: l.email, since: l.state === 'sent' || l.state === 'opened' ? l.sentAt : null })}>Resend</button>}</>}>
                  {[who, l.email, `sent ${day(l.sentAt)}`].filter(Boolean).join(' · ')}
                </Row>
              );
            })}
          </Card>

          <Card title="Reminders" sum={<span>{setup.setup.reminderCount} sent</span>}
            foot={manager ? <>
                <button type="button" className={x.ghost} onClick={remind} disabled={!!remindWhy || busy !== null} aria-busy={busy === 'remind'}>{busy === 'remind' ? 'Sending…' : 'Remind now'}</button>
                <p className={x.note}>{remindWhy ?? (everUsed(setup.links) ? T.remindUsed(first, setup.progress.next?.label ?? '') : T.remindFresh(first))}</p>
              </> : <p className={x.note}>{T.remindNeedsManager}</p>}>
            <Row k="Automatic"
              end={stopped ? <StatusDot status="neutral" label="Stopped" />
                : !hasInquiry ? <StatusDot status="warn" label="Off" />
                : <><StatusDot status={paused ? 'warn' : 'ok'} label={paused ? 'Paused' : 'On'} />{canSetLive && detail && <button type="button" className={x.lnk} onClick={togglePause} disabled={busy !== null}>{paused ? 'Turn back on' : 'Pause'}</button>}</>}>
              {!stopped && !hasInquiry ? T.autoNoInquiry : T.autoRule}
            </Row>
            <Row k="Last reminder">{setup.setup.lastReminderAt ? dayTime(setup.setup.lastReminderAt) : 'None yet'}</Row>
            <Row k="Next automatic">{stopped || paused || !hasInquiry || !next ? 'None' : onStripe ? T.heldForStripe : `On or after ${day(next)}`}</Row>
            {remindErr && <p className={`${x.msg} ${x.badc}`} role="alert">{remindErr}</p>}
          </Card>

          <Card title="Notes and inquiry" sum={inq?.inquiryId ? 'From an inquiry' : 'No inquiry'}
            foot={inq?.inquiryId ? <><p className={x.note}>{T.inquiryFoot}</p><Link className={x.lnk} href={`/admin/inquiries/${encodeURIComponent(inq.inquiryId)}`}>Inquiry record ›</Link></> : undefined}>
            {inq?.inquiryId ? <>
              <Row k="Came from">{inq.source ?? <span className={x.muted}>Not recorded</span>}</Row>
              <Row k="Expected launch" end={lt ? <StatusDot status={lt} label={lt === 'bad' ? 'Passed' : 'Within 7 days'} /> : null}>
                <Launch inq={inq} onSaved={launch => setInq(cur => (cur ? { ...cur, launch } : cur))} />
              </Row>
              <Row k="Notes" className={x.wide}>{inq.notes === null ? <span className={x.muted}>{T.notesRole}</span> : <Notes inq={inq} onSaved={notes => setInq(cur => (cur ? { ...cur, notes } : cur))} />}</Row>
            </> : (
              <Row k="Notes and launch" className={x.wide}><span className={x.gap}>{T.noInquiry}</span></Row>
            )}
          </Card>

          <section className={`${g.glass} ${x.card} ${x.log} ${logOpen ? x.open : ''}`} aria-label="Activity">
            <div className={x.chd}>
              <h2><button type="button" className={x.disc} aria-expanded={logOpen} onClick={() => setLogOpen(v => !v)}>Activity</button></h2>
              <span className={x.n}>{activity.length}</span>
              <span className={x.sum}>{activity[0] ? `${logOpen ? '' : 'Show · '}last ${day(activity[0].at)}` : ''}</span>
              <svg className={x.chev} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
            </div>
            {logOpen && activity.slice(0, 60).map((a, i) => <Row key={i} k={day(a.at)} className={x.wide}>{a.text}</Row>)}
            {logOpen && !detail && <p className={`${x.msg} ${x.muted}`} style={{ paddingTop: 10 }}>{T.activityNeedsArea}</p>}
          </section>

          <p className={x.pfoot}>{T.pageFoot}</p>
        </div>
      </main>

      {dialog?.kind === 'setlive' && (
        <SetLiveDialog name={name} slug={detail?.course.slug ?? null} owner={ownerName} status={setup} onClose={() => setDialog(null)}
          onLive={async () => { setDialog(null); await reload(); say(T.wentLive(name, first)); }} onRefused={() => { reload(); }} />
      )}
      {dialog?.kind === 'resend' && (
        <ResendDialog courseId={courseId} who={dialog.who} email={dialog.email} staffId={dialog.staffId} workingSince={dialog.staffId ? dialog.since ?? null : working?.sentAt ?? null}
          onClose={() => setDialog(null)} onSent={async text => { setDialog(null); await reload(); say(text); }} />
      )}
      {dialog?.kind === 'revoke' && (
        <RevokeDialog courseId={courseId} linkId={dialog.linkId} who={first} onClose={() => setDialog(null)} onRevoked={async text => { setDialog(null); await reload(); say(text); }} />
      )}
      {toast && <div className={x.toast} role="status">{toast}</div>}
    </>
  );
}
