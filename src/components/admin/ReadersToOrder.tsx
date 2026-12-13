'use client';
// READER-1 (Cam 2026-12-07), then READER-LEND (Cam 2026-12-08): "Readers to order". GreenReserve lends every course
// its card reader free: it buys it from Stripe by hand (Stripe's hardware ordering API is preview only), ships it to
// the course registered to the course's location, and owns it. One list, on the course page's Setup tab (that
// course's requests, the reader's registration code, and asking for a reader for a course set up the old way) and on
// Pipeline (every reader still owed). Reads and writes /api/admin/reader-orders (manager or above with the Courses
// area). Shows nothing while READER_LEND_ON is off (the route is a 404), to a login that may not use it, or when
// there is nothing to list. Nothing here charges anything: a loan has no money.
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { StatusDot } from '@/components/ui/StatusDot';
import { INPUT_COMPACT as INPUT } from '@/components/ui/field';
import { AdminReaderRequest, type ShipTo } from './AdminReaderRequest';

type Status = 'requested' | 'ordered' | 'shipped' | 'registered' | 'cancelled' | 'returned';
type Order = {
  id: string; courseId: string; courseName: string; isTest: boolean; modelName: string; status: Status; byAdmin: boolean;
  shipTo: string; requestedAt: string; orderedAt: string | null; shippedAt: string | null; registeredAt: string | null;
  stripeOrderNumber: string; locationId: string;
};
type Facts = { canRequest: boolean; defaultShipTo: ShipTo; candidates: { id: string; label: string; serial: string; online: boolean }[] | null };
const API = '/api/admin/reader-orders';
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }) : '');
const STATE: Record<Status, { tone: 'warn' | 'neutral' | 'ok'; word: string }> = {
  requested: { tone: 'warn', word: 'Requested, not ordered' }, ordered: { tone: 'neutral', word: 'Ordered' }, shipped: { tone: 'neutral', word: 'Shipped' },
  registered: { tone: 'ok', word: 'At the course, on loan' }, cancelled: { tone: 'neutral', word: 'Cancelled' }, returned: { tone: 'neutral', word: 'Returned' },
};
const OPEN: Status[] = ['requested', 'ordered', 'shipped'];
const act = 'text-xs font-medium text-pine hover:underline disabled:opacity-50 disabled:no-underline';
const quiet = act + ' !text-ink-muted';

export function ReadersToOrder({ courseId, className = '' }: { courseId?: string; className?: string }) {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [facts, setFacts] = useState<Facts | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState('');
  const [code, setCode] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await fetch(courseId ? `${API}?courseId=${encodeURIComponent(courseId)}` : API, { cache: 'no-store' });
      const b = r.status === 200 ? ((await r.json()) as { orders: Order[]; facts?: Facts }) : null;
      setOrders(b?.orders ?? []); setFacts(b?.facts ?? null);
    } catch { setOrders([]); setFacts(null); }
  }, [courseId]);
  useEffect(() => { load(); }, [load]);

  async function post(key: string, body: Record<string, unknown>, done: string): Promise<boolean> {
    if (busy) return false;
    setBusy(key); setMsg(null);
    let good = false;
    try {
      const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const b = (await r.json().catch(() => ({}))) as { error?: string };
      good = r.ok;
      setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: b.error || 'That didn’t save. Try again.' });
      if (r.ok && body.action === 'register') setCode('');
    } catch { setMsg({ ok: false, text: 'That didn’t save. Try again.' }); }
    setBusy('');
    load();
    return good;
  }
  const mark = (o: Order, action: string, done: string, extra: Record<string, unknown> = {}) => post(o.id + action, { action, orderId: o.id, ...extra }, done);
  const btn = (o: Order, action: string, label: string, done: string, cls = act, ask?: string, extra?: Record<string, unknown>) => (
    <button type="button" className={cls} disabled={!!busy} onClick={() => { if (!ask || confirm(ask)) mark(o, action, done, extra); }}>{busy === o.id + action ? 'Saving…' : label}</button>
  );

  if (!orders || (!orders.length && !facts?.canRequest)) return null;
  const owed = orders.filter(o => OPEN.includes(o.status));
  const candidates = facts?.candidates ?? [];
  return (
    <section className={className} aria-label="Readers to order">
      <div className="flex items-center justify-between gap-3 px-5 py-3">
        <h2 className="text-[15px] font-semibold text-ink">Readers to order</h2>
        <span className="text-xs text-ink-muted">{owed.length ? `${owed.length} to send` : orders.length ? 'None owed' : ''}</span>
      </div>
      {orders.map(o => (
        <div key={o.id} className="px-5 py-3 border-t border-line-soft flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="flex-1 min-w-[200px] text-sm text-ink">
              {!courseId && <><Link href={`/admin/courses/${encodeURIComponent(o.courseId)}?tab=setup`} className="font-medium hover:underline">{o.courseName}</Link> · </>}
              <span className={courseId ? 'font-medium' : ''}>{o.modelName}</span> · requested {day(o.requestedAt)}{o.byAdmin ? ' by admin' : ''}{o.stripeOrderNumber ? ` · order ${o.stripeOrderNumber}` : ''}
            </span>
            <StatusDot status={STATE[o.status].tone} label={STATE[o.status].word} />
          </div>
          <span className="text-xs text-ink-muted [overflow-wrap:anywhere]">Ship to {o.shipTo}</span>
          {o.status === 'requested' && (
            <span className="text-xs text-ink-muted [overflow-wrap:anywhere]">
              Stripe Dashboard → Terminal → Shop, ship to the address above, pre-register to location {o.locationId || <button type="button" className={act} disabled={!!busy} onClick={() => post(o.id + 'loc', { action: 'location', courseId: o.courseId }, 'Location made.')}>{busy === o.id + 'loc' ? 'Making…' : 'Make the location'}</button>}.
            </span>
          )}
          {o.status !== 'cancelled' && o.status !== 'returned' && (
            <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {o.status === 'requested' && <>
                <input value={numbers[o.id] ?? ''} onChange={e => setNumbers(n => ({ ...n, [o.id]: e.target.value }))} maxLength={60} aria-label="Stripe order number, if you have it" placeholder="Order number" className={INPUT + ' w-40'} />
                {btn(o, 'ordered', 'Mark ordered', 'Marked ordered.', act, undefined, { orderNumber: numbers[o.id] ?? '' })}
              </>}
              {(o.status === 'requested' || o.status === 'ordered') && btn(o, 'shipped', 'Mark shipped', 'Marked shipped.')}
              {courseId && (o.status === 'ordered' || o.status === 'shipped') && candidates.length > 0 && <>
                <select value={picked} onChange={e => setPicked(e.target.value)} aria-label="The reader that arrived" className={INPUT + ' w-52'}>
                  <option value="">Pick the reader</option>
                  {candidates.map(c => <option key={c.id} value={c.id}>{c.label}{c.serial ? ` · ${c.serial}` : ''}{c.online ? '' : ' · offline'}</option>)}
                </select>
                {picked && btn(o, 'registered', 'Mark registered', 'Marked registered.', act, undefined, { readerId: picked })}
              </>}
              {(o.status === 'requested' || o.status === 'ordered') && btn(o, 'cancelled', 'Cancel request', 'Request cancelled.', quiet, 'Cancel this request? Cancel the Stripe order too if it was placed.')}
              {(o.status === 'shipped' || o.status === 'registered') && btn(o, 'returned', 'Mark returned', 'Marked returned.', quiet, 'Mark this reader returned to GreenReserve?')}
            </span>
          )}
        </div>
      ))}
      {courseId && owed.length > 0 && (
        <div className="px-5 py-3 border-t border-line-soft flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="flex-1 min-w-[200px] text-xs text-ink-muted">Reader arrived and asks for a code? Enter it here, or the owner can in their setup.</span>
          <input value={code} onChange={e => setCode(e.target.value)} aria-label="Reader registration code" placeholder="Registration code" autoComplete="off" className={INPUT + ' w-44'} />
          <button type="button" className={act} disabled={!!busy || !code.trim()} onClick={() => post('reg', { action: 'register', courseId, code }, 'Reader registered.')}>{busy === 'reg' ? 'Registering…' : 'Register'}</button>
        </div>
      )}
      {courseId && facts?.canRequest && (
        <AdminReaderRequest start={facts.defaultShipTo} busy={!!busy} onSend={(model, shipTo) => post('req', { action: 'request', courseId, model, shipTo }, 'Reader requested.')} />
      )}
      {msg && <p className={'px-5 py-2.5 text-xs ' + (msg.ok ? 'text-ok' : 'text-bad')} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
    </section>
  );
}
