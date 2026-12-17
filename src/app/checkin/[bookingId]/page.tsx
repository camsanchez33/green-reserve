'use client';
import { useEffect, useRef, useState, Suspense } from 'react';
import type { CSSProperties } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { loadStripe } from '@stripe/stripe-js/pure';
import { Elements, CardElement, PaymentRequestButtonElement, useStripe, useElements } from '@stripe/react-stripe-js';
import type { PaymentRequest } from '@stripe/stripe-js';
import { GolferExitLinks } from '@/components/GolferExitLinks';
import Link from 'next/link';
import { LookFooter } from '@/components/golfer/LookFooter';
import { lookPicked, lookSiteVars, lookBandHex, lookMode, lookText, type BookingAccent } from '@/components/golfer/look';
import { useLookBackground } from '@/components/golfer/useLookBackground';
import { CourseHeaderBar } from '@/components/CourseHeaderBar';
import { SHOP_FEE_LABEL } from '@/lib/booking-fees';

// BOOKING-LOOK-1: the card reads the look's card colour (white on Light, as CARD was).
const CARD_L = 'bg-card rounded-lg shadow-card';

// PERF: Stripe.js loads only when the card form is on screen (the /pure entry adds no
// script on import) — never on "See you …", a finished check-in or a saved-card pay.
let _stripePromise: ReturnType<typeof loadStripe> | null = null;
function getStripePromise() {
  if (!_stripePromise) _stripePromise = loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '');
  return _stripePromise;
}

// The card field draws in Stripe's iframe, which reads no CSS variables: plain colours by look (Light as it was).
function cardStyleFor(look: 'light' | 'dark') {
  const t = lookText(look);
  return {
    style: {
      base: { fontSize: '15px', color: t.ink, '::placeholder': { color: look === 'dark' ? t.muted : '#979B94' } },
      invalid: { color: t.bad },
    },
  };
}

type CheckInInfo = {
  golferName: string; courseName: string; courseSlug: string; courseAddress: string; brandColor: string; heroImageUrl?: string; logoUrl?: string;
  /** The course's own number: a refund is the course's to make, so that is who a golfer is sent to. */
  coursePhone?: string;
  /** BOOKING-LOOK-1: the course's look (Course.bookingLook / bookingAccent); absent or no accent = today's light page. */
  booking_look?: { look?: 'light' | 'dark'; accent?: BookingAccent | null } | null;
  date: string; time: string; players: number; holes: number; productLabel?: string | null; status: string;
  totalAmount: number; greenFeeTotal: number; cartFeeTotal: number; rangeBallsTotal: number; accessFeeTotal: number;
  /** POS-1a: pro-shop items the course added to the round; totalAmount includes them and their fee. */
  shopLines?: { name: string; unitPriceCents: number; quantity: number }[]; shopFeeCents?: number;
  /** W2-7 B2: sales tax on the shop items, inside the total; taxError when it couldn't be worked out just now. */
  shopTaxCents?: number; taxError?: string;
  hasCard: boolean;
  /** Paid in cash at the counter — never "charged to your card". */
  paidOffline?: boolean;
  onAccount?: boolean;
  cartAddOnCents?: number;
  /** The round's date while it's still ahead: check-in and paying open that day. */
  opensOn?: string | null;
  /** PHONE-TERMS (#760): a phone or counter round whose golfer never agreed to the terms: pay only after the tick. */
  termsNeeded?: boolean;
};

// PHONE-TERMS (#760, mockup approved by Cam 2026-12-17: "refined and simple and clean"): one plain line, unticked.
const TERMS_HINT = 'Tick the box to agree to the terms before you pay.';
function TermsLine({ agreed, onChange, disabled }: { agreed: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <>
      <label className="flex items-center gap-2.5 text-[13.5px] leading-snug text-ink-soft mb-6 cursor-pointer">
        <input type="checkbox" checked={agreed} onChange={e => onChange(e.target.checked)} disabled={disabled}
          aria-describedby={agreed ? undefined : 'checkin-terms-hint'} className="w-[18px] h-[18px] m-0 flex-none" style={{ accentColor: 'var(--g-acc)' }} />
        <span>
          I agree to the <a href="/terms" target="_blank" rel="noopener noreferrer" className="text-ink underline decoration-line underline-offset-[3px]">Terms</a> and <a href="/privacy" target="_blank" rel="noopener noreferrer" className="text-ink underline decoration-line underline-offset-[3px]">Privacy Policy</a>.
        </span>
      </label>
      {!agreed && <p className="sr-only" id="checkin-terms-hint">{TERMS_HINT}</p>}
    </>
  );
}

function fmtTime(t: string) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${m.toString().padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
function fmtDate(d: string) {
  if (!d) return '';
  return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}

function WalkUpCheckInForm({ bookingId, token, totalAmount, golferName, courseName, look, addCart, termsNeeded, agreed, onResult, onError }: {
  bookingId: string; token: string; totalAmount: number; golferName: string; courseName: string; look: 'light' | 'dark'; addCart: boolean;
  /** PHONE-TERMS (#760): when the terms tick is needed, nothing pays until it is ticked. */
  termsNeeded: boolean; agreed: boolean;
  onResult: (r: { totalCharged: number; feeRefunded: boolean; feeRefundFailed?: boolean; feeRefundAmount: number }) => void;
  onError: (msg: string) => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [loading, setLoading] = useState(false);
  // PAY-1 (Cam 2026-10-06): Apple Pay / Google Pay. Stripe shows the button
  // only where the phone or browser has a wallet set up; everyone else sees the
  // card form alone, as before.
  const [walletRequest, setWalletRequest] = useState<PaymentRequest | null>(null);
  // The wallet sheet's handler is registered once; the cart toggle can change
  // after that, so it reads the latest choice from here.
  const addCartRef = useRef(addCart);
  addCartRef.current = addCart;
  // The total on screen — the server refuses to charge a different one.
  const totalRef = useRef(totalAmount);
  totalRef.current = totalAmount;
  // The wallet handler is registered once: it reads the latest tick from here.
  const ready = !termsNeeded || agreed;
  const readyRef = useRef(ready);
  readyRef.current = ready;

  /** One charge path for the card form and the wallet. True when it went through. */
  async function charge(paymentMethodId: string): Promise<boolean> {
    try {
      const res = await fetch(`/api/checkin/${bookingId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, paymentMethodId, addCart: addCartRef.current, expectedTotalCents: totalRef.current, termsAccepted: readyRef.current }),
      });
      const data = await res.json();
      if (!res.ok) { onError(data.error || 'Check-in failed.'); return false; }
      onResult(data);
      return true;
    } catch {
      onError('Something went wrong. Please try again or check in at the pro shop.');
      return false;
    }
  }

  useEffect(() => {
    if (!stripe) return;
    const req = stripe.paymentRequest({
      country: 'US',
      currency: 'usd',
      total: { label: courseName || 'Tee time', amount: totalAmount },
      requestPayerName: true,
      // WALLET-1: Apple Pay and Google Pay only; Link is off.
      disableWallets: ['link'],
    });
    let live = true;
    req.canMakePayment().then(r => { if (live && r) setWalletRequest(req); }).catch(() => {});
    req.on('paymentmethod', async (ev) => {
      if (!readyRef.current) { ev.complete('fail'); onError(TERMS_HINT); return; }
      onError('');
      const ok = await charge(ev.paymentMethod.id);
      ev.complete(ok ? 'success' : 'fail');
    });
    return () => { live = false; };
    // Registered once per Stripe instance; the amount is kept current below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stripe]);

  useEffect(() => {
    walletRequest?.update({ total: { label: courseName || 'Tee time', amount: totalAmount } });
  }, [walletRequest, totalAmount, courseName]);

  async function handleSubmit() {
    if (!stripe || !elements) return;
    if (!ready) { onError(TERMS_HINT); return; }
    const card = elements.getElement(CardElement);
    if (!card) return;
    setLoading(true);
    onError('');
    try {
      const { error, paymentMethod } = await stripe.createPaymentMethod({
        type: 'card',
        card,
        billing_details: { name: golferName },
      });
      if (error) { onError(error.message || 'Card error.'); setLoading(false); return; }
      if (!(await charge(paymentMethod.id))) setLoading(false);
    } catch {
      onError('Something went wrong. Please try again or check in at the pro shop.');
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      {walletRequest && ready && (
        <>
          <PaymentRequestButtonElement options={{ paymentRequest: walletRequest, style: { paymentRequestButton: { type: 'buy', theme: look === 'dark' ? 'light' : 'dark', height: '48px' } } }} />
          <div className="flex items-center gap-3 text-xs text-ink-muted">
            <span className="h-px flex-1 bg-line" />or pay with a card<span className="h-px flex-1 bg-line" />
          </div>
        </>
      )}
      <div>
        <label className="block text-[13px] font-semibold text-ink mb-1.5">Card details</label>
        <div className="w-full px-4 py-3.5 rounded-md border border-line bg-paper focus-within:border-pine/40 focus-within:ring-2 focus-within:ring-pine/10 transition-all">
          <CardElement options={cardStyleFor(look)} />
        </div>
      </div>
      <button
        onClick={handleSubmit}
        disabled={loading || !stripe || !ready}
        className="w-full py-3.5 rounded-md font-medium text-sm flex items-center justify-center gap-2 transition-opacity hover:opacity-90 disabled:opacity-70 disabled:cursor-not-allowed"
        style={{ backgroundColor: 'var(--g-acc)', color: 'var(--g-on-acc)' }}
      >
        {loading ? <><Loader2 size={16} className="animate-spin" /> Charging…</> : `Check in · pay $${(totalAmount / 100).toFixed(2)}`}
      </button>
      <p className="text-center text-xs text-ink leading-relaxed">
        Prefer to pay in person? Skip this and check in at the pro shop.
      </p>
      <div className="flex items-center justify-center gap-2 text-ink-muted text-xs">
        <span>Secure checkout powered by Stripe</span>
      </div>
    </div>
  );
}

function CheckInPageInner({ onLook }: { onLook: (v: CSSProperties | undefined) => void }) {
  const params = useParams();
  const search = useSearchParams();
  const bookingId = String(params.bookingId || '');
  const token = search.get('token') || '';

  const [info, setInfo] = useState<CheckInInfo | null>(null);
  // The page's footer sits outside this component: hand it the look once the booking has loaded.
  useEffect(() => {
    const lc = info ? { booking_look: info.booking_look?.accent ? { look: info.booking_look.look, accent: info.booking_look.accent } : null, brand_color: info.brandColor } : null;
    onLook(lc && lookPicked(lc) ? lookSiteVars(lc) : undefined);
  }, [info, onLook]);
  // On Dark, html and body take the look's background while this page is open (LOOK-BG).
  useLookBackground(info ? { booking_look: info.booking_look?.accent ? { look: info.booking_look.look, accent: info.booking_look.accent } : null, brand_color: info.brandColor } : null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [checkingIn, setCheckingIn] = useState(false);
  // B-5: "Add a cart today?" — off by default; the total below follows it.
  const [addCart, setAddCart] = useState(false);
  // PHONE-TERMS (#760): unticked to start.
  const [agreed, setAgreed] = useState(false);
  const [result, setResult] = useState<{ totalCharged: number; feeRefunded: boolean; feeRefundFailed?: boolean; feeRefundAmount: number } | null>(null);

  useEffect(() => {
    if (!bookingId || !token) { setError('This check-in link is missing required details.'); setLoading(false); return; }
    fetch(`/api/checkin/${bookingId}?token=${token}`)
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(setInfo)
      .catch(() => setError('This check-in link is invalid or has expired.'))
      .finally(() => setLoading(false));
  }, [bookingId, token]);

  async function handleSavedCardCheckIn() {
    if (info?.termsNeeded && !agreed) { setError(TERMS_HINT); return; }
    setCheckingIn(true);
    setError('');
    try {
      const res = await fetch(`/api/checkin/${bookingId}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, addCart, termsAccepted: !info?.termsNeeded || agreed, ...(info ? { expectedTotalCents: info.totalAmount + (addCart ? (info.cartAddOnCents ?? 0) : 0) } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Check-in failed.'); setCheckingIn(false); return; }
      setResult(data);
    } catch {
      setError('Something went wrong. Please try again or check in at the pro shop.');
    }
    setCheckingIn(false);
  }

  if (loading) {
    return <div className="min-h-screen bg-paper flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin text-ink-muted" /></div>;
  }

  if (error && !info) {
    return (
      <div className="min-h-screen bg-paper flex items-center justify-center px-4">
        <div className={`${CARD_L} max-w-md w-full p-8 text-center`}>
          
          <h1 className="font-semibold text-ink mb-2">Can&apos;t check in</h1>
          <p className="text-ink-soft text-sm">{error}</p>
        </div>
      </div>
    );
  }

  if (!info) return null;

  // BOOKING-LOOK-1: this page wears the course look (visual only); without a picked look it is today's light page.
  const lookCourse = { booking_look: info?.booking_look?.accent ? { look: info.booking_look.look, accent: info.booking_look.accent } : null, brand_color: info?.brandColor };
  const lookVars = lookSiteVars(lookCourse);
  const band = lookBandHex(lookCourse);
  // R-GOLF-011: a cancelled booking has nothing to pay — never show it the pay form.
  if (info.status === 'cancelled' && !result) {
    return (
      <div style={lookVars} className="min-h-screen bg-paper flex items-center justify-center px-4">
        <div className={`${CARD_L} max-w-lg w-full overflow-hidden`}>
          <CourseHeaderBar courseName={info.courseName} accent={band} photoUrl={info.heroImageUrl} logoUrl={info.logoUrl} />
          <div className="p-8 text-center">
            <h1 className="text-[30px] font-serif leading-none text-ink mb-3">This booking was cancelled</h1>
            <p className="text-ink-soft mb-6 text-sm">There&apos;s nothing to check in or pay. To play, book a new tee time.</p>
            <GolferExitLinks courseSlug={info.courseSlug} courseName={info.courseName} />
          </div>
        </div>
      </div>
    );
  }

  if (info.status === 'completed' || result) {
    const charged = result?.totalCharged ?? info.totalAmount;
    const paidAtCounter = !result && !!info.paidOffline;
    const onAccount = !result && !!info.onAccount;
    return (
      <div style={lookVars} className="min-h-screen bg-paper flex items-center justify-center px-4">
        <div className={`${CARD_L} max-w-lg w-full overflow-hidden`}>
          <CourseHeaderBar courseName={info.courseName} accent={band} photoUrl={info.heroImageUrl} logoUrl={info.logoUrl} />
          <div className="p-8 text-center">
            <h1 className="text-[30px] font-serif leading-none text-ink mb-3">You&apos;re checked in!</h1>
            <p className="text-ink-soft mb-6 text-sm">{onAccount ? 'On your member account. Enjoy your round.' : paidAtCounter ? 'Paid at the course. Enjoy your round.' : <>${(charged / 100).toFixed(2)} was charged to your card. Enjoy your round.</>}</p>
            {result?.feeRefunded && (
              <div className="bg-ok/5 border border-ok/20 rounded-md p-4 mb-6 text-left">
                <p className="text-ok text-xs">Your earlier ${(result.feeRefundAmount / 100).toFixed(2)} late-cancellation fee has been refunded.</p>
              </div>
            )}
            {/* SD-4: this page used to say "refunded" whenever a refund was
                attempted. Now it only says so when it went through. */}
            {result?.feeRefundFailed && (
              <div className="bg-warn/5 border border-warn/20 rounded-md p-4 mb-6 text-left">
                <p className="text-warn text-xs">Your earlier ${(result.feeRefundAmount / 100).toFixed(2)} late-cancellation fee is owed back to you, but the refund did not go through. It will be tried again automatically. If it hasn&apos;t reached your card within a few days, {info.coursePhone ? <>call {info.courseName} at <a href={`tel:${info.coursePhone}`} className="underline">{info.coursePhone}</a></> : <>contact {info.courseName}</>}.</p>
              </div>
            )}
            {!onAccount && <p className="text-xs text-ink mb-4">A receipt has been emailed to you.</p>}
            {token && (
              <a href={`/receipt/${bookingId}?token=${encodeURIComponent(token)}`}
                className="text-sm font-medium hover:underline mb-6 block"
                style={{ color: 'var(--g-acc)' }}>
                View receipt →
              </a>
            )}
            <div className="mt-6">
              <GolferExitLinks courseSlug={info.courseSlug} courseName={info.courseName} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  const cartAddOn = info.cartAddOnCents ?? 0;
  const cartCents = info.cartFeeTotal + (addCart ? cartAddOn : 0);
  const payTotal = info.totalAmount + (addCart ? cartAddOn : 0);
  const summary = (
    <div className="bg-paper/70 rounded-md p-5 mb-6 space-y-2 text-sm">
      <div className="flex justify-between"><span className="text-ink-muted">Date</span><span className="font-medium text-ink">{fmtDate(info.date)}</span></div>
      <div className="flex justify-between"><span className="text-ink-muted">Tee time</span><span className="font-medium text-ink">{fmtTime(info.time)}</span></div>
      <div className="flex justify-between"><span className="text-ink-muted">Players</span><span className="font-medium text-ink">{info.players} &middot; {info.productLabel ? `${info.productLabel} · ` : ''}{info.holes} holes</span></div>
      <div className="border-t border-line mt-2 pt-2 space-y-1.5">
        <div className="flex justify-between text-ink-soft"><span>Green fee</span><span>${(info.greenFeeTotal / 100).toFixed(2)}</span></div>
        {cartCents > 0 && <div className="flex justify-between text-ink-soft"><span>Cart fee</span><span>${(cartCents / 100).toFixed(2)}</span></div>}
        {info.rangeBallsTotal > 0 && <div className="flex justify-between text-ink-soft"><span>Range balls</span><span>${(info.rangeBallsTotal / 100).toFixed(2)}</span></div>}
        {/* Phone and walk-in bookings carry no booking fee: no "$1.50 × 4 … $0.00" line. */}
        {info.accessFeeTotal > 0 && <div className="flex justify-between gap-3 text-ink-soft"><span>GreenReserve service fee (${(info.accessFeeTotal / info.players / 100).toFixed(2)} × {info.players})</span><span className="shrink-0">${(info.accessFeeTotal / 100).toFixed(2)}</span></div>}
        {(info.shopLines ?? []).map((l, i) => (
          <div key={i} className="flex justify-between text-ink-soft"><span>{l.name}{l.quantity > 1 ? ` × ${l.quantity}` : ''}</span><span>${(l.unitPriceCents * l.quantity / 100).toFixed(2)}</span></div>
        ))}
        {(info.shopFeeCents ?? 0) > 0 && <div className="flex justify-between text-ink-soft"><span>{SHOP_FEE_LABEL}</span><span>${((info.shopFeeCents ?? 0) / 100).toFixed(2)}</span></div>}
        {(info.shopTaxCents ?? 0) > 0 && <div className="flex justify-between text-ink-soft"><span>Sales tax</span><span>${((info.shopTaxCents ?? 0) / 100).toFixed(2)}</span></div>}
        {info.taxError && <p className="text-[13px] text-warn">{info.taxError} Refresh before you pay.</p>}
        {/* The number they're about to pay is the biggest thing on the card. */}
        <div className="flex justify-between items-baseline border-t border-line pt-3">
          <span className="font-medium text-ink">Total</span>
          <span className="font-serif font-semibold text-ink text-2xl leading-none">${(payTotal / 100).toFixed(2)}</span>
        </div>
      </div>
      {/* B-5: a cart for a booking that has none, priced at the tee time's cart fee. */}
      {cartAddOn > 0 && !info.opensOn && (
        <label className="mt-3 flex items-center justify-between gap-3 bg-card border border-line rounded-md px-3.5 py-3 cursor-pointer">
          <span className="text-sm text-ink">
            <span className="font-medium">Add a cart today?</span>
            <span className="text-ink-muted"> +${(cartAddOn / 100).toFixed(2)} for {info.players} player{info.players === 1 ? '' : 's'}</span>
          </span>
          <input type="checkbox" checked={addCart} onChange={e => setAddCart(e.target.checked)} className="w-5 h-5" style={{ accentColor: 'var(--g-acc)' }} disabled={checkingIn} />
        </label>
      )}
    </div>
  );

  // Launch walk (Cam 2026-10-31): check-in and paying open on the round's day.
  if (info.opensOn) return (
    <div style={lookVars} className="min-h-screen bg-paper flex items-center justify-center px-4 py-10">
      <div className={`${CARD_L} max-w-lg w-full overflow-hidden`}>
        <CourseHeaderBar courseName={info.courseName} accent={band} photoUrl={info.heroImageUrl} logoUrl={info.logoUrl} />
        <div className="p-8">
          <h1 className="text-[30px] font-serif leading-none text-ink mb-2">See you {new Date(`${info.opensOn}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })}</h1>
          <p className="text-ink-soft text-sm mb-6">Use this link that day to check in and pay.</p>
          {summary}
          <Link href={`/manage/${bookingId}?token=${encodeURIComponent(token)}`} className="block w-full py-3 rounded-md text-sm font-medium text-ink text-center bg-paper hover:bg-line-soft transition-colors mb-3">
            Change or cancel this booking
          </Link>
          <Link href={`/courses/${info.courseSlug}`} className="block text-center text-sm text-ink-soft hover:text-ink transition-colors">
            Back to {info.courseName}
          </Link>
        </div>
      </div>
    </div>
  );

  return (
    <div style={lookVars} className="min-h-screen bg-paper flex items-center justify-center px-4 py-10">
      <div className={`${CARD_L} max-w-lg w-full overflow-hidden`}>
        <CourseHeaderBar courseName={info.courseName} accent={band} photoUrl={info.heroImageUrl} logoUrl={info.logoUrl} />
        <div className="p-8">
          <h1 className="text-[30px] font-serif leading-none text-ink mb-2">Check in, {info.golferName.split(' ')[0]}?</h1>
          <p className="text-ink-soft text-sm mb-6">
            {info.hasCard
              ? 'Confirm your round and pay now — no need to stop at the pro shop.'
              : 'Enter your card to pay now, or head to the pro shop to pay in person.'}
          </p>

          {summary}

          <div className="flex items-start gap-2 text-xs text-ink-muted mb-6">
            <span>{info.courseAddress}</span>
          </div>

          {info.termsNeeded && <TermsLine agreed={agreed} onChange={v => { setAgreed(v); if (v) setError(''); }} disabled={checkingIn} />}

          {error && <p className="text-bad text-sm mb-4">{error}</p>}

          {info.hasCard ? (
            <>
              <button
                onClick={handleSavedCardCheckIn}
                disabled={checkingIn || (!!info.termsNeeded && !agreed)}
                className="w-full py-3.5 rounded-md font-medium text-sm flex items-center justify-center gap-2 transition-opacity hover:opacity-90 disabled:opacity-70 disabled:cursor-not-allowed"
                style={{ backgroundColor: 'var(--g-acc)', color: 'var(--g-on-acc)' }}
              >
                {checkingIn ? <><Loader2 size={16} className="animate-spin" /> Charging your card…</> : `Check in · pay $${(payTotal / 100).toFixed(2)}`}
              </button>
              {/* The other way to do this, as a sentence — not a second button
                  competing with the one above. */}
              <p className="text-center text-xs text-ink mt-3 leading-relaxed">
                This charges the card you saved when you booked. Prefer to pay in person? Skip this and check in at the pro shop.
              </p>
            </>
          ) : (
            <Elements stripe={getStripePromise()}>
              <WalkUpCheckInForm
                bookingId={bookingId}
                token={token}
                totalAmount={payTotal}
                golferName={info.golferName}
                courseName={info.courseName}
                look={lookMode(lookCourse)}
                addCart={addCart}
                termsNeeded={!!info.termsNeeded}
                agreed={agreed}
                onResult={setResult}
                onError={setError}
              />
            </Elements>
          )}
          <Link href={`/manage/${bookingId}?token=${encodeURIComponent(token)}`} className="block text-center text-xs text-ink-soft hover:text-ink underline underline-offset-2 mt-6 transition-colors">
            Change or cancel this booking
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function CheckInPage() {
  // BOOKING-LOOK-1: the footer wears the course look too (the site footer skips this page).
  const [lookVars, setLookVars] = useState<CSSProperties | undefined>(undefined);
  return (
    <>
      <Suspense fallback={<div className="min-h-screen bg-paper" />}>
        <CheckInPageInner onLook={setLookVars} />
      </Suspense>
      <LookFooter vars={lookVars} />
    </>
  );
}
