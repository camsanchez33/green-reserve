'use client';
// POS-7 (Cam 2026-11-09: "input a starting cash at the beginning of the day … like a notification thing at the top
// on the homepage … locks after it is confirmed"; "it says open the register"). One card for Home and the Register:
// until today's register is open it asks for the starting cash — type it, then confirm (it locks). Once open it
// shows nothing on Home and the Register; the Close out tab shows the locked amount (with Change for shop.open_fix).
// DRAWER-1 (Cam 2026-11-09): opening counts the drawer against what the last close-out left (shown with who left it
// and their note); a different count needs a reason. After a close-out the same day it's "Reopen the register".
// Until it's open nothing is charged at the register (the server refuses). Data: /api/operator/register-open.
// COUNTER-MODE part 4b (Cam 2026-12-08: "Count by bill and coin"; "One drawer per counter"): opening (and reopening)
// counts the drawer bill by bill and coin by coin (the close-out's CashCount grid, everywhere this card shows: Build's
// choice, not yet seen by Cam, for email logins too); the starting cash locked is what the count adds up to, and the
// count is kept with the opening. Changing it after (shop.open_fix) is still a typed amount with a reason. At a counter
// tablet the register is that counter's own (the server decides from the session).
import { useCallback, useEffect, useRef, useState } from 'react';
import { dfetch } from '@/lib/dashboard-fetch';
import { INPUT_COMPACT as INPUT } from '@/components/ui/field';
import { useDashboardAccess } from '@/lib/use-dashboard-access';
import { countTotalCents, type CashCounts } from '@/lib/cash-count';
import { CashCount } from '@/components/dashboard/register/CashCount';
import { DrawerPick, type DrawerPickData } from '@/components/dashboard/register/DrawerPick';

type Row = { startingCashCents: number; reason: string; openedBy: string; createdAt: string; kind?: string; leftCents?: number | null };
type Handoff = { day: string; leaveInCents: number; depositCents: number | null; note: string; closedBy: string; at: string };
type Data = { day: string; status: 'not_open' | 'open' | 'closed'; current: Row | null; history: Row[]; handoff: Handoff | null; notClosed: string | null; hasShop: boolean; takesCash?: boolean; canOpen: boolean; canFix: boolean; drawerPick?: DrawerPickData | null };
const dayWord = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });

const COUNT_IT = 'Enter the cash in the register (0 if it is empty).';
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const toCents = (s: string) => { const t = s.trim(); if (!t) return null; const n = Math.round(Number(t) * 100); return Number.isFinite(n) && n >= 0 ? n : null; };
const at = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/** Today's register: open it (Home, Register), or see and change its locked starting cash (Close out). */
// onLoadFailed (SHELL-SPEED review fix): told when the register's state couldn't be read ('' once it reads), so a page
// waiting on onStatus (the Pro shop's outline) can stop waiting.
// onTakesCash (CASH-OFF-REGISTER, Cam 2026-12-07): told whether the course takes cash, so the Pro shop drops Cash and Close out.
// 'counter' (COUNTER-MODE part 4a): the first-PIN pop-up at a counter tablet (CounterOpenGate), which carries the title.
export function OpenRegister({ where, onOpened, onStatus, onLoadFailed, onTakesCash }: { where: 'home' | 'register' | 'close' | 'counter'; onOpened?: (cents: number) => void; onStatus?: (status: Data['status']) => void; onLoadFailed?: (error: string) => void; onTakesCash?: (takesCash: boolean) => void }) {
  const access = useDashboardAccess();
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState('');
  const [amount, setAmount] = useState('');
  // Part 4b: the opening count by bill and coin (null total until something is counted; a tap to zero counts too).
  const [counts, setCounts] = useState<CashCounts>({});
  const [counted, setCounted] = useState(false);
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<'type' | 'confirm' | 'fix'>('type');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [justOpened, setJustOpened] = useState(false);
  // HOME-3 (Cam 2026-11-12, "just the action, no sentence"): on Home it's one bar until tapped.
  const [expanded, setExpanded] = useState(false);
  const opened = useRef(onOpened); opened.current = onOpened;
  const statusCb = useRef(onStatus); statusCb.current = onStatus;
  const failedCb = useRef(onLoadFailed); failedCb.current = onLoadFailed;
  const cashCb = useRef(onTakesCash); cashCb.current = onTakesCash;
  // Fourth final review (2026-12-09): the count by bill and coin is counter mode's (a tablet, or a course in it); every
  // other email login opens exactly as before 4b: a typed "Cash in the register", prefilled once with what was left.
  const grid = access.counterMode;
  const prefilled = useRef(false);

  const load = useCallback(async () => {
    const r = await dfetch<Data>('/api/operator/register-open');
    if (r.ok) {
      setData(r.data); setLoadError(''); failedCb.current?.(''); cashCb.current?.(r.data.takesCash !== false);
      // Cash off (Cam 2026-12-07): there is no register to open, so the page acts as if it is open (card sales need no
      // open register on the server either, lib/register-open requireRegisterOpen).
      statusCb.current?.(r.data.takesCash === false ? 'open' : r.data.status);
      if (r.data.current && r.data.status !== 'not_open') opened.current?.(r.data.current.startingCashCents);
    } else { setLoadError(r.error); failedCb.current?.(r.error); }
  }, []);
  // Part 4b: a cash counter's PIN that opens its drawer without the Register (shop.open) sees it too.
  // Second review: any login that takes cash sees it (it is where an email login picks its drawer).
  // Final review (2026-12-09): that wider gate only in counter mode (a tablet, or a course in it); else Sell, as before.
  const canSell = access.can('shop.sell') || (access.counterMode && ['shop.open', 'shop.close', 'sheet.counter_payment', 'members.counter'].some(k => access.can(k as never)));
  useEffect(() => { if (access.loaded && canSell) load(); }, [access.loaded, canSell, load]);
  useEffect(() => {
    if (!grid && !prefilled.current && data && data.status !== 'open' && data.handoff) { prefilled.current = true; setAmount((data.handoff.leaveInCents / 100).toFixed(2)); }
  }, [grid, data]);

  if (!access.loaded || !canSell) return null;
  // Home too (no-silent-failures audit 2026-11-09): a closed register blocks cash, so not knowing is worth a line.
  if (loadError) return (
    <p role="alert" className={'text-[13px] ' + (where === 'home' ? 'text-warn' : 'text-bad')}>Couldn&apos;t check the register — {loadError} <button type="button" onClick={load} className="underline font-medium">Retry</button></p>
  );
  // Cam 2026-12-07: cash off means no register to open, anywhere it shows.
  // Part 4b (Cam 2026-12-08, "Pick a counter's drawer"): an email login at a course with counters picks its register first.
  if (data?.drawerPick && !data.drawerPick.current && where !== 'close') return (
    <div className={where === 'counter' ? '' : 'bg-white rounded-[10px] shadow-card border-l-[3px] border-warn px-4 py-3'}><DrawerPick data={data.drawerPick} onPicked={load} /></div>
  );
  if (!data || data.takesCash === false || (where === 'home' && !data.hasShop)) return null;

  const typedCents = toCents(amount);
  // The opening amount: the count's total in counter mode, else the typed amount (as before 4b).
  const countCents = grid ? (counted ? countTotalCents(counts) : null) : typedCents;
  async function send(action: 'open' | 'fix') {
    const c = action === 'fix' ? typedCents : countCents;
    if (c === null) { setError(action === 'fix' || !grid ? 'Enter the starting cash as an amount (0 if the register is empty).' : COUNT_IT); return; }
    setBusy(true); setError('');
    const r = await dfetch<Omit<Data, 'hasShop' | 'canOpen' | 'canFix'>>('/api/operator/register-open', { method: 'POST', body: JSON.stringify(action === 'fix' || !grid ? { action, startingCashCents: c, reason } : { action, counts, reason }) });
    setBusy(false);
    if (!r.ok) { setError(r.error); if (r.status === 409) load(); return; }
    setData(d => d && { ...d, ...r.data }); setAmount(''); setCounts({}); setCounted(false); setReason(''); setStep('type'); setJustOpened(true);
    statusCb.current?.(r.data.status);
    if (r.data.current) opened.current?.(r.data.current.startingCashCents);
  }

  // Open: Home and the Register say nothing more (a one-line "opened" right after); Close out shows the lock.
  const isOpen = data.status === 'open';
  if (isOpen && where !== 'close') {
    return justOpened ? <p className="text-[13px] text-ok" aria-live="polite">Register open · {usd(data.current?.startingCashCents ?? 0)} starting cash, locked.</p> : null;
  }
  if (data.current && where === 'close') {
    // REGISTER-FIX: "Changed from" is this session's own change (a reopen starts a new session; its rows only).
    const lastStart = data.history.reduce((k, r, i) => (r.kind === 'fix' ? k : i), 0);
    const session = data.history.slice(lastStart);
    const first = session[0];
    return (
      <div className="text-[13px]">
        <p className="text-ink">Starting cash <b className="tabular-nums">{usd(data.current.startingCashCents)}</b> <span className="text-ink-muted">· locked · {data.current.openedBy || 'staff'}, {at(data.current.createdAt)}</span></p>
        {session.length > 1 && <p className="mt-0.5 text-ink-muted">Changed from {usd(first.startingCashCents)}{data.current.reason ? ` — ${data.current.reason}` : ''}</p>}
        {data.current.leftCents != null && data.current.leftCents !== data.current.startingCashCents && <p className="mt-0.5 text-warn">{usd(data.current.leftCents)} was left at close-out{data.current.reason && session.at(-1)?.kind !== 'fix' ? ` — ${data.current.reason}` : ''}</p>}
        {data.canFix && isOpen && (step === 'fix' ? (
          <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); send('fix'); }}>
            <div className="relative w-28"><span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted text-sm">$</span>
              <input value={amount} onChange={e => setAmount(e.target.value)} inputMode="decimal" placeholder="0.00" aria-label="New starting cash" className={INPUT + ' w-full pl-6'} autoFocus /></div>
            <input value={reason} onChange={e => setReason(e.target.value)} maxLength={300} placeholder="Why" aria-label="Why it's changing" className={INPUT + ' flex-1 min-w-[10rem]'} />
            <button type="submit" disabled={busy || typedCents === null || !reason.trim()} className="bg-pine hover:bg-pine-hover text-white font-medium rounded-md text-[13px] px-3 py-2 disabled:opacity-50">{busy ? 'Saving…' : 'Change'}</button>
            <button type="button" onClick={() => { setStep('type'); setError(''); }} className="text-[13px] text-ink-soft hover:text-ink px-1">Cancel</button>
          </form>
        ) : <button type="button" onClick={() => { setStep('fix'); setError(''); }} className="mt-1 text-[13px] font-medium text-pine hover:underline underline-offset-4">Change the starting cash</button>)}
        {error && <p role="alert" className="mt-1.5 text-[12.5px] text-bad">{error}</p>}
      </div>
    );
  }

  // Not open yet today, or closed out — open (or reopen) it: count the drawer against what was left.
  const box = where === 'close' || where === 'counter' ? '' : 'bg-white rounded-[10px] shadow-card border-l-[3px] border-warn px-4 py-3';
  const reopen = data.status === 'closed';
  const title = reopen ? 'Reopen the register' : 'Open the register';
  const h = data.handoff;
  const differs = !!h && countCents !== null && countCents !== h.leaveInCents;
  if (!data.canOpen) return <div className={box}><p className="text-[13.5px] text-ink">{reopen ? 'The register is closed out.' : 'The register isn’t open yet today.'} Nothing can be charged until someone opens it.</p></div>;
  if (where === 'home' && !expanded) return (
    <button type="button" onClick={() => setExpanded(true)} aria-expanded={false}
      className="bg-white shadow-card rounded-[10px] border-l-[3px] border-warn px-4 py-3 flex items-center justify-between gap-3 text-left hover:opacity-90">
      <span className="text-[14.5px] font-semibold text-warn">{title}</span><span aria-hidden="true" className="font-semibold text-warn">→</span>
    </button>
  );
  return (
    <div className={box}>
      {where !== 'counter' && <p className="text-[14px] font-semibold text-ink">{title}</p>}
      {h ? (
        <div className="mt-1 text-[13px] text-ink">
          <p><b className="tabular-nums">{usd(h.leaveInCents)}</b> left in the register <span className="text-ink-muted">· {h.closedBy || 'staff'}, {h.day === data.day ? `today ${at(h.at)}` : dayWord(h.day)}</span></p>
          {h.note && <p className="mt-0.5 text-ink-soft">“{h.note}”</p>}
        </div>
      ) : data.notClosed ? (
        <p className="mt-1 text-[13px] text-warn">{dayWord(data.notClosed)}’s register was never closed out — count what’s there.</p>
      ) : null}
      <form className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2" onSubmit={e => {
        e.preventDefault();
        if (step === 'type') {
          if (countCents === null) { setError(COUNT_IT); return; }
          if (differs && !reason.trim()) { setError('The count isn’t what was left — say why.'); return; }
          setError(''); setStep('confirm');
        } else send('open');
      }}>
        {step === 'type' ? (
          <>
            {grid && <div className="basis-full"><CashCount counts={counts} onChange={n => { setCounted(true); setCounts(n); setError(''); }} /></div>}
            <label className="text-[13px] text-ink">Cash in the register</label>
            {grid ? <b className="text-[13.5px] text-ink tabular-nums">{countCents === null ? '—' : usd(countCents)}</b> : (
              <div className="relative w-32"><span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted text-sm">$</span>
                <input value={amount} onChange={e => setAmount(e.target.value)} inputMode="decimal" placeholder="0.00" aria-label="Cash in the register" className={INPUT + ' w-full pl-6'} /></div>
            )}
            {differs && <input value={reason} onChange={e => setReason(e.target.value)} maxLength={300} placeholder={`Why it isn’t ${usd(h!.leaveInCents)}`} aria-label="Why the count is different" aria-invalid={!reason.trim()} className={INPUT + ' flex-1 min-w-[12rem]' + (!reason.trim() ? ' border-bad' : '')} />}
            <button type="submit" disabled={countCents === null || (differs && !reason.trim())} className="bg-pine hover:bg-pine-hover text-white font-medium rounded-md text-[13px] px-3 py-2 disabled:opacity-50">Next</button>
          </>
        ) : (
          <>
            <span className="text-[13.5px] text-ink">Lock <b className="tabular-nums">{usd(countCents ?? 0)}</b> as the starting cash?</span>
            <button type="submit" disabled={busy} className="bg-pine hover:bg-pine-hover text-white font-medium rounded-md text-[13px] px-3 py-2 disabled:opacity-50">{busy ? 'Opening…' : reopen ? 'Reopen' : 'Confirm and lock'}</button>
            <button type="button" onClick={() => setStep('type')} className="text-[13px] text-ink-soft hover:text-ink px-1">Back</button>
          </>
        )}
      </form>
      {error && <p role="alert" className="mt-1.5 text-[12.5px] text-bad">{error}</p>}
    </div>
  );
}
