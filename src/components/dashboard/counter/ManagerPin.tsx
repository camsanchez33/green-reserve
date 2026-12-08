'use client';
// COUNTER-MODE part 4a (Cam 2026-12-07: "a return under a regular staff PIN needs a manager PIN to approve"; the counter
// mockup's Void pop-up: "Why is it being voided?" and "Manager PIN"). Asked only at a counter tablet, only when this
// session can't do it itself. The PIN goes to POST /api/counter/approve, which counts it like the PIN pad and answers
// any PIN that doesn't approve with the pad's one sentence; a right one gives a token for exactly this action, which
// the caller sends once with it. Nothing opens for the manager: the person at the counter stays signed in.
// Part 4b (Cam 2026-12-08): "Front desk can void": a void at a counter asks only "Why is it being voided?"
// (VoidReasonDialog), no PIN. "Yes, manager PIN" for the tee sheet: cancel (with or without the late fee), mark or
// undo a no-show, refund a round, give a kept late fee back, each for one booking.
import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { INPUT } from '@/components/ui/field';
import type { DashboardAccess } from '@/lib/use-dashboard-access';
import type { PermissionKey } from '@/lib/staff-permissions';

export type BookingAsk = {
  action: 'booking.cancel' | 'booking.no_show' | 'booking.still_coming' | 'booking.refund_round' | 'booking.waive_late_fee';
  bookingId: string;
  /** Who it is for, shown in the title. */
  name: string;
  /** booking.cancel: cancel without the late fee. booking.refund_round: the exact amount (bound into the approval). */
  waiveFee?: boolean;
  amountCents?: number | null;
};
export type ApprovalAsk = {
  action: 'shop.refund';
  saleId: string;
  /** What the action sends: a typed amount, or the items coming back, and restock. Bound into the approval. */
  amountCents?: number | null;
  lines?: { lineId: string; quantity: number }[];
  restock?: boolean;
} | BookingAsk;

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

/** The keys a tee-sheet action needs, every one (the server's lib/counter-approval bookingKeys). */
export function bookingKeys(action: BookingAsk['action'], waiveFee = false): PermissionKey[] {
  if (action === 'booking.cancel') return waiveFee ? ['sheet.cancel', 'sheet.waive_fee'] : ['sheet.cancel'];
  if (action === 'booking.refund_round') return ['money.refund_rounds'];
  if (action === 'booking.waive_late_fee') return ['sheet.waive_fee'];
  return ['sheet.no_show'];
}

/** Must this session ask a manager's PIN for it? Only at a counter, and only without the key (the server decides too). */
export function needsManagerPin(access: Pick<DashboardAccess, 'counter' | 'can'>, action: 'shop.refund', byItem: boolean): boolean {
  if (!access.counter) return false;
  const keys = action === 'shop.refund' && !byItem ? ['money.refund'] as const : ['shop.return', 'money.refund'] as const;
  return !keys.some(k => access.can(k));
}

/** Part 4b: a tee-sheet action at a counter that shows the tee sheet, without every key it needs. */
export function needsManagerPinFor(access: Pick<DashboardAccess, 'counter' | 'can'>, action: BookingAsk['action'], waiveFee = false): boolean {
  return !!access.counter && access.counter.tabs.includes('teesheet') && !bookingKeys(action, waiveFee).every(k => access.can(k));
}

/** Part 4b: may this session do it, itself or with a manager's PIN? (What the tee sheet shows.) */
export function mayDoOnSheet(access: Pick<DashboardAccess, 'counter' | 'can'>, action: BookingAsk['action'], waiveFee = false): boolean {
  return bookingKeys(action, waiveFee).every(k => access.can(k)) || needsManagerPinFor(access, action, waiveFee);
}

function titleOf(ask: ApprovalAsk): string {
  if (ask.action === 'shop.refund') return ask.lines?.length ? 'Return these items' : `Refund ${usd(ask.amountCents ?? 0)}`;
  if (ask.action === 'booking.cancel') return `Cancel ${ask.name}${ask.waiveFee ? ' without the late fee' : ''}`;
  if (ask.action === 'booking.no_show') return `Mark ${ask.name} a no-show`;
  if (ask.action === 'booking.still_coming') return `Undo ${ask.name}’s no-show`;
  if (ask.action === 'booking.refund_round') return `Refund ${usd(ask.amountCents ?? 0)} to ${ask.name}`;
  return `Give ${ask.name}’s late fee back`;
}

export function ManagerPinDialog({ ask, onApproved, onClose }: { ask: ApprovalAsk; onApproved: (approval: string) => void; onClose: () => void }) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ready = /^\d{6}$/.test(pin);

  async function send() {
    if (!ready || busy) return;
    setBusy(true); setError('');
    try {
      const body = ask.action === 'shop.refund'
        ? { pin, action: ask.action, saleId: ask.saleId, amountCents: ask.amountCents ?? undefined, lines: ask.lines, restock: ask.restock }
        : { pin, action: ask.action, bookingId: ask.bookingId, waiveFee: ask.waiveFee === true, amountCents: ask.amountCents ?? undefined };
      const r = await fetch('/api/counter/approve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({} as Record<string, unknown>));
      if (r.ok && typeof d.approval === 'string') { onApproved(d.approval); return; }
      if (r.status === 410) { window.location.assign('/dashboard/counter'); return; }
      setError(typeof d.error === 'string' && d.error ? d.error : 'Something went wrong. Try again.');
    } catch {
      setError('No connection. Try again.');
    } finally {
      setPin(''); setBusy(false);
    }
  }

  return (
    <Modal title={titleOf(ask)} onClose={onClose} size="sm">
      <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); send(); }}>
        <label className="block text-[13px] font-medium text-ink">Manager PIN
          <input value={pin} onChange={e => { setError(''); setPin(e.target.value.replace(/\D/g, '').slice(0, 6)); }} type="password" inputMode="numeric" autoComplete="off"
            maxLength={6} aria-invalid={!!error} className={INPUT + ' w-full mt-1 tracking-[0.3em] tabular-nums'} />
        </label>
        <p className="min-h-[20px] text-[13px] font-semibold text-bad" role="alert">{error}</p>
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="text-[13px] font-medium text-ink-soft hover:text-ink h-10 px-3.5 rounded-lg">Cancel</button>
          <button type="submit" disabled={!ready || busy} className="text-[13px] font-semibold h-10 px-4 rounded-lg bg-pine hover:bg-pine-hover text-white disabled:opacity-50">{busy ? 'Checking…' : 'Approve'}</button>
        </div>
      </form>
    </Modal>
  );
}

/** Part 4b (Cam 2026-12-08, "Front desk can void"): a void at a counter asks why; that pop-up is the confirmation. */
export function VoidReasonDialog({ amountCents, cash, onVoid, onClose }: { amountCents: number; cash: boolean; onVoid: (why: string) => void; onClose: () => void }) {
  const [why, setWhy] = useState('');
  const ready = why.trim().length > 2;
  return (
    <Modal title={`Void this ${usd(amountCents)} sale`} onClose={onClose} size="sm">
      <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); if (ready) onVoid(why.trim()); }}>
        <label className="block text-[13px] font-medium text-ink">Why is it being voided?
          <input value={why} onChange={e => setWhy(e.target.value)} maxLength={200} autoFocus className={INPUT + ' w-full mt-1'} />
        </label>
        {cash && <p className="text-[13px] text-ink-soft">Hand the cash back.</p>}
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="text-[13px] font-medium text-ink-soft hover:text-ink h-10 px-3.5 rounded-lg">Cancel</button>
          <button type="submit" disabled={!ready} className="text-[13px] font-semibold h-10 px-4 rounded-lg bg-pine hover:bg-pine-hover text-white disabled:opacity-50">Void sale</button>
        </div>
      </form>
    </Modal>
  );
}
