'use client';
// Onboarding v2, PR 4: the setup link's landing (/setup?t=…), the frame's step zero. It reads the token, asks
// /api/setup/open for the course's name, shows the password step in the frame's own look (the ribbon, the rail with
// the seven steps, Charcoal or Light), posts the password to /api/setup/use and goes where the server says
// (/dashboard/setup when it signed them in, else /dashboard/login). The password rules and hint are reset-password's
// (lib/password). Every refused link gets the server's one answer, with the way to ask GreenReserve for a new one
// (ADMIN_EMAIL, lib/contact). A 404 (SETUP_V2_ON off) is the site's normal not-found page. The token is never logged.
//
// SETUP-LINK-CODE (Cam 2026-12-07: "it's like 'set your password and start your setup', and then it goes 'we sent a
// verification code to the email you requested', and then they enter that and then can set their password"): the
// password form comes third. First "Set your password and start your setup" with where the code will go (masked by
// the server) and Send me a code; then the code box (the shared CodeInput, CODE-AUTOFILL); then the password form as
// it was. Nothing is sent when the page loads, only when the button is pressed: link scanners and prefetchers open
// links. A reload after a right code comes back to the password form (the server says so from its proof cookie).
import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import NotFound from '@/app/not-found';
import { Card } from '@/components/ui/Card';
import { CodeInput } from '@/components/ui/CodeInput';
import { SaveButton, useSaveFeedback } from '@/components/ui/SaveButton';
import { FIELD, PRIMARY, LINK } from '@/components/dashboard/settings/ui';
import { validatePasswordStrength, PASSWORD_REQUIREMENTS_HINT } from '@/lib/password';
import { CODE_LENGTH } from '@/lib/code-input';
import { ADMIN_EMAIL } from '@/lib/contact';
import { SETUP_V2_STEPS } from '@/lib/setup-steps';
import { SetupBand, SetupRail } from './SetupRail';

type Opened = { courseName: string; firstName: string; firstPassword: boolean; email: string; codeVerified: boolean };
type Step = 'start' | 'code' | 'password';
type State = { k: 'checking' } | { k: 'gone' } | { k: 'bad'; error: string } | { k: 'ready'; course: Opened };

const WENT_WRONG = 'Something went wrong. Try again.';
const BUTTON = PRIMARY + ' min-w-[120px] md:min-w-[150px] min-h-[44px] !text-[14px] px-[18px]';

async function post(url: string, body: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  } catch {
    return { status: 0, data: { error: 'Couldn’t reach GreenReserve. Check your connection and try again.' } };
  }
}

export default function SetupPassword() {
  const router = useRouter();
  const token = useSearchParams().get('t') ?? '';
  const [st, setSt] = useState<State>({ k: 'checking' });
  const [step, setStep] = useState<Step>('start');
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const fb = useSaveFeedback();

  // Opening checks the link and says who it is for. It never sends a code.
  useEffect(() => {
    post('/api/setup/open', { token }).then(({ status, data }) => {
      if (status === 404) setSt({ k: 'gone' });
      else if (status === 200) {
        const course = data as unknown as Opened;
        setSt({ k: 'ready', course });
        if (course.codeVerified) setStep('password');
      }
      else setSt({ k: 'bad', error: String(data.error || '') });
    });
  }, [token]);

  /** Send me a code, and Send a new code. */
  async function sendCode(fresh = false) {
    if (busy) return;
    setBusy(true); setErr(''); setNote('');
    const { status, data } = await post('/api/setup/code', { token });
    setBusy(false);
    if (status === 404) { setSt({ k: 'gone' }); return; }
    // A 400 here is the link itself.
    if (status === 400) { setSt({ k: 'bad', error: String(data.error || '') }); return; }
    if (status !== 200) { setErr(String(data.error || WENT_WRONG)); return; }
    setCode('');
    setStep('code');
    if (fresh) setNote('A new code is on its way. The last one no longer works.');
  }

  async function checkCode() {
    if (busy) return;
    if (code.length !== CODE_LENGTH) { setErr('Enter the 6-digit code from the email.'); return; }
    setBusy(true); setErr(''); setNote('');
    const { status, data } = await post('/api/setup/verify', { token, code });
    setBusy(false);
    if (status === 404) { setSt({ k: 'gone' }); return; }
    if (status === 400 && data.wrongCode !== true) { setSt({ k: 'bad', error: String(data.error || '') }); return; }
    if (status !== 200) { setErr(String(data.error || WENT_WRONG)); return; }
    setCode('');
    setStep('password');
  }

  async function save() {
    if (busy) return;
    const weak = validatePasswordStrength(pw);
    if (weak) { setErr(weak); fb.fail(); return; }
    if (pw !== again) { setErr('Passwords do not match.'); fb.fail(); return; }
    setBusy(true); setErr('');
    const { status, data } = await post('/api/setup/use', { token, password: pw });
    setBusy(false);
    if (status === 404) { setSt({ k: 'gone' }); return; }
    // The code's 30 minutes ran out (or this is another browser): back to the start for a new one.
    if (status === 400 && data.needCode === true) { setStep('start'); setErr(String(data.error || '')); fb.fail(); return; }
    // The password already passed the same rule here, so any other 400 is the link itself.
    if (status === 400) { setSt({ k: 'bad', error: String(data.error || '') }); return; }
    if (status !== 200) { setErr(String(data.error || WENT_WRONG)); fb.fail(); return; }
    fb.ok();
    await fb.pause();
    router.replace(typeof data.redirect === 'string' && data.redirect.startsWith('/dashboard/') ? data.redirect : '/dashboard/login');
  }

  if (st.k === 'gone') return <NotFound />;
  const name = st.k === 'ready' ? st.course.courseName : '';
  const to = st.k === 'ready' && st.course.email ? st.course.email : 'your email';
  const submit = () => (step === 'start' ? sendCode() : step === 'code' ? checkCode() : save());
  const title = st.k === 'bad' ? 'Your setup link' : step !== 'password' ? 'Set your password and start your setup' : name ? `Choose a password for ${name}` : 'Choose a password';

  return (
    <div className="flex flex-col min-h-screen">
      <SetupBand name={name || 'GreenReserve'} />
      <SetupRail total={SETUP_V2_STEPS.length} />
      <form className="flex-1 flex flex-col gap-4 px-4 md:px-6 pt-5 md:pt-7 min-w-0" onSubmit={e => { e.preventDefault(); submit(); }}>
        <h1 className="font-serif text-[30px] md:text-[34px] font-semibold leading-tight md:leading-none text-ink">{title}</h1>
        <div className="flex-1 w-full max-w-[560px]">
          {st.k === 'checking' && <Card className="h-[220px] op-well" aria-busy="true" />}
          {st.k === 'bad' && (
            <Card className="px-4 py-4 flex flex-col gap-3 text-[14px] text-ink">
              <p role="alert">{st.error || 'This setup link doesn’t work any more. Ask GreenReserve to send you a new one.'}</p>
              <a href={`mailto:${ADMIN_EMAIL}?subject=${encodeURIComponent('A new setup link')}`} className={LINK + ' self-start min-h-[44px] inline-flex items-center'}>Email {ADMIN_EMAIL}</a>
            </Card>
          )}
          {st.k === 'ready' && step === 'start' && (
            <Card className="px-4 py-4 flex flex-col gap-2 text-[14px] text-ink">
              <p>First we check it’s you. We’ll email a 6-digit code to <span className="font-semibold whitespace-nowrap">{to}</span>.</p>
              <p className="text-[13px] text-ink-muted">Enter the code here, then choose your password{name ? ` for ${name}` : ''}.</p>
            </Card>
          )}
          {st.k === 'ready' && step === 'code' && (
            <Card className="px-4 py-4 flex flex-col gap-4">
              <p className="text-[14px] text-ink">We sent a 6-digit code to <span className="font-semibold whitespace-nowrap">{to}</span>. It works for 10 minutes.</p>
              <label htmlFor="setup-code" className="flex flex-col gap-1.5 text-[12.5px] text-ink-muted">Code
                <CodeInput id="setup-code" value={code} onChange={v => { setCode(v); if (err) setErr(''); }} busy={busy}
                  className={FIELD + ' max-w-[220px] !text-[18px] tabular-nums tracking-[0.25em]'} autoFocus />
              </label>
              <div className="flex flex-col gap-1.5">
                <button type="button" onClick={() => sendCode(true)} disabled={busy} className={LINK + ' self-start min-h-[44px] inline-flex items-center'}>Send a new code</button>
                <p aria-live="polite" className={note ? 'text-[13px] text-ink-muted' : 'sr-only'}>{note}</p>
              </div>
            </Card>
          )}
          {st.k === 'ready' && step === 'password' && (
            <Card className="px-4 py-4 flex flex-col gap-4">
              <label className="flex flex-col gap-1.5 text-[12.5px] text-ink-muted">New password
                <input type="password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} className={FIELD} autoFocus />
                <span className="text-[12px]">{PASSWORD_REQUIREMENTS_HINT}</span>
              </label>
              <label className="flex flex-col gap-1.5 text-[12.5px] text-ink-muted">Confirm password
                <input type="password" autoComplete="new-password" value={again} onChange={e => setAgain(e.target.value)} className={FIELD} />
              </label>
            </Card>
          )}
        </div>
        {st.k === 'ready' && (
          <footer className="sticky bottom-0 z-[12] -mx-4 md:-mx-6 mt-2.5 px-4 md:px-6 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] bg-page border-t border-line flex items-center gap-3.5">
            {err ? <p role="alert" className="flex-1 text-[13px] text-bad">{err}</p> : <span className="flex-1" />}
            {step === 'start' && <button type="submit" disabled={busy} className={BUTTON}>{busy ? 'Sending…' : 'Send me a code'}</button>}
            {step === 'code' && <button type="submit" disabled={busy || code.length !== CODE_LENGTH} className={BUTTON}>{busy ? 'Checking…' : 'Continue'}</button>}
            {step === 'password' && <SaveButton holdWhileSaved type="submit" busy={busy} state={fb.state} className={BUTTON}>Continue</SaveButton>}
          </footer>
        )}
      </form>
    </div>
  );
}
