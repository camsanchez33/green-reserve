'use client';
// COUNTER-MODE part 4c (COUNTER-STAFF-PERMS, Cam 2026-12-08 "Add + take dues"; Memberships item 1, Cam 2026-11-16
// "payment by Card reader, Cash or Type a card (Stripe's own fields)"): a member's dues taken by card on the Members
// page, at the listed price only. UI only: it calls the routes that already exist (/api/operator/members/pay: GET what
// is due and the course's readers; POST how 'card' with a Stripe payment method, or how 'reader'; PATCH the reader's
// status / cancel / simulate). Nothing here sends an amount: the server works out what is due (amountsDue) and the
// card form says the total it showed (expectedTotalCents), so a price changed meanwhile is a refresh, never a surprise.
// For Manage members and for "Add members and take dues" (a counter-staff PIN at a counter showing Members); email
// logins and counter sessions alike. Cash stays "Paid in cash" / "Paid at the shop".
import { useCallback, useEffect, useState } from 'react';
import { loadStripe } from '@stripe/stripe-js/pure';
import { Elements, CardElement, useStripe, useElements } from '@stripe/react-stripe-js';
import { dfetch } from '@/lib/dashboard-fetch';
import { toast } from '@/components/dashboard/Toast';
import { INPUT } from '@/components/ui/field';
import { Popup, KV, Label, LINK, PRIMARY, Tiles } from './shared';
import { useDashboardAccess } from '@/lib/use-dashboard-access';

type Due = { status: string; duesCents: number; feeCents: number; cardTotalCents: number; cardsReady: boolean; onReader: boolean;
  readers?: { id: string; label: string; online: boolean; simulated: boolean }[]; testMode?: boolean; readersError?: string };
type Reader = NonNullable<Due['readers']>[number];

const usd = (c: number) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Stripe.js loads only when this opens (the /pure entry adds no script on import); a failed load is forgotten.
let stripePromise: ReturnType<typeof loadStripe> | null = null;
function getStripe(): ReturnType<typeof loadStripe> {
  if (!stripePromise) {
    const p = loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '');
    stripePromise = p;
    p.then(st => { if (!st && stripePromise === p) stripePromise = null; }, () => { if (stripePromise === p) stripePromise = null; });
  }
  return stripePromise;
}

/** The buttons on a member who owes: "Card" and "Card reader". Each opens the dues form on that way to pay: in a pop-up
 *  (a list row), or `inline` under the buttons (inside a member's card, which is a pop-up already). */
export function DuesCardButtons({ id, name, onPaid, disabled = false, inline = false, buttonClass = LINK }: { id: string; name: string; onPaid: () => Promise<void> | void; disabled?: boolean; inline?: boolean; buttonClass?: string }) {
  const [open, setOpen] = useState<null | 'card' | 'reader'>(null);
  const done = async () => { setOpen(null); await onPaid(); };
  return (
    <>
      <button type="button" className={buttonClass} disabled={disabled} onClick={() => setOpen('card')}>Card</button>
      <button type="button" className={buttonClass} disabled={disabled} onClick={() => setOpen('reader')}>Card reader</button>
      {open && (inline
        ? <div className="basis-full flex flex-col gap-3 bg-ink/5 rounded-md p-3"><DuesPayBody key={open} id={id} name={name} start={open} onClose={() => setOpen(null)} onPaid={done} /></div>
        : <Popup label={`Take dues by card · ${name}`} onClose={() => setOpen(null)}><DuesPayBody id={id} name={name} start={open} onClose={() => setOpen(null)} onPaid={done} /></Popup>)}
    </>
  );
}

function DuesPayBody({ id, name, start, onClose, onPaid }: { id: string; name: string; start: 'card' | 'reader'; onClose: () => void; onPaid: () => Promise<void> | void }) {
  const takesCash = useDashboardAccess().takesCash; // CASH-OFF-WORDS
  const [due, setDue] = useState<Due | null>(null);
  const [error, setError] = useState('');
  const [how, setHow] = useState<'card' | 'reader'>(start);
  const load = useCallback(async () => {
    const r = await dfetch<Due>(`/api/operator/members/pay?id=${encodeURIComponent(id)}&readers=1`);
    if (!r.ok) { setError(r.error); return; }
    setDue(r.data);
  }, [id]);
  useEffect(() => { load(); }, [load]);
  const paid = async (cents: number) => { toast(`${name}: ${usd(cents)} dues paid by card.`, 'ok'); await onPaid(); };

  return (
    <>
      <h3 className="text-[15px] font-semibold">Take dues by card</h3>
      {!due && !error && <p className="text-[13px] text-ink-muted">Loading…</p>}
      {due && (
        <div className="border-t border-line">
          <KV first k="Dues" v={usd(due.duesCents)} />
          {due.feeCents > 0 && <KV k="GreenReserve service fee (1% of dues)" v={usd(due.feeCents)} />}
          <KV total k="The card pays" v={usd(due.cardTotalCents)} />
        </div>
      )}
      {due && !due.cardsReady && <p className="text-[13px] text-ink">Cards work once Stripe is connected on Revenue → Payouts.{takesCash ? ' Take cash for now.' : ''}</p>}
      {due && due.cardsReady && due.duesCents <= 0 && <p className="text-[13px] text-ink">Nothing is due on this membership.</p>}
      {due && due.cardsReady && due.duesCents > 0 && (
        <>
          <span id="dues-how" className="sr-only">How they pay</span>
          <Tiles labelledBy="dues-how" value={how} onChange={setHow} options={[['card', 'Type a card'], ['reader', 'Card reader']]} />
          {how === 'card'
            ? <TypedCard id={id} name={name} totalCents={due.cardTotalCents} onPaid={paid} />
            : <OnReader id={id} readers={due.readers ?? []} readersError={due.readersError} testMode={!!due.testMode} totalCents={due.cardTotalCents} startedOnReader={due.onReader} onPaid={paid} />}
        </>
      )}
      {error && <p role="alert" className="text-[12.5px] text-bad">{error}</p>}
      <div><button type="button" className={LINK} onClick={onClose}>Close</button></div>
    </>
  );
}

/** Type a card: Stripe's own field, then the dues pay route's card path (the pay link's, lib/dues-payment). */
function TypedCard({ id, name, totalCents, onPaid }: { id: string; name: string; totalCents: number; onPaid: (cents: number) => Promise<void> }) {
  const [promise, setPromise] = useState<ReturnType<typeof loadStripe> | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { const p = getStripe(); setPromise(p); p.then(st => { if (!st) setFailed(true); }, () => setFailed(true)); }, [attempt]);
  if (failed) return (
    <p role="alert" className="text-[13px] text-ink">Couldn&apos;t load card payments. <button type="button" className={LINK} onClick={() => { setFailed(false); setAttempt(a => a + 1); }}>Retry</button></p>
  );
  if (!promise) return null;
  // Elements can't take a new Stripe promise, so a retry mounts a fresh one.
  return <Elements key={attempt} stripe={promise}><TypedCardForm id={id} name={name} totalCents={totalCents} onPaid={onPaid} /></Elements>;
}

function TypedCardForm({ id, name, totalCents, onPaid }: { id: string; name: string; totalCents: number; onPaid: (cents: number) => Promise<void> }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cardStyle = { style: { base: { fontSize: '14px', color: '#141814', '::placeholder': { color: '#979B94' } }, invalid: { color: '#A3452F' } } };
  async function charge() {
    if (!stripe || !elements || busy) return;
    const card = elements.getElement(CardElement);
    if (!card) return;
    setBusy(true); setError('');
    try {
      const { error: pmError, paymentMethod } = await stripe.createPaymentMethod({ type: 'card', card, billing_details: { name } });
      if (pmError || !paymentMethod) { setError(pmError?.message || 'Card error.'); setBusy(false); return; }
      const r = await dfetch<{ status: string; amountPaidCents: number }>('/api/operator/members/pay', { method: 'POST', body: JSON.stringify({ id, how: 'card', paymentMethodId: paymentMethod.id, expectedTotalCents: totalCents }) });
      if (!r.ok) { setError(r.error); setBusy(false); return; }
      await onPaid(r.data.amountPaidCents ?? totalCents);
    } catch { setError('Something went wrong — try again.'); setBusy(false); }
  }
  return (
    <div className="flex flex-col gap-3">
      <div>
        <Label>Card details</Label>
        {/* Stripe draws the field in its own frame, which can't follow the dark tokens — the box stays light. */}
        <div className="op-keep-light w-full px-4 py-3.5 rounded-md border border-line bg-paper focus-within:border-pine/40">
          <CardElement options={cardStyle} />
        </div>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-bad">{error}</p>}
      <div><button type="button" className={PRIMARY} disabled={busy || !stripe} onClick={charge}>{busy ? 'Charging…' : `Charge ${usd(totalCents)}`}</button></div>
    </div>
  );
}

/** On the card reader: start it, ask every 2 seconds how it is going, cancel; "Simulate a tap" with test keys only. */
function OnReader({ id, readers, readersError, testMode, totalCents, startedOnReader, onPaid }: { id: string; readers: Reader[]; readersError?: string; testMode: boolean; totalCents: number; startedOnReader: boolean; onPaid: (cents: number) => Promise<void> }) {
  const [readerId, setReaderId] = useState(() => readers.find(r => r.online)?.id ?? readers[0]?.id ?? '');
  const [state, setState] = useState<'idle' | 'waiting' | 'declined' | 'cancelled'>(startedOnReader ? 'waiting' : 'idle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reader = readers.find(r => r.id === readerId);

  useEffect(() => {
    if (state !== 'waiting') return;
    let live = true;
    const t = setInterval(async () => {
      const r = await dfetch<{ status: string; message?: string }>('/api/operator/members/pay', { method: 'PATCH', body: JSON.stringify({ id, action: 'status' }) });
      if (!live) return;
      if (!r.ok) { setError(`${r.error} Still checking…`); return; }
      setError('');
      if (r.data.status === 'paid') { live = false; clearInterval(t); await onPaid(totalCents); return; }
      if (r.data.status === 'declined') { setState('declined'); setError(r.data.message || 'The card was declined.'); }
      else if (r.data.status === 'cancelled' || r.data.status === 'open') setState('cancelled');
    }, 2000);
    return () => { live = false; clearInterval(t); };
  }, [state, id, totalCents, onPaid]);

  async function send() {
    if (!readerId || busy) return;
    setBusy(true); setError('');
    const r = await dfetch<{ status: string; message?: string }>('/api/operator/members/pay', { method: 'POST', body: JSON.stringify({ id, how: 'reader', readerId }) });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    if (r.data.status === 'paid') { await onPaid(totalCents); return; }
    setState('waiting');
  }
  async function act(action: 'cancel' | 'simulate', card?: 'ok' | 'declined') {
    setBusy(true); setError('');
    const r = await dfetch<{ status?: string; message?: string }>('/api/operator/members/pay', { method: 'PATCH', body: JSON.stringify({ id, action, card }) });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    if (action === 'cancel') setState('cancelled');
  }

  if (!readers.length && readersError) return <p role="alert" className="text-[13px] text-ink">{readersError}</p>;
  if (!readers.length) return <p className="text-[13px] text-ink">No card reader is connected. The owner connects one in Settings → Payments; type the card for now.</p>;
  return (
    <div className="flex flex-col gap-3">
      {state !== 'waiting' && (
        <div>
          <Label htmlFor="dues-reader">Card reader</Label>
          <select id="dues-reader" className={INPUT + ' w-full'} value={readerId} onChange={e => setReaderId(e.target.value)}>
            {readers.map(r => <option key={r.id} value={r.id}>{r.label}{r.online ? '' : ' (offline)'}</option>)}
          </select>
        </div>
      )}
      {state === 'waiting' && <p className="text-[13.5px] text-ink">Tap, insert or swipe the card on the reader for {usd(totalCents)}.</p>}
      {state === 'cancelled' && <p className="text-[13px] text-ink-muted">The payment was cancelled on the reader.</p>}
      {error && <p role="alert" className="text-[12.5px] text-bad">{error}</p>}
      <div className="flex flex-wrap items-center gap-4">
        {state === 'waiting'
          ? <button type="button" className={LINK} disabled={busy} onClick={() => act('cancel')}>Cancel on the reader</button>
          : <button type="button" className={PRIMARY} disabled={busy || !readerId} onClick={send}>{busy ? 'Sending…' : `Send ${usd(totalCents)} to the reader`}</button>}
        {state === 'waiting' && testMode && reader?.simulated && <>
          <button type="button" className={LINK} disabled={busy} onClick={() => act('simulate', 'ok')}>Simulate a tap</button>
          <button type="button" className={LINK} disabled={busy} onClick={() => act('simulate', 'declined')}>Simulate a decline</button>
        </>}
      </div>
    </div>
  );
}
