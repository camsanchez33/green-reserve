'use client';
import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Image from 'next/image';

import { validatePasswordStrength, PASSWORD_REQUIREMENTS_HINT } from '@/lib/password';
import { Eyebrow } from '@/components/ui/Eyebrow';
import { Card } from '@/components/ui/Card';
import { INPUT } from '@/components/ui/field';
import { type LinkState, readCheck, formIntro, deadEnd, whyRefused } from './words';

const iCls = `${INPUT} w-full`;

function SetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // MP-2 fix-now #10: hold the token in memory and strip it from the address
  // bar. It grants a password set for 24h, and in the URL it persists in browser
  // history, in the Referer on any outbound click, and in anything syncing tabs.
  // The emailed link necessarily carries it; it does not have to stay there.
  const [token] = useState(() => searchParams.get('token') || '');
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('token=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [signInUrl, setSignInUrl] = useState('/admin/login');
  const [loading, setLoading] = useState(false);

  const [needsNewLink, setNeedsNewLink] = useState(false);
  // #769: ask what this link is before showing a form. A setup link greets the new person by name; one that has
  // expired or was used says so and who to ask. If the question can't be asked, the plain form shows as before.
  const [link, setLink] = useState<LinkState>({ state: 'checking' });
  useEffect(() => {
    if (!token) {
      setError('This page no longer has your link’s token — that happens if you refresh. Re-open the link from your email, or request a new one.');
      setNeedsNewLink(true); setLink({ state: 'unknown' });
      return;
    }
    let live = true;
    fetch('/api/admin/set-password/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) })
      .then(async r => (r.ok ? readCheck(await r.json().catch(() => null)) : { state: 'unknown' as const }))
      .catch(() => ({ state: 'unknown' as const }))
      .then(l => { if (live) setLink(l); });
    return () => { live = false; };
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const strengthError = validatePasswordStrength(password);
    if (strengthError) { setError(strengthError); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setLoading(true);
    try {
      const res = await fetch('/api/admin/set-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        // #769: the link died after the page opened (expired, used in another tab, the login turned off): say
        // which, in place of the form.
        const why = whyRefused(res.status, data.error);
        if (why) { setLink(l => ({ state: 'dead', why, kind: 'kind' in l ? l.kind : null })); return; }
        setError(data.error || 'Failed to set password');
        // Expired or already-used token: a dead end with no way forward is the
        // bug. Offer the reset flow instead of leaving them stuck on a form
        // that can never succeed.
        if (res.status === 400 || res.status === 401 || res.status === 410) setNeedsNewLink(true);
        return;
      }
      // Owners are rejected by /admin/login — send a freshly activated owner
      // to the door with the second factor instead of bouncing them straight
      // back out.
      if (data.role === 'owner') setSignInUrl('/admin/cam');
      setDone(true);
    } catch {
      setError('Network error');
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <div className="text-center">
        
        <h2 className="font-serif text-xl font-semibold text-ink mb-2">Password set</h2>
        <p className="text-ink-soft text-sm mb-6">Your account is ready.</p>
        <button
          onClick={() => router.push(signInUrl)}
          className="bg-pine hover:bg-pine-hover text-white text-[12.5px] font-medium px-6 py-2.5 rounded-md transition-colors"
        >
          Sign in
        </button>
      </div>
    );
  }

  if (link.state === 'checking') return <p className="text-ink-soft text-sm" role="status">Checking your link…</p>;

  if (link.state === 'dead') {
    const end = deadEnd(link.why, link.kind);
    return (
      <div role="alert">
        <h1 className="font-serif text-xl font-semibold text-ink mb-2">{end.title}</h1>
        <p className="text-ink-soft text-sm">{end.body}</p>
        {(end.signIn || end.newLink) && (
          <p className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium">
            {end.signIn && <a href="/admin/login" className="text-pine hover:underline">Sign in</a>}
            {end.newLink && <a href="/admin/forgot-password" className="text-pine hover:underline">Request a new link</a>}
          </p>
        )}
      </div>
    );
  }

  const intro = formIntro(link, typeof window !== 'undefined' ? window.location.host : 'greenreserve.app');
  return (
    <>
      <h1 className="font-serif text-xl font-semibold text-ink mb-1">{intro.title}</h1>
      <p className="text-ink-soft text-sm mb-6">{intro.body}</p>

      {needsNewLink && (
        <div className="mb-4 rounded-md bg-paper border border-line px-4 py-3">
          <p className="text-sm text-ink-soft mb-2">Password links work once, for a limited time.</p>
          <a href="/admin/forgot-password" className="text-sm font-medium text-pine hover:underline">Request a new link &rarr;</a>
        </div>
      )}
      {error && (
        <div className="bg-bad/5 border border-bad/20 rounded-md px-3 py-2 text-bad text-sm mb-5">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block"><Eyebrow as="span" className="block mb-1.5">Password</Eyebrow>
          <input
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            required
            autoFocus
            minLength={10}
            className={iCls}
            placeholder="Min. 10 characters"
          /></label>
          <p className="text-xs text-ink-soft mt-1.5">{PASSWORD_REQUIREMENTS_HINT}</p>
        </div>
        <div>
          <label className="block"><Eyebrow as="span" className="block mb-1.5">Confirm password</Eyebrow>
          <input
            type="password"
            value={confirm}
            onChange={e => setConfirm(e.target.value)}
            required
            className={iCls}
          /></label>
        </div>
        <button
          type="submit"
          disabled={loading || !token}
          className="w-full bg-pine hover:bg-pine-hover disabled:opacity-50 text-white text-[12.5px] font-medium py-2.5 rounded-md transition-colors mt-2"
        >
          {loading ? 'Saving…' : 'Set password'}
        </button>
      </form>
    </>
  );
}

export default function SetPasswordPage() {
  return (
    <div className="min-h-screen bg-paper flex items-center justify-center">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <Image src="/brand/lockup-cream.svg" unoptimized alt="GreenReserve" width={190} height={38} priority className="w-[190px] max-w-full h-auto mx-auto" />
        </div>
        <Card className="p-8">
          <Suspense fallback={<div className="text-ink-soft text-sm">Loading…</div>}>
            <SetPasswordForm />
          </Suspense>
        </Card>
      </div>
    </div>
  );
}
