'use client';
import { useEffect, useRef, useState, Suspense } from 'react';
import type { CSSProperties } from 'react';
import { partyFees } from '@/lib/member-rates';
import { cartsFor, resizeCart } from '@/lib/cart-pricing';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Loader2, ArrowLeft } from 'lucide-react';
import { GolferExitLinks } from '@/components/GolferExitLinks';
import { CourseHeaderBar } from '@/components/CourseHeaderBar';
import { StatusDot } from '@/components/ui/StatusDot';
import { LookFooter } from '@/components/golfer/LookFooter';
import { lookPicked, lookSiteVars, lookBandHex, type BookingAccent } from '@/components/golfer/look';
import { useLookBackground } from '@/components/golfer/useLookBackground';
import { cancelNowWords } from '@/lib/cancel-policy';
import { RANGE_TAX_LABEL, bookingFeeLabel, feeTaxParts, feeTaxTotal } from '@/lib/booking-fees';
import { FeesAndTaxes } from '@/components/golfer/FeesAndTaxes';

// BOOKING-LOOK-1: the card reads the look's card colour (white on Light, as CARD was).
const CARD_L = 'bg-card rounded-lg shadow-card';

type BookingInfo = {
  bookingId: string;
  bookingRef?: string;
  golferName: string;
  courseName: string;
  courseSlug: string;
  courseAddress: string;
  coursePhone?: string;
  brandColor: string;
  /** BOOKING-LOOK-1: the course's look (Course.bookingLook / bookingAccent); absent or no accent = today's light page. */
  booking_look?: { look?: 'light' | 'dark'; accent?: BookingAccent | null } | null;
  heroImageUrl?: string; logoUrl?: string;
  date: string;
  time: string;
  holes: number;
  productLabel?: string | null;
  players: number;
  greenFeeTotal: number;
  cartFeeTotal: number;
  rangeBallsTotal: number;
  accessFeeTotal: number;
  totalAmount: number;
  party?: { residentPlayers: number; residentRateCents: number | null; memberRateCents: number | null; memberCartCents: number | null; publicGreenCents: number; publicCartCents: number; cartSelected?: boolean; cartUnitCents?: number | null; cartRiders?: number | null };
  /** POS-1a: pro-shop items the course added plus GreenReserve's fee and the sales tax on the round (its items and range balls). */
  shopChargeCents?: number;
  shopItemsCents?: number;
  /** #749: GreenReserve's 1% fee on the items and range balls, and the sales tax, each shown on its own line. */
  shopFeeCents?: number;
  shopTaxCents?: number;
  cancellationHours: number;
  cancellationFeeTotal: number;
  cancellationFeeCharged: boolean;
  status: string;
  paymentStatus: string;
  windowOpen: boolean;
  teedOff?: boolean;
  lateFeeTiming?: string | null;
  hasCard?: boolean;
  noShowKept?: boolean;
};

// Cents, like every other amount on this page (the route sends dollars; converted on load).
type AvailableSlot = {
  id: string; time: string; holes: number; productLabel?: string | null; spotsLeft: number;
  greenFee: number; cartFee: number;
};

type ModifyResult = {
  date: string; time: string; holes: number; productLabel?: string | null; players: number;
  greenFeeTotal: number; cartFeeTotal: number; rangeBallsTotal: number;
  accessFeeTotal: number; totalAmount: number;
};

function fmtTime(t: string) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${m.toString().padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
function fmtDate(d: string) {
  if (!d) return '';
  return new Date(d + 'T12:00:00').toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
  });
}
function dollars(cents: number) { return `$${(cents / 100).toFixed(2)}`; }

type ShopParts = { shopItemsCents?: number; shopFeeCents?: number; shopTaxCents?: number };

/**
 * RANGE-TAX + #749 + #757: the round's pro-shop items on their own line, then one collapsed "Fees and taxes" row
 * holding the sales tax, the booking fee and GreenReserve's 1% (on the items and range balls, shown as "Service fee",
 * SHOP_FEE_LABEL). The tax line names range balls only when the round has no items, so it never holds the fee.
 */
function FeeLines({ accessFeeTotal, players, shop = {}, withShop }: { accessFeeTotal: number; players: number; shop?: ShopParts; withShop: boolean }) {
  const { shopItemsCents = 0, shopFeeCents = 0, shopTaxCents = 0 } = withShop ? shop : {};
  const f = feeTaxParts({ tax: shopTaxCents, taxLabel: shopItemsCents > 0 ? 'Sales tax' : RANGE_TAX_LABEL, bookingFee: accessFeeTotal, bookingFeeLabel: bookingFeeLabel(players), serviceFee: shopFeeCents });
  return (
    <>
      {shopItemsCents > 0 && <div className="flex justify-between text-ink-soft"><span>Pro-shop items added by the course</span><span>{dollars(shopItemsCents)}</span></div>}
      <FeesAndTaxes rows={f.map(x => ({ label: x.label, value: dollars(x.amount) }))} total={dollars(feeTaxTotal(f))} summaryClassName="text-ink-soft" />
    </>
  );
}

function PriceBreakdown({ greenFeeTotal, cartFeeTotal, rangeBallsTotal, accessFeeTotal, totalAmount, players, shopChargeCents = 0, shop = {} }: {
  greenFeeTotal: number; cartFeeTotal: number; rangeBallsTotal: number;
  accessFeeTotal: number; totalAmount: number; players: number;
  /** POS-1a: pro-shop items the course added plus GreenReserve's fee and the sales tax (their sum). */
  shopChargeCents?: number;
  shop?: ShopParts;
}) {
  return (
    <div className="space-y-1.5 text-sm">
      <div className="flex justify-between text-ink-soft"><span>Green fee</span><span>{dollars(greenFeeTotal)}</span></div>
      {cartFeeTotal > 0 && <div className="flex justify-between text-ink-soft"><span>Cart fee</span><span>{dollars(cartFeeTotal)}</span></div>}
      {rangeBallsTotal > 0 && <div className="flex justify-between text-ink-soft"><span>Range balls</span><span>{dollars(rangeBallsTotal)}</span></div>}
      <FeeLines accessFeeTotal={accessFeeTotal} players={players} shop={shop} withShop={shopChargeCents > 0} />
      <div className="flex justify-between font-semibold text-ink text-base border-t border-line pt-2">
        <span>Total due at check-in</span><span>{dollars(totalAmount + shopChargeCents)}</span>
      </div>
    </div>
  );
}

// One of the three things you can do to a booking: what it is,
// and a line of plain English about what happens if you tap it.
function ActionCard({ title, subtitle, onClick, tone = 'neutral' }: {
  title: string; subtitle: string;
  onClick: () => void; tone?: 'neutral' | 'bad';
}) {
  const bad = tone === 'bad';
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-start gap-3 text-left px-4 py-3.5 rounded-md border transition-colors ${
        bad ? 'border-bad/25 hover:bg-bad/5' : 'border-line hover:border-pine/30'
      }`}
    >
      <span className="min-w-0 flex-1">
        <span className={`block font-medium text-sm ${bad ? 'text-bad' : 'text-ink'}`}>{title}</span>
        <span className="block text-xs text-ink mt-0.5 leading-relaxed">{subtitle}</span>
      </span>
    </button>
  );
}

type View = 'main' | 'cancel-confirm' | 'change-time' | 'change-time-confirm' | 'change-players' | 'change-players-confirm' | 'modified';

function ManagePageInner({ onLook }: { onLook: (v: CSSProperties | undefined) => void }) {
  const params = useParams();
  const search = useSearchParams();
  const bookingId = String(params.bookingId || '');
  const token = search.get('token') || '';

  const [info, setInfo] = useState<BookingInfo | null>(null);
  // The page's footer sits outside this component: hand it the look once the booking has loaded.
  useEffect(() => {
    const lc = info ? { booking_look: info.booking_look?.accent ? { look: info.booking_look.look, accent: info.booking_look.accent } : null, brand_color: info.brandColor } : null;
    onLook(lc && lookPicked(lc) ? lookSiteVars(lc) : undefined);
  }, [info, onLook]);
  // On Dark, html and body take the look's background while this page is open (LOOK-BG).
  useLookBackground(info ? { booking_look: info.booking_look?.accent ? { look: info.booking_look.look, accent: info.booking_look.accent } : null, brand_color: info.brandColor } : null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [expired, setExpired] = useState(false);
  const [view, setView] = useState<View>('main');
  // Cam 2026-10-19: a change to the booking (new time or party size) is agreed by
  // ticking a box, like booking itself — the routes re-stamp consent on it.
  const [agreed, setAgreed] = useState(false);
  useEffect(() => { setAgreed(false); }, [view]);

  // Cancel state
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [cancelled, setCancelled] = useState(false);
  const [cancelResult, setCancelResult] = useState<{ feeCharged: boolean } | null>(null);

  // Change time state
  const [slots, setSlots] = useState<AvailableSlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<AvailableSlot | null>(null);
  const [swapping, setSwapping] = useState(false);
  const [swapError, setSwapError] = useState('');

  // Change players state
  const [selectedPlayers, setSelectedPlayers] = useState(0);
  const [changingPlayers, setChangingPlayers] = useState(false);
  const [playersError, setPlayersError] = useState('');

  // Post-modify info
  const [modifyResult, setModifyResult] = useState<ModifyResult | null>(null);

  useEffect(() => {
    if (!bookingId) { setErrorMsg('This link is missing required details.'); setLoading(false); return; }
    // The emailed link's token is the only way in (Cam 2026-11-18: no golfer accounts).
    if (!token) { setErrorMsg('This link is missing required details.'); setLoading(false); return; }
    const url = `/api/manage/${bookingId}?token=${encodeURIComponent(token)}`;
    fetch(url)
      .then(async r => {
        if (r.status === 410) { setExpired(true); return null; }
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then(data => { if (data) { setInfo(data); setSelectedPlayers(data.players); } })
      .catch(() => setErrorMsg('This link is invalid or has expired. Contact the course for assistance.'))
      .finally(() => setLoading(false));
  }, [bookingId, token]);

  async function handleCancel() {
    setCancelling(true); setCancelError('');
    try {
      const res = await fetch('/api/bookings/cancel', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId, token }),
      });
      const data = await res.json();
      if (!res.ok) { setCancelError(data.error || 'Could not cancel. Please contact the course.'); setCancelling(false); return; }
      setCancelResult(data); setCancelled(true);
    } catch { setCancelError('Something went wrong. Please contact the course directly.'); }
    setCancelling(false); setView('main');
  }

  async function openChangeTime() {
    setSlotsLoading(true); setSwapError(''); setSelectedSlot(null);
    setView('change-time');
    try {
      const res = await fetch(`/api/manage/${bookingId}/available-times?token=${encodeURIComponent(token)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      // Launch walk (Cam 2026-10-31): the list showed $1.35 for $135 — the route sends dollars.
      setSlots((data as AvailableSlot[]).map(t => ({ ...t, greenFee: Math.round(t.greenFee * 100), cartFee: Math.round(t.cartFee * 100) })));
    } catch (e) { setSwapError((e as Error).message || 'Could not load available times.'); }
    setSlotsLoading(false);
  }

  // The updated confirmation email, after a change is saved. Its failure is said on the "Booking updated" page; it
  // never undoes the change. (It never throws, so the change's own error handling isn't reached.)
  const [emailState, setEmailState] = useState<'sending' | 'sent' | 'failed'>('sent');
  // Each change sends its own email, and a golfer can make a second change ("Back to booking") before the first email
  // answers. Only the latest request may set the line, so "sent" or "couldn't send" always belongs to the latest change.
  const emailSeq = useRef(0);
  async function sendModifiedEmail() {
    const seq = ++emailSeq.current;
    setEmailState('sending');
    const r = await fetch(`/api/manage/${bookingId}/send-modified-email`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    }).catch(() => null);
    if (seq !== emailSeq.current) return;
    setEmailState(r && r.ok ? 'sent' : 'failed');
  }

  async function handleSwapTime() {
    if (!selectedSlot) return;
    setSwapping(true); setSwapError('');
    try {
      const res = await fetch(`/api/manage/${bookingId}/swap-time`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newTeeTimeId: selectedSlot.id, termsAccepted: agreed }),
      });
      const data = await res.json();
      if (!res.ok) { setSwapError(data.error || 'Could not change tee time.'); setSwapping(false); return; }
      setModifyResult(data);
      if (info) setInfo({ ...info, time: data.time, greenFeeTotal: data.greenFeeTotal, cartFeeTotal: data.cartFeeTotal, accessFeeTotal: data.accessFeeTotal, totalAmount: data.totalAmount });
      setView('modified');
      // The change is saved; now the updated confirmation email, and say if it didn't go.
      // The change is done: free the button before the email, which can be slow.
      setSwapping(false);
      await sendModifiedEmail();
      return;
    } catch { setSwapError('Something went wrong. Please try again.'); }
    setSwapping(false);
  }

  async function handleChangePlayers() {
    if (!info || selectedPlayers === info.players) return;
    setChangingPlayers(true); setPlayersError('');
    try {
      const res = await fetch(`/api/manage/${bookingId}/change-players`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPlayers: selectedPlayers, termsAccepted: agreed }),
      });
      const data = await res.json();
      if (!res.ok) { setPlayersError(data.error || 'Could not update party size.'); setChangingPlayers(false); return; }
      const updated = { ...data, date: info.date, time: info.time, holes: info.holes };
      setModifyResult(updated);
      setInfo({ ...info, players: data.players, greenFeeTotal: data.greenFeeTotal, cartFeeTotal: data.cartFeeTotal, accessFeeTotal: data.accessFeeTotal, totalAmount: data.totalAmount });
      setView('modified');
      setChangingPlayers(false);
      await sendModifiedEmail();
      return;
    } catch { setPlayersError('Something went wrong. Please try again.'); }
    setChangingPlayers(false);
  }

  if (loading) return <div className="min-h-screen bg-paper flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin text-ink-muted" /></div>;

  // BOOKING-LOOK-1: this page wears the course look (visual only); without a picked look it is today's light page.
  const lookCourse = { booking_look: info?.booking_look?.accent ? { look: info.booking_look.look, accent: info.booking_look.accent } : null, brand_color: info?.brandColor };
  const lookVars = lookSiteVars(lookCourse);
  const band = lookBandHex(lookCourse);
  const headerStyle = { backgroundColor: band };

  if (expired) {
    return (
      <div style={lookVars} className="min-h-screen bg-paper flex items-center justify-center px-4">
        <div className={`${CARD_L} max-w-md w-full p-8 text-center`}>
          
          <h1 className="font-semibold text-ink mb-2">This link has expired</h1>
          <p className="text-ink-soft text-sm">Booking links expire 24 hours after your tee time. Contact the course directly for assistance.</p>
        </div>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div style={lookVars} className="min-h-screen bg-paper flex items-center justify-center px-4">
        <div className={`${CARD_L} max-w-md w-full p-8 text-center`}>
          
          <h1 className="font-semibold text-ink mb-2">Link not recognized</h1>
          <p className="text-ink-soft text-sm">{errorMsg}</p>
        </div>
      </div>
    );
  }

  if (!info) return null;

  // ── Cancelled ─────────────────────────────────────────────────────────────
  if (cancelled) {
    return (
      <div style={lookVars} className="min-h-screen bg-paper flex items-center justify-center px-4">
        <div className={`${CARD_L} max-w-lg w-full overflow-hidden`}>
          <CourseHeaderBar courseName={info.courseName} accent={band} photoUrl={info.heroImageUrl} logoUrl={info.logoUrl} />
          <div className="p-8 text-center">
            <h1 className="text-[30px] font-serif leading-none text-ink mb-3">Booking cancelled</h1>
            <p className="text-ink-soft text-sm mb-6">Your spot at {info.courseName} on {fmtDate(info.date)} has been cancelled.</p>
            {cancelResult?.feeCharged
              ? <div className="bg-warn/5 border border-warn/20 rounded-md p-4 mb-4 text-left"><p className="text-warn text-sm font-medium">Late-cancellation fee applied</p><p className="text-ink-soft text-xs mt-1">A {dollars(info.cancellationFeeTotal)} fee was charged — this cancellation came after the free-cancel window closed. Non-refundable.</p></div>
              : <div className="bg-ok/5 border border-ok/20 rounded-md p-4 mb-4 text-left"><p className="text-ok text-sm font-medium">{info.hasCard ? 'No charge — your card has been released' : 'No charge'}</p></div>
            }
            <p className="text-xs text-ink mb-6">A confirmation email has been sent to you.</p>
            <GolferExitLinks courseSlug={info.courseSlug} courseName={info.courseName} />
          </div>
        </div>
      </div>
    );
  }

  // ── Modified ──────────────────────────────────────────────────────────────
  if (view === 'modified' && modifyResult) {
    return (
      <div style={lookVars} className="min-h-screen bg-paper flex items-center justify-center px-4">
        <div className={`${CARD_L} max-w-lg w-full overflow-hidden`}>
          <CourseHeaderBar courseName={info.courseName} accent={band} photoUrl={info.heroImageUrl} logoUrl={info.logoUrl} />
          <div className="p-8 text-center">
            <h1 className="text-[30px] font-serif leading-none text-ink mb-3">Booking updated</h1>
            {emailState === 'failed'
              ? <p className="text-bad text-sm mb-6" role="alert">We couldn&apos;t send the email. Your change is saved.</p>
              : <p className="text-ink-soft text-sm mb-6" role="status">{emailState === 'sending' ? 'Sending your updated confirmation email…' : 'A confirmation email has been sent with your updated details.'}</p>}
            <div className="bg-paper/70 rounded-md p-4 mb-6 text-left space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-ink-muted">Date</span><span className="font-medium text-ink">{fmtDate(modifyResult.date)}</span></div>
              <div className="flex justify-between"><span className="text-ink-muted">Time</span><span className="font-medium text-ink">{fmtTime(modifyResult.time)}</span></div>
              <div className="flex justify-between"><span className="text-ink-muted">Players</span><span className="font-medium text-ink">{modifyResult.players}</span></div>
              <div className="border-t border-line pt-2">
                <PriceBreakdown greenFeeTotal={modifyResult.greenFeeTotal} cartFeeTotal={modifyResult.cartFeeTotal} rangeBallsTotal={modifyResult.rangeBallsTotal} accessFeeTotal={modifyResult.accessFeeTotal} totalAmount={modifyResult.totalAmount} players={modifyResult.players} />
              </div>
            </div>
            <button onClick={() => setView('main')} className="text-sm text-ink-soft hover:text-ink underline underline-offset-2 mb-5 block">Back to booking</button>
            <GolferExitLinks courseSlug={info.courseSlug} courseName={info.courseName} />
          </div>
        </div>
      </div>
    );
  }

  const alreadyCancelled = info.status === 'cancelled';
  const alreadyCompleted = info.status === 'completed';
  const canModify = !alreadyCancelled && !alreadyCompleted && info.windowOpen;
  // Colour follows meaning: green only when cancelling now costs nothing — no hold or
  // no-show fee already kept, and inside the window or at a course with no fee.
  const cancelFree = !info.cancellationFeeCharged && !info.noShowKept && (info.windowOpen || info.cancellationFeeTotal <= 0);

  // R-GOLF-008: every cancel sentence comes from cancel-policy.ts and matches
  // what performCancellation() charges (amounts are cents).
  const cancelWords = cancelNowWords({
    windowOpen: info.windowOpen,
    cancellationHours: info.cancellationHours,
    feeCents: info.cancellationFeeTotal,
    timing: info.lateFeeTiming,
    feeAlreadyCharged: info.cancellationFeeCharged,
    bookingFeeCents: info.hasCard && info.accessFeeTotal >= 50 ? info.accessFeeTotal : 0,
    noShowKept: !!info.noShowKept,
    teedOff: !!info.teedOff,
  });
  const policyText = cancelWords.banner;
  const confirmCancelMsg = cancelWords.confirm;
  const cancelSubtitle = cancelWords.subtitle;

  // ── Change time: slot picker ──────────────────────────────────────────────
  if (view === 'change-time') {
    // CART-2: a per-cart booking moves at a cart per two riders (the server re-prices the same way).
    const slotCarts = info.party?.cartUnitCents != null ? cartsFor(info.party.cartRiders ?? info.players) : info.players;
    return (
      <div style={lookVars} className="min-h-screen bg-paper flex items-center justify-center px-4 py-10">
        <div className={`${CARD_L} max-w-lg w-full overflow-hidden`}>
          <div className="h-14 flex items-center px-6 gap-3" style={headerStyle}>
            <button onClick={() => { setView('main'); setSelectedSlot(null); }} aria-label="Back" className="text-white/70 hover:text-white transition-colors"><ArrowLeft size={18} /></button>
            <span className="text-white font-medium">Choose a new time</span>
          </div>
          <div className="p-6">
            <p className="text-ink text-sm mb-4">{fmtDate(info.date)} &middot; {info.players} player{info.players !== 1 ? 's' : ''}</p>
            {slotsLoading && <div className="py-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-ink-muted" /></div>}
            {!slotsLoading && swapError && <p className="text-bad text-sm">{swapError}</p>}
            {!slotsLoading && !swapError && slots.length === 0 && (
              <p className="text-ink text-sm text-center py-6">No other times available for this date.</p>
            )}
            {!slotsLoading && slots.length > 0 && (
              <div className="space-y-2">
                {slots.map(slot => {
                  const isSelected = selectedSlot?.id === slot.id;
                  return (
                    <button
                      key={slot.id}
                      onClick={() => setSelectedSlot(isSelected ? null : slot)}
                      className={`w-full flex items-center justify-between px-4 py-3.5 rounded-md border text-sm transition-all ${isSelected ? '' : 'border-line hover:border-line-strong'}`}
                      style={isSelected ? { borderColor: 'var(--g-acc)', backgroundColor: lookPicked(lookCourse) ? 'var(--g-acc-soft)' : `${band}0d` } : undefined}
                    >
                      <div className="text-left">
                        <span className="font-medium text-ink">{fmtTime(slot.time)}</span>
                        <span className="text-ink-muted ml-2">{slot.productLabel ? `${slot.productLabel} · ` : ''}{slot.holes} holes &middot; {slot.spotsLeft} spot{slot.spotsLeft !== 1 ? 's' : ''} left</span>
                      </div>
                      <div className="text-right">
                        <span className="font-medium text-ink" style={isSelected ? { color: 'var(--g-acc)' } : undefined}>{dollars(slot.greenFee * info.players)}</span>
                        {slot.greenFee !== info.greenFeeTotal / info.players && (
                          <span className="block text-[11px] text-ink">vs {dollars(info.greenFeeTotal)}</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {selectedSlot && (
              <div className="mt-4 bg-paper/70 rounded-md p-4 space-y-3">
                <p className="text-sm font-medium text-ink">Confirm new time: {fmtTime(selectedSlot.time)}</p>
                <div className="text-sm space-y-1">
                  <div className="flex justify-between text-ink-soft"><span>New green fee</span><span>{dollars(selectedSlot.greenFee * info.players)}</span></div>
                  {info.cartFeeTotal > 0 && <div className="flex justify-between text-ink-soft"><span>Cart fee</span><span>{dollars(selectedSlot.cartFee * slotCarts)}</span></div>}
                  {info.rangeBallsTotal > 0 && <div className="flex justify-between text-ink-soft"><span>Range balls</span><span>{dollars(info.rangeBallsTotal)}</span></div>}
                  <FeeLines accessFeeTotal={info.accessFeeTotal} players={info.players} shop={{ shopItemsCents: info.shopItemsCents, shopFeeCents: info.shopFeeCents, shopTaxCents: info.shopTaxCents }} withShop={(info.shopChargeCents ?? 0) > 0} />
                  <div className="flex justify-between font-semibold text-ink border-t border-line pt-2">
                    <span>New total at check-in</span>
                    <span>{dollars(selectedSlot.greenFee * info.players + (info.cartFeeTotal > 0 ? selectedSlot.cartFee * slotCarts : 0) + info.rangeBallsTotal + info.accessFeeTotal + (info.shopChargeCents ?? 0))}</span>
                  </div>
                </div>
                {swapError && <p className="text-bad text-xs">{swapError}</p>}
                <label className="flex items-start gap-2.5 text-[13px] text-ink leading-snug cursor-pointer select-none">
                  <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0" style={{ accentColor: 'var(--g-acc)' }} />
                  <span>I agree to GreenReserve&apos;s <a href="/terms" target="_blank" rel="noopener noreferrer" className="underline">Terms of Service</a> and <a href="/privacy" target="_blank" rel="noopener noreferrer" className="underline">Privacy Policy</a> and to this course&apos;s cancellation policy for the changed booking.</span>
                </label>
                <button
                  onClick={handleSwapTime}
                  disabled={swapping || !agreed}
                  style={{ backgroundColor: 'var(--g-acc)', color: 'var(--g-on-acc)' }}
                  className="w-full py-3 rounded-md font-medium text-sm hover:opacity-90 transition-opacity disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {swapping ? <><Loader2 size={14} className="animate-spin" /> Changing…</> : 'Confirm new time'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── Change players ────────────────────────────────────────────────────────
  if (view === 'change-players') {
    // The same pricing the server applies: the member's spot or residents first (lib/member-rates).
    const p = info.party;
    const fees = partyFees({ players: info.players, greenFeeTotal: info.greenFeeTotal, cartFeeTotal: info.cartFeeTotal, residentPlayers: p?.residentPlayers ?? 0, residentRateCents: p?.residentRateCents ?? null, memberRateCents: p?.memberRateCents ?? null, memberCartCents: p?.memberCartCents ?? null, cartRiders: p?.cartRiders ?? null, cartUnitCents: p?.cartUnitCents ?? null },
      selectedPlayers, { greenFeeCents: p?.publicGreenCents ?? 0, cartFeeCents: p?.publicCartCents ?? 0 });
    const newGreen = fees.greenFeeTotal;
    // CART-2: a per-cart booking re-counts its carts at its own cart price (lib/cart-pricing resizeCart, the server's rule).
    const resized = p?.cartUnitCents != null ? resizeCart({ players: info.players, cartSelected: !!p.cartSelected, cartUnitCents: p.cartUnitCents, cartRiders: p.cartRiders ?? null }, selectedPlayers) : null;
    const newCart = resized ? resized.cartFeeTotal : fees.cartFeeTotal;
    const newAccess = 150 * selectedPlayers;
    const newTotal = newGreen + newCart + info.rangeBallsTotal + newAccess;
    const maxPlayers = 4;

    return (
      <div style={lookVars} className="min-h-screen bg-paper flex items-center justify-center px-4 py-10">
        <div className={`${CARD_L} max-w-lg w-full overflow-hidden`}>
          <div className="h-14 flex items-center px-6 gap-3" style={headerStyle}>
            <button onClick={() => { setView('main'); setSelectedPlayers(info.players); }} aria-label="Back" className="text-white/70 hover:text-white transition-colors"><ArrowLeft size={18} /></button>
            <span className="text-white font-medium">Change party size</span>
          </div>
          <div className="p-6">
            <p className="text-ink text-sm mb-5">{fmtDate(info.date)} at {fmtTime(info.time)}</p>

            <div className="flex items-center gap-3 mb-6">
              <button
                onClick={() => setSelectedPlayers(p => Math.max(1, p - 1))}
                disabled={selectedPlayers <= 1}
                className="w-10 h-10 rounded-md border border-line flex items-center justify-center text-ink font-medium text-lg hover:border-pine/40 disabled:opacity-30 disabled:cursor-not-allowed"
              >−</button>
              <div className="flex-1 text-center">
                <span className="text-3xl font-bold text-ink tabular-nums">{selectedPlayers}</span>
                <p className="text-xs text-ink-muted mt-1">player{selectedPlayers !== 1 ? 's' : ''}</p>
              </div>
              <button
                onClick={() => setSelectedPlayers(p => Math.min(maxPlayers, p + 1))}
                disabled={selectedPlayers >= maxPlayers}
                className="w-10 h-10 rounded-md border border-line flex items-center justify-center text-ink font-medium text-lg hover:border-pine/40 disabled:opacity-30 disabled:cursor-not-allowed"
              >+</button>
            </div>

            {selectedPlayers !== info.players && (
              <div className="bg-paper/70 rounded-md p-4 mb-4 space-y-2">
                <p className="text-[15px] font-semibold text-ink">Updated pricing</p>
                <PriceBreakdown greenFeeTotal={newGreen} cartFeeTotal={newCart} rangeBallsTotal={info.rangeBallsTotal} accessFeeTotal={newAccess} totalAmount={newTotal} players={selectedPlayers} shopChargeCents={info.shopChargeCents} shop={info} />
                <p className="text-xs text-ink">
                  {newTotal > info.totalAmount ? `+${dollars(newTotal - info.totalAmount)} vs current` : newTotal < info.totalAmount ? `−${dollars(info.totalAmount - newTotal)} vs current` : 'Same total'}
                </p>
              </div>
            )}

            {playersError && <p className="text-bad text-sm mb-3">{playersError}</p>}

            <label className="flex items-start gap-2.5 text-[13px] text-ink leading-snug cursor-pointer select-none mb-3">
              <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0" style={{ accentColor: 'var(--g-acc)' }} />
              <span>I agree to GreenReserve&apos;s <a href="/terms" target="_blank" rel="noopener noreferrer" className="underline">Terms of Service</a> and <a href="/privacy" target="_blank" rel="noopener noreferrer" className="underline">Privacy Policy</a> and to this course&apos;s cancellation policy for the changed booking.</span>
            </label>
            <button
              onClick={handleChangePlayers}
              disabled={changingPlayers || selectedPlayers === info.players || !agreed}
              style={{ backgroundColor: 'var(--g-acc)', color: 'var(--g-on-acc)' }}
              className="w-full py-3 rounded-md font-medium text-sm hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {changingPlayers ? <><Loader2 size={14} className="animate-spin" /> Updating…</> : `Update to ${selectedPlayers} Player${selectedPlayers !== 1 ? 's' : ''}`}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Main view ─────────────────────────────────────────────────────────────
  return (
    <div style={lookVars} className="min-h-screen bg-paper flex items-center justify-center px-4 py-10">
      <div className={`${CARD_L} max-w-lg w-full overflow-hidden`}>
        <CourseHeaderBar courseName={info.courseName} accent={band} photoUrl={info.heroImageUrl} logoUrl={info.logoUrl} />
        <div className="p-8">
          <h1 className="text-[30px] font-serif leading-none text-ink mb-2">
            {alreadyCancelled ? 'Booking cancelled' : alreadyCompleted ? 'Round complete' : `Hi, ${info.golferName.split(' ')[0]}`}
          </h1>
          <p className="text-ink-soft text-sm mb-6">
            {alreadyCancelled ? 'This booking was cancelled.' : alreadyCompleted ? 'Thanks for playing — this round is complete.' : 'Manage your booking below.'}
          </p>

          {/* Details */}
          <div className="bg-paper/70 rounded-md p-5 mb-5 space-y-3">
            <div className="flex items-center gap-2.5 text-sm"><span className="text-ink font-medium">{fmtDate(info.date)}</span></div>
            <div className="flex items-center gap-2.5 text-sm"><span className="text-ink font-medium">{fmtTime(info.time)} &middot; {info.productLabel ? `${info.productLabel} · ` : ''}{info.holes} holes</span></div>
            <div className="flex items-center gap-2.5 text-sm"><span className="text-ink font-medium">{info.players} player{info.players !== 1 ? 's' : ''}</span></div>
            <div className="flex items-start gap-2.5 text-sm"><span className="text-ink-soft">{info.courseAddress}</span></div>
            {info.coursePhone && <div className="text-sm"><a href={`tel:${info.coursePhone.replace(/[^\d+]/g, '')}`} className="text-ink-soft hover:text-ink underline underline-offset-2">Call the course: {info.coursePhone}</a></div>}
            <div className="border-t border-line pt-3">
              <PriceBreakdown greenFeeTotal={info.greenFeeTotal} cartFeeTotal={info.cartFeeTotal} rangeBallsTotal={info.rangeBallsTotal} accessFeeTotal={info.accessFeeTotal} totalAmount={info.totalAmount} players={info.players} shopChargeCents={info.shopChargeCents ?? 0} shop={info} />
            </div>
          </div>

          {/* Policy */}
          {!alreadyCancelled && !alreadyCompleted && (
            <div className={`rounded-md border p-4 mb-5 text-sm ${!info.teedOff && cancelFree ? 'bg-ok/5 border-ok/20 text-ok' : 'bg-warn/5 border-warn/20 text-warn'}`}>
              {policyText}
            </div>
          )}
          {alreadyCancelled && <div className="rounded-md bg-bad/5 border border-bad/20 p-4 mb-5 text-sm text-bad">This booking is cancelled.</div>}
          {alreadyCompleted && <div className="rounded-md bg-ok/5 border border-ok/20 p-4 mb-5 text-sm text-ok">This round was completed and payment was collected at check-in.</div>}

          {/* Three action cards — same three actions, each saying in plain
              English what it does before you tap it. */}
          {!alreadyCancelled && !alreadyCompleted && view === 'main' && (
            <div className="space-y-2.5 mb-4">
              {canModify && (
                <ActionCard
                  title="Change time"
                  subtitle="Move to another tee time on the same day."
                  onClick={openChangeTime}
                />
              )}
              {canModify && (
                <ActionCard
                  title="Change players"
                  subtitle="Add or drop players — your total updates to match."
                  onClick={() => { setSelectedPlayers(info.players); setView('change-players'); }}
                />
              )}
              {!info.teedOff && (
                <ActionCard
                  tone="bad"
                  title="Cancel"
                  subtitle={cancelSubtitle}
                  onClick={() => setView('cancel-confirm')}
                />
              )}
            </div>
          )}

          {view === 'cancel-confirm' && (
            <div className={`rounded-md border p-5 space-y-4 mt-4 ${cancelFree ? 'border-ok/30 bg-ok/5' : 'border-bad/30 bg-bad/5'}`}>
              <div className="flex items-start gap-2">
                <StatusDot status={cancelFree ? 'ok' : 'bad'} />
                <p className="text-sm text-ink">{confirmCancelMsg}</p>
              </div>
              {cancelError && <p className="text-bad text-xs">{cancelError}</p>}
              <div className="flex gap-3">
                <button onClick={() => setView('main')} className="flex-1 py-2.5 rounded-md border border-line text-ink-soft font-medium text-sm hover:bg-paper transition-colors">Keep booking</button>
                <button
                  onClick={handleCancel}
                  disabled={cancelling}
                  className="flex-1 py-2.5 rounded-md bg-bad text-card font-medium text-sm hover:opacity-90 transition-opacity disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {cancelling ? <><Loader2 size={14} className="animate-spin" /> Cancelling…</> : 'Yes, cancel'}
                </button>
              </div>
            </div>
          )}

          <Link href={`/courses/${info.courseSlug}`} className="block text-center text-sm text-ink-soft hover:text-ink transition-colors mt-5">
            Back to {info.courseName}
          </Link>
          <p className="text-xs text-ink-muted text-center mt-3">Booking {info.bookingRef ?? info.bookingId.slice(0, 8).toUpperCase()}</p>
        </div>
      </div>
    </div>
  );
}

export default function ManagePage() {
  // BOOKING-LOOK-1: the footer wears the course look too (the site footer skips this page).
  const [lookVars, setLookVars] = useState<CSSProperties | undefined>(undefined);
  return (
    <>
      <Suspense fallback={<div className="min-h-screen bg-paper" />}>
        <ManagePageInner onLook={setLookVars} />
      </Suspense>
      <LookFooter vars={lookVars} />
    </>
  );
}
