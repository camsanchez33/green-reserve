'use client';
// Event setup, simpler (Cam 2026-12-02): a player on the course's list finds themselves by email and is sent to
// their own pay link. #750 (Cam 2026-12-13, "Tighten it"): they prove the email first. Send code
// (/api/event-players-pay/[id]/code) answers the same for every address; the code and the email then go to
// /api/event-players-pay/[id] (lib/event-players-pay payWithCode), which hands back every player on that email with
// their own pay link or "paid" (EVENT-PAY-CODE, Cam 2026-12-13, "Yes, cover all": one code, so a couple or an
// organizer pays for everyone on their email). One player to pay goes straight to their page; several are listed,
// each page opening in a new tab so the list stays. Over a cap the send is refused out loud (429, "Too many codes for
// this address"), shown in place of the "on its way" note, and the code box still shows (#755 review), so a code
// already in the inbox can be typed (the tries caps still apply). While several players are listed the summary card
// leaves out its one-player "You pay" line (PayTotal). Nothing is charged here; the pay page takes the payment.
import { useEffect, useRef, useState } from 'react';
import { INPUT as FIELD } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/StatusDot';
import { CodeInput } from '@/components/ui/CodeInput';
// Only our own pay page, by path: the server builds the URLs from NEXT_PUBLIC_URL, so their origin is not compared.
import { payPathOf } from '@/lib/event-pay-path';
import { useSetSeveralPlayers } from './PayTotal';

const CARD_L = 'bg-card rounded-lg shadow-card';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ERR = 'text-sm text-bad bg-bad/5 border border-bad/20 rounded-md px-3 py-2';
const BTN = 'w-full py-3.5 rounded-md font-medium text-sm flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-70';
const BTN_STYLE = { backgroundColor: 'var(--g-acc)', color: 'var(--g-on-acc)' };

type Player = { name: string; payPath?: string; paid?: boolean; error?: string };

export default function FindMe({ eventId, token, courseName, coursePhone }: { eventId: string; token: string; courseName: string; coursePhone: string | null }) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'' | 'send' | 'verify'>('');
  const [error, setError] = useState('');
  const [codeErr, setCodeErr] = useState('');
  const [note, setNote] = useState('');
  const [players, setPlayers] = useState<Player[] | null>(null);
  // The last send was refused (a 429): the code box shows for a code already sent, without saying one was just sent.
  const [refused, setRefused] = useState(false);
  const setSeveral = useSetSeveralPlayers();
  useEffect(() => { setSeveral(!!players && players.length > 1); }, [players, setSeveral]);
  const codeRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const verifying = useRef(false);
  // Back from a player's pay page can restore this page from the browser's back/forward cache with the guard still
  // set (it stays set while leaving), which would leave Continue doing nothing; clear it when that happens.
  useEffect(() => {
    const onShow = (ev: PageTransitionEvent) => { if (ev.persisted) verifying.current = false; };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  async function sendCode(again = false) {
    setError(''); setNote('');
    const v = email.trim();
    if (!EMAIL.test(v)) { setError('Enter your email.'); emailRef.current?.focus(); return; }
    setBusy('send');
    try {
      const res = await fetch(`/api/event-players-pay/${eventId}/code`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, email: v }) });
      const data = await res.json().catch(() => ({}));
      // Over a cap (429) the server says so plainly; that shows here, never the "on its way" note. The code box still
      // shows, keeping anything typed in it, so a code that came earlier can be used (#755 review).
      if (res.status === 429) {
        setError(data.error || 'Too many tries. Wait a few minutes, or call the course.');
        setStep('code'); setRefused(true); setCodeErr('');
        setTimeout(() => codeRef.current?.focus(), 0);
        return;
      }
      if (!res.ok) { setError(data.error || 'That didn’t go through. Try again.'); return; }
      setStep('code'); setRefused(false); setCode(''); setCodeErr('');
      if (again) setNote('If that email is on the list, a new code is on its way.');
      setTimeout(() => codeRef.current?.focus(), 0);
    } catch {
      setError('Network error: the code was not sent. Check your connection and try again.');
    } finally { setBusy(''); }
  }

  async function verify() {
    // A whole code sends itself; a tap of the button at the same moment is not a second try.
    if (verifying.current) return;
    setError(''); setNote('');
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6) { setCodeErr('Enter the 6 digits from the email.'); codeRef.current?.focus(); return; }
    setCodeErr('');
    verifying.current = true;
    let leaving = false;
    setBusy('verify');
    try {
      const res = await fetch(`/api/event-players-pay/${eventId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, email: email.trim(), code: digits }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.code === 'bad_code') { setCodeErr(data.error || 'That code didn’t work. Check it, or send a new one.'); codeRef.current?.focus(); return; }
        setError(data.error || 'That didn’t go through. Send a new code and try again.');
        return;
      }
      const list: Player[] = Array.isArray(data.players)
        ? data.players.map((p: { name?: unknown; payUrl?: unknown; paid?: unknown; error?: unknown }) => ({
          name: String(p.name ?? ''), payPath: payPathOf(p.payUrl, window.location.origin), paid: p.paid === true, error: typeof p.error === 'string' ? p.error : undefined,
        }))
        : [];
      // One player to pay: straight to their page, as before.
      if (list.length === 1 && list[0].payPath) { leaving = true; window.location.href = list[0].payPath; return; }
      if (list.length && list.every(p => p.paid || p.payPath || p.error)) { setPlayers(list); return; }
      setError('That didn’t go through. Send a new code and try again, or ask the course.');
    } catch {
      setError('Network error. Check your connection and try again.');
    } finally { setBusy(''); if (!leaving) verifying.current = false; }
  }

  if (players && players.every(p => p.paid)) return (
    <div className={`${CARD_L} p-5`}>
      <h2 className="font-serif text-[22px] font-semibold text-ink flex items-center gap-2"><StatusDot status="ok" />{players.length === 1 ? 'You’ve paid' : 'Everyone has paid'}</h2>
      <p className="text-sm text-ink mt-2">{players.length === 1 ? `${courseName} has your payment for this event.` : `${courseName} has a payment for every player on ${email.trim()}.`} There’s nothing more to do.</p>
    </div>
  );

  if (players) return (
    <div className={`${CARD_L} p-5`}>
      <h2 className="font-serif text-[22px] font-semibold text-ink">Pay for each player</h2>
      <p className="text-[13.5px] text-ink-soft mt-1">These players are on the list under {email.trim()}. Each pays on their own page, which opens in a new tab.</p>
      <ul className="divide-y divide-line-soft mt-3 text-[14px]">
        {players.map((p, i) => (
          <li key={i} className="flex items-center justify-between gap-3 py-2.5">
            <span className="text-ink min-w-0 truncate">{p.name}</span>
            {p.paid ? <StatusDot status="ok" label="Paid" />
              : p.payPath ? <a href={p.payPath} target="_blank" rel="noopener noreferrer" className="shrink-0 px-4 py-2 rounded-md font-medium text-sm hover:opacity-90" style={BTN_STYLE}>Pay</a>
              : <span className="text-[13px] text-bad text-right">{p.error || 'Not ready. Send a new code and try again.'}</span>}
          </li>
        ))}
      </ul>
      {players.some(p => p.error) && (
        <p className="text-[13px] text-ink-soft mt-3">
          <button type="button" className="underline hover:text-ink disabled:opacity-70" disabled={!!busy} onClick={() => { setPlayers(null); sendCode(true); }}>Send a new code</button>
        </p>
      )}
    </div>
  );

  const askCourse = <p className="text-[13px] text-ink-soft">Not on the list, or no email? {coursePhone ? `Call ${courseName} at ${coursePhone}.` : `Ask ${courseName}.`}</p>;

  if (step === 'email') return (
    <form noValidate onSubmit={e => { e.preventDefault(); sendCode(); }} className={`${CARD_L} p-5 space-y-4`}>
      <div>
        <h2 className="font-serif text-[22px] font-semibold text-ink">Pay your entry</h2>
        <p className="text-[13.5px] text-ink-soft mt-1">Use the email you gave {courseName}. We’ll email you a code, then open your own payment page.</p>
      </div>
      <label className="block"><span className="block text-[13px] font-medium text-ink mb-1">Email</span>
        <input ref={emailRef} type="email" required maxLength={200} autoComplete="email" className={`${FIELD} w-full`} value={email} onChange={e => setEmail(e.target.value)} /></label>
      {error && <p className={ERR} role="alert">{error}</p>}
      <button type="submit" disabled={!!busy} className={BTN} style={BTN_STYLE}>{busy === 'send' ? 'Sending…' : 'Email me a code'}</button>
      {askCourse}
    </form>
  );

  return (
    <form noValidate onSubmit={e => { e.preventDefault(); verify(); }} className={`${CARD_L} p-5 space-y-4`}>
      <div>
        <h2 className="font-serif text-[22px] font-semibold text-ink">Enter your code</h2>
        {refused
          ? <p className="text-[13.5px] text-ink-soft mt-1" role="status">Already have a code from us for <b className="text-ink font-medium">{email.trim()}</b>? Type it here. A code works for 10 minutes from when we sent it.</p>
          : <p className="text-[13.5px] text-ink-soft mt-1" role="status">If <b className="text-ink font-medium">{email.trim()}</b> is on the list for this event, we sent it a 6-digit code. It works for 10 minutes.</p>}
      </div>
      <div>
        <label className="block text-[13px] font-medium text-ink mb-1" htmlFor="ep-code">6-digit code</label>
        {/* Code autofill (Cam 2026-12-05): the emailed code fills here and sends itself, once. */}
        <CodeInput id="ep-code" ref={codeRef} value={code} busy={!!busy} className={`${FIELD} w-full`}
          onChange={v => { setCode(v); if (codeErr) setCodeErr(''); }}
          aria-invalid={codeErr ? true : undefined} aria-describedby="ep-code-err"
          style={{ letterSpacing: '.3em', fontSize: 20 }} />
        <p className="text-sm text-bad mt-1" id="ep-code-err" role="alert">{codeErr}</p>
      </div>
      {error && <p className={ERR} role="alert">{error}</p>}
      <button type="submit" disabled={!!busy} className={BTN} style={BTN_STYLE}>{busy === 'verify' ? 'Checking…' : 'Continue to payment'}</button>
      {note && <p className="text-[13px] text-ink-soft" role="status">{note}</p>}
      <p className="text-[13px] text-ink-soft">
        <button type="button" className="underline hover:text-ink disabled:opacity-70" disabled={!!busy} onClick={() => sendCode(true)}>Send a new code</button>
        {' · '}
        <button type="button" className="underline hover:text-ink" onClick={() => { setStep('email'); setRefused(false); setError(''); setNote(''); setCodeErr(''); setTimeout(() => emailRef.current?.focus(), 0); }}>Use a different email</button>
      </p>
      {askCourse}
    </form>
  );
}
