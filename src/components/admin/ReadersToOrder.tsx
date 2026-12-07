'use client';
// READER-1 (Cam 2026-12-07): "Readers to order". A course paid GreenReserve for a card reader in setup; ordering is
// by hand for now (Stripe's hardware ordering API is preview only). One list, on the course page's Setup tab (that
// course's orders, with the reader's registration code) and on Pipeline (every reader still owed). Reads and writes
// /api/admin/reader-orders (manager or above with the Courses area). Shows nothing while READER_SALES_ON is off (the
// route is a 404), to a login that may not use it, or when there is nothing to list.
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { StatusDot } from '@/components/ui/StatusDot';
import { INPUT_COMPACT as INPUT } from '@/components/ui/field';

type Order = {
  id: string; courseId: string; courseName: string; isTest: boolean; modelName: string; status: 'paid' | 'ordered' | 'shipped' | 'registered' | 'refunded';
  amountCents: number; shipTo: string; paidAt: string | null; orderedAt: string | null; shippedAt: string | null; registeredAt: string | null;
  stripeOrderNumber: string; locationId: string;
};
const API = '/api/admin/reader-orders';
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }) : '');
const STATE: Record<Order['status'], { tone: 'warn' | 'neutral' | 'ok'; word: string }> = {
  paid: { tone: 'warn', word: 'Paid, not ordered' }, ordered: { tone: 'neutral', word: 'Ordered' }, shipped: { tone: 'neutral', word: 'Shipped' }, registered: { tone: 'ok', word: 'Registered' }, refunded: { tone: 'neutral', word: 'Refunded or cancelled' },
};
const act = 'text-xs font-medium text-pine hover:underline disabled:opacity-50 disabled:no-underline';

export function ReadersToOrder({ courseId, className = '' }: { courseId?: string; className?: string }) {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  const [code, setCode] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await fetch(courseId ? `${API}?courseId=${encodeURIComponent(courseId)}` : API, { cache: 'no-store' });
      setOrders(r.status === 200 ? ((await r.json()) as { orders: Order[] }).orders : []);
    } catch { setOrders([]); }
  }, [courseId]);
  useEffect(() => { load(); }, [load]);

  async function post(key: string, body: Record<string, unknown>, done: string) {
    if (busy) return;
    setBusy(key); setMsg(null);
    try {
      const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const b = (await r.json().catch(() => ({}))) as { error?: string };
      setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: b.error || 'That didn’t save. Try again.' });
      if (r.ok && body.action === 'register') setCode('');
    } catch { setMsg({ ok: false, text: 'That didn’t save. Try again.' }); }
    setBusy('');
    load();
  }

  if (!orders?.length) return null;
  const owed = orders.filter(o => o.status !== 'registered' && o.status !== 'refunded');
  return (
    <section className={className} aria-label="Readers to order">
      <div className="flex items-center justify-between gap-3 px-5 py-3">
        <h2 className="text-[15px] font-semibold text-ink">Readers to order</h2>
        <span className="text-xs text-ink-muted">{owed.length ? `${owed.length} to send` : 'All registered'}</span>
      </div>
      {orders.map(o => (
        <div key={o.id} className="px-5 py-3 border-t border-line-soft flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="flex-1 min-w-[200px] text-sm text-ink">
              {!courseId && <><Link href={`/admin/courses/${encodeURIComponent(o.courseId)}?tab=setup`} className="font-medium hover:underline">{o.courseName}</Link> · </>}
              <span className={courseId ? 'font-medium' : ''}>{o.modelName}</span> · paid {day(o.paidAt)}{o.stripeOrderNumber ? ` · order ${o.stripeOrderNumber}` : ''}
            </span>
            <StatusDot status={STATE[o.status].tone} label={STATE[o.status].word} />
          </div>
          <span className="text-xs text-ink-muted [overflow-wrap:anywhere]">Ship to {o.shipTo}</span>
          {o.status === 'paid' && (
            <span className="text-xs text-ink-muted [overflow-wrap:anywhere]">
              Stripe Dashboard → Terminal → Shop, ship to the address above, pre-register to location {o.locationId || 'not made yet (the course needs its city, state and ZIP)'}.
            </span>
          )}
          {(o.status === 'paid' || o.status === 'ordered') && (
            <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {o.status === 'paid' && (
                <>
                  <input value={numbers[o.id] ?? ''} onChange={e => setNumbers(n => ({ ...n, [o.id]: e.target.value }))} maxLength={60} aria-label="Stripe order number, if you have it" placeholder="Order number" className={INPUT + ' w-40'} />
                  <button type="button" className={act} disabled={!!busy} onClick={() => post(o.id, { action: 'ordered', orderId: o.id, orderNumber: numbers[o.id] ?? '' }, 'Marked ordered.')}>{busy === o.id ? 'Saving…' : 'Mark ordered'}</button>
                </>
              )}
              <button type="button" className={act} disabled={!!busy} onClick={() => post(o.id + 's', { action: 'shipped', orderId: o.id }, 'Marked shipped.')}>{busy === o.id + 's' ? 'Saving…' : 'Mark shipped'}</button>
            </span>
          )}
          {(o.status === 'paid' || o.status === 'ordered' || o.status === 'shipped') && (
            <span><button type="button" className={act + ' !text-ink-muted'} disabled={!!busy}
              onClick={() => { if (confirm('Mark this order refunded or cancelled? Refund the payment in Stripe first; this only closes the order.')) post(o.id + 'r', { action: 'refunded', orderId: o.id }, 'Marked refunded or cancelled.'); }}>
              {busy === o.id + 'r' ? 'Saving…' : 'Mark refunded / cancelled'}</button></span>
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
      {msg && <p className={'px-5 py-2.5 text-xs ' + (msg.ok ? 'text-ok' : 'text-bad')} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
    </section>
  );
}
