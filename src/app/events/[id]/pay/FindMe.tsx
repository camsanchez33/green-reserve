'use client';
// Event setup, simpler (Cam 2026-12-02): a player on the course's list finds themselves by email and is sent to
// their own pay link. #750 (Cam 2026-12-13, "Tighten it"): they prove the email first. Send code
// (/api/event-players-pay/[id]/code) answers the same for every address; the code and the email then go to
// /api/event-players-pay/[id] (lib/event-players-pay payWithCode), which hands back their own pay link or says
// they've paid. Nothing is charged here; the pay page that opens next takes the payment.
import { useRef, useState } from 'react';
import { INPUT as FIELD } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/StatusDot';
import { CodeInput } from '@/components/ui/CodeInput';

const CARD_L = 'bg-card rounded-lg shadow-card';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ERR = 'text-sm text-bad bg-bad/5 border border-bad/20 rounded-md px-3 py-2';
const BTN = 'w-full py-3.5 rounded-md font-medium text-sm flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-70';
const BTN_STYLE = { backgroundColor: 'var(--g-acc)', color: 'var(--g-on-acc)' };

export default function FindMe({ eventId, token, courseName, coursePhone }: { eventId: string; token: string; courseName: string; coursePhone: string | null }) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'' | 'send' | 'verify'>('');
  const [error, setError] = useState('');
  const [codeErr, setCodeErr] = useState('');
  const [note, setNote] = useState('');
  const [paid, setPaid] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const verifying = useRef(false);

  async function sendCode(again = false) {
    setError(''); setNote('');
    const v = email.trim();
    if (!EMAIL.test(v)) { setError('Enter your email.'); emailRef.current?.focus(); return; }
    setBusy('send');
    try {
      const res = await fetch(`/api/event-players-pay/${eventId}/code`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, email: v }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error || 'That didn’t go through. Try again.'); return; }
      setStep('code'); setCode(''); setCodeErr('');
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
      if (data.paid) { setPaid(true); return; }
      // Only our own pay page: the server builds this URL, but never follow anything else.
      if (typeof data.payUrl === 'string') {
        const u = new URL(data.payUrl, window.location.origin);
        if (u.pathname.startsWith('/pay/event/')) { leaving = true; window.location.href = `${u.pathname}${u.search}`; return; }
      }
      setError('That didn’t go through. Send a new code and try again, or ask the course.');
    } catch {
      setError('Network error. Check your connection and try again.');
    } finally { setBusy(''); if (!leaving) verifying.current = false; }
  }

  if (paid) return (
    <div className={`${CARD_L} p-5`}>
      <h2 className="font-serif text-[22px] font-semibold text-ink flex items-center gap-2"><StatusDot status="ok" />You’ve paid</h2>
      <p className="text-sm text-ink mt-2">{courseName} has your payment for this event. There’s nothing more to do.</p>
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
        <p className="text-[13.5px] text-ink-soft mt-1" role="status">If <b className="text-ink font-medium">{email.trim()}</b> is on the list for this event, we sent it a 6-digit code. It works for 10 minutes.</p>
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
        <button type="button" className="underline hover:text-ink" onClick={() => { setStep('email'); setError(''); setNote(''); setCodeErr(''); setTimeout(() => emailRef.current?.focus(), 0); }}>Use a different email</button>
      </p>
      {askCourse}
    </form>
  );
}
