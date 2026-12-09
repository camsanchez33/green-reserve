'use client';
// POS-3 R4 (Cam 2026-10-24): close out the register at the end of the day, on
// the Pro shop page. The day's figures come from the server (lib/register-close
// .ts); staff enter the starting cash and what they counted, see over or short,
// and save the count. A recount adds a new count — the latest stands.
// Revamp 3 dead end 24 (Cam 2026-10-29): a blind count — the day's cash figures and
// what should be in the drawer show only once the count is saved, so nobody counts to
// match; starting cash carries over from the last close-out; any of the last two weeks.
// (Shown in the browser only after counting; the route still returns them for the reveal.)
// DRAWER-1 (Cam 2026-11-09: "if I closed with x amount it should tell me how much is in there and how much I should take
// out and leave a note … for the next person … then you should have to re-open it"): the count also says what stays in
// the drawer for the next opening (the starting cash by default) and what to take out to deposit, takes a note for the
// next person, and closes the register. The next opening shows what was left (OpenRegister).
// REGISTER-FIX (2026-12-01): the server withholds what the drawer should hold until THIS register session (each
// opening or reopen) has a count, so "revealed" is per session, not per day. Each session's close-out shows on its
// own and a day is the sum of its sessions. Once the session is counted the count collapses behind Recount, with the
// deposit shown as recorded. Card for reference is split into card at the counter and card online.
// COUNTER-MODE part 4b (Cam 2026-12-08): the drawer is the session's (a counter tablet counts its own counter's), and
// the count by bill and coin is sent with the close-out and kept with it (the shared CashCount grid).
import { LEDGER_WHAT } from '@/lib/ledger-words';
import { groupCloses } from '@/lib/register-close-group';
import { OpenRegister } from '@/components/dashboard/OpenRegister';
import { CounterCloseLock } from '@/components/dashboard/counter/CounterCloseLock';
import { useDashboardAccess } from '@/lib/use-dashboard-access';
import { useCallback, useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { INPUT_COMPACT as INPUT } from '@/components/ui/field';
import { dfetch } from '@/lib/dashboard-fetch';
import { addDaysStr } from '@/lib/course-time';
import { countTotalCents, type CashCounts } from '@/lib/cash-count';
import { CashCount } from '@/components/dashboard/register/CashCount';
import { DrawerPick, type DrawerPickData } from '@/components/dashboard/register/DrawerPick';

// The cash figures are sent only once this session has a count (blind until then).
type Summary = {
  day: string; today: string;
  cashSales?: { count: number; cents: number; itemsCents: number; roundsCents: number; untaxed?: number };
  counterRounds?: { count: number; cents: number };
  otherCash?: { count: number; cents: number };
  cashRefunds?: { count: number; cents: number };
  cashTakenCents?: number;
  /** Every cash movement of the day (money ledger), to trace a short drawer. */
  cashMoves?: { at: string; what: string; amountCents: number; note: string }[];
  card: { shopCents: number; roundsCents: number; refundsCents: number; cents: number; counterCents: number; onlineCents: number };
};
type Close = { id: string; day: string; openingFloatCents: number; expectedCashCents: number; countedCashCents: number; differenceCents: number; note: string; closedBy: string; createdAt: string; leaveInCents: number | null; depositCents: number | null; session: number; closeSeq: number | null };

const usd = (c: number) => `${c < 0 ? '−' : ''}$${(Math.abs(c) / 100).toFixed(2)}`;
const toCents = (v: string) => { const n = Number(v.replace(/[$,\s]/g, '')); return v.trim() !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null; };
const dayLabel = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const overShort = (d: number) => (d === 0 ? { label: 'Even', tone: 'ok' as const } : d > 0 ? { label: `Over ${usd(d)}`, tone: 'warn' as const } : { label: `Short ${usd(-d)}`, tone: 'bad' as const });
const TONE = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad' } as const;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

// POS-5 (Cam 2026-11-08): on the Close out tab it opens straight to the count. The count stays BLIND (Cam: "shouldn't be
// live so like it's more secure") — what the drawer should hold shows only once the count is saved.
// Bills & coins: count each denomination and the total adds itself up (part 4b: the count itself is saved with it).

export function RegisterClose({ page = false }: { page?: boolean } = {}) {
  const [openState, setOpen] = useState(false);
  const open = page || openState;
  const access = useDashboardAccess();
  // Cam 2026-11-12 (approved Close out): the drawer is counted by tapping each bill and coin — no typed total.
  const [notes, setNotes] = useState<CashCounts>({});
  const [touched, setTouched] = useState(false);
  const [day, setDay] = useState<string | undefined>(undefined);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [recent, setRecent] = useState<Close[]>([]);
  const [loadError, setLoadError] = useState('');
  const [float, setFloat] = useState('');
  const [note, setNote] = useState('');
  const [leave, setLeave] = useState('');
  // The leave-in chips sit around this (Build 2026-11-12: the course's last float, nearby amounts, plus Other).
  const [leaveBase, setLeaveBase] = useState<number | null>(null);
  const [leaveOther, setLeaveOther] = useState(false);
  const [status, setStatus] = useState<'not_open' | 'open' | 'closed' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<Close | null>(null);
  // The past close-out opened from Recent close-outs.
  const [openClose, setOpenClose] = useState<string | null>(null);
  // POS-7: the day's locked starting cash, when the register was opened (null = type it here, as before).
  const [opened, setOpened] = useState<number | null>(null);
  // DRAWER-1: a session reopened after a close-out counts only the cash taken since.
  const [takenBase, setTakenBase] = useState(0);
  // REGISTER-FIX: this session's counts (newest first; [] = not counted, still blind), whether the server revealed the
  // figures, whether the day was opened at all, and whether this login may close out a day nobody opened.
  const [sessionList, setSessionList] = useState<Close[]>([]);
  const [revealedServer, setRevealedServer] = useState(false);
  const [dayOpened, setDayOpened] = useState(true);
  const [canCloseUnopened, setCanCloseUnopened] = useState(false);
  const [recounting, setRecounting] = useState(false);
  // CASH-OFF-REGISTER (Cam 2026-12-07): a course that doesn't take cash has nothing to count.
  const [takesCash, setTakesCash] = useState(true);
  // Part 4b: why there is no drawer — the course's cash is off, or this counter takes card only.
  const [cashOff, setCashOff] = useState(false);
  // Part 4b (Cam 2026-12-08, "Pick a counter's drawer"): an email login at a course with counters counts the register it picked.
  const [drawerPick, setDrawerPick] = useState<DrawerPickData | null>(null);

  const load = useCallback(async (d?: string) => {
    setLoadError('');
    const r = await dfetch<{ summary: Summary; revealed?: boolean; session?: Close[]; recent: Close[]; opened?: { startingCashCents: number } | null; status?: 'not_open' | 'open' | 'closed' | null; base?: { floatCents: number; takenBaseCents: number | null; opened: boolean; sessionCloses: number }; canCloseUnopened?: boolean; takesCash?: boolean; cashOff?: boolean; drawerPick?: DrawerPickData | null }>(`/api/operator/register-close${d ? `?day=${d}` : ''}`);
    if (!r.ok) { setLoadError(r.error); return; }
    setTakesCash(r.data.takesCash !== false); setCashOff(r.data.cashOff !== false); setDrawerPick(r.data.drawerPick ?? null);
    setSummary(r.data.summary); setRecent(r.data.recent); setDay(r.data.summary.day);
    setOpened(r.data.opened ? r.data.opened.startingCashCents : null);
    setStatus(r.data.status ?? null); setTakenBase(r.data.base?.takenBaseCents ?? 0);
    setSessionList(r.data.session ?? []); setRevealedServer(!!r.data.revealed); setRecounting(false);
    setDayOpened(r.data.base?.opened ?? true); setCanCloseUnopened(!!r.data.canCloseUnopened);
    // What stays for the next opening: the float this drawer started with, unless someone typed another.
    const startWith = r.data.opened ? r.data.opened.startingCashCents : r.data.recent[0]?.leaveInCents ?? r.data.recent[0]?.openingFloatCents;
    if (startWith != null) { setLeave(l => l || (startWith / 100).toFixed(2)); setLeaveBase(b => b ?? startWith); }
    // The drawer usually starts each day with the same float: offer the last one used.
    const last = r.data.recent[0];
    if (last) setFloat(f => f || (last.openingFloatCents / 100).toFixed(2));
  }, []);

  useEffect(() => { if (page) load(); }, [page, load]);
  const notesCents = countTotalCents(notes);

  async function close() {
    if (!summary) return;
    setBusy(true); setError(''); setSaved(null);
    const r = await dfetch<{ close: Close }>('/api/operator/register-close', {
      // closes: how many counts of this session this screen saw — if someone else counts first, nothing is saved.
      method: 'POST', body: JSON.stringify({ day: summary.day, openingFloatCents: toCents(float) ?? 0, countedCashCents: countedCents, ...(access.counterMode ? { counts: notes } : {}), leaveInCents: toCents(leave), note, closes: sessionList.length }),
    });
    setBusy(false);
    if (!r.ok) { setError(r.error); if (r.status === 409) load(summary.day); return; }
    setSaved(r.data.close); setNote(''); setNotes({}); setTouched(false);
    load(summary.day); // the figures may have moved since the page loaded; show what was saved
  }

  const floatCents = opened ?? toCents(float) ?? 0;
  // POS-7: today, a login that can open the register opens it before counting (the count starts from it).
  const needsOpen = !!summary && summary.day === summary.today && opened === null && access.can('shop.open');
  // REGISTER-FIX: a day nobody opened is closed out only by a login that can change the starting cash (the server checks).
  const unopenedBlocked = !!summary && !dayOpened && !canCloseUnopened && !needsOpen;
  // Any tap — down to zero too — is a count (an empty drawer can be closed out); no tap yet is no count.
  const countedCents = touched ? notesCents : null;
  // This session's count that stands (null = not counted yet).
  const standing = sessionList[0] ?? null;
  // Revealed per session: the server sends the figures only once this session has a count (or to a login that sees
  // Revenue). The SCREEN stays blind for everyone, owners and managers included, until this session's count is saved —
  // a blind count is a discipline: seeing the expected total while counting invites "finding" the difference.
  const revealed = !!summary && revealedServer && summary.cashTakenCents !== undefined && sessionList.length > 0;
  const expected = summary && revealed ? floatCents + (summary.cashTakenCents ?? 0) - takenBase : 0;
  const leaveCents = toCents(leave);
  const depositCents = countedCents !== null && leaveCents !== null ? countedCents - leaveCents : null;
  const leaveTooMuch = depositCents !== null && depositCents < 0;
  // A count in progress (a recount) against what's expected; otherwise the saved count's own difference.
  const diff = countedCents !== null ? countedCents - expected : standing ? standing.differenceCents : null;
  // Counted already: the count collapses behind Recount (the founder hasn't ruled on recounts; they still save).
  const showCount = !standing || recounting;

  const leaveChips = leaveBase === null ? [] : [leaveBase - 10000, leaveBase - 5000, leaveBase, leaveBase + 5000].filter((c, k, a) => c >= 0 && a.indexOf(c) === k);
  const show = (c: number) => (revealed ? usd(c) : '—');
  const row = (label: string, value: string, strong = false) => (
    <div className={'flex justify-between gap-3 py-2 border-t border-line ' + (strong ? 'text-[15px]' : 'text-[13.5px]')}>
      <span className="text-ink">{label}</span><b className={'tabular-nums ' + (strong ? 'text-[16px] font-semibold' : 'font-semibold')}>{value}</b>
    </div>
  );
  // REGISTER-FIX: each day with each of its sessions' close-outs (a session's earlier counts stay as "recounted").
  const latest = groupCloses(recent).slice(0, 5);
  const at = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

  if (!open) return (
    <Card className="mt-5 px-5 py-4 flex items-center justify-between gap-3">
      <h2 className="text-[15px] font-semibold text-ink">Close out the day</h2>
      <button type="button" onClick={() => { setOpen(true); load(); }} className="text-[13px] text-pine font-medium hover:underline">Count the register</button>
    </Card>
  );
  return (
    <div className="mt-5">
      {loadError && <p className="mb-3 text-sm text-bad" role="alert">{loadError} <button type="button" onClick={() => load(day)} className="underline font-medium">Try again</button></p>}
      {!summary && !loadError && <Card className="p-5"><p className="text-sm text-ink-muted">Adding up the day…</p></Card>}
      {summary && drawerPick && !drawerPick.current && <Card className="p-5"><DrawerPick data={drawerPick} onPicked={() => load()} /></Card>}
      {summary && !takesCash && !(drawerPick && !drawerPick.current) && <Card className="p-5"><p className="text-sm text-ink-soft">{cashOff ? 'This course' : 'This counter'} doesn&apos;t take cash, so there&apos;s nothing to count.</p></Card>}
      {summary && takesCash && (
        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
          <Card className="p-4">
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <h2 className="text-[15px] font-semibold text-ink mr-auto">Count the register</h2>
              <input type="date" aria-label="Day" value={day ?? summary.day} min={addDaysStr(summary.today, -13)} max={summary.today}
                onChange={e => { if (e.target.value) { setSaved(null); setNotes({}); setTouched(false); load(e.target.value); } }} className={INPUT} />
            </div>
            {drawerPick?.current && <div className="mb-3"><DrawerPick data={drawerPick} onPicked={() => { setNotes({}); setTouched(false); load(); }} /></div>}
            {/* POS-7: opened today → the locked amount (Change for shop.open_fix); a past day opened → its amount; else type it. */}
            {summary.day === summary.today && (opened !== null || access.can('shop.open'))
              ? <div className="mb-3"><OpenRegister key={(saved?.id ?? 'open') + (drawerPick?.current?.id ?? '')} where="close" onOpened={c => setOpened(c)} /></div>
              : opened === null && canCloseUnopened && (
                <label className="mb-3 flex items-center justify-between gap-3 text-[13.5px] text-ink">Starting cash
                  <span className="relative w-32"><span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted text-sm">$</span>
                    <input value={float} onChange={e => setFloat(e.target.value)} inputMode="decimal" placeholder="0.00" aria-label="Starting cash" className={INPUT + ' w-full pl-6 text-right tabular-nums'} /></span>
                </label>
              )}
            {unopenedBlocked && <p className="mb-3 text-[13px] text-warn">Never opened · needs Change the starting cash</p>}
            {standing && !recounting && (
              <div className="mb-1 text-[13.5px] text-ink">
                <p>Counted <b className="tabular-nums">{usd(standing.countedCashCents)}</b> <span className="text-ink-muted">· {standing.closedBy || 'staff'}, {at(standing.createdAt)}</span></p>
                {standing.depositCents != null && <p className="mt-0.5 text-ink-soft">Deposit <b className="tabular-nums text-ink">{usd(standing.depositCents)}</b> recorded</p>}
                <button type="button" onClick={() => { setRecounting(true); setSaved(null); setError(''); }} className="mt-1.5 text-[13px] font-medium text-pine hover:underline underline-offset-4">Recount</button>
              </div>
            )}
            {showCount && <CashCount counts={notes} typeable={access.counterMode} onChange={n => { setTouched(true); setNotes(n); }} />}
            {showCount && <div className="mt-3">{row('Counted', countedCents === null ? '—' : usd(countedCents), true)}</div>}
            <h3 className="text-[15px] font-semibold text-ink mt-5 mb-1">Should be in the register</h3>
            {row('Starting cash', show(floatCents))}
            {row('Shop sales in cash', show(summary.cashSales?.itemsCents ?? 0))}
            {row('Rounds paid in cash', show(summary.cashSales?.roundsCents ?? 0))}
            {/* CASH-1: every counter payment is now a register sale; this is only older records' "paid at the counter". */}
            {(summary.counterRounds?.count ?? 0) > 0 && row('Older rounds marked paid', show(summary.counterRounds?.cents ?? 0))}
            {row('Cash dues and events', show(summary.otherCash?.cents ?? 0))}
            {row('Cash refunds', show(-(summary.cashRefunds?.cents ?? 0)))}
            {/* DRAWER-1: reopened after a close-out today — the drawer holds only what came in since. */}
            {takenBase !== 0 && row('Counted at an earlier close-out', show(-takenBase))}
            {row('Expected', show(expected), true)}
            <div className="flex justify-between gap-3 py-2 border-t border-line text-[15px]">
              <span className="text-ink">Difference</span>
              {revealed && diff !== null ? <span className={'text-[16px] font-semibold tabular-nums ' + TONE[overShort(diff).tone]}>{overShort(diff).label}</span> : <b className="text-[16px] font-semibold">—</b>}
            </div>
            {!revealed && <p className="mt-1 text-[12.5px] text-ink-muted">Shows once the count is saved.</p>}
            {revealed && (summary.cashSales?.untaxed ?? 0) > 0 && <p className="mt-1 text-[12.5px] text-warn">{plural(summary.cashSales?.untaxed ?? 0, 'sale')} taken without sales tax</p>}
            {/* Launch walk (Cam 2026-10-31): each cash payment, so a short drawer can be traced. */}
            {revealed && (summary.cashMoves?.length ?? 0) > 0 && (
              <details className="mt-3 text-[13px]">
                <summary className="cursor-pointer text-ink-soft font-medium underline underline-offset-4">Cash payments · {summary.cashMoves!.length}</summary>
                <ul className="mt-1 divide-y divide-line-soft">
                  {summary.cashMoves!.map((m, i) => (
                    <li key={i} className="flex gap-3 py-1.5">
                      <span className="tabular-nums text-ink-muted w-16 shrink-0">{new Date(m.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>
                      <span className="text-ink truncate">{LEDGER_WHAT[m.what] ?? m.what}{m.note ? ` · ${m.note}` : ''}</span>
                      <span className="ml-auto tabular-nums">{usd(m.amountCents)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </Card>

          <Card className="p-4">
            <h2 className="text-[15px] font-semibold text-ink mb-2">Close out the day</h2>
            {showCount && <>
            {/* DRAWER-1: what stays for the next opening, and what comes out to deposit. */}
            <div className="text-[12.5px] text-ink-muted mb-1.5">Leave in the register</div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Leave in the register">
              {leaveChips.map(c => (
                <button key={c} type="button" aria-pressed={!leaveOther && toCents(leave) === c} onClick={() => { setLeaveOther(false); setLeave((c / 100).toFixed(2)); }}
                  className={'px-3 min-h-[34px] rounded-[9px] border text-[13px] tabular-nums ' + (!leaveOther && toCents(leave) === c ? 'bg-ink text-white border-transparent font-semibold' : 'border-line text-ink-soft hover:text-ink')}>{usd(c).replace('.00', '')}</button>
              ))}
              <button type="button" aria-pressed={leaveOther || (leaveChips.length > 0 && !leaveChips.includes(toCents(leave) ?? -1))} onClick={() => setLeaveOther(true)}
                className={'px-3 min-h-[34px] rounded-[9px] border text-[13px] ' + (leaveOther || (leaveChips.length > 0 && !leaveChips.includes(toCents(leave) ?? -1)) ? 'bg-ink text-white border-transparent font-semibold' : 'border-dashed border-line text-ink-soft hover:text-ink')}>Other</button>
            </div>
            {(leaveOther || leaveChips.length === 0 || !leaveChips.includes(toCents(leave) ?? -1)) && (
              <span className="relative block w-36 mt-2"><span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted text-sm">$</span>
                <input value={leave} onChange={e => setLeave(e.target.value)} inputMode="decimal" placeholder="0.00" aria-label="Leave in the register" aria-invalid={leaveTooMuch} autoFocus={leaveOther}
                  className={INPUT + ' w-full pl-6 text-right tabular-nums' + (leaveTooMuch || leaveCents === null ? ' border-bad' : '')} /></span>
            )}
            <div className="mt-3 flex justify-between gap-3 py-2 border-t border-line text-[13.5px]">
              <span className="text-ink">Take out to deposit</span>
              <b className={'tabular-nums font-semibold ' + (leaveTooMuch ? 'text-bad' : 'text-ink')}>{depositCents === null ? '—' : usd(depositCents)}</b>
            </div>
            {leaveTooMuch && <p className="text-[12.5px] text-bad">You can’t leave more than you counted.</p>}
            <label className="block mt-2 text-[12.5px] text-ink-muted">Note for the next person
              <input value={note} onChange={e => setNote(e.target.value)} maxLength={500} className={INPUT + ' w-full mt-1'} /></label>
            {needsOpen && <p className="mt-2 text-[12.5px] text-warn">Open the register first.</p>}
            <button type="button" onClick={close} disabled={busy || countedCents === null || leaveCents === null || leaveTooMuch || needsOpen || unopenedBlocked}
              className="mt-3 w-full min-h-[48px] bg-pine hover:bg-pine-hover text-white font-bold rounded-[10px] text-[15px] disabled:opacity-50">
              {busy ? 'Saving…' : standing ? 'Save this recount' : summary.day === summary.today ? 'Close the register' : `Close out ${dayLabel(summary.day)}`}
            </button>
            {countedCents === null && <p className="mt-1.5 text-[12.5px] text-ink-muted">Count the register first.</p>}
            {recounting && <button type="button" onClick={() => { setRecounting(false); setNotes({}); setTouched(false); setError(''); }} className="mt-2 text-[13px] text-ink-soft hover:text-ink">Cancel</button>}
            </>}
            {error && <p className="mt-2 text-[13px] text-bad" role="alert">{error}</p>}
            {saved && (
              <div className="mt-3 rounded-[7px] border-l-[3px] border-ok bg-page px-3 py-2.5 text-[13.5px] text-ink" aria-live="polite">
                <p className="font-semibold">{saved.day === summary.today ? 'Register closed.' : 'Saved.'} {overShort(saved.differenceCents).label} against {usd(saved.expectedCashCents)} expected.</p>
                {saved.depositCents != null && <p className="mt-0.5">Deposit <b className="tabular-nums">{usd(saved.depositCents)}</b> recorded · leave <b className="tabular-nums">{usd(saved.leaveInCents ?? 0)}</b></p>}
              </div>
            )}
            {!saved && standing && !recounting && (
              <p className="text-[13px] text-ink-muted">{standing.leaveInCents != null ? `${usd(standing.leaveInCents)} left` : ''}{status === 'closed' && summary.day === summary.today ? ' · reopen on the Register' : ''}</p>
            )}
            {/* COUNTER-MODE part 4a (the counter mockup's Close for the day): once today's register is closed out at a
                counter tablet, lock it; the PIN pad then says "Closed for today". */}
            {access.counter && summary.day === summary.today && status === 'closed' && !recounting && (
              <CounterCloseLock />
            )}

            <h3 className="text-[15px] font-semibold text-ink mt-5 mb-1">Card, for reference</h3>
            {/* REGISTER-FIX: split by where the card was taken, each net of its card refunds. */}
            {row('Card at the counter', usd(summary.card.counterCents))}
            {row('Card online', usd(summary.card.onlineCents))}
            <p className="text-[12.5px] text-ink-muted mt-1.5">Card goes to Stripe — nothing to count.</p>

            {latest.length > 0 && (
              <>
                <h3 className="text-[15px] font-semibold text-ink mt-5 mb-1">Recent close-outs</h3>
                {latest.map(d => {
                  const os = overShort(d.differenceCents);
                  const key = d.day;
                  const on = openClose === key;
                  const one = d.sessions.length === 1 ? d.sessions[0] : null;
                  const recounted = d.sessions.some(x => x.earlier.length > 0);
                  // Cam 2026-11-12: the short list (day · who · over/short); a tap opens the full close-out.
                  // REGISTER-FIX: one line per day, the sum of its sessions; open it for each session's close-out.
                  return (
                    <div key={key} className="border-t border-line">
                      <button type="button" onClick={() => setOpenClose(on ? null : key)} aria-expanded={on}
                        className="w-full flex justify-between gap-3 py-2 text-left text-[13.5px] hover:bg-page rounded-[6px]">
                        <span className="min-w-0 text-ink">{dayLabel(d.day)}{one ? (one.close.closedBy ? ` · ${one.close.closedBy}` : '') : ` · ${d.sessions.length} close-outs`}{recounted ? <span className="text-ink-muted"> · recounted</span> : null}</span>
                        <b className={'font-semibold tabular-nums shrink-0 ' + TONE[os.tone]}>{os.label}</b>
                      </button>
                      {on && (
                        <div className="mb-2 space-y-1.5">
                          {d.sessions.map(({ close: c, earlier }) => (
                            <dl key={c.id} className="rounded-[8px] bg-page px-3 py-1 text-[13px]">
                              {!one && <div className="flex justify-between gap-3 py-1.5 border-b border-line-soft"><dt className="text-ink font-semibold">Closed {at(c.createdAt)}{c.closedBy ? ` · ${c.closedBy}` : ''}</dt><dd className={'font-semibold tabular-nums ' + TONE[overShort(c.differenceCents).tone]}>{overShort(c.differenceCents).label}</dd></div>}
                              {([['Expected', usd(c.expectedCashCents)], ['Counted', usd(c.countedCashCents)], ['Left in the register', c.leaveInCents == null ? '—' : usd(c.leaveInCents)], ['Deposit', c.depositCents == null ? '—' : usd(c.depositCents)]] as const).map(([l, v]) => (
                                <div key={l} className="flex justify-between gap-3 py-1.5 border-b border-line-soft last:border-b-0"><dt className="text-ink-soft">{l}</dt><dd className="font-semibold tabular-nums text-ink">{v}</dd></div>
                              ))}
                              {c.note && <div className="py-1.5 border-t border-line-soft"><dt className="text-ink-soft">Note</dt><dd className="text-ink whitespace-pre-wrap">{c.note}</dd></div>}
                              {earlier.length > 0 && (
                                <div className="py-1.5 border-t border-line-soft"><dt className="text-ink-soft">Earlier counts</dt>
                                  {earlier.map(x => <dd key={x.id} className="text-ink-muted tabular-nums">{at(x.createdAt)} · {x.closedBy} · counted {usd(x.countedCashCents)} · {overShort(x.differenceCents).label}</dd>)}
                                </div>
                              )}
                            </dl>
                          ))}
                          {!one && d.depositCents != null && <p className="px-3 text-[13px] text-ink-soft">Day deposit <b className="tabular-nums text-ink">{usd(d.depositCents)}</b></p>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
