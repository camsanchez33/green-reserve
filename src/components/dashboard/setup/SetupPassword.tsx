'use client';
// Onboarding v2, PR 4: the setup link's landing (/setup?t=…), the frame's step zero. It reads the token, asks
// /api/setup/open for the course's name, shows the password step in the frame's own look (the ribbon, the rail with
// the seven steps, Charcoal or Light), posts the password to /api/setup/use and goes where the server says
// (/dashboard/setup when it signed them in, else /dashboard/login). The password rules and hint are reset-password's
// (lib/password). Every refused link gets the server's one answer, with the way to ask GreenReserve for a new one
// (ADMIN_EMAIL, lib/contact). A 404 (SETUP_V2_ON off) is the site's normal not-found page. The token is never logged.
import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import NotFound from '@/app/not-found';
import { Card } from '@/components/ui/Card';
import { SaveButton, useSaveFeedback } from '@/components/ui/SaveButton';
import { FIELD, PRIMARY, LINK } from '@/components/dashboard/settings/ui';
import { validatePasswordStrength, PASSWORD_REQUIREMENTS_HINT } from '@/lib/password';
import { ADMIN_EMAIL } from '@/lib/contact';
import { SETUP_V2_STEPS } from '@/lib/setup-steps';
import { SetupBand, SetupRail } from './SetupRail';

type Opened = { courseName: string; firstName: string; firstPassword: boolean };
type State = { k: 'checking' } | { k: 'gone' } | { k: 'bad'; error: string } | { k: 'ready'; course: Opened };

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
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const fb = useSaveFeedback();

  useEffect(() => {
    post('/api/setup/open', { token }).then(({ status, data }) => {
      if (status === 404) setSt({ k: 'gone' });
      else if (status === 200) setSt({ k: 'ready', course: data as unknown as Opened });
      else setSt({ k: 'bad', error: String(data.error || '') });
    });
  }, [token]);

  async function save() {
    if (busy) return;
    const weak = validatePasswordStrength(pw);
    if (weak) { setErr(weak); fb.fail(); return; }
    if (pw !== again) { setErr('Passwords do not match.'); fb.fail(); return; }
    setBusy(true); setErr('');
    const { status, data } = await post('/api/setup/use', { token, password: pw });
    setBusy(false);
    if (status === 404) { setSt({ k: 'gone' }); return; }
    // The password already passed the same rule here, so a 400 is the link itself.
    if (status === 400) { setSt({ k: 'bad', error: String(data.error || '') }); return; }
    if (status !== 200) { setErr(String(data.error || 'Something went wrong. Try again.')); fb.fail(); return; }
    fb.ok();
    await fb.pause();
    router.replace(typeof data.redirect === 'string' && data.redirect.startsWith('/dashboard/') ? data.redirect : '/dashboard/login');
  }

  if (st.k === 'gone') return <NotFound />;
  const name = st.k === 'ready' ? st.course.courseName : '';

  return (
    <div className="flex flex-col min-h-screen">
      <SetupBand name={name || 'GreenReserve'} />
      <SetupRail total={SETUP_V2_STEPS.length} />
      <form className="flex-1 flex flex-col gap-4 px-4 md:px-6 pt-5 md:pt-7 min-w-0" onSubmit={e => { e.preventDefault(); save(); }}>
        {name && <p className="md:hidden font-serif text-[15px] font-semibold text-ink -mb-1">{name}</p>}
        <h1 className="font-serif text-[30px] md:text-[34px] font-semibold leading-none text-ink">{st.k === 'bad' ? 'Your setup link' : 'Choose a password'}</h1>
        <div className="flex-1 w-full max-w-[560px]">
          {st.k === 'checking' && <Card className="h-[220px] op-well" aria-busy="true" />}
          {st.k === 'bad' && (
            <Card className="px-4 py-4 flex flex-col gap-3 text-[14px] text-ink">
              <p role="alert">{st.error || 'This setup link doesn’t work any more. Ask GreenReserve to send you a new one.'}</p>
              <a href={`mailto:${ADMIN_EMAIL}?subject=${encodeURIComponent('A new setup link')}`} className={LINK + ' self-start min-h-[44px] inline-flex items-center'}>Email {ADMIN_EMAIL}</a>
            </Card>
          )}
          {st.k === 'ready' && (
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
            <SaveButton holdWhileSaved type="submit" busy={busy} state={fb.state} className={PRIMARY + ' min-w-[120px] md:min-w-[150px] min-h-[44px] !text-[14px] px-[18px]'}>Continue</SaveButton>
          </footer>
        )}
      </form>
    </div>
  );
}
