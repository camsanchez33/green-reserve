'use client';
// Event setup, simpler (Cam 2026-12-02): a player on the course's list finds themselves by email and is sent to
// their own pay link (lib/event-players-pay playerPayLink, through /api/event-players-pay/[id]). Nothing is charged
// here; the pay page that opens next takes the payment.
import { useState } from 'react';
import { INPUT as FIELD } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/StatusDot';

const CARD_L = 'bg-card rounded-lg shadow-card';

export default function FindMe({ eventId, token, courseName, coursePhone }: { eventId: string; token: string; courseName: string; coursePhone: string | null }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [paid, setPaid] = useState(false);

  async function find(ev: React.FormEvent) {
    ev.preventDefault();
    setBusy(true); setError('');
    try {
      const res = await fetch(`/api/event-players-pay/${eventId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, email }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error || 'That didn’t go through. Try again.'); setBusy(false); return; }
      if (data.paid) { setPaid(true); setBusy(false); return; }
      // Only our own pay page: the server builds this URL, but never follow anything else.
      if (typeof data.payUrl === 'string') {
        const u = new URL(data.payUrl, window.location.origin);
        if (u.pathname.startsWith('/pay/event/')) { window.location.href = `${u.pathname}${u.search}`; return; }
      }
      setError('That didn’t go through. Try again, or ask the course.');
    } catch {
      setError('Network error. Check your connection and try again.');
    }
    setBusy(false);
  }

  if (paid) return (
    <div className={`${CARD_L} p-5`}>
      <h2 className="font-serif text-[22px] font-semibold text-ink flex items-center gap-2"><StatusDot status="ok" />You’ve paid</h2>
      <p className="text-sm text-ink mt-2">{courseName} has your payment for this event. There’s nothing more to do.</p>
    </div>
  );

  return (
    <form onSubmit={find} className={`${CARD_L} p-5 space-y-4`}>
      <div>
        <h2 className="font-serif text-[22px] font-semibold text-ink">Pay your entry</h2>
        <p className="text-[13.5px] text-ink-soft mt-1">Use the email you gave {courseName}. We’ll open your own payment page.</p>
      </div>
      <label className="block"><span className="block text-[13px] font-medium text-ink mb-1">Email</span>
        <input type="email" required maxLength={200} autoComplete="email" className={`${FIELD} w-full`} value={email} onChange={e => setEmail(e.target.value)} /></label>
      {error && <p className="text-sm text-bad bg-bad/5 border border-bad/20 rounded-md px-3 py-2" role="alert">{error}</p>}
      <button type="submit" disabled={busy} className="w-full py-3.5 rounded-md font-medium text-sm flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-70" style={{ backgroundColor: 'var(--g-acc)', color: 'var(--g-on-acc)' }}>
        {busy ? 'Finding you…' : 'Continue to payment'}
      </button>
      <p className="text-[13px] text-ink-soft">Not on the list, or no email? {coursePhone ? `Call ${courseName} at ${coursePhone}.` : `Ask ${courseName}.`}</p>
    </form>
  );
}
