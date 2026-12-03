'use client';
// Onboarding v2, PR 4: the setup frame's one-fact pages, as the approved mockup draws them.
//   Get paid: the Connect with Stripe button (from=setup, so Stripe returns to this page), the owner's alone.
//   Your counters, Managers and counter PINs, Set up your devices: Can wait until counter mode is built; no forms.
//   Go live: the checklist from the setup API (Ready / Blocking / Can wait, a Fix link to the row's page).
import { useState, type ReactNode } from 'react';
import { Card } from '@/components/ui/Card';
import { StatusDot } from '@/components/ui/StatusDot';
import { dfetch } from '@/lib/dashboard-fetch';
import { LINK } from '@/components/dashboard/settings/ui';
import type { FrameView, FramePageId } from './setup-pages';

/** A card with its heading and, on the right, an optional status word (the mockup's .grp .gh). */
function Box({ title, status, children, wide }: { title: string; status?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <Card className={'pb-1.5 ' + (wide ? 'max-w-[720px]' : 'max-w-[640px]')}>
      <div className="flex items-center justify-between gap-3 px-3.5 pt-3.5 pb-2.5"><h3 className="text-[15px] font-semibold text-ink">{title}</h3>{status}</div>
      {children}
    </Card>
  );
}
/** A state as <StatusDot> plus the plain word (no pill): green good, red a problem, neutral grey for what can wait. */
type Tone = 'ok' | 'bad' | 'neutral';
const TONE: Record<Tone, string> = { ok: 'text-ok', bad: 'text-bad', neutral: 'text-ink-muted' };
export function StateWord({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={'inline-flex items-center gap-2 whitespace-nowrap text-[13px] font-medium ' + TONE[tone]}><StatusDot status={tone} />{children}</span>;
}
export const lineTone = (line: 'Ready' | 'Blocking' | 'Can wait'): Tone => (line === 'Ready' ? 'ok' : line === 'Blocking' ? 'bad' : 'neutral');
const LINE = 'grid grid-cols-[minmax(0,1fr)_auto] gap-4 items-center px-3.5 py-[11px] border-t border-line text-[13.5px]';

export function PaidPage({ connected, owner, stripeParam }: { connected: boolean; owner: boolean; stripeParam: string | null }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(stripeParam === 'error' || stripeParam === 'refresh' ? 'Stripe didn’t finish connecting. Try again.' : '');
  async function connect() {
    setBusy(true); setErr('');
    const r = await dfetch<{ url?: string }>('/api/operator/stripe/connect?from=setup');
    if (r.ok && r.data?.url) { window.location.href = r.data.url; return; }
    setBusy(false);
    setErr(r.ok ? 'Stripe didn’t answer. Try again.' : r.error);
  }
  return (
    <Box title="Stripe" status={<StateWord tone={connected ? 'ok' : 'bad'}>{connected ? 'Connected' : 'Not connected'}</StateWord>}>
      <div className={LINE}>
        <span className="min-w-0"><span className="block font-medium text-ink">Card payments</span><small className="block mt-0.5 text-[12.5px] text-ink-soft">Green fees go straight to your bank account.</small></span>
        <span className={connected ? 'font-medium text-ink' : 'text-ink-soft'}>{connected ? 'Can take payments' : 'Needed before you go live'}</span>
      </div>
      {!connected && (
        <div className="px-3.5 pt-3 pb-2.5 border-t border-line flex flex-col gap-2">
          {owner ? (
            <button type="button" onClick={connect} disabled={busy}
              className="w-full min-h-[44px] rounded-[10px] bg-stripe hover:opacity-90 text-white text-[14px] font-semibold flex items-center justify-center gap-2 disabled:opacity-50">
              {busy ? 'Connecting…' : 'Connect with Stripe'}
            </button>
          ) : <p className="text-[13.5px] text-ink">The course owner connects Stripe from their own login.</p>}
          {err && <p role="alert" className="text-[12.5px] text-bad">{err}</p>}
        </div>
      )}
    </Box>
  );
}

/** What each counter-mode page will ask, in the mockup's words; counter mode isn't built, so each Can wait. */
const LATER: Partial<Record<FramePageId, string[]>> = {
  counters: ['Do you have a pro shop, a snack bar, or both?', 'Do you take cash and card, or card only?', 'How much cash do you leave in each register overnight?', 'How do you take the rest out at close?'],
  tabs: ['What each counter shows'],
  pins: ['Owners and managers', 'Manager and owner PINs', 'Counter PINs'],
  devices: ['Each counter’s device', 'Managers and owners'],
};

export function LaterPage({ page }: { page: FramePageId }) {
  return (
    <Card className="max-w-[720px] py-1.5">
      {(LATER[page] ?? []).map((q, i) => (
        <div key={q} className={'grid grid-cols-[minmax(0,1fr)_auto] gap-4 items-center px-3.5 py-[11px] text-[13.5px] ' + (i ? 'border-t border-line' : '')}>
          <span className="font-medium text-ink-soft">{q}</span><StateWord tone="neutral">Can wait</StateWord>
        </div>
      ))}
    </Card>
  );
}

export function GoLivePage({ view, slug, onFix }: { view: FrameView; slug: string; onFix: (id: FramePageId) => void }) {
  if (view.live) return (
    <Box title="Your booking page" status={<StateWord tone="ok">Live to golfers</StateWord>}>
      <div className={LINE}><span className="font-medium text-ink">Booking link</span><span className="tabular-nums [overflow-wrap:anywhere]">greenreserve.app/courses/{slug}</span></div>
    </Box>
  );
  // The owner pressed We're ready to go live; GreenReserve sets the course live (Cam 2026-12-03).
  if (view.waitingForApproval) return (
    <Box title="Your booking page" status={<StateWord tone="neutral">Waiting for GreenReserve</StateWord>}>
      <div className={LINE}><span className="text-ink-soft">Sent to GreenReserve. We’ll check everything and set you live, usually within a day.</span></div>
    </Box>
  );
  return (
    <Box title="Before golfers can book" wide>
      {view.progress.goLive.map(r => (
        <div key={r.key} className={LINE}>
          <span className="font-medium text-ink">{r.label}</span>
          <span className="flex items-center gap-3.5">
            {!r.ready && view.fix[r.key] && <button type="button" onClick={() => onFix(view.fix[r.key] as FramePageId)} className={LINK + ' min-h-[44px] -my-3 px-1'}>Fix</button>}
            <StateWord tone={lineTone(r.line)}>{r.line}</StateWord>
          </span>
        </div>
      ))}
    </Box>
  );
}
