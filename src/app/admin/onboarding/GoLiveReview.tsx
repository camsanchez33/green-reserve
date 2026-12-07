'use client';

// SETUP-ANSWERS (Cam 2026-12-07: "should be able to see what the course is going to see when they set them live
// before it sends — it shouldn't just be set live and they're off"): Set live is a review first. Pressing Set live
// opens this box. It shows the checks, the go-live email exactly as it would go now (GET /api/admin/setup-answers
// ?part=golive: the subject and body from the builder that sends it, the short or the tour version by the send's own
// rule, and who gets it), the booking page itself as golfers will see it (the existing view-only look link, GET
// /api/admin/course-look, framed at phone width; "so we dont just send it blind") and what goes live for golfers (the
// first day they can book, the policy in describePolicy()'s words, the fees). Nothing is sent and nothing changes until
// "Set live and send", which is the caller's one request (PATCH /api/admin/course-detail active:true through
// stepUpFetch; the route asks the owner for step-up; the shared goLive() gate), and that button waits until the
// email, the booking page and the checks have all loaded.
// The email is shown in a sandboxed frame with nothing allowed: nothing in it can run or reach this page.
// The booking page's frame is NOT a security boundary. It is our own /preview page on our own origin, and it has to
// run its scripts and read its own data, so the frame allows scripts and same-origin; a frame with both can do what
// any page of ours can. That gives it no new privilege: it is the same page, with the same view-only token, that
// "See their booking page" already opens in a tab. The sandbox only keeps it from opening pop-ups, sending forms or
// navigating this window. next.config.ts lets /preview, and only /preview, be framed, and only by this site.
// Bound to the review: the last button sends back preview.email.reviewed (the version, the recipient and a hash of
// the subject and text shown). The route requires it, builds the email again, and answers 409 review_changed on any
// difference; this box then loads and shows the new email.
import { useCallback, useEffect, useState } from 'react';
import { Modal, ModalActions } from '@/components/ui/Modal';
import { StatusDot } from '@/components/ui/StatusDot';
import type { GoLivePreview, GoLiveReviewed } from '@/lib/setup-answers';
import { utcToZonedLocal, zonedLocalToUtc } from '@/lib/booking-open';
import { US_TIMEZONES } from '@/lib/course-time';
import x from './setup.module.css';
import a from './answers.module.css';
import { D } from './setup-terms';
import { A, previewPath } from './answers-terms';
import { AnswerRows } from './SetupAnswers';

type Sent = { ok: boolean; status: number; body: Record<string, unknown> };
export type LiveCheck = { key: string; label: string; ready: boolean };

export function GoLiveReview({ courseId, name, who, checks, canWait, send, onClose, onLive, onRefused }: {
  courseId: string; name: string;
  /** The owner's first name, or "The owner". */
  who: string;
  checks: LiveCheck[]; canWait: string[];
  /** The one request that sets it live. Called only by the last button, with the email that was reviewed (which
   *  version, to whom): the route refuses (409) if the email it would send is no longer that one. */
  send: (reviewed: GoLiveReviewed, bookingOpensAt: string) => Promise<Sent>;
  onClose: () => void; onLive: (answer: Record<string, unknown>) => void;
  /** The gate refused: the box keeps the server's words; the caller may re-read, or close it and say them itself. */
  onRefused?: (body: Record<string, unknown>) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [preview, setPreview] = useState<GoLivePreview | null>(null);
  const [state, setState] = useState<'loading' | 'in' | 'failed'>('loading');
  // The booking page as golfers will see it: the existing two-hour, view-only look link, framed at phone width.
  // 'loading' until the frame has really shown our /preview page; a refused or broken frame is 'failed'.
  const [pageUrl, setPageUrl] = useState<string | null>(null);
  const [pageState, setPageState] = useState<'loading' | 'in' | 'failed'>('loading');
  const ready = checks.every(c => c.ready);
  // OPENS-LATER (Cam 2026-12-07): when the booking page opens. `opens` is the picker's text in the course's own time zone;
  // the review is read again for each time chosen (the email says it), and Set live sends that exact instant with what
  // was reviewed, so the server refuses (409) if the two differ.
  const [opens, setOpens] = useState('');
  const [reading, setReading] = useState(false);
  const zone = preview?.opens.timezone;
  const chosen = zone && opens ? zonedLocalToUtc(opens, zone) : null;
  const behind = !!(chosen && preview && chosen.getTime() < Date.parse(preview.opens.earliest) - 60_000);
  const inSync = !!(chosen && preview && chosen.toISOString() === preview.opens.at && !reading);

  const loadPage = useCallback(async () => {
    setPageState('loading'); setPageUrl(null);
    try {
      const r = await fetch(`/api/admin/course-look?courseId=${encodeURIComponent(courseId)}`, { cache: 'no-store' });
      const d = r.ok ? ((await r.json().catch(() => null)) as { url?: unknown } | null) : null;
      const path = typeof d?.url === 'string' ? previewPath(d.url) : null;
      if (path) setPageUrl(path); else setPageState('failed');
    } catch { setPageState('failed'); }
  }, [courseId]);
  useEffect(() => { loadPage(); }, [loadPage]);
  const framed = (el: HTMLIFrameElement) => {
    // Loaded means the frame really shows the course's page. A frame the browser refused holds an error page of
    // another origin (reading it throws); an expired or invalid link shows /preview's own "Preview unavailable"
    // (marked data-preview-error). Neither counts: Set live stays off and Try again fetches a fresh link.
    try {
      const doc = el.contentDocument;
      const ok = !!doc && el.contentWindow?.location.pathname.startsWith('/preview/') === true && !doc.querySelector('[data-preview-error]');
      setPageState(ok ? 'in' : 'failed');
    } catch { setPageState('failed'); }
  };

  const load = useCallback(async (opensAt?: string, quiet = false) => {
    if (!quiet) setState('loading');
    try {
      const r = await fetch(`/api/admin/setup-answers?courseId=${encodeURIComponent(courseId)}&part=golive${opensAt ? `&opensAt=${encodeURIComponent(opensAt)}` : ''}`, { cache: 'no-store' });
      const d = r.ok ? ((await r.json().catch(() => null)) as GoLivePreview | null) : null;
      if (d?.email && d.live && d.opens) {
        setPreview(d); setState('in');
        // First read (or a re-read after the email changed): the picker shows the server's time, in the course's zone.
        if (!opensAt) setOpens(utcToZonedLocal(new Date(d.opens.at), d.opens.timezone));
      } else if (!quiet) setState('failed');
    } catch { if (!quiet) setState('failed'); }
    setReading(false);
  }, [courseId]);
  useEffect(() => { load(); }, [load]);
  const pick = (v: string) => {
    setOpens(v);
    const at = zone ? zonedLocalToUtc(v, zone) : null;
    if (!at || (preview && at.getTime() < Date.parse(preview.opens.earliest) - 60_000)) return;
    setReading(true);
    load(at.toISOString(), true);
  };

  const confirm = async () => {
    if (!preview) return;
    setBusy(true); setErr(null);
    const r = await send(preview!.email.reviewed, preview!.opens.at);
    setBusy(false);
    if (r.ok) { onLive(r.body); return; }
    // The email changed since it was shown: nothing was set live. Show the new one; they review again.
    if (r.status === 409 && r.body.code === 'review_changed') { setErr(String(r.body.error)); load(preview!.opens.at); return; }
    // The server's own words ("Before this course can go live: …"), then the page re-reads what changed.
    setErr(String(r.body.error));
    onRefused?.(r.body);
  };

  const e = preview?.email;
  const lv = preview?.live;
  return (
    <Modal title={A.title(name)} onClose={() => !busy && onClose()} dismissable={!busy} size="lg" className={a.wide}>
      <p className={x.dp}>{A.lead}</p>
      {checks.length > 0 && <div className={x.chk}>
        {checks.map(c => (
          <div key={c.key} className={x.crow}><span>{c.label}</span><StatusDot plain status={c.ready ? 'ok' : 'bad'} label={c.ready ? 'Ready' : 'Blocking'} /></div>
        ))}
      </div>}
      {canWait.length > 0 && <p className={`${x.dp} ${x.small}`}>Can wait: {canWait.join(' · ')}.</p>}
      {!ready && <p className={x.err}>{D.liveBlocked}</p>}

      {state === 'loading' && <div className={a.skel} aria-busy="true" aria-label="Loading the review" />}
      {state === 'failed' && <p className={x.err} role="alert">{A.previewFailed} <button type="button" className={x.lnk} onClick={() => load()}>Try again</button></p>}

      {e && lv && state === 'in' && <>
        <section className={a.sec} aria-label={A.opensHead}>
          <h3>{A.opensHead}</h3>
          <p className={`${x.dp} ${x.small}`}>{A.opensLead}</p>
          <label className={x.f} style={{ maxWidth: 280, marginTop: 8 }}>
            {A.opensLabel(US_TIMEZONES.find(t => t.id === zone)?.label ?? 'course')}
            <input type="datetime-local" value={opens} min={zone ? utcToZonedLocal(new Date(preview!.opens.earliest), zone) : undefined} onChange={ev => pick(ev.target.value)} disabled={busy} />
          </label>
          {!chosen && <p className={x.err} role="alert">{A.opensBad}</p>}
          {behind && <p className={x.err} role="alert">{A.opensPast}</p>}
        </section>

        <section className={a.sec} aria-label="The go-live email">
          <h3>{A.emailHead(who)}</h3>
          {e.due && e.subject ? (
            <div className={a.box}>
              <dl className={a.mailhead}>
                <dt>To</dt><dd>{e.toName ? `${e.toName} · ` : ''}{e.to}</dd>
                <dt>From</dt><dd>GreenReserve · {e.from}</dd>
                <dt>Subject</dt><dd><b>{e.subject}</b></dd>
                <dt>Version</dt><dd>{e.version === 'short' ? A.short : A.tour}</dd>
              </dl>
              <iframe title="The go-live email" sandbox="" srcDoc={e.html ?? ''} className={a.frame} />
            </div>
          ) : <p className={x.dp}>{e.whyNot === 'no_owner' ? A.noOwner : A.welcomed}</p>}
        </section>

        <section className={a.sec} aria-label="What golfers will see">
          <h3>{A.pageHead}</h3>
          {pageUrl && pageState !== 'failed' && (
            <div className={a.phone} aria-busy={pageState === 'loading'}>
              <iframe title="Their booking page as golfers will see it" src={pageUrl} sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" className={a.page} onLoad={ev => framed(ev.currentTarget)} />
            </div>
          )}
          {!pageUrl && pageState === 'loading' && <div className={a.skel} aria-busy="true" aria-label="Loading their booking page" />}
          {pageState === 'failed' && <p className={x.err} role="alert">{A.pageFailed} <button type="button" className={x.lnk} onClick={loadPage}>Try again</button></p>}
          <p className={`${x.dp} ${x.small}`} style={{ marginTop: 8 }}>
            {A.pageNote}{pageUrl && <> <a className={x.lnk} href={pageUrl} target="_blank" rel="noopener noreferrer">{A.pageOpen}</a></>}
          </p>
        </section>

        <section className={a.sec} aria-label="What goes live">
          <h3>{A.liveHead}</h3>
          <div className={a.box}>
            <AnswerRows rows={[
              { k: 'Booking page', v: `${lv.bookingUrl.replace(/^https?:\/\//, '')}, opens ${lv.opensText}` },
              lv.firstBookable ? { k: 'First day to book', v: `${lv.firstBookable}. ${lv.firstBookableNote}` } : { k: 'First day to book', v: lv.firstBookableNote, tone: 'bad', word: 'None yet' },
              { k: 'Golfers read', v: lv.policy.lines.join('\n'), pre: true },
              ...lv.fees,
            ]} />
          </div>
        </section>
      </>}

      {err && <p className={x.err} role="alert">{err}</p>}
      <ModalActions onCancel={onClose} onConfirm={confirm} confirmLabel={A.confirm(!!e?.due)} working={busy} disabled={!ready || state !== 'in' || pageState !== 'in' || !inSync || behind} />
    </Modal>
  );
}
