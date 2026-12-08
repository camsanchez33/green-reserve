'use client';
// DRAWER-1 follow-up (no-silent-failures audit, 2026-11-09): a cash, reader or register payment refused because the
// register isn't open used to show only a passing toast. This stays on screen until dismissed and says how to fix it:
// the server's own sentence and a link to the Pro shop, where the register is opened. Pages that ARE the register
// pass onRefused instead of a link, so they can bring their Open card back.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { REGISTER_CLOSED_EVENT, dfetch } from '@/lib/dashboard-fetch';
import { DRAWER_NOT_PICKED } from '@/lib/drawer-words';
import { DrawerPick, type DrawerPickData } from '@/components/dashboard/register/DrawerPick';

// COUNTER-MODE part 4b (second review 2026-12-08): an email login at a course with counters that hasn't picked its
// drawer is offered the pick right here, wherever it took cash.
function PickHere({ onPicked }: { onPicked: () => void }) {
  const [data, setData] = useState<DrawerPickData | null>(null);
  const load = () => { dfetch<DrawerPickData>('/api/operator/register-drawer').then(r => { if (r.ok) setData(r.data); }); };
  useEffect(load, []);
  return data ? <div className="basis-full"><DrawerPick data={{ ...data, current: null }} onPicked={onPicked} /></div> : null;
}

export function RegisterClosedNotice({ onRefused }: { onRefused?: () => void }) {
  const [msg, setMsg] = useState('');
  useEffect(() => {
    const on = (e: Event) => { setMsg((e as CustomEvent<string>).detail || 'Open the register before taking payments.'); onRefused?.(); };
    window.addEventListener(REGISTER_CLOSED_EVENT, on);
    return () => window.removeEventListener(REGISTER_CLOSED_EVENT, on);
  }, [onRefused]);
  if (!msg) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 bg-warn/5 border border-warn/20 rounded-md px-4 py-3 text-[13.5px] text-ink">
      <span>{msg}</span>
      {msg === DRAWER_NOT_PICKED && <PickHere onPicked={() => setMsg('')} />}
      <span className="flex items-center gap-4">
        {!onRefused && msg !== DRAWER_NOT_PICKED && <Link href="/dashboard/shop" className="font-medium text-pine hover:underline underline-offset-4">Open the register</Link>}
        <button type="button" onClick={() => setMsg('')} className="text-[13px] text-ink-soft hover:text-ink">Dismiss</button>
      </span>
    </div>
  );
}
