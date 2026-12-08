'use client';
// COUNTER-MODE part 4a (Cam 2026-12-07: "a return under a regular staff PIN needs a manager PIN to approve"; the counter
// mockup's Void pop-up: "Why is it being voided?" and "Manager PIN"). Asked only at a counter tablet, only when this
// session can't do it itself. The PIN goes to POST /api/counter/approve, which counts it like the PIN pad and answers
// any PIN that doesn't approve with the pad's one sentence; a right one gives a token for exactly this action, which
// the caller sends once with it. Nothing opens for the manager: the person at the counter stays signed in.
import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { INPUT } from '@/components/ui/field';
import type { DashboardAccess } from '@/lib/use-dashboard-access';

export type ApprovalAsk = {
  action: 'shop.refund' | 'shop.void_cash';
  saleId: string;
  /** What the action sends: a typed amount (a void: the sale's total, shown only), or the items coming back, and
   *  restock. Bound into the approval. A void also asks "Why is it being voided?"; a refund carries its own reason. */
  amountCents?: number | null;
  lines?: { lineId: string; quantity: number }[];
  restock?: boolean;
};

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

/** Must this session ask a manager's PIN for it? Only at a counter, and only without the key (the server decides too). */
export function needsManagerPin(access: Pick<DashboardAccess, 'counter' | 'can'>, action: ApprovalAsk['action'], byItem: boolean): boolean {
  if (!access.counter) return false;
  const keys = action === 'shop.refund' && !byItem ? ['money.refund'] as const : ['shop.return', 'money.refund'] as const;
  return !keys.some(k => access.can(k));
}

export function ManagerPinDialog({ ask, onApproved, onClose }: { ask: ApprovalAsk; onApproved: (approval: string, why: string) => void; onClose: () => void }) {
  const [pin, setPin] = useState('');
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isVoid = ask.action === 'shop.void_cash';
  const ready = /^\d{6}$/.test(pin) && (!isVoid || why.trim().length > 2);
  const title = isVoid ? `Void this ${usd(ask.amountCents ?? 0)} sale` : ask.lines?.length ? 'Return these items' : `Refund ${usd(ask.amountCents ?? 0)}`;

  async function send() {
    if (!ready || busy) return;
    setBusy(true); setError('');
    try {
      const r = await fetch('/api/counter/approve', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin, action: ask.action, saleId: ask.saleId, amountCents: isVoid ? undefined : ask.amountCents ?? undefined, lines: ask.lines, restock: ask.restock, reason: why.trim() }),
      });
      const d = await r.json().catch(() => ({} as Record<string, unknown>));
      if (r.ok && typeof d.approval === 'string') { onApproved(d.approval, why.trim()); return; }
      if (r.status === 410) { window.location.assign('/dashboard/counter'); return; }
      setError(typeof d.error === 'string' && d.error ? d.error : 'Something went wrong. Try again.');
    } catch {
      setError('No connection. Try again.');
    } finally {
      setPin(''); setBusy(false);
    }
  }

  return (
    <Modal title={title} onClose={onClose} size="sm">
      <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); send(); }}>
        {isVoid && (
          <label className="block text-[13px] font-medium text-ink">Why is it being voided?
            <input value={why} onChange={e => setWhy(e.target.value)} maxLength={200} className={INPUT + ' w-full mt-1'} />
          </label>
        )}
        <label className="block text-[13px] font-medium text-ink">Manager PIN
          <input value={pin} onChange={e => { setError(''); setPin(e.target.value.replace(/\D/g, '').slice(0, 6)); }} type="password" inputMode="numeric" autoComplete="off"
            maxLength={6} aria-invalid={!!error} className={INPUT + ' w-full mt-1 tracking-[0.3em] tabular-nums'} />
        </label>
        <p className="min-h-[20px] text-[13px] font-semibold text-bad" role="alert">{error}</p>
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="text-[13px] font-medium text-ink-soft hover:text-ink h-10 px-3.5 rounded-lg">Cancel</button>
          <button type="submit" disabled={!ready || busy} className="text-[13px] font-semibold h-10 px-4 rounded-lg bg-pine hover:bg-pine-hover text-white disabled:opacity-50">{busy ? 'Checking…' : isVoid ? 'Void sale' : 'Approve'}</button>
        </div>
      </form>
    </Modal>
  );
}
