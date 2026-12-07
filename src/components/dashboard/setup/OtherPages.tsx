'use client';
// Onboarding v2, PR 4: the setup frame's one-fact pages, as the approved mockup draws them.
//   Get paid: the Connect with Stripe button (from=setup, so Stripe returns to this page), the owner's alone.
//     STATEMENT-NAME (Cam 2026-12-07): once the course has a Stripe account, the name golfers see on their card
//     statement, with an Edit (the owner's alone; /api/operator/stripe/statement-name checks it on the server).
//   Your counters, Managers and counter PINs, Set up your devices: their own forms, in ./CounterPages.
//   Go live: the checklist from the setup API (Ready / Blocking / Can wait, a Fix link to the row's page). A counter
//   row is never Ready before counter mode: answered, it reads Answered with what that means under its label.
import { useEffect, useState, type ReactNode } from 'react';
import { Card } from '@/components/ui/Card';
import { StatusDot } from '@/components/ui/StatusDot';
import { dfetch } from '@/lib/dashboard-fetch';
import { LINK, FIELD, PRIMARY } from '@/components/dashboard/settings/ui';
import type { GoLiveLine } from '@/lib/setup-steps';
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
export const lineTone = (line: GoLiveLine): Tone => (line === 'Ready' ? 'ok' : line === 'Blocking' ? 'bad' : 'neutral');
const LINE = 'grid grid-cols-[minmax(0,1fr)_auto] gap-4 items-center px-3.5 py-[11px] border-t border-line text-[13.5px]';

/** STATEMENT-NAME: what a golfer's card statement shows for this course's charges, and the owner's Edit. */
type StatementView = { descriptor: string; prefix: string; line: string; setBy: string; error: string };
function StatementName() {
  const [view, setView] = useState<StatementView | null>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    dfetch<StatementView>('/api/operator/stripe/statement-name').then(r => { if (live && r.ok && r.data) setView(r.data); });
    return () => { live = false; };
  }, []);
  // Nothing to show until the course has a Stripe account (a name, or the reason one couldn't be set).
  if (!view || (!view.descriptor && !view.error)) return null;
  async function save() {
    setBusy(true); setErr('');
    const r = await dfetch<StatementView>('/api/operator/stripe/statement-name', { method: 'PATCH', body: JSON.stringify({ name }) });
    setBusy(false);
    if (r.ok && r.data) { setView(r.data); setEditing(false); return; }
    setErr(r.ok ? 'That didn’t save. Try again.' : r.error);
  }
  return (
    <>
      <div className={LINE}>
        <span className="min-w-0">
          <span className="block font-medium text-ink">On golfers’ card statements</span>
          {view.error && <small role="alert" className="block mt-0.5 text-[12.5px] text-bad">{view.descriptor ? view.error : `No name is set yet. ${view.error}`}</small>}
        </span>
        <span className="flex items-center gap-3.5">
          <span className={'tabular-nums [overflow-wrap:anywhere] ' + (view.line ? 'font-medium text-ink' : 'text-ink-soft')}>{view.line || 'Not set'}</span>
          {!editing && <button type="button" onClick={() => { setName(view.descriptor); setErr(''); setEditing(true); }} className={LINK + ' min-h-[44px] -my-3 px-1'}>Edit</button>}
        </span>
      </div>
      {editing && (
        <div className="px-3.5 pt-3 pb-2.5 border-t border-line flex flex-col gap-2">
          <label className="text-[13px] font-medium text-ink" htmlFor="statement-name">Name on card statements</label>
          <input id="statement-name" value={name} onChange={e => setName(e.target.value.toUpperCase())} maxLength={22} autoComplete="off" className={FIELD} />
          <p className="text-[12.5px] text-ink-soft">5 to 22 letters, numbers and spaces. Card charges show a short form of it, then what the charge was for.</p>
          {err && <p role="alert" className="text-[12.5px] text-bad">{err}</p>}
          <div className="flex items-center gap-3.5">
            <button type="button" onClick={save} disabled={busy || !name.trim()} className={PRIMARY}>{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" onClick={() => setEditing(false)} disabled={busy} className={LINK + ' min-h-[44px] px-1'}>Cancel</button>
          </div>
        </div>
      )}
    </>
  );
}

export function PaidPage({ connected, reviewing = false, owner, stripeParam }: { connected: boolean; reviewing?: boolean; owner: boolean; stripeParam: string | null }) {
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
    <Box title="Stripe" status={<StateWord tone={connected ? 'ok' : reviewing ? 'neutral' : 'bad'}>{connected ? 'Connected' : reviewing ? 'Stripe is reviewing' : 'Not connected'}</StateWord>}>
      <div className={LINE}>
        <span className="min-w-0"><span className="block font-medium text-ink">Card payments</span><small className="block mt-0.5 text-[12.5px] text-ink-soft">Green fees go straight to your bank account.</small></span>
        <span className={connected ? 'font-medium text-ink' : 'text-ink-soft'}>{connected ? 'Can take payments' : reviewing ? 'Details sent' : 'Needed before you go live'}</span>
      </div>
      {/* SETUP-ORDER (Cam 2026-12-07): Get paid must be done to move on, but Stripe's review can take days, so details
          sent is enough to carry on; payments switched on is still needed to go live. */}
      {owner && <StatementName />}
      {reviewing && <p className="px-3.5 py-2.5 border-t border-line text-[13px] text-ink-soft">Stripe is reviewing your details. You can carry on; you can go live once Stripe has finished.</p>}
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

export function GoLivePage({ view, slug, onFix }: { view: FrameView; slug: string; onFix: (id: FramePageId) => void }) {
  if (view.live) return (
    <Box title="Your booking page" status={<StateWord tone="ok">Live to golfers</StateWord>}>
      <div className={LINE}><span className="font-medium text-ink">Booking link</span><span className="tabular-nums [overflow-wrap:anywhere]">greenreserve.app/courses/{slug}</span></div>
    </Box>
  );
  // The owner pressed We're ready to go live; GreenReserve sets the course live (Cam 2026-12-03).
  if (view.waitingForApproval) return (
    <Box title="Your booking page" status={<StateWord tone="neutral">Waiting for GreenReserve</StateWord>}>
      <div className={LINE}><span className="text-ink-soft">Sent to GreenReserve. We’ll check everything and set you live.</span></div>
    </Box>
  );
  return (
    <Box title="Before golfers can book" wide>
      {view.progress.goLive.map(r => (
        <div key={r.key} className={LINE}>
          <span className="min-w-0"><span className="block font-medium text-ink">{r.label}</span>{r.note && <small className="block mt-0.5 text-[12.5px] text-ink-soft">{r.note}</small>}</span>
          <span className="flex items-center gap-3.5">
            {!r.ready && r.line !== 'Answered' && view.fix[r.key] && <button type="button" onClick={() => onFix(view.fix[r.key] as FramePageId)} className={LINK + ' min-h-[44px] -my-3 px-1'}>Fix</button>}
            <StateWord tone={lineTone(r.line)}>{r.line}</StateWord>
          </span>
        </div>
      ))}
    </Box>
  );
}
