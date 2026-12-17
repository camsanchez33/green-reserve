'use client';
// W2-9b: the organizer pays toward an event (a deposit, the balance, or any
// payment the course sent) on their own phone — Apple Pay / Google Pay where
// the phone has a wallet, a card otherwise. Same pattern as the walk-up sale
// link (/pay/shop/[id]); the charge is a direct charge on the course's account.
import { useEffect, useRef, useState, Suspense } from 'react';
import type { CSSProperties } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { loadStripe } from '@stripe/stripe-js';
import { Elements, CardElement, PaymentRequestButtonElement, useStripe, useElements } from '@stripe/react-stripe-js';
import type { PaymentRequest } from '@stripe/stripe-js';
import { CourseHeaderBar } from '@/components/CourseHeaderBar';
import { LookFooter } from '@/components/golfer/LookFooter';
import { lookPicked, lookSiteVars, lookBandHex, lookMode, lookText, type BookingAccent } from '@/components/golfer/look';
import { useLookBackground } from '@/components/golfer/useLookBackground';
import { EVENT_FEE_LABEL } from '@/lib/booking-fees';
import { FeesAndTaxes } from '@/components/golfer/FeesAndTaxes';

const stripePromise = loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '');
// BOOKING-LOOK-1: the card reads the look's card colour (white on Light, as Card was).
const CARD_L = 'bg-card rounded-lg shadow-card';
// The card field draws in Stripe's iframe, which reads no CSS variables: plain colours by look (Light as it was).
function cardStyleFor(look: 'light' | 'dark') {
  const t = lookText(look);
  return { style: { base: { fontSize: '15px', color: t.ink, '::placeholder': { color: look === 'dark' ? t.muted : '#979B94' } }, invalid: { color: t.bad } } };
}
const usd = (c: number) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

type Pay = { status: 'open' | 'paid' | 'void'; eventCancelled: boolean; signup: boolean; holdNote: string | null; holdUntil: string | null; label: string; amountCents: number; feeCents: number; eventName: string; dateLabel: string; courseName: string; brandColor: string; logoUrl: string; photoUrl: string;
  /** BOOKING-LOOK-1: the course's look; absent or no accent = today's light page. */
  booking_look?: { look?: 'light' | 'dark'; accent?: BookingAccent | null } | null };

const lookCourseOf = (p: Pay) => ({ booking_look: p.booking_look?.accent ? { look: p.booking_look.look, accent: p.booking_look.accent } : null, brand_color: p.brandColor });

function PayForm({ paymentId, token, pay, look, onPaid, onError }: { paymentId: string; token: string; pay: Pay; look: 'light' | 'dark'; onPaid: () => void; onError: (m: string) => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [loading, setLoading] = useState(false);
  const [wallet, setWallet] = useState<PaymentRequest | null>(null);
  const total = pay.amountCents + pay.feeCents;
  const totalRef = useRef(total);

  async function charge(paymentMethodId: string): Promise<boolean> {
    try {
      const res = await fetch(`/api/event-payment/${paymentId}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, paymentMethodId, expectedTotalCents: totalRef.current }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { onError(data.error || 'The payment didn’t go through. Try again, or call the course.'); return false; }
      if (data.status === 'processing') { onError('Your bank is still processing this payment. Please don’t pay again — reopen this link in a few minutes.'); return true; }
      onPaid();
      return true;
    } catch {
      onError('Network error — nothing was charged. Check your connection and try again.');
      return false;
    }
  }

  useEffect(() => {
    if (!stripe) return;
    const req = stripe.paymentRequest({ country: 'US', currency: 'usd', total: { label: `${pay.courseName} — ${pay.label}`.slice(0, 60), amount: total }, requestPayerName: true, disableWallets: ['link'] }); // WALLET-1: Link off
    let live = true;
    req.canMakePayment().then(r => { if (live && r) setWallet(req); }).catch(() => {});
    req.on('paymentmethod', async ev => { onError(''); const ok = await charge(ev.paymentMethod.id); ev.complete(ok ? 'success' : 'fail'); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stripe]);

  async function payByCard() {
    if (!stripe || !elements) return;
    const card = elements.getElement(CardElement);
    if (!card) return;
    setLoading(true); onError('');
    try {
      const { error, paymentMethod } = await stripe.createPaymentMethod({ type: 'card', card });
      if (error) { onError(error.message || 'Card error.'); setLoading(false); return; }
      if (!(await charge(paymentMethod.id))) setLoading(false);
    } catch {
      onError('Something went wrong. Please try again, or call the course.');
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      {wallet && (
        <>
          <PaymentRequestButtonElement options={{ paymentRequest: wallet, style: { paymentRequestButton: { type: 'buy', theme: look === 'dark' ? 'light' : 'dark', height: '48px' } } }} />
          <div className="flex items-center gap-3 text-xs text-ink-muted"><span className="h-px flex-1 bg-line" />or pay with a card<span className="h-px flex-1 bg-line" /></div>
        </>
      )}
      <div>
        <label className="block text-[13px] font-semibold text-ink mb-1.5">Card details</label>
        <div className="w-full px-4 py-3.5 rounded-md border border-line bg-paper focus-within:border-pine/40 focus-within:ring-2 focus-within:ring-pine/10 transition-all">
          <CardElement options={cardStyleFor(look)} />
        </div>
      </div>
      <button onClick={payByCard} disabled={loading || !stripe}
        className="w-full py-3.5 rounded-md font-medium text-sm flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-70"
        style={{ backgroundColor: 'var(--g-acc)', color: 'var(--g-on-acc)' }}>
        {loading ? <><Loader2 size={16} className="animate-spin" /> Paying…</> : `Pay ${usd(total)}`}
      </button>
      <p className="text-center text-xs text-ink-muted">Secure checkout powered by Stripe. The charge comes from {pay.courseName}.</p>
    </div>
  );
}

function PayEventInner({ onLook }: { onLook: (v: CSSProperties | undefined) => void }) {
  const { id } = useParams<{ id: string }>();
  const token = useSearchParams().get('token') ?? '';
  const [pay, setPay] = useState<Pay | null>(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [paid, setPaid] = useState(false);
  // BOOKING-LOOK-1: the page wears the course look (visual only); without a picked look it is today's light page.
  const lookCourse = pay ? lookCourseOf(pay) : null;
  // The page's footer sits outside this component: hand it the look once the payment has loaded.
  useEffect(() => {
    const lc = pay ? lookCourseOf(pay) : null;
    onLook(lc && lookPicked(lc) ? lookSiteVars(lc) : undefined);
  }, [pay, onLook]);
  useLookBackground(lookCourse);

  useEffect(() => {
    fetch(`/api/event-payment/${id}?token=${encodeURIComponent(token)}`)
      .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'This pay link is not valid any more.'); return d; })
      .then(setPay)
      .catch((e: Error) => setLoadError(e.message));
  }, [id, token]);

  if (loadError) return <main className="min-h-screen bg-paper flex items-center justify-center px-4"><p className="text-sm text-ink-soft text-center max-w-sm">{loadError}</p></main>;
  if (!pay) return <main className="min-h-screen bg-paper flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin text-ink-faint" aria-label="Loading" /></main>;

  const done = paid || pay.status === 'paid';
  // W2-9d: a sign-up whose hold ran out (or that went to the waiting list) can't be paid.
  const closed = !done && (pay.status === 'void' || pay.eventCancelled || !!pay.holdNote);
  const lc = lookCourse!;
  const heldUntil = pay.holdUntil ? new Date(pay.holdUntil).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : null;
  return (
    <main style={lookSiteVars(lc)} className="min-h-screen bg-paper">
      <CourseHeaderBar courseName={pay.courseName} accent={lookBandHex(lc)} logoUrl={pay.logoUrl} photoUrl={pay.photoUrl} />
      <div className="max-w-md mx-auto px-4 py-8">
        <div className={`${CARD_L} p-5`}>
          <h1 className="font-serif text-[26px] font-semibold text-ink leading-tight">{done ? (pay.signup ? 'You’re signed up' : 'Paid. Thank you!') : closed ? 'This pay link is closed' : pay.eventName}</h1>
          <p className="text-sm text-ink-soft mt-1">{done || closed ? `${pay.eventName} · ${pay.dateLabel}` : pay.dateLabel}</p>
          {closed && <p className="text-sm text-ink-soft mt-2">{pay.holdNote ? `${pay.holdNote} Nothing was charged.` : `Nothing was charged. Ask ${pay.courseName} if that’s a mistake.`}</p>}
          {!done && !closed && heldUntil && <p className="text-sm text-ink mt-2">Your spots are held until {heldUntil}. Pay before then to keep them.</p>}
          <ul className="divide-y divide-line-soft mt-4 text-sm">
            <li className="flex justify-between gap-3 py-2"><span className="text-ink">{pay.label}</span><span className="tabular-nums text-ink">{usd(pay.amountCents)}</span></li>
            {pay.feeCents > 0 && <li className="py-2"><FeesAndTaxes rows={[{ label: EVENT_FEE_LABEL, value: usd(pay.feeCents) }]} total={usd(pay.feeCents)} summaryClassName="text-ink-soft" /></li>}
            <li className="flex justify-between gap-3 py-2.5 font-semibold"><span className="text-ink">Total</span><span className="tabular-nums text-ink">{usd(pay.amountCents + pay.feeCents)}</span></li>
          </ul>
          {done && <p className="text-sm text-ink-soft mt-3">{pay.signup ? 'The payment went through and your spots are confirmed. We’ve emailed you the details.' : 'The payment went through. You can close this page.'}</p>}
          {!done && !closed && pay.status === 'open' && (
            <div className="mt-5">
              {error && <p className="mb-3 text-sm text-bad bg-bad/5 border border-bad/20 rounded-md px-3 py-2" role="alert">{error}</p>}
              <Elements stripe={stripePromise}><PayForm paymentId={id} token={token} pay={pay} look={lookMode(lc)} onPaid={() => setPaid(true)} onError={setError} /></Elements>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

export default function PayEventPage() {
  // BOOKING-LOOK-1: the footer wears the course look too (the site footer skips this page).
  const [lookVars, setLookVars] = useState<CSSProperties | undefined>(undefined);
  return (
    <>
      <Suspense><PayEventInner onLook={setLookVars} /></Suspense>
      <LookFooter vars={lookVars} />
    </>
  );
}
