'use client';
// COUNTER-MODE part 4a (the counter mockup: "First PIN of the day on a cash counter opens a 'Count the register'
// pop-up … then 'Lock $X as the starting cash?'"). At a counter tablet, when GET /api/counter/pad says this session
// must open today's register first (a cash counter, nobody has opened it today, and this PIN may: lib/counter-register),
// the existing open flow (OpenRegister, POST /api/operator/register-open, its lock and its "what was left" check) shows
// in a pop-up before anything else. It can't be waved away; Lock is the way out. A card-only counter never sees it.
import { useEffect, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { OpenRegister } from '@/components/dashboard/OpenRegister';
import type { CounterAccess } from '@/lib/use-dashboard-access';

export function CounterOpenGate({ counter, canOpen, onLock }: { counter: CounterAccess; canOpen: boolean; onLock: () => void }) {
  const [show, setShow] = useState(false);
  const ask = counter.takesCash && canOpen;
  useEffect(() => {
    if (!ask) return;
    let live = true;
    fetch('/api/counter/pad?open=1', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (live && d?.unlocked === true && d.openRegister === true) setShow(true); })
      .catch(() => {});
    return () => { live = false; };
  }, [ask]);
  if (!show) return null;
  return (
    <Modal title="Open the register" onClose={() => {}} dismissable={false} size="md">
      <OpenRegister where="counter" onStatus={s => { if (s === 'open') setTimeout(() => setShow(false), 1200); }} />
      <div className="mt-4 flex justify-end">
        <button type="button" onClick={onLock} className="text-[13px] font-medium text-ink-soft hover:text-ink h-10 px-3.5 rounded-lg">Lock</button>
      </div>
    </Modal>
  );
}
