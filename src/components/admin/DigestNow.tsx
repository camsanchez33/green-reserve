'use client';

import { useState } from 'react';
import g from '@/app/admin/admin-glass.module.css';

/** Owner only (ADMIN-DAILY-DIGEST): emails today's daily admin digest to the admin inbox now, to check it. */
export default function DigestNow() {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [err, setErr] = useState('');
  const send = async () => {
    setState('sending'); setErr('');
    try {
      const r = await fetch('/api/admin/digest-now', { method: 'POST' });
      const body = await r.json().catch(() => null);
      if (r.ok && body?.ok) { setState('sent'); return; }
      setErr(body?.error ?? 'The digest didn’t send. Try again.');
    } catch {
      setErr('The digest didn’t send. Check your connection.');
    }
    setState('idle');
  };
  return (
    <p>
      {err && <span className={g.err} role="alert">{err}</span>}
      <button type="button" className={g.btn} onClick={send} disabled={state !== 'idle'}>
        {state === 'sending' ? 'Sending…' : state === 'sent' ? 'Sent to the admin inbox' : 'Email me today’s digest'}
      </button>
    </p>
  );
}
