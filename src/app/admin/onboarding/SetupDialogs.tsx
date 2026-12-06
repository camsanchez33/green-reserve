'use client';

// Onboarding v2, admin pages: the boxes that confirm an action before it is sent. Each one sends exactly one
// request to a route that already exists and shows the server's own words when it is refused:
//   Set live            PATCH /api/admin/course-detail { courseId, active: true } (the shared goLive() gate), through
//                       stepUpFetch like the course page's Set live
//   Send a new link     POST /api/admin/course-setup { action: 'resend', courseId, staffId? }
//   Revoke              POST /api/admin/course-setup { action: 'revoke', courseId, linkId }
//   Change email        POST /api/admin/course-setup { action: 'change_owner_email', courseId, email, reason? }, through
//                       stepUpFetch (a live login needs the owner's step-up); then, before they have a password, the
//                       same resend as Send a new link, to the new address
//   Add a course        POST /api/admin/course-setup { action: 'create_and_send', … } with no inquiry
// The client only hides: every gate is the route's.
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Modal, ModalActions } from '@/components/ui/Modal';
import { StatusDot } from '@/components/ui/StatusDot';
import { INPUT } from '@/components/ui/field';
import { stepUpFetch } from '@/lib/step-up-client';
import { SETUP_API, firstName, day, type SetupV2Status, type CreateForm } from '../setup-v2';
import { courseHref, setLiveChecks } from './setup-page';
import { D } from './setup-terms';
import x from './setup.module.css';

type Sent = { ok: boolean; status: number; body: Record<string, unknown> };
/** One JSON request; never throws. A refusal keeps the server's `error` words. */
export async function send(url: string, method: 'POST' | 'PATCH', body: Record<string, unknown>, stepUp = false): Promise<Sent> {
  try {
    const init = { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    const r = stepUp ? await stepUpFetch(url, init) : await fetch(url, init);
    const b = ((await r.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    return { ok: r.ok, status: r.status, body: r.ok ? b : { ...b, error: typeof b.error === 'string' && b.error ? b.error : D.failed(r.status) } };
  } catch {
    return { ok: false, status: 0, body: { error: D.networkError } };
  }
}

export function SetLiveDialog({ name, slug, owner, status, onClose, onLive, onRefused }: {
  name: string; slug: string | null; owner: string | null; status: SetupV2Status;
  onClose: () => void; onLive: (answer: Record<string, unknown>) => void; onRefused: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { checks, canWait } = setLiveChecks(status);
  const ready = checks.every(c => c.ready);
  const who = firstName(owner) || 'The owner';
  const confirm = async () => {
    setBusy(true); setErr(null);
    const r = await send('/api/admin/course-detail', 'PATCH', { courseId: status.courseId, active: true }, true);
    setBusy(false);
    if (r.ok) { onLive(r.body); return; }
    // The server's own words ("Before this course can go live: …"), then the page re-reads what changed.
    setErr(String(r.body.error));
    onRefused();
  };
  return (
    <Modal title={`Set ${name} live?`} onClose={() => !busy && onClose()} dismissable={!busy} size="lg">
      <p className={x.dp}>{D.liveBook(slug)}</p>
      <div className={x.chk}>
        {checks.map(c => (
          <div key={c.key} className={x.crow}><span>{c.label}</span><StatusDot plain status={c.ready ? 'ok' : 'bad'} label={c.ready ? 'Ready' : 'Blocking'} /></div>
        ))}
      </div>
      {canWait.length > 0 && <p className={`${x.dp} ${x.small}`}>Can wait: {canWait.join(' · ')}.</p>}
      {ready && !err && <p className={x.dp}>{D.liveThen(who)}</p>}
      {!ready && !err && <p className={x.err}>{D.liveBlocked}</p>}
      {err && <p className={x.err} role="alert">{err}</p>}
      <ModalActions onCancel={onClose} onConfirm={confirm} confirmLabel="Set live" working={busy} disabled={!ready} />
    </Modal>
  );
}

export function ResendDialog({ courseId, who, email, staffId, workingSince, onClose, onSent }: {
  courseId: string; who: string; email: string | null; staffId: string | null; workingSince: string | null;
  onClose: () => void; onSent: (text: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const confirm = async () => {
    setBusy(true); setErr(null);
    const r = await send(SETUP_API, 'POST', { action: 'resend', courseId, ...(staffId ? { staffId } : {}) });
    setBusy(false);
    if (!r.ok) { setErr(String(r.body.error)); return; }
    const to = String(r.body.sentTo ?? '') || who;
    onSent(D.resent(to, !!r.body.alreadySetUp));
  };
  return (
    <Modal title={`Send ${who} a new setup link?`} onClose={() => !busy && onClose()} dismissable={!busy}>
      <p className={x.dp}>{D.resendTo(email)}</p>
      <p className={x.dp}>{D.resendOld(workingSince ? day(workingSince) : null)}</p>
      {err && <p className={x.err} role="alert">{err}</p>}
      <ModalActions onCancel={onClose} onConfirm={confirm} confirmLabel="Send new link" working={busy} />
    </Modal>
  );
}

export function RevokeDialog({ courseId, linkId, who, onClose, onRevoked }: { courseId: string; linkId: string; who: string; onClose: () => void; onRevoked: (text: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const confirm = async () => {
    setBusy(true); setErr(null);
    const r = await send(SETUP_API, 'POST', { action: 'revoke', courseId, linkId });
    setBusy(false);
    if (!r.ok) { setErr(String(r.body.error)); return; }
    onRevoked(D.revoked(who, Number(r.body.revoked)));
  };
  return (
    <Modal title={`Turn off ${who}’s setup link?`} danger onClose={() => !busy && onClose()} dismissable={!busy}>
      <p className={x.dp}>{D.revokeBody(who)}</p>
      {err && <p className={x.err} role="alert">{err}</p>}
      <ModalActions onCancel={onClose} onConfirm={confirm} confirmLabel="Revoke link" danger working={busy} />
    </Modal>
  );
}

/** Cam 2026-12-05: change the owner's email. `live`: they already sign in (a reason is asked, and the route needs the
 *  owner role and step-up). After a change before they have a password, the box offers the setup link to the new
 *  address. The server's words show when it refuses (an address in use, a bad one). */
export function ChangeEmailDialog({ courseId, who, email, live, textedCodes, onClose, onChanged }: {
  /** textedCodes: their sign-in codes go by text (the login route's rule: method sms and a phone on file). */
  courseId: string; who: string; email: string; live: boolean; textedCodes: boolean;
  /** null: changed, the box stays open on its success state (the card re-reads). A text: done, close and say it. */
  onClose: () => void; onChanged: (text: string | null) => void;
}) {
  const [value, setValue] = useState(email);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ to: string; text: string } | null>(null);
  const changed = value.trim().toLowerCase() !== email.trim().toLowerCase();
  const save = async () => {
    setBusy(true); setErr(null);
    const r = await send(SETUP_API, 'POST', { action: 'change_owner_email', courseId, email: value, ...(live ? { reason: why } : {}) }, true);
    setBusy(false);
    if (!r.ok) { setErr(String(r.body.error)); return; }
    const to = String(r.body.email ?? value);
    if (r.body.live) { onChanged(D.emailChangedLive(to, (r.body.notified as { old: boolean; new: boolean } | null) ?? null)); return; }
    setDone({ to, text: D.emailChanged(to, Number(r.body.revoked) || 0) });
    onChanged(null); // the card re-reads; the box stays open on its success state
  };
  const sendLink = async () => {
    setBusy(true); setErr(null);
    const r = await send(SETUP_API, 'POST', { action: 'resend', courseId });
    setBusy(false);
    if (!r.ok) { setErr(String(r.body.error)); return; }
    onChanged(D.resent(String(r.body.sentTo ?? done?.to ?? ''), !!r.body.alreadySetUp));
  };
  if (done) {
    return (
      <Modal title={D.emailTitle(who)} onClose={() => !busy && onClose()} dismissable={!busy}>
        <p className={x.dp} role="status">{done.text}</p>
        {err && <p className={x.err} role="alert">{err}</p>}
        <div className="flex items-center justify-end gap-2 mt-4">
          <button type="button" className={x.ghost} onClick={onClose} disabled={busy}>Close</button>
          <button type="button" className={`bg-pine text-white rounded-lg ${x.btn}`} onClick={sendLink} disabled={busy} aria-busy={busy}>{busy ? 'Sending…' : D.emailSendLink}</button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={D.emailTitle(who)} onClose={() => !busy && onClose()} dismissable={!busy}>
      <p className={x.dp}>{live ? D.emailLive(who, textedCodes) : D.emailFresh(who)}</p>
      <div className="space-y-3">
        <label className="block">
          <span className="block text-[13px] font-semibold text-ink mb-1">Email</span>
          <input type="email" autoComplete="off" className={`${INPUT} w-full`} value={value} disabled={busy} maxLength={200} onChange={e => setValue(e.target.value)} />
        </label>
        {live && (
          <label className="block">
            <span className="block text-[13px] font-semibold text-ink mb-1">{D.emailWhy}</span>
            <textarea rows={2} className={`${INPUT} w-full`} value={why} disabled={busy} maxLength={500} onChange={e => setWhy(e.target.value)} />
          </label>
        )}
      </div>
      {err && <p className={x.err} role="alert">{err}</p>}
      <ModalActions onCancel={onClose} onConfirm={save} confirmLabel="Save" working={busy} disabled={!value.trim() || !changed || (live && why.trim().length < 4)} />
    </Modal>
  );
}

const FIELDS: [keyof CreateForm, string, string, number][] = [
  ['courseName', 'Course name', 'text', 120], ['city', 'Town', 'text', 80], ['state', 'State', 'text', 40],
  ['ownerName', 'Owner name', 'text', 120], ['ownerEmail', 'Owner email', 'email', 200],
];

/** A course that came directly, with no inquiry: the course, its owner login and setup, and the emailed link. */
export function CreateCourseDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [form, setForm] = useState<CreateForm>({ courseName: '', city: '', state: '', ownerName: '', ownerEmail: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ text: string; href: string | null } | null>(null);
  const filled = FIELDS.every(([k]) => form[k].trim());
  const submit = async () => {
    setBusy(true); setErr(null);
    const r = await send(SETUP_API, 'POST', { action: 'create_and_send', ...form });
    const id = typeof r.body.courseId === 'string' ? r.body.courseId : null;
    if (r.ok && id && r.body.emailSent !== false) { router.push(courseHref(id)); return; }
    setBusy(false);
    if (r.ok && id) { setErr({ text: D.createdNoEmail(String(r.body.emailError ?? 'unknown error')), href: courseHref(id) }); return; }
    setErr({ text: String(r.body.error ?? D.failed(r.status)), href: id ? courseHref(id) : null });
  };
  return (
    <Modal title="Create course and send setup link" onClose={() => !busy && onClose()} dismissable={!busy}>
      <p className={x.dp}>{D.createLead}</p>
      <div className="space-y-3">
        {FIELDS.map(([k, label, type, max]) => (
          <label key={k} className="block">
            <span className="block text-[13px] font-semibold text-ink mb-1">{label}</span>
            <input type={type} className={`${INPUT} w-full`} value={form[k]} disabled={busy} maxLength={max} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} />
          </label>
        ))}
      </div>
      <ol className={x.what} style={{ listStyle: 'decimal' }}>
        {D.createSteps.map(t => <li key={t}>{t}</li>)}
      </ol>
      {err && <p className={x.err} role="alert">{err.text}{err.href && <> <Link className="font-medium underline" href={err.href}>Open the course</Link></>}</p>}
      <ModalActions onCancel={onClose} onConfirm={submit} confirmLabel="Create and send" working={busy} disabled={!filled} />
    </Modal>
  );
}
