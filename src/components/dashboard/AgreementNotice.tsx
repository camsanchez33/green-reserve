'use client';
// AGREEMENT_SPEC AG-3 §3 — the re-acceptance banner and, after the deadline,
// the modal. Rendered by OperatorSidebar, which the dashboard layout draws once (components/dashboard/DashboardShell)
// on the pages with the sidebar; /dashboard/sign has no sidebar, so it never shows there. A 428 from
// any configuration write (lib/dashboard-fetch) also opens the modal.
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { StatusDot } from '@/components/ui/StatusDot';

import SignAgreements from '@/components/dashboard/SignAgreements';
import { sharedRead } from '@/components/dashboard/shared-reads';
import { useShellRefresh } from '@/components/dashboard/shell-context';
import { Scrim } from '@/components/ui/Scrim';

type Reaccept = { version: string; effectiveAt: string; reacceptBy: string; title: string; changeSummary: string; overdue: boolean; daysLeft: number };

export const AGREEMENT_REQUIRED_EVENT = 'gr:agreement-required';

const fmt = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });

export default function AgreementNotice() {
  const pathname = usePathname();
  const [re, setRe] = useState<Reaccept | null>(null);
  const [modal, setModal] = useState(false);

  // SHELL-SPEED review fix: the notice lives in the persistent shell, so it reads the status again when the shell
  // says (window back, a minute of moving between pages) and right after leaving the sign page. The first read is
  // shared with the tee sheet's; re-reads are fresh.
  const [tick, setTick] = useState(0);
  useShellRefresh(({ all, left }) => { if (all || left === '/dashboard/sign') setTick(n => n + 1); });
  useEffect(() => {
    let alive = true;
    sharedRead<{ reaccept?: Reaccept | null }>('/api/operator/sign?status=1', { fresh: tick > 0 }).then(({ ok, data: d }) => {
      if (!alive || !ok) return; // the banner is a nudge; a failed read changes nothing
      const r = d?.reaccept as Reaccept | null | undefined;
      setRe(r ?? null);
      if (r?.overdue) setModal(true);
    });
    return () => { alive = false; };
  }, [tick]);
  useEffect(() => {
    const open = () => setModal(true);
    window.addEventListener(AGREEMENT_REQUIRED_EVENT, open);
    return () => window.removeEventListener(AGREEMENT_REQUIRED_EVENT, open);
  }, []);

  if (!re || pathname === '/dashboard/sign') return null;

  if (modal) {
    return (
      <div className="fixed inset-0 flex items-center justify-center z-50 px-4 overflow-y-auto">
        <Scrim />
        <div className="bg-white rounded-lg border border-line max-w-xl w-full p-6 my-8">
          <h2 className="text-[18px] font-serif font-semibold text-ink mb-1">The Operator Agreement changed on {fmt(re.effectiveAt)}</h2>
          <p className="text-sm text-ink-soft mb-4">
            {re.overdue
              ? <>The deadline to sign was {fmt(re.reacceptBy)}. Until you sign, course settings are read-only — bookings and check-ins keep working.</>
              : <>Please review and sign by {fmt(re.reacceptBy)}.</>}
            {re.changeSummary && <> <span className="text-ink">What changed:</span> {re.changeSummary}</>}
          </p>
          <SignAgreements onSigned={() => { setModal(false); setRe(null); window.location.reload(); }} continueLabel="Sign" />
          {!re.overdue && (
            <button onClick={() => setModal(false)} className="mt-3 text-xs text-ink-muted hover:text-ink">Not now</button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-warn/5 border-b border-warn/20 px-4 py-2 text-sm text-warn flex items-center gap-3">
      <StatusDot status="warn" />
      <span className="flex-1 min-w-0">
        The Operator Agreement changed on {fmt(re.effectiveAt)}. Please review and sign by {fmt(re.reacceptBy)}{re.daysLeft <= 7 ? ` (${re.daysLeft} day${re.daysLeft === 1 ? '' : 's'} left)` : ''}.
      </span>
      <button onClick={() => setModal(true)} className="shrink-0 bg-pine hover:bg-pine-hover text-white px-3 py-1 rounded-md text-xs font-medium transition-colors">Sign</button>
    </div>
  );
}
