'use client';

// Onboarding v2, admin (Cam 2026-12-03, lanes/admin/onboarding-v2-admin-mockup.html; Cam 2026-12-04: one page per course).
// The Setup stage of a course's one page (inquiries/[id]/CoursePath): one status line with the one action, the seven
// steps as the backbone with what Set live checks under step 7, then Who's setting it up and Reminders. The brief,
// the notes list and the timeline are the page's, not this section's.
// What it reads and the mockup parts the product has no data for: setup-page.ts (GAPS).
// Gates are the routes': this hides what a login can't do and shows the server's words when it refuses.
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { StatusDot } from '@/components/ui/StatusDot';
import { useAdminSession } from '@/lib/admin-session-context';
import { MANAGER_PLUS } from '@/lib/admin-roles';
import g from '../admin-glass.module.css';
import x from './setup.module.css';
import { SESSION_ENDED } from '../courses/terms';
import { LAUNCH_TITLE } from './terms';
import { launchTone, launchDay } from './launch';
import { loadSetupV2, loadSetupList, SETUP_API, day, firstName, reminderBlocked, type SetupV2Status, type SetupListRow, type SetupLinkRow } from '../setup-v2';
import { statusLine, stepLines, ownerLinks, everUsed, workingLink, linkWord, linkSentLine, nextAutomatic, dayTime, reminderMode, reminderStatus, reminderSchedule, sentByWord, type StepLine } from './setup-page';
import { SetLiveDialog, ResendDialog, RevokeDialog, ChangeEmailDialog, send } from './SetupDialogs';
import { T, liveSaid } from './setup-terms';

// What this page reads of GET /api/admin/course-detail (Courses area, support+). Optional: without it the owner's
// details, the town, the team's names, the reminder pause and the relationship feed are not shown.
type Detail = {
  course: { name: string; city: string; state: string; slug: string; firstWentLiveAt: string | null; operator: { name: string; email: string; phone: string | null; lastLoginAt: string | null; twoFactorMethod?: string } | null };
  staff: { id: string; name: string; email: string; role: string }[];
  relationship: { feed: { at: string; kind: string; text: string; by?: string }[] };
  timeline: unknown[] | null;
  remindersPaused: boolean;
};
async function getJson<T>(url: string): Promise<{ status: number; data: T | null }> {
  try {
    const r = await fetch(url, { cache: 'no-store' });
    return { status: r.status, data: r.ok ? ((await r.json().catch(() => null)) as T | null) : null };
  } catch { return { status: 0, data: null }; }
}

const CHECK = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;

export function Row({ k, children, end, className = '' }: { k: React.ReactNode; children?: React.ReactNode; end?: React.ReactNode; className?: string }) {
  return <div className={`${x.r} ${className}`}><span className={x.k}>{k}</span><span className={x.v}>{children}</span>{end ? <span className={x.e}>{end}</span> : null}</div>;
}
export function Card({ title, sum, children, foot, n }: { title: string; sum?: React.ReactNode; children: React.ReactNode; foot?: React.ReactNode; n?: number }) {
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
      sum={live ? <StatusDot plain status="ok" label="Live" /> : <><span>{done} of {lines.length} done</span>{go && <StatusDot plain status={go.tone} label={go.tone === 'ok' ? 'Nothing blocking' : go.word} />}</>}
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
              <span className={x.e}><StatusDot plain status={l.tone} label={l.word} /></span>
            </div>
            {l.subs.map(sb => <Row key={sb.key} k={sb.label} className={x.sub} end={<StatusDot plain status={sb.tone} label={sb.word} />}>{sb.note}</Row>)}
          </li>
        ))}
      </ol>
    </Card>
  );
}

/** The expected launch day: kept on the inquiry (PATCH /api/admin/inquiries set_expected_launch, manager+). */
function Launch({ inquiryId, launch, today, canSet, onSaved }: { inquiryId: string; launch: string | null; today: string; canSet: boolean; onSaved: (launch: string | null) => void }) {
  const [draft, setDraft] = useState(launch ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setDraft(launch ?? ''); }, [launch]);
  const save = async (value: string | null) => {
    if (busy || (value ?? '') === (launch ?? '')) return;
    setBusy(true); setErr(null);
    const r = await send('/api/admin/inquiries', 'PATCH', { id: inquiryId, action: 'set_expected_launch', expectedLaunchAt: value });
    setBusy(false);
    if (!r.ok) { setErr(r.status === 401 ? SESSION_ENDED : String(r.body.error)); setDraft(launch ?? ''); return; }
    onSaved(typeof r.body.expectedLaunchAt === 'string' ? r.body.expectedLaunchAt.slice(0, 10) : null);
  };
  if (!canSet) return <>{launch ? launchDay(launch, today) : 'Not set'}</>;
  return (
    <span className={x.launchRow}>
      <input type="date" className="bg-transparent border border-line rounded-lg px-2 py-1 text-[13px] text-ink" aria-label="Expected launch date" title={LAUNCH_TITLE} value={draft} disabled={busy} onChange={e => setDraft(e.target.value)} />
      <button type="button" className={x.ghost} onClick={() => save(draft || null)} disabled={busy || !draft || draft === (launch ?? '')}>{busy ? 'Saving…' : 'Save'}</button>
      {launch && <button type="button" className={x.lnk} onClick={() => save(null)} disabled={busy}>Clear</button>}
      {err && <span className={x.badc} role="alert">{err}</span>}
    </span>
  );
}

/** The expected launch row. It sits in the page's Notes card (CoursePath), with the inquiry it is kept on; moved out
 *  of Reminders (Cam 2026-12-05). Setting it is manager+ (the route's gate). */
export function LaunchRow({ inquiryId, launch, today, onSaved }: { inquiryId: string; launch: string | null; today: string; onSaved: (launch: string | null) => void }) {
  const session = useAdminSession();
  const lt = launchTone(launch, today);
  return (
    <Row k="Expected launch" end={lt ? <StatusDot plain status={lt} label={lt === 'bad' ? 'Passed' : 'Within 7 days'} /> : null}>
      <Launch inquiryId={inquiryId} launch={launch} today={today} canSet={MANAGER_PLUS.includes(session.role)} onSaved={onSaved} />
    </Row>
  );
}

/** Reminders (Cam 2026-12-05): the status line, the schedule as steps, every reminder that went with its words, the
 *  one they get next, and the actions together. The words show for support and up (the route's contact rule). */
function Reminders({ setup, first, manager, canPause, hasInquiry, paused, remindWhy, busy, err, onRemind, onPause }: {
  setup: SetupV2Status; first: string; manager: boolean; canPause: boolean; hasInquiry: boolean; paused: boolean;
  remindWhy: string | null; busy: 'remind' | 'pause' | null; err: string | null; onRemind: () => void; onPause: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const mode = reminderMode(setup, { hasInquiry, paused });
  const st = reminderStatus(mode, nextAutomatic(setup));
  const sched = reminderSchedule(setup, mode);
  const sent = setup.reminders ?? [];
  const total = setup.reminderTotal ?? sent.length;
  const moreKept = Math.max(0, total - sent.length); // kept, past the 20 listed
  const earlier = Math.max(0, setup.setup.reminderCount - total); // sent before history was kept
  const words = !!setup.reminderWords;
  const nx = setup.nextReminder ?? null;
  const showPause = canPause && hasInquiry && mode !== 'stopped';
  return (
    <Card title="Reminders" sum={<StatusDot plain status={st.tone} label={st.label} />}
      foot={manager ? <>
          <button type="button" className={x.ghost} onClick={onRemind} disabled={!!remindWhy || busy !== null} aria-busy={busy === 'remind'}>{busy === 'remind' ? 'Sending…' : 'Remind now'}</button>
          {showPause && <button type="button" className={x.ghost} onClick={onPause} disabled={busy !== null} aria-busy={busy === 'pause'}>{paused ? 'Turn back on' : 'Pause'}</button>}
          <p className={x.note}>{mode === 'off' && !remindWhy ? T.autoNoInquiry : remindWhy ?? (everUsed(setup.links) ? T.remindUsed(first, setup.progress.next?.label ?? '') : T.remindFresh(first))}</p>
        </> : <p className={x.note}>{T.remindNeedsManager}</p>}>
      <Row k="Schedule" className={x.wide}>
        <ul className={x.rl}>
          {sched.earlier > 0 && <li className={x.rli}><span className={`${x.sn} ${x.rsn} ${x.dn}`}>{CHECK}</span><span className={x.rthen}>{T.earlierSent(sched.earlier)}</span></li>}
          {sched.lines.map(l => (
            <li key={l.key} className={x.rli}>
              <span className={`${x.sn} ${x.rsn} ${l.done ? x.dn : ''}`}>{l.done ? <>{CHECK}<span className="sr-only">Sent</span></> : null}</span>
              <b className={l.done ? x.rdone : undefined}>{l.label}</b>
              <span className={x.muted}>{l.text}</span>
            </li>
          ))}
          {mode !== 'stopped' && <li className={x.rli}><span className={`${x.sn} ${x.rsn} ${x.lt}`} /><span className={x.rthen}>{sched.then}</span></li>}
        </ul>
      </Row>
      <Row k="Sent" className={x.wide}>
        {sent.length === 0 && earlier <= 0 && moreKept <= 0 && <span className={x.muted}>{T.noneSent}</span>}
        {sent.length > 0 && (
          <ul className={x.rl}>
            {sent.map(r => (
              <li key={r.id} className={x.rsent}>
                <span className={x.rwhen}>{dayTime(r.sentAt)}</span>
                <span className={x.rmeta}><span className={x.rwho}>{sentByWord(r)}</span><span className={x.rstep}>step: {r.stepLabel}{r.newLink ? ' · new link' : ''}</span></span>
                {words && r.text !== null && <button type="button" className={x.lnk} aria-expanded={open === r.id} onClick={() => setOpen(o => (o === r.id ? null : r.id))}>{open === r.id ? 'Hide' : 'View'}</button>}
                {open === r.id && r.text !== null && (
                  <div className={x.rmail}>
                    {r.to && <small>{T.nextTo(r.to)}</small>}
                    <b>Subject: {r.subject}</b>
                    <span className={x.pre}>{r.text}</span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {moreKept > 0 && <small className={x.rfoot}>{T.andEarlier(moreKept)}</small>}
        {earlier > 0 && <small className={x.rfoot}>{T.sentBefore(earlier)}</small>}
        {!words && sent.length > 0 && <small className={x.rfoot}>{T.wordsNeedRole}</small>}
      </Row>
      {nx && (
        <Row k="What they’ll get next" className={x.wide}>
          {words && nx.text !== null ? (
            <div className={x.rmail}>
              {nx.to && <small>{T.nextTo(nx.to)}</small>}
              <b>Subject: {nx.subject}</b>
              <span className={x.pre}>{nx.text}</span>
              <small>{nx.newLink ? T.nextNewLink : T.nextPlainLink}</small>
            </div>
          ) : <>step: {nx.stepLabel}{nx.newLink ? ' · new link' : ''}<br /><small>{T.wordsNeedRole}</small></>}
        </Row>
      )}
      {err && <p className={`${x.msg} ${x.badc}`} role="alert">{err}</p>}
    </Card>
  );
}

type Dialog = { kind: 'setlive' } | { kind: 'email'; live: boolean } | { kind: 'resend'; staffId: string | null; who: string; email: string | null; since?: string | null } | { kind: 'revoke'; linkId: string } | null;

export type SetupLoaded = { setup: SetupV2Status; nameOf: (l: SetupLinkRow) => string };

/** The Setup stage. `inquiryId`: the inquiry the course came from (none for a course added by hand); the expected
 *  launch is the page's (LaunchRow, in its Notes card). `onLoaded`: the page merges the setup's own events into its
 *  timeline. `onLive`: the page re-reads its stage. */
export function SetupSection({ courseId, courseName, inquiryId, onLoaded, onLive }: {
  courseId: string; courseName: string; inquiryId: string | null;
  onLoaded: (l: SetupLoaded) => void; onLive: () => void;
}) {
  const session = useAdminSession();
  const manager = MANAGER_PLUS.includes(session.role);
  const canSetLive = manager && session.areas.includes('courses'); // PATCH course-detail's gate
  const [setup, setSetup] = useState<SetupV2Status | null>(null);
  const [state, setState] = useState<'loading' | 'on' | 'missing'>('loading');
  const [row, setRow] = useState<SetupListRow | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailStatus, setDetailStatus] = useState(0);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState<'remind' | 'pause' | null>(null);
  const [remindErr, setRemindErr] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // A go-live email that didn't send stays on screen until dismissed (never a passing toast).
  const [liveNote, setLiveNote] = useState<string | null>(null);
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
  const reload = useCallback(() => Promise.all([loadSetup(), loadDetail()]), [loadSetup, loadDetail]);
  useEffect(() => { setState('loading'); loadSetup(); loadDetail(); }, [loadSetup, loadDetail]);

  const op = detail?.course.operator ?? null;
  const ownerLink = setup ? ownerLinks(setup.links)[0] ?? null : null;
  const ownerName = op?.name ?? null;
  const ownerEmail = op?.email ?? ownerLink?.email ?? null;
  const first = firstName(ownerName) || 'The owner';
  // "Waiting on" is the list's (it alone knows when Stripe is reviewing); the owner's first name otherwise.
  const waiting = setup?.live ? null : row?.waitingOn ?? (setup?.progress.next ? firstName(ownerName) || 'the owner' : null);
  const staffName = useCallback((l: SetupLinkRow) => (l.staffId ? detail?.staff.find(st => st.id === l.staffId)?.name ?? 'a manager' : firstName(ownerName) || 'the owner'), [detail, ownerName]);
  useEffect(() => { if (setup) onLoaded({ setup, nameOf: staffName }); }, [setup, staffName, onLoaded]);

  if (state === 'loading') return <div className={`${g.glass} ${x.skel}`} aria-busy="true" aria-label="Loading the setup" />;
  if (state !== 'on' || !setup) {
    return (
      <div className={`${g.glass} ${g.note}`} role="alert">
        <span>{T.missing}</span>
        <button type="button" onClick={() => { setState('loading'); loadSetup(); }}>Try again</button>
      </div>
    );
  }

  const st = statusLine(setup, { owner: ownerName, waiting, liveAt: detail?.course.firstWentLiveAt });
  const lines = stepLines(setup, { owner: ownerName, waiting });
  const links = ownerLinks(setup.links);
  const used = links.find(l => l.state === 'used') ?? null;
  const working = workingLink(setup.links);
  // Has the owner a password of their own (route: recipientHasPassword)? Then the email is a live login.
  const ownerLive = !!used || !!op?.lastLoginAt;
  const canEditEmail = manager && (!ownerLive || session.role === 'owner');
  const managerLinks = [...new Map(setup.links.filter(l => l.staffId).map(l => [l.staffId!, l])).values()]; // newest per person (newest first)
  const blocked = reminderBlocked(setup.setup.lastReminderAt);
  const stopped = setup.live || !setup.progress.next || !!setup.setup.readyAt;
  const onStripe = waiting === 'Stripe';
  const remindWhy = setup.live ? T.remindLive : stopped ? T.remindNothingLeft(first) : onStripe ? T.remindStripe(first) : blocked;
  const hasInquiry = detail ? detail.timeline !== null : !!inquiryId;
  const paused = !!detail?.remindersPaused;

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
      <section className={`${g.glass} ${x.card} ${x.now}`} aria-label="Setup">
        <p className={x.nowline}><StatusDot status={st.tone} /><b>{st.say}</b><span className={x.facts}>{st.facts}</span></p>
        {action && <div className={x.pha}>{action}</div>}
        {liveNote && <p className={x.err} role="alert" style={{ flexBasis: '100%' }}>{liveNote} <button type="button" className={x.lnk} onClick={() => setLiveNote(null)}>Dismiss</button></p>}
      </section>

      <Steps lines={lines} live={setup.live} />

      <Card title="Who’s setting it up"
        sum={used ? <StatusDot plain status="ok" label="Signs in with a password" /> : working ? <StatusDot plain status={working.state === 'opened' ? 'ok' : 'warn'} label={`Link works until ${day(working.expiresAt)}`} /> : <StatusDot plain status="bad" label="No working link" />}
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
          <Row k="Email" end={manager ? <button type="button" className={x.lnk} disabled={!canEditEmail} title={canEditEmail ? undefined : T.emailNeedsOwner} onClick={() => setDialog({ kind: 'email', live: ownerLive })}>Edit</button> : null}>
            <a href={`mailto:${op.email}`}>{op.email}</a>
            {manager && !canEditEmail && <><br /><small className={x.muted}>{T.emailNeedsOwner}</small></>}
          </Row>
          <Row k="Phone">{op.phone ? <a href={`tel:${op.phone.replace(/[^\d+]/g, '')}`}>{op.phone}</a> : <span className={x.muted}>Not on file</span>}</Row>
          <Row k="Last signed in">{op.lastLoginAt ? dayTime(op.lastLoginAt) : 'Never'}</Row>
        </> : (
          <Row k="Owner">{ownerEmail ? <a href={`mailto:${ownerEmail}`}>{ownerEmail}</a> : <span className={x.muted}>{detailStatus === 403 ? T.ownerNeedsArea : T.ownerNotLoaded}</span>}</Row>
        )}
        {links.length === 0 && <Row k="Setup link" end={<StatusDot plain status="bad" label="Not sent" />}>None sent</Row>}
        {links.slice(0, 6).map((l, i) => { const w = linkWord(l, i === 0); return <Row key={l.id} k={i === 0 ? 'Setup link' : 'Earlier link'} end={<StatusDot plain status={w.tone} label={w.text} />}>{linkSentLine(l)}</Row>; })}
        {managerLinks.map(l => {
          const w = linkWord(l, true); const who = detail?.staff.find(s2 => s2.id === l.staffId)?.name ?? 'Manager';
          return (
            <Row key={l.id} k="Manager link" end={<><StatusDot plain status={w.tone} label={w.text} />{manager && l.state !== 'used' && <button type="button" className={x.lnk} onClick={() => setDialog({ kind: 'resend', staffId: l.staffId, who: firstName(who) || 'them', email: l.email, since: l.state === 'sent' || l.state === 'opened' ? l.sentAt : null })}>Resend</button>}</>}>
              {[who, l.email, `sent ${day(l.sentAt)}`].filter(Boolean).join(' · ')}
            </Row>
          );
        })}
      </Card>

      <Reminders setup={setup} first={first} manager={manager} canPause={canSetLive && !!detail} hasInquiry={hasInquiry} paused={paused}
        remindWhy={remindWhy} busy={busy} err={remindErr} onRemind={remind} onPause={togglePause} />

      {dialog?.kind === 'setlive' && (
        <SetLiveDialog name={courseName} slug={detail?.course.slug ?? null} owner={ownerName} status={setup} onClose={() => setDialog(null)}
          onLive={async answer => { setDialog(null); await reload(); const o = liveSaid(courseName, first, answer); if (o.failed) setLiveNote(o.text); else say(o.text); onLive(); }} onRefused={() => { reload(); }} />
      )}
      {dialog?.kind === 'resend' && (
        <ResendDialog courseId={courseId} who={dialog.who} email={dialog.email} staffId={dialog.staffId} workingSince={dialog.staffId ? dialog.since ?? null : working?.sentAt ?? null}
          onClose={() => setDialog(null)} onSent={async text => { setDialog(null); await reload(); say(text); }} />
      )}
      {dialog?.kind === 'email' && op && (
        <ChangeEmailDialog courseId={courseId} who={first} email={op.email} live={dialog.live} textedCodes={op.twoFactorMethod === 'sms' && !!op.phone} onClose={() => setDialog(null)}
          onChanged={async text => { if (text) setDialog(null); await reload(); if (text) say(text); }} />
      )}
      {dialog?.kind === 'revoke' && (
        <RevokeDialog courseId={courseId} linkId={dialog.linkId} who={first} onClose={() => setDialog(null)} onRevoked={async text => { setDialog(null); await reload(); say(text); }} />
      )}
      {toast && <div className={x.toast} role="status">{toast}</div>}
    </>
  );
}
