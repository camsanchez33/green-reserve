'use client';
import { onCourse } from '@/lib/on-course';
import { CheckoutExtras } from '@/components/dashboard/CheckoutExtras';
import { CheckoutScreen, CheckoutStage, FINISH_TITLE, accountLine, BigStepper, CashKeypad, ReceiptChoices, TenderTile, TenderText, PAY_BTN, QUIET_BTN, tileCls } from '@/components/dashboard/CheckoutScreen';
import { SlidingTabs } from '@/components/dashboard/SlidingTabs';
import { timeSpots, livePlayers as livePlayersOf } from '@/lib/day-fill';
import { roundName } from '@/lib/tee-rounds';
import SmsConsentAsk, { SmsConsentDialog } from '@/components/dashboard/SmsConsentAsk';
import { SMS_NO_CONSENT_STAFF } from '@/lib/sms-consent-copy';
import { PackHolderPick, PACK_RATE } from '@/components/dashboard/RegisterPacks';
import type { Holding } from '@/lib/round-packs';
import { ROUND_PACKS_ON } from '@/lib/round-packs-switch';
import { Card, CARD } from '@/components/ui/Card';
import { partyFees } from '@/lib/member-rates';
import Link from 'next/link';
import { MonthPicker } from '@/components/ui/MonthPicker';
import { useEffect, useState, useCallback, Suspense, useRef } from 'react';
import { todayIn, clockIn, DEFAULT_TZ } from '@/lib/course-time';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ChevronLeft, ChevronRight, X, Loader2, Search, Cloud, MessageCircle, Printer,
} from 'lucide-react';
import { loadStripe } from '@stripe/stripe-js/pure';
import { Elements, CardElement, useStripe, useElements } from '@stripe/react-stripe-js';
import { useDashboardAccess } from '@/lib/use-dashboard-access';
import { dfetch } from '@/lib/dashboard-fetch';
import ShopItemsForGroup, { type ShopLine } from '@/components/dashboard/ShopItemsForGroup';
import GroupTicket from '@/components/dashboard/GroupTicket';
import { splitShares } from '@/lib/split-booking';
import { LoadError } from '@/components/dashboard/LoadError';
import { RegisterClosedNotice } from '@/components/dashboard/RegisterClosedNotice';
import { toast } from '@/components/dashboard/Toast';
import GettingStartedChecklist from '@/components/dashboard/GettingStartedChecklist';
import { getBookingStatus, statusDot } from '@/lib/booking-status';
import { INPUT_COMPACT } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/StatusDot';
import MoveGroupModal from '@/components/dashboard/MoveGroupModal';
import { cancelConfirmText, cancelResultText, type CancelResult } from '@/lib/cancel-confirm';
import TeeSheetRows, { type BoardGroup } from '@/components/dashboard/TeeSheetRows';
import TeeSheetList from '@/components/dashboard/TeeSheetList';
import TeeSheetCalendar from '@/components/dashboard/TeeSheetCalendar';
import { useJustCheckedIn } from '@/components/dashboard/useJustCheckedIn';
import { lateForAdding } from '@/lib/late-add';
import GolferMessageModal from '@/components/dashboard/GolferMessageModal';
import { CHANGE_CATEGORIES } from '@/lib/change-requests';
import { timesTooClose } from '@/lib/tee-time-fit';
import { formatTeeDay as fmtDate, formatTeeTime as fmtTime } from '@/lib/format';
import { ChargeToAccount } from '@/components/dashboard/ChargeToAccount';
import { PAYMENTS_BLOCK_LIVE } from '@/lib/setup-missing';
import { ChangeAccount } from '@/components/dashboard/ChangeAccount';
import { DashboardRouteSkeleton, TeeSheetRowsSkeleton, TeeSheetStatsSkeleton } from '@/components/dashboard/PageSkeletons';
import { useCourseAlertClick } from '@/components/dashboard/shell-context';
import { sharedRead } from '@/components/dashboard/shared-reads';
import { initialMoneyReads, onDayPicked, onRows, onAnswer } from '@/components/dashboard/day-money-reads';
import { Scrim } from '@/components/ui/Scrim';
import { Modal } from '@/components/ui/Modal';
import { SaveButton, savedPause, useSaveFeedback } from '@/components/ui/SaveButton';
import { ManagerPinDialog, needsManagerPinFor, mayDoOnSheet, type BookingAsk } from '@/components/dashboard/counter/ManagerPin';
import { RefundForm } from '@/components/dashboard/money/RefundForm';
import { signInPath } from '@/components/dashboard/sign-in-path';

// SHELL-SPEED (Cam 2026-11-30): Stripe.js loads the first time the card check-in pop-up opens, not with the tee sheet
// (the /pure entry adds no script tag on import). One promise for the tab's life, as before, except that a load that
// failed is forgotten, so the next try (the pop-up's Retry) loads it again.
let stripePromise: ReturnType<typeof loadStripe> | null = null;
function getStripe(): ReturnType<typeof loadStripe> {
  if (!stripePromise) {
    const p = loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '');
    stripePromise = p;
    p.then(st => { if (!st && stripePromise === p) stripePromise = null; }, () => { if (stripePromise === p) stripePromise = null; });
  }
  return stripePromise;
}
const iCls = 'bg-paper border border-line rounded-md px-3 py-2 text-sm text-ink placeholder-ink-faint outline-none focus:border-pine/40 focus:ring-2 focus:ring-pine/10 transition-colors';

/* ─── Types ────────────────────────────────────────────────────────────── */
type TeeTime = {
  id: string; date: string; time: string; holes: number;
  /** L2: the bookable product this slot sells (null on a simple course). */
  product?: { label: string } | null;
  /** TEES-1: the tee this time starts from (lib: tee-times route), for the side-by-side sheet. */
  tee?: string | null;
  teeRank?: number;
  playersAvailable: number; playersBooked: number;
  /** SEATS-1: open seats staff closed (playersAvailable already leaves them out). */
  seatsClosed?: number;
  greenFee: number; cartFee: number; walkingAllowed: boolean;
  /** RES-1: the tee time's resident price (cents); null = none. */
  residentRateCents?: number | null;
  /** Dead end 20: senior and junior prices (cents), picked at the counter. */
  seniorRateCents?: number | null; juniorRateCents?: number | null;
  status: string; bookings?: Booking[];
  /** ADDTIME-1: kept for staff — not listed or bookable online. */
  staffOnly?: boolean;
  /** ROUNDS-1: the price period (schedule name). */
  tierName?: string | null;
  /** W2-9: the event holding this (blocked) time. */
  event?: { id: string; name: string } | null;
};
type SheetView = 'grid' | 'list' | 'calendar';
// Cam 2026-11-09: the sheet bar's two icon buttons, named for screen readers and on hover.
const WX_LABEL = 'Weather delay or cancel';
const STARTER_LABEL = 'Starter’s sheet';
const MORE_LABEL = 'More';
const FIND_LABEL = 'Find golfer';
const lateLabel = (n: number) => `${n} not checked in`;
const msgLabel = (isToday: boolean) => (isToday ? 'Message today’s golfers' : 'Message this day’s golfers');
// PHONE-TIDY: the day numbers on a phone — two across, labels whole (these win over the shared phone strip rule).
const SHEET_VIEWS: { id: SheetView; label: string }[] = [{ id: 'grid', label: 'Grid' }, { id: 'list', label: 'List' }, { id: 'calendar', label: 'Calendar' }];

type Booking = {
  id: string; golferName: string; golferEmail: string; players: number; createdAt: string;
  status: string; paymentStatus: string; totalAmount: number; accessFeeTotal?: number;
  /** MEM-ACCT: the member whose account the round went on ('' = none). */
  accountName?: string;
  // SD-4: set by a failed check-in charge; cleared when a charge goes through.
  checkInFailReason?: string;
  // SD-5 lifecycle
  golferPhone?: string;
  source?: string;
  noShowAt?: string | null;
  paidOffline?: boolean;
  checkedInPlayers?: number | null;
  /** PARTIAL-1: the group this booking was split off (players still on their way, or paying separately). */
  splitFromId?: string | null;
  /** The late fee this booking carries (cents) — the cancel confirm says what it costs. */
  cancellationFeeTotal?: number;
  /** SP-B: false when the golfer booked without a card (pay-link course). */
  hasCard?: boolean;
  /** When a cancel starts taking the late fee (ISO), or null for never; absent = unknown. */
  lateFeeFrom?: string | null;
  /** PAY-1: a textable number is on file (sent even to logins that can't see it). */
  hasPhone?: boolean;
  /** POS-1a: pro-shop items charged with the round, and GreenReserve's fee on them. */
  shopItems?: ShopLine[];
  shopTotalCents?: number;
  shopFeeCents?: number;
  /** W2-7 B2: sales tax on the shop items, charged with them. */
  shopTaxCents?: number;
  /** The round's card charge went through (items lock then). */
  roundPaid?: boolean;
  /** A round charge has been attempted — items are frozen (lib/shop shopLockedReason). */
  shopLocked?: boolean;
  /** RES-1: how many of the group pay the resident rate; appliedRate names a member tier otherwise. */
  residentPlayers?: number;
  appliedRate?: string;
  /** The round's parts, so part of a group is priced as the server charges it (lib/member-rates partyFees). */
  greenFeeTotal?: number; cartFeeTotal?: number; rangeBallsTotal?: number;
  residentRateCents?: number | null; memberRateCents?: number | null; memberCartCents?: number | null;
  /** CART-3: riders (null = all, when a cart is on), per-cart price, and the range-ball buckets ("small:2,large:1"). */
  cartSelected?: boolean; cartRiders?: number | null; cartUnitCents?: number | null; rangeBallsSize?: string; rangeBuckets?: unknown; cartNumbers?: string;
  /** The golfer's latest staff notes, and this booking's (golfer record). */
  notes?: string[];
};
/** POS-1a: what the card is charged beyond the round itself. */
const shopExtra = (b: Booking) => (b.shopTotalCents ?? 0) + (b.shopFeeCents ?? 0) + (b.shopTaxCents ?? 0);
/** The round for `n` of the group (card check-in: green + cart + booking fee for those who showed, range balls whole). */
function partRound(b: Booking, n: number, withAccess: boolean): number {
  if (b.greenFeeTotal == null) return Math.round((b.totalAmount - (withAccess ? 0 : b.accessFeeTotal ?? 0)) * n / b.players);
  const f = partyFees({ players: b.players, greenFeeTotal: b.greenFeeTotal, cartFeeTotal: b.cartFeeTotal ?? 0, residentPlayers: b.residentPlayers ?? 0, residentRateCents: b.residentRateCents ?? null, memberRateCents: b.memberRateCents ?? null, memberCartCents: b.memberCartCents ?? null, cartRiders: b.cartRiders ?? null, cartUnitCents: b.cartUnitCents ?? null }, n, { greenFeeCents: 0, cartFeeCents: 0 });
  return f.greenFeeTotal + f.cartFeeTotal + (b.rangeBallsTotal ?? 0) + (withAccess ? Math.round((b.accessFeeTotal ?? 0) * n / b.players) : 0);
}
/* ─── Helpers ──────────────────────────────────────────────────────────── */
// SD-3: "today" is the COURSE's today (see courseTz inside the component) —
// this module-level fallback only seeds state before the course has loaded.
const todayFallback = () => todayIn(DEFAULT_TZ);
const addDays = (d: string, n: number) => { const dt = new Date(d + 'T12:00:00'); dt.setDate(dt.getDate() + n); return dt.toISOString().split('T')[0]; };

/* ─── Main Page ─────────────────────────────────────────────────────────── */
function DashboardPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // AN-1: Analytics is its own page now; an old ?tab=analytics link goes there.
  const tab = 'teesheet' as const;
  // SD-3: the course's timezone drives "today" and "now" on this page.
  const [courseTz, setCourseTz] = useState(DEFAULT_TZ);
  const today = () => todayIn(courseTz);
  // DASH-C search: a ?date= link opens that day, and the course-clock re-seed below leaves it alone.
  const urlDate = (() => { const d = searchParams.get('date'); return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null; })();
  const urlDateRef = useRef(urlDate);
  const [selectedDate, setSelectedDate] = useState(urlDate ?? todayFallback());
  const [teeTimes, setTeeTimes]   = useState<TeeTime[]>([]);
  // UI-KIT-4 "Checked in" moment: which groups the last load showed turning checked in (look only).
  const justCheckedIn = useJustCheckedIn(teeTimes);
  const [loading, setLoading]     = useState(true);
  const [courseName, setCourseName] = useState('');
  // SMS-1: the group whose pay link needs a verbal yes before it can be texted.
  const [textAsk, setTextAsk] = useState<Booking | null>(null);
  const [textAskYes, setTextAskYes] = useState(false);
  const [courseArchived, setCourseArchived] = useState(false);
  const [courseDraft, setCourseDraft] = useState(false);
  const [pageApprovalStatus, setPageApprovalStatus] = useState<'none' | 'approved' | 'changes_requested'>('none');
  const [approvingPage, setApprovingPage] = useState(false);
  const [approveError, setApproveError] = useState('');
  const [showChangesModal, setShowChangesModal] = useState(false);
  const [changesChecked, setChangesChecked] = useState<Set<string>>(new Set());
  const [changesDetails, setChangesDetails] = useState<Record<string, string>>({});
  const [sendingChanges, setSendingChanges] = useState(false);
  const [changesError, setChangesError] = useState('');
  const [changesConfirmMsg, setChangesConfirmMsg] = useState('');
  const [showAddModal, setShowAddModal]       = useState(false);
  // MSG-1: the message-the-day's-golfers dialog.
  const [messageOpen, setMessageOpen] = useState(false);
  // ACT-1: the group being moved to another time.
  const [moveTarget, setMoveTarget] = useState<{ booking: { id: string; golferName: string; players: number; emailable: boolean; checkedIn: boolean }; fromTeeTimeId: string; toTeeTimeId?: string } | null>(null);
  // SHEET-2 (Cam 2026-10-08: "is it smart to have both" — no: one sheet). The
  // board is the tee sheet; tapping a square opens this panel.
  const [panelId, setPanelId] = useState<string | null>(null);
  // CHECKOUT-1 (Cam 2026-11-06, "pick how they pay, then one button"): the way each group is paying, and the cash handed over.
  const [cashGiven, setCashGiven] = useState<Record<string, string>>({});
  // CHECKOUT-2 (Cam 2026-11-06, a clean POS "Charge" screen): the group whose payment screen is open, and for a
  // group paying for fewer than all of it, what the rest do — pay on their own now (split off) or come later.
  // CHECKIN-1 (Cam 2026-11-08): the group being checked in and its step — 1 who's here, 2 add to order, 3 payment.
  const [flow, setFlow] = useState<{ id: string; step: 1 | 2 | 3 } | null>(null);
  const [moreFor, setMoreFor] = useState<string | null>(null);
  // CHECKOUT-FS (Cam 2026-12-01): on the full-screen payment step, the tender picked (a look only — each tender's button
  // is the card's old one), whether "Pay separately" is open, and which reader when there are several.
  const [tender, setTender] = useState('');
  const [splitOpen, setSplitOpen] = useState(false);
  const [readerPick, setReaderPick] = useState('');
  const [receiptPick, setReceiptPick] = useState('');
  // On account's charge_account in flight (ChargeToAccount's own busy, lifted): Exit and Esc wait for it too.
  const [accountBusy, setAccountBusy] = useState(false);
  // "Both" on the finish screen: its two sends name both on one line, and the tiles stay locked between them.
  const receiptBoth = useRef(false);
  const [bothBusy, setBothBusy] = useState(false);
  useEffect(() => { setTender(''); setSplitOpen(false); setReceiptPick(''); }, [flow?.id]);
  // The payment screen closes with the time's card.
  useEffect(() => { setFlow(null); setMoreFor(null); }, [panelId]);
  // VIEWS-1 (Cam 2026-11-03): Grid (seat rows), List (one line per group) or Calendar (the month).
  // Remembered per browser; the grid is the default and always works without it.
  const [savedView, setSheetViewState] = useState<SheetView>('grid');
  // PHONE-TIDY (Cam 2026-12-03): under 768px the sheet is the List only; the saved choice stays for the desktop.
  const [isPhone, setIsPhone] = useState(false);
  useEffect(() => { const m = window.matchMedia('(max-width: 767px)'); const on = () => setIsPhone(m.matches); on(); m.addEventListener('change', on); return () => m.removeEventListener('change', on); }, []);
  const sheetView: SheetView = isPhone ? 'list' : savedView;
  const refreshBtn = useRef<HTMLButtonElement | null>(null);
  const [barMenuOpen, setBarMenuOpen] = useState(false);
  const [lateOpen, setLateOpen] = useState(false);
  // UI-STYLE (Cam 2026-11-26): on a phone the sheet opens in its List view unless this browser picked a view before.
  useEffect(() => { try { const v = localStorage.getItem('gr_sheet_view'); if (v === 'list' || v === 'calendar' || v === 'grid') setSheetViewState(v); else if (window.matchMedia('(max-width: 767px)').matches) setSheetViewState('list'); } catch {} }, []);
  const setSheetView = (v: SheetView) => { setSheetViewState(v); try { localStorage.setItem('gr_sheet_view', v); } catch {} };
  // DASH-D: the till's result — the group just checked in, shown at the top of its time's card.
  const [justDone, setJustDone] = useState<{ bookingId: string; name: string; players: number; how: string; account?: boolean } | null>(null);
  // RECEIPT-1 (Cam 2026-11-08): the receipt the golfer wants — print, text or email; '' = not asked yet.
  const [receiptFor, setReceiptFor] = useState<{ via: 'sms' | 'email'; to: string } | null>(null);
  const [receiptDone, setReceiptDone] = useState('');
  // CART-4: the course requires cart numbers and this group's aren't typed yet — checkout waits.
  const [numbersNeeded, setNumbersNeeded] = useState(false);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [receiptAsk, setReceiptAsk] = useState(false);
  const [receiptAskYes, setReceiptAskYes] = useState(false);
  useEffect(() => { setReceiptFor(null); setReceiptDone(''); }, [justDone?.bookingId]);
  async function sendReceipt(bookingId: string, via: 'print' | 'sms' | 'email', to = '', saidYes = false): Promise<boolean> {
    // Print opens the window first (in the tap), so pop-up blockers let it through.
    const win = via === 'print' ? window.open('', '_blank') : null;
    setReceiptBusy(true);
    const r = await dfetch<{ url?: string; sentTo?: string }>('/api/operator/bookings', { method: 'PATCH', body: JSON.stringify({ id: bookingId, action: 'send_receipt', via, ...(to ? { to } : {}), ...(saidYes ? { smsConsent: 'verbal' } : {}) }) });
    setReceiptBusy(false);
    if (!r.ok && r.status === 409 && r.error === SMS_NO_CONSENT_STAFF) { setReceiptAsk(true); setReceiptAskYes(false); return false; }
    if (!r.ok) { win?.close(); toast(r.error); return false; }
    setReceiptAsk(false);
    if (via === 'print') { if (win && r.data.url) win.location.href = r.data.url; else if (r.data.url) window.open(r.data.url, '_blank'); setReceiptDone('Printing'); return true; }
    setReceiptFor(null);
    // CHECKOUT-FS "Both": the email then the text, each its own send with its own rules; the line names both.
    const sent = `${via === 'sms' ? 'texted' : 'emailed'} to ${r.data.sentTo ?? ''}`.trim();
    setReceiptDone(d => receiptBoth.current && d.startsWith('Receipt ') ? `${d} and ${sent}` : `Receipt ${sent}`);
    return true;
  }
  useEffect(() => { setJustDone(null); }, [panelId]);
  const pendingTtRef = useRef<string | null>(null);
  const [showConditions, setShowConditions]   = useState(false);
  const [conditions, setConditions]       = useState('');
  const [conditionsInput, setConditionsInput] = useState('');
  const [savingConditions, setSavingConditions] = useState(false);
  const alertFb = useSaveFeedback();
  const [alertEmail, setAlertEmail] = useState(false);
  const [checkingInId, setCheckingInId] = useState<string | null>(null);
  // SD-5: the walk-in form is opened on a slot; row actions carry their own busy id.
  // B-9 frost delay: pick the new first tee time, preview the moves, confirm.
  type FrostPlan = { moves: { bookingId: string; name: string; players: number; fromTime: string; toTime: string }[]; unplaced: { bookingId: string; name: string; players: number; time: string }[]; blockTeeTimeIds: string[] };
  const [statusError, setStatusError] = useState(false);
  const [frostOpen, setFrostOpen] = useState(false);
  const [frostTime, setFrostTime] = useState('09:00');
  const [frostPlan, setFrostPlan] = useState<FrostPlan | null>(null);
  const [frostBusy, setFrostBusy] = useState(false);
  const [frostErr, setFrostErr] = useState('');
  // Review (admin-UX): after applying, anyone staff must call stays on screen
  // (didn't fit, no email on file, email failed) until they close it.
  type FrostCall = { name: string; players: number; why: string };
  const [frostResult, setFrostResult] = useState<{ moved: number; blocked: number; calls: FrostCall[] } | null>(null);
  // WX-1 weather: one button, two choices — call off play (whole day or a
  // window) or delay the start (the B-9 frost delay above).
  type WxGroup = { bookingId: string; name: string; players: number; time: string; noEmail: boolean };
  type WxPlan = { from: string; to: string; wholeDay: boolean; startedBefore: string | null; groups: WxGroup[]; teeTimeIds: string[] };
  // SP-A: what this login may do on the sheet (owners: everything).
  const access = useDashboardAccess();
  // COUNTER-MODE part 4b: a manager's PIN asked for one booking's action at a counter tablet, and what to do once approved.
  const [pinAsk, setPinAsk] = useState<{ ask: BookingAsk; go: (approval: string) => void } | null>(null);
  // Cam 2026-11-06 ("card reader shouldn't take them to a random link"): the group's round goes to the course's
  // card reader right from its card — the same server path as the register (POS-3 R3b, /api/operator/reader-rounds).
  const [readers, setReaders] = useState<{ id: string; label: string; online: boolean }[]>([]);
  const [readerTest, setReaderTest] = useState(false);
  const hasReader = readers.length > 0;
  useEffect(() => {
    if (!access.loaded || !access.can('shop.sell')) return;
    dfetch<{ readers: { id: string; label: string; online: boolean }[]; testMode: boolean }>('/api/operator/card-readers').then(r => { if (r.ok) { setReaders(r.data.readers); setReaderTest(!!r.data.testMode); } });
  }, [access.loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  type OnReader = { bookingId: string; readerId: string; name: string; players: number; dueCents: number; state: 'waiting' | 'declined' | 'cancelled' | 'error'; message: string };
  const [onReader, setOnReader] = useState<OnReader | null>(null);
  const [readerPickFor, setReaderPickFor] = useState<string | null>(null);
  const [readerBusy, setReaderBusy] = useState(false);
  const lastReader = () => { try { return localStorage.getItem('gr_sheet_reader') ?? ''; } catch { return ''; } };
  async function roundToReader(b: Booking, readerId: string, here?: number) {
    try { localStorage.setItem('gr_sheet_reader', readerId); } catch { /* per-browser convenience only */ }
    setReaderPickFor(null); setReaderBusy(true);
    const r = await dfetch<{ status: string; dueCents?: number; message?: string }>('/api/operator/reader-rounds', { method: 'POST', body: JSON.stringify({ bookingId: b.id, readerId, ...(here && here < b.players ? { here } : {}) }) });
    setReaderBusy(false);
    const base = { bookingId: b.id, readerId, name: b.golferName, players: here && here < b.players ? here : b.players };
    // The rest may have split off already (here < players) — show the sheet as it is now, whatever happens next.
    if (here && here < b.players) loadTimes(selectedDate, true);
    if (!r.ok) { setOnReader({ ...base, dueCents: 0, state: 'error', message: r.error }); return; }
    setOnReader({ ...base, dueCents: r.data.dueCents ?? 0, state: 'waiting', message: r.data.message ?? '' });
  }
  // While a round is on the reader, ask every 2 seconds what it is doing (as the register does).
  useEffect(() => {
    if (onReader?.state !== 'waiting') return;
    let live = true;
    const t = setInterval(async () => {
      const r = await dfetch<{ status: string; message?: string }>('/api/operator/reader-rounds', { method: 'PATCH', body: JSON.stringify({ bookingId: onReader.bookingId, action: 'status' }) });
      if (!live) return;
      if (!r.ok) { setOnReader(o => o && { ...o, message: `${r.error} Still checking…` }); return; }
      if (r.data.status === 'paid') {
        toast('Paid by card — checked in.', 'ok');
        setJustDone({ bookingId: onReader.bookingId, name: onReader.name, players: onReader.players, how: `$${(onReader.dueCents / 100).toFixed(2)} · card reader` });
        // CHECKOUT-FS: the checkout stays open on its finish screen (the receipt), as every other way to pay does.
        setOnReader(null); loadTimes(selectedDate, true); return;
      }
      if (r.data.status === 'refunded') { toast(r.data.message ?? 'This round was already paid — the card payment was refunded.', 'warn'); setOnReader(null); loadTimes(selectedDate, true); return; }
      if (r.data.status === 'declined') setOnReader(o => o && { ...o, state: 'declined', message: r.data.message || 'The card was declined.' });
      else if (r.data.status === 'cancelled' || r.data.status === 'open') setOnReader(o => o && { ...o, state: 'cancelled', message: 'Stopped — nothing was charged.' });
      else if (r.data.message) setOnReader(o => o && { ...o, message: r.data.message ?? '' });
    }, 2000);
    return () => { live = false; clearInterval(t); };
  }, [onReader?.state, onReader?.bookingId]); // eslint-disable-line react-hooks/exhaustive-deps
  async function readerAct(action: 'cancel' | 'simulate', card?: 'ok' | 'declined') {
    if (!onReader) return;
    setReaderBusy(true);
    const r = await dfetch<{ status?: string; message?: string }>('/api/operator/reader-rounds', { method: 'PATCH', body: JSON.stringify({ bookingId: onReader.bookingId, action, readerId: onReader.readerId, card }) });
    setReaderBusy(false);
    if (!r.ok) { setOnReader(o => o && { ...o, message: r.error }); return; }
    if (action !== 'cancel') return;
    if (r.data.status === 'paid') { toast('The card went through — paid and checked in.', 'ok'); setOnReader(null); setFlow(null); loadTimes(selectedDate, true); return; }
    if (r.data.status === 'refunded') { toast(r.data.message ?? '', 'warn'); setOnReader(null); loadTimes(selectedDate, true); return; }
    if (r.data.status === 'waiting') { setOnReader(o => o && { ...o, message: r.data.message ?? 'Still on the reader — try again in a moment.' }); return; }
    setOnReader(null); loadTimes(selectedDate, true); toast('Cancelled — nothing was charged.', 'ok');
  }
  // MEM-ACCT: "On account" shows only when the course has members who can charge to one.
  const [hasAccounts, setHasAccounts] = useState(false);
  useEffect(() => {
    if (!access.loaded || !access.can('sheet.counter_payment')) return;
    dfetch<{ members: unknown[] }>('/api/operator/member-accounts').then(r => { if (r.ok) setHasAccounts(r.data.members.length > 0); });
  }, [access.loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  // W2-9: events with checklist items past due show on the sheet's "needs doing" bar.
  const [eventsDue, setEventsDue] = useState<{ id: string; name: string; tasksOverdue: number }[]>([]);
  const canEvents = access.loaded && access.can('events.manage');
  useEffect(() => {
    if (!canEvents) return;
    dfetch<{ events: { id: string; name: string; status: string; tasksOverdue: number }[] }>('/api/operator/events').then(r => {
      // Not worth a page error: the Events tab shows the same list and says why if it fails.
      if (r.ok) setEventsDue(r.data.events.filter(e => e.status === 'planned' && e.tasksOverdue > 0));
    });
  }, [canEvents]);
  const wxTabs = ([['cancel', 'Cancel for weather'], ['delay', 'Delay the start']] as const).filter(([k]) => access.can(k === 'cancel' ? 'sheet.weather_cancel' : 'sheet.delay_start'));
  const [wxMode, setWxMode] = useState<'cancel' | 'delay'>('cancel');
  // WX-2 (Cam 2026-11-06, "clean, effective, organised"): Rest of today · Whole day · Custom; the plan
  // follows every change live, and Cancel only runs on the window the plan on screen was made for.
  const [wxSpan, setWxSpan] = useState<'rest' | 'day' | 'custom'>('day');
  const [wxPlanKey, setWxPlanKey] = useState('');
  const [frostPlanKey, setFrostPlanKey] = useState('');
  // Review 2026-11-06: checking (the live plan) and applying are separate — while a cancel or move runs,
  // the live plan stops and every control is locked, so a second apply can't start on top of it.
  const [wxChecking, setWxChecking] = useState(false);
  // An apply's own error (e.g. "stopped partway") — never cleared by the live re-check that follows it.
  const [wxApplyErr, setWxApplyErr] = useState('');
  const [frostApplyErr, setFrostApplyErr] = useState('');
  const [frostChecking, setFrostChecking] = useState(false);
  const [wxFrom, setWxFrom] = useState('13:00');
  const [wxTo, setWxTo] = useState('');
  const [wxReason, setWxReason] = useState('');
  const [wxPlan, setWxPlan] = useState<WxPlan | null>(null);
  const [wxBusy, setWxBusy] = useState(false);
  const [wxErr, setWxErr] = useState('');
  const [wxResult, setWxResult] = useState<{ cancelled: number; blocked: number; feeRefundsFailed: number; calls: FrostCall[] } | null>(null);
  /** The window a span means: rest of today from the course's clock now, the whole day, or the custom times. */
  const wxWindow = (): { from?: string; to?: string } => wxSpan === 'day' ? {} : wxSpan === 'rest' ? { from: clockIn(courseTz), to: '24:00' } : { from: wxFrom, to: wxTo || '24:00' };
  const wxKey = `${selectedDate}|${wxSpan}|${wxSpan === 'custom' ? `${wxFrom}-${wxTo}` : ''}`;
  useEffect(() => {
    if (!frostOpen || wxMode !== 'cancel' || wxResult || wxBusy) return;
    if (wxSpan === 'custom' && !/^\d\d:\d\d$/.test(wxFrom)) return;
    let live = true;
    const t = setTimeout(async () => {
      setWxChecking(true); setWxErr('');
      const r = await dfetch<{ plan: WxPlan }>('/api/operator/weather-cancel', { method: 'POST', body: JSON.stringify({ date: selectedDate, ...wxWindow() }) });
      if (!live) return;
      setWxChecking(false);
      if (!r.ok) { setWxErr(r.error); setWxPlan(null); setWxPlanKey(''); return; }
      setWxPlan(r.data.plan); setWxPlanKey(wxKey);
    }, 350);
    return () => { live = false; clearTimeout(t); setWxChecking(false); };
  }, [frostOpen, wxMode, wxKey, wxResult, wxBusy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!frostOpen || wxMode !== 'delay' || frostResult || frostBusy || !/^\d\d:\d\d$/.test(frostTime)) return;
    let live = true;
    const t = setTimeout(async () => {
      setFrostChecking(true); setFrostErr('');
      const r = await dfetch<{ plan: FrostPlan }>('/api/operator/frost-delay', { method: 'POST', body: JSON.stringify({ date: selectedDate, newStart: frostTime }) });
      if (!live) return;
      setFrostChecking(false);
      if (!r.ok) { setFrostErr(r.error); setFrostPlan(null); setFrostPlanKey(''); return; }
      setFrostPlan(r.data.plan); setFrostPlanKey(`${selectedDate}|${frostTime}`);
    }, 350);
    return () => { live = false; clearTimeout(t); setFrostChecking(false); };
  }, [frostOpen, wxMode, frostTime, selectedDate, frostResult, frostBusy]);
  const [walkInSlot, setWalkInSlot] = useState<TeeTime | null>(null);
  const [walkInLate, setWalkInLate] = useState(false);
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  // How many of each group are here (the card's "Here" picker); unset = the whole group.
  const [here, setHere] = useState<Record<string, number>>({});
  // SPLIT-1 (Cam 2026-11-02): "they all want to pay separately" — the group whose split box is open.
  // Cam 2026-11-04: the booked party size lives behind "Edit group", out of the checkout.
  const [editGroupId, setEditGroupId] = useState<string | null>(null);
  const [cardModalBooking, setCardModalBooking] = useState<Booking | null>(null);
  // Revamp 3 dead end 19: the players who showed, carried into the card form (no saved card, or a declined one).
  const [cardModalShowed, setCardModalShowed] = useState<number | undefined>(undefined);
  /** Open the card form for a group, asking first how many showed. */
  function openCardModal(b: Booking, reason: string, showed?: number) {
    const n = showed ?? askHeadcount(b);
    if (n === null) return;
    setCardModalShowed(n < b.players ? n : undefined);
    setCardModalReason(reason); setCardModalBooking(b);
  }
  const [cardModalReason, setCardModalReason] = useState('');
  // SD-10: failure is never emptiness, and no button stays stuck.
  const [sheetError, setSheetError] = useState('');
  const [slotBusy, setSlotBusy] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [emailVerified, setEmailVerified] = useState(true);
  const [onboardingStepNum, setOnboardingStepNum] = useState(3);
  const [stripeAccountActive, setStripeAccountActive] = useState(false);
  const [connectingStripe, setConnectingStripe] = useState(false);
  // AGREEMENT = GO-LIVE GATE (RUN_QUEUE)
  const [agreementAccepted, setAgreementAccepted] = useState(true); // assume yes until loaded — never flash a false "not accepted" prompt
  const [agreementLater, setAgreementLater] = useState(false); // the owner put the signing prompt off for this visit
  const [acceptingAgreement, setAcceptingAgreement] = useState(false);
  const [agreementChecked, setAgreementChecked] = useState(false);
  // AG-2: signed / total signable documents for the checklist count.
  const [agreementsCount, setAgreementsCount] = useState<{ signed: number; total: number } | null>(null);

  // SD-4: one wording for a check-in result, and it distinguishes a refund
  // that happened from one that failed — the service reports both now.
  function chargeOutcome(data: { totalCharged: number; feeRefunded?: boolean; feeRefundFailed?: boolean; feeRefundAmount?: number; alreadyPaid?: boolean }) {
    const charged = data.alreadyPaid ? 'Checked in — already paid, nothing charged' : `Checked in — charged $${(data.totalCharged / 100).toFixed(2)}`;
    if (data.feeRefundFailed) {
      toast(`${charged}. The $${((data.feeRefundAmount ?? 0) / 100).toFixed(2)} late-cancellation fee refund FAILED — issue it in Stripe.`, 'warn');
    } else if (data.feeRefunded) {
      toast(`${charged}, and refunded the $${((data.feeRefundAmount ?? 0) / 100).toFixed(2)} late-cancellation fee.`, 'ok');
    } else {
      toast(`${charged}.`, 'ok');
    }
  }

  // SD-5: no-show / still coming / paid at the counter — recorded on the
  // booking, each with a pending state and an explicit failure.
  // SD-5: partial party — ask how many showed before a check-in or a counter
  // payment; null = the counter cancelled the prompt.
  // Tee audit 14 (2026-11-02): the headcount is the "Here" picker on the group's card, set to the whole
  // group — a full group checks in with one tap; a short one is one pick, never a browser prompt.
  function askHeadcount(b: Booking): number | null {
    if (b.players <= 1) return b.players;
    const n = here[b.id] ?? b.players;
    return Number.isInteger(n) && n >= 1 && n <= b.players ? n : b.players;
  }

  // Cancel from the sheet (Cam 2026-10-08: "you have to be able to cancel someones
  // time from the sheet") — the same route, words and fee rules as Money → Cancellations.
  // COUNTER-MODE part 4b (Cam 2026-12-08, "Yes, manager PIN"): at a counter tablet that shows the tee sheet, cancel,
  // no-show, undo no-show and a round refund the PIN can't do itself ask a manager's PIN for exactly that booking first
  // (the server decides too). Email logins are unchanged.
  async function cancelGroup(b: Booking, waive: boolean, approval?: string) {
    const c = { golferName: b.golferName, paymentStatus: b.paymentStatus, cancellationFeeTotal: b.cancellationFeeTotal ?? 0, noShowAt: b.noShowAt, lateFeeOnCancel: b.lateFeeFrom === undefined ? undefined : b.lateFeeFrom !== null && Date.now() >= Date.parse(b.lateFeeFrom), hasCard: b.hasCard };
    if (!approval) {
      if (!confirm(cancelConfirmText(c, waive, mayDoOnSheet(access, 'booking.cancel', true)))) return;
      if (needsManagerPinFor(access, 'booking.cancel', waive)) { setPinAsk({ ask: { action: 'booking.cancel', bookingId: b.id, name: b.golferName, waiveFee: waive }, go: a => cancelGroup(b, waive, a) }); return; }
    }
    setRowBusy(b.id);
    try {
      const r = await dfetch<CancelResult>('/api/operator/bookings', { method: 'PATCH', body: JSON.stringify({ id: b.id, action: 'cancel', ...(waive ? { waiveFee: true } : {}), ...(approval ? { approval } : {}) }) });
      if (!r.ok) { toast(r.error, 'warn'); return; }
      const out = cancelResultText(c, waive, r.data ?? {});
      toast(out.text, out.tone);
      await loadTimes(selectedDate, true);
    } finally {
      setRowBusy(null);
    }
  }

  // RES-1: how many of this group showed a resident card. The route refuses a
  // paid, checked-in or member-rate group and says why.
  async function setResidents(b: Booking, n: number) {
    setRowBusy(b.id);
    try {
      const r = await dfetch<{ residentPlayers: number; totalAmount: number }>('/api/operator/bookings', { method: 'PATCH', body: JSON.stringify({ id: b.id, action: 'set_residents', residentPlayers: n }) });
      if (!r.ok) { toast(r.error, 'warn'); return; }
      toast(`${b.golferName}: ${n === 0 ? 'no residents' : `${n} at the resident rate`}${access.can('money.payments') ? ` — round now $${(r.data.totalAmount / 100).toFixed(2)}` : ''}.`, 'ok');
      await loadTimes(selectedDate, true);
    } finally {
      setRowBusy(null);
    }
  }

  // Revamp 3 dead end 19: staff change a group's party size at the counter.
  async function changePlayers(b: Booking, n: number) {
    setRowBusy(b.id);
    try {
      const r = await dfetch<{ totalAmount: number; feeRefundError?: string }>('/api/operator/bookings', { method: 'PATCH', body: JSON.stringify({ id: b.id, action: 'change_players', newPlayers: n }) });
      if (!r.ok) { toast(r.error, 'warn'); return; }
      toast(r.data.feeRefundError || `${b.golferName}: now ${n} player${n === 1 ? '' : 's'}${access.can('money.payments') ? ` — round $${(r.data.totalAmount / 100).toFixed(2)}` : ''}.`, r.data.feeRefundError ? 'warn' : 'ok');
      await loadTimes(selectedDate, true);
    } finally {
      setRowBusy(null);
    }
  }

  async function bookingLifecycle(b: Booking, action: 'no_show' | 'still_coming' | 'take_cash', cashCents?: number, cash?: { tenderedCents?: number }, approval?: string) {
    if (action !== 'take_cash' && !approval && needsManagerPinFor(access, 'booking.no_show')) {
      setPinAsk({ ask: { action: action === 'no_show' ? 'booking.no_show' : 'booking.still_coming', bookingId: b.id, name: b.golferName }, go: a => bookingLifecycle(b, action, undefined, undefined, a) });
      return;
    }
    let checkedInPlayers: number | undefined;
    if (action === 'take_cash') {
      const n = askHeadcount(b);
      if (n === null) return;
      checkedInPlayers = n < b.players ? n : undefined;
      // Cash at the counter collects no GreenReserve fee (Cam 2026-10-19, PAY-2),
      // so the counter takes only the course's share and no card is charged.
      const who = checkedInPlayers ?? b.players;
      // POS-1a: shop items on the booking are collected at the counter too (no
      // GreenReserve shop fee on a counter payment, like the booking fee in cash).
      // The card's own figure when it has one (PARTIAL-1: priced as the split the server makes).
      const owed = cashCents ?? (who < b.players ? partRound(b, who, false) : b.totalAmount - (b.accessFeeTotal ?? 0)) + (b.shopTotalCents ?? 0) + (b.shopTaxCents ?? 0);
      // CASH-1: a cash sale of the round, rung up like the register (receipt on the Pro shop page).
      // CHECKOUT-1: the card's cash step already shows the amount, the cash given and the change — no second question.
      if (!cash && !confirm(`Take $${(owed / 100).toFixed(2)} cash from ${b.golferName} for ${who} of ${b.players} player${b.players === 1 ? '' : 's'}? They’re checked in, and the sale goes on today’s register.`)) return;
    }
    setRowBusy(b.id);
    try {
      const r = await dfetch<{ fee?: string | null; totalCents?: number; cashTenderedCents?: number | null }>('/api/operator/bookings', { method: 'PATCH', body: JSON.stringify({ id: b.id, action, ...(checkedInPlayers ? { checkedInPlayers } : {}), ...(cash?.tenderedCents ? { cashTenderedCents: cash.tenderedCents } : {}), ...(approval ? { approval } : {}) }) });
      if (!r.ok) { toast(r.error, 'warn'); return; }
      if (r.data?.fee) toast(r.data.fee, 'warn');
      // The change the sale recorded (review 2026-11-06): the server's own total and tender, never the card's guess.
      const change = r.data?.cashTenderedCents != null && r.data.totalCents != null ? r.data.cashTenderedCents - r.data.totalCents : 0;
      toast(action === 'no_show' ? `${b.golferName} marked as a no-show.` : action === 'still_coming' ? `No-show undone — ${b.golferName}.` : `Cash taken — ${b.golferName} is checked in.${change > 0 ? ` Change $${(change / 100).toFixed(2)}.` : ''}`, 'ok');
      if (action === 'take_cash') { setCashGiven(c => { const n = { ...c }; delete n[b.id]; return n; }); }
      // The change due stays in the checked-in box, not only in the passing toast.
      if (action === 'take_cash') setJustDone({ bookingId: b.id, name: b.golferName, players: checkedInPlayers ?? b.players, how: change > 0 ? `Cash · change $${(change / 100).toFixed(2)}` : 'Cash' });
      await loadTimes(selectedDate, true);
    } finally {
      setRowBusy(null);
    }
  }

  // SP-B (Cam 2026-10-05: "push them to the pay link"): a no-card golfer pays
  // through their check-in link — round and booking fee together — instead of
  // at the counter. This (re)sends it.
  // PAY-1: 'sms' texts it to the golfer at the counter (Apple Pay / Google Pay
  // on their own phone); 'email' is the original.
  async function sendPayLink(b: Booking, via: 'sms' | 'email' = 'email', saidYes = false) {
    setRowBusy(b.id);
    const r = await dfetch<{ sentTo: string }>('/api/operator/bookings', { method: 'PATCH', body: JSON.stringify({ id: b.id, action: 'send_pay_link', via, ...(saidYes ? { smsConsent: 'verbal' } : {}) }) });
    setRowBusy(null);
    // SMS-1: the number never agreed to texts — ask them (the script), then send.
    if (!r.ok && r.status === 409 && r.error === SMS_NO_CONSENT_STAFF) { setTextAsk(b); setTextAskYes(false); return; }
    // DUPLICATE-GUARD: the same link went seconds ago (a double click, another desk) — said, not an error.
    if (!r.ok && r.code === 'just_sent') { setTextAsk(null); toast(r.error, 'warn'); return; }
    if (!r.ok) { toast(r.error); return; }
    setTextAsk(null);
    toast(via === 'sms'
      ? `Pay link texted to ${r.data.sentTo} — the sheet updates when they pay.`
      : `Pay link sent to ${r.data.sentTo}. They can check in and pay from their phone.`, 'ok');
  }

  async function checkInBooking(b: Booking, cardCents?: number) {
    // No saved card → the card modal. Keyed on the card itself, not paymentStatus:
    // the hourly cron flips a no-card booking to 'awaiting_checkin' when it sends
    // the pay link, which is before most golfers reach the counter.
    // Tee audit 17: a round paid ahead is never charged again (and a headcount changes nothing).
    const prepaid = b.paymentStatus === 'paid';
    if (!prepaid && (b.hasCard === false || b.paymentStatus === 'no_payment_method')) { openCardModal(b, ''); return; }
    // SD-5: partial party — the charge is prorated to who showed.
    const showed = prepaid ? b.players : askHeadcount(b);
    if (showed === null) return;
    const partial = showed < b.players ? showed : undefined;
    // POS-1a: shop items and their fee are never prorated — they ride whole.
    // The card's own figure when it has one (PARTIAL-1: priced as the split the server makes).
    const amount = cardCents ?? (partial ? partRound(b, partial, true) : b.totalAmount) + shopExtra(b);
    if (!confirm(prepaid
      ? `Check in ${b.golferName}? Their round is already paid — nothing is charged.`
      : `Check in ${b.golferName}${partial ? ` (${partial} of ${b.players} players)` : ''} and charge their card $${(amount / 100).toFixed(2)} for the round${(b.shopTotalCents ?? 0) > 0 ? ' and shop items' : ''}?`)) return;
    setCheckingInId(b.id);
    let res: Response; let data: Record<string, unknown> & { error?: string; totalCharged: number };
    try {
      res = await fetch('/api/operator/bookings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.id, action: 'checkin', ...(partial ? { checkedInPlayers: partial } : {}) }) });
      data = await res.json().catch(() => ({}));
    } catch {
      setCheckingInId(null);
      toast('Network error — the card may or may not have been charged. Refresh before trying again.');
      return;
    }
    setCheckingInId(null);
    if (!res.ok) {
      // SD-4: a declined card was a dead end — an alert, the row unchanged,
      // the reason written to the DB and shown only to the admin. The modal
      // that takes a fresh card already existed for no-card bookings; a
      // decline opens it as a retry, with the decline reason on it.
      if (res.status === 402) {
        // The headcount already given carries over: the card form charges the same players.
        openCardModal(b, data.error || 'The saved card was declined.', partial ?? b.players);
        loadTimes(selectedDate, true); // the row now carries the decline
        return;
      }
      toast(data.error || 'Check-in failed'); return;
    }
    chargeOutcome(data);
    setJustDone({ bookingId: b.id, name: b.golferName, players: partial ?? b.players, how: data.alreadyPaid ? 'Paid ahead' : `$${(data.totalCharged / 100).toFixed(2)} · card on file` });
    loadTimes(selectedDate, true);
  }

  async function checkInWithCard(b: Booking, paymentMethodId: string) {
    setCheckingInId(b.id);
    let res: Response; let data: Record<string, unknown> & { error?: string; totalCharged: number };
    try {
      res = await fetch('/api/operator/bookings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.id, action: 'checkin', paymentMethodId, ...(cardModalShowed ? { checkedInPlayers: cardModalShowed } : {}) }) });
      data = await res.json().catch(() => ({}));
    } catch {
      setCheckingInId(null);
      return 'Network error — the card may or may not have been charged. Refresh before trying again.';
    }
    setCheckingInId(null);
    if (!res.ok) {
      // A second decline: show the new reason where the first one was, and let
      // the row catch up.
      const msg = data.error || 'Check-in failed';
      setCardModalReason(msg); loadTimes(selectedDate, true);
      return msg;
    }
    chargeOutcome(data);
    setJustDone({ bookingId: b.id, name: b.golferName, players: cardModalShowed ?? b.players, how: `$${(data.totalCharged / 100).toFixed(2)} · new card` });
    setCardModalBooking(null); setCardModalReason(''); setCardModalShowed(undefined);
    loadTimes(selectedDate, true);
    return null;
  }

  // AN-1 (Cam 2026-10-01): the sheet carries ONE line of numbers — the day's
  // booked and checked-in groups. Every other figure lives on Analytics.
  // The rate ("18 holes · $70 +$10 cart") lives in the time's own panel, where
  // staff need it at the counter — not in the header (Cam 2026-10-19).
  // DENSE-4b (Cam 2026-10-27, "yes to all four numbers"): the day strip — players
  // booked of the spots offered and players checked in from the sheet's own
  // bookings; Paid / Not paid yet from /api/operator/sheet-money (the figures Home
  // and Analytics show), only for logins with money.payments.
  const livePlayers = teeTimes.reduce((s, t) => s + (t.bookings?.filter(b => b.status !== 'cancelled').reduce((n, b) => n + b.players, 0) ?? 0), 0);
  // ACC-1: the same players-of-spots rule as Home, the Calendar and Analytics (lib/day-fill).
  const spotsOffered = teeTimes.reduce((s, t) => s + timeSpots(t, livePlayersOf(t.bookings)), 0);
  // SHEET-3: groups booked on the day (was the footer under the sheet).
  const dayGroups = teeTimes.reduce((n, x) => n + (x.bookings?.length ?? 0), 0);
  // Cam 2026-11-06 ("36 groups and 57 tee times doesn't make sense"): how many of the day's times have anyone on them.
  const timesBooked = teeTimes.filter(x => x.status !== 'blocked' && (x.bookings?.length ?? 0) > 0).length;
  const checkedInPlayers = teeTimes.reduce((s, t) => s + (t.bookings?.filter(b => b.status === 'completed').reduce((n, b) => n + (b.checkedInPlayers ?? b.players), 0) ?? 0), 0);
  const [dayMoney, setDayMoney] = useState<{ date: string; paidCents: number; paidGroups: number; outstandingCents: number; outstandingGroups: number; lateGroups: number; refundedGroups?: number } | null>(null);
  const canSeeMoney = access.can('money.payments');
  // AUDIT-1 (database audit): the sheet re-reads every 30s and each read is a new array, so the
  // strip re-ran the day's analytics each time. It now asks only when a group's money changed.
  // (Plus a 5-minute tick: a group passing its time moves from "upcoming" to "late" with no booking change.)
  const moneyKey = Math.floor(Date.now() / 300_000) + '#' + teeTimes.map(t => `${t.id}:${(t.bookings ?? []).map(b => `${b.id}.${b.status}.${b.paymentStatus}.${b.totalAmount}.${b.players}.${b.noShowAt ?? ''}`).join(',')}`).join('|');
  // SHELL-SPEED (Cam 2026-11-30): the day's money is read by date alone (the route never needs the sheet's rows), so
  // it goes out WITH the tee times instead of after them, and again only when a group's money then changes. When to
  // read, and which answer to show (the newest only), is decided in components/dashboard/day-money-reads (tested).
  const moneyReads = useRef(initialMoneyReads());
  const timesDate = useRef('');                     // the day the rows on screen belong to
  const keyNow = useRef(moneyKey); keyNow.current = moneyKey;
  const [rowsVersion, setRowsVersion] = useState(0); // every time rows land (first load, 30-second re-read, Retry)
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const sendMoneyRead = useCallback((seq: number, date: string) => {
    dfetch<{ date: string; paidCents: number; paidGroups: number; outstandingCents: number; outstandingGroups: number; lateGroups: number; refundedGroups?: number }>(`/api/operator/sheet-money?date=${date}`)
      .then(r => {
        if (!mounted.current) return;
        if (onAnswer(moneyReads.current, seq, r.ok, timesDate.current === date ? keyNow.current : null)) setDayMoney(r.ok ? r.data : null);
      });
  }, []);
  useEffect(() => {
    if (!canSeeMoney) { moneyReads.current.seq += 1; moneyReads.current.waiting = false; setDayMoney(null); return; }
    sendMoneyRead(onDayPicked(moneyReads.current, selectedDate, timesDate.current === selectedDate ? moneyKey : null), selectedDate);
  }, [canSeeMoney, selectedDate, sendMoneyRead]);
  useEffect(() => {
    if (!canSeeMoney) return;
    const seq = onRows(moneyReads.current, timesDate.current, moneyKey);
    if (seq) sendMoneyRead(seq, moneyReads.current.date);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- moneyKey stands for teeTimes' money state; rowsVersion for each landing
  }, [moneyKey, rowsVersion]);

  // quiet: the background re-read (dead end 17) — no spinner, and a failed read keeps the sheet as it was.
  const loadTimes = useCallback(async (date: string, quiet = false) => {
    if (!quiet) setLoading(true);
    const r = await dfetch<TeeTime[]>(`/api/operator/tee-times?date=${date}&withBookings=1`);
    if (r.status === 401) { setLoading(false); toast('Your session ended — sign in again.', 'warn'); router.push(await signInPath()); return; }
    if (!r.ok) { if (quiet) return; setTeeTimes([]); setSheetError(r.error); }
    // FLOW-1 fix: the API sends greenFeeCents / cartFeeCents (the columns moved
    // to cents); the sheet, the walk-in total and the revenue line all read
    // dollars, so every price rendered as a bare "$" and every total as NaN.
    else {
      type Raw = TeeTime & { greenFeeCents?: number; cartFeeCents?: number };
      const rows = (Array.isArray(r.data) ? r.data : []) as Raw[];
      timesDate.current = date;
      setTeeTimes(rows.map(tt => ({
        ...tt,
        greenFee: typeof tt.greenFeeCents === 'number' ? tt.greenFeeCents / 100 : (tt.greenFee ?? 0),
        cartFee: typeof tt.cartFeeCents === 'number' ? tt.cartFeeCents / 100 : (tt.cartFee ?? 0),
      })));
      setRowsVersion(v => v + 1);
      setSheetError('');
    }
    setLoading(false);
  }, [router]);

  // Fresh unless it is the page's first read (shared with the sidebar's): after Connect Stripe, on focus and on Retry
  // the answer must be from after the change.
  const loadCourseStatus = useCallback((fresh: boolean = true) => {
    // An error body has no `active`, so it used to read as "draft" and put the
    // "your course isn't live" banner on a live course. Keep what we had.
    // SHELL-SPEED: shared with the sidebar's read of the course when both ask at once (one request, not two).
    sharedRead<Record<string, any>>('/api/operator/courses', { fresh }).then(({ data: c }) => { // eslint-disable-line @typescript-eslint/no-explicit-any -- the same untyped body as before
      // Review (admin-UX): say when the status could not be read rather than
      // silently keeping a possibly stale live/draft/Stripe state.
      if (!c) { setStatusError(true); return; }
      setStatusError(false);
      if (c?.name) setCourseName(c.name);
      if (c?.timezone && c.timezone !== DEFAULT_TZ) {
        // SD-3: re-seed the selected day on the course's clock (once, on load).
        setCourseTz(c.timezone);
        if (!urlDateRef.current) setSelectedDate(prev => prev === todayFallback() ? todayIn(c.timezone) : prev);
      }
      setCourseArchived(!!c?.archivedAt);
      setCourseDraft(!c?.active || c?.liveStatus !== 'live');
      setPageApprovalStatus(c?.pageApprovalStatus === 'approved' || c?.pageApprovalStatus === 'changes_requested' ? c.pageApprovalStatus : 'none');
      setStripeAccountActive(!!c?.stripeAccountActive);
      if (c?.conditions) { setConditions(c.conditions); setConditionsInput(c.conditions); }
    }).catch(() => setStatusError(true));
  }, []);

  async function connectStripeFromChecklist() {
    setConnectingStripe(true);
    try {
      const r = await dfetch<{ url?: string; connected?: boolean }>('/api/operator/stripe/connect?from=dashboard');
      if (!r.ok) { toast(r.error); return; }
      if (r.data?.url) { window.location.href = r.data.url; return; }
      if (r.data?.connected) { toast('Stripe is already connected.', 'ok'); loadCourseStatus(true); return; }
      toast('Stripe did not return a setup link — try again in a minute.');
    } finally {
      setConnectingStripe(false);
    }
  }

  async function acceptAgreement() {
    setAcceptingAgreement(true);
    try {
      const r = await dfetch('/api/operator/agreement', { method: 'POST' });
      if (r.ok) setAgreementAccepted(true);
      else toast(r.error);
    } finally {
      setAcceptingAgreement(false);
    }
  }

  async function viewOwnPreview() {
    const r = await dfetch<{ url?: string }>('/api/operator/preview-link');
    if (!r.ok) { toast(r.error); return; }
    if (r.data?.url) window.open(r.data.url, '_blank', 'noopener,noreferrer');
    else toast('No preview link came back — try again.');
  }

  // Cam 2026-11-06 ("this just doesn't make sense"): one line, "Who can book the N open seats" — Anyone · Counter
  // only (hidden online, ADDTIME-1) · No one (blocked). Groups already booked are never touched by any of them.
  // SD-10: every write is checked, and the row stays busy until the sheet has re-read it.
  type SeatAccess = 'anyone' | 'counter' | 'none';
  const seatAccessOf = (tt: TeeTime): SeatAccess => tt.status === 'blocked' ? 'none' : tt.staffOnly ? 'counter' : 'anyone';
  // SEATS-1: close or reopen open seats (the route re-checks who's booked).
  async function setSeatsClosed(tt: TeeTime, n: number) {
    setSlotBusy(tt.id);
    try {
      const r = await dfetch('/api/operator/tee-times', { method: 'PATCH', body: JSON.stringify({ id: tt.id, seatsClosed: n }) });
      if (!r.ok) toast(r.error);
    } finally {
      await loadTimes(selectedDate, true); // quiet: the sheet stays where staff scrolled
      setSlotBusy(null);
    }
  }
  async function setSeatAccess(tt: TeeTime, to: SeatAccess) {
    if (seatAccessOf(tt) === to) return;
    setSlotBusy(tt.id);
    try {
      const patch = (body: Record<string, unknown>) => dfetch('/api/operator/tee-times', { method: 'PATCH', body: JSON.stringify({ id: tt.id, ...body }) });
      if (to === 'none') {
        const r = await patch({ status: 'blocked' });
        if (!r.ok) { toast(r.error); return; }
      } else {
        if (tt.status === 'blocked') { const r = await patch({ status: 'available' }); if (!r.ok) { toast(r.error); return; } }
        if (!!tt.staffOnly !== (to === 'counter')) { const r = await patch({ staffOnly: to === 'counter' }); if (!r.ok) { toast(r.error); return; } }
      }
      toast(to === 'none' ? 'Closed to new bookings.' : to === 'counter' ? 'Counter only — hidden online.' : 'Open to everyone.', 'ok');
    } finally {
      await loadTimes(selectedDate, true);
      setSlotBusy(null);
    }
  }
  async function deleteTime(tt: TeeTime) {
    if (!confirm('Delete this tee time?')) return;
    setSlotBusy(tt.id);
    const r = await dfetch('/api/operator/tee-times', { method: 'DELETE', body: JSON.stringify({ id: tt.id }) });
    if (!r.ok) toast(r.error);
    await loadTimes(selectedDate, true);
    setSlotBusy(null);
  }

  async function approvePage() {
    setApprovingPage(true); setApproveError('');
    try {
      const res = await fetch('/api/operator/approve-page', { method: 'POST' });
      if (res.ok) { setPageApprovalStatus('approved'); }
      else { const d = await res.json().catch(() => ({})); setApproveError(d.error || 'Could not submit approval.'); }
    } catch { setApproveError('Could not submit approval — try again.'); }
    setApprovingPage(false);
  }

  function toggleChangeCategory(key: string) {
    setChangesChecked(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  async function submitChanges() {
    if (changesChecked.size === 0) return;
    const items = Array.from(changesChecked).map(category => ({
      category, detail: (changesDetails[category] || '').trim(),
    }));
    setSendingChanges(true); setChangesError('');
    try {
      const res = await fetch('/api/operator/request-changes', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }),
      });
      if (res.ok) {
        setPageApprovalStatus('changes_requested'); setShowChangesModal(false);
        setChangesChecked(new Set()); setChangesDetails({});
        setChangesConfirmMsg("Got it — we'll make the changes and send you an updated preview.");
      }
      else { const d = await res.json().catch(() => ({})); setChangesError(d.error || 'Could not send.'); }
    } catch { setChangesError('Could not send — try again.'); }
    setSendingChanges(false);
  }

  useEffect(() => {
    fetch('/api/operator/profile').then(r => r.ok ? r.json() : null).then(p => {
      if (!p) { setStatusError(true); return; } // could not load — never guess at a redirect from an error body
      if (!p.emailVerified) { router.push('/dashboard/verify'); return; }
      // Onboarding v2 (behind SETUP_V2_ON; /api/operator/profile's setupLanding, lib/setup-landing): a v2 course not
      // yet live goes to the setup frame; a v2 course past it stays here whatever onboardingStep says.
      if (p.setupLanding === 'setup') { router.push('/dashboard/setup'); return; }
      if (p.onboardingStep < 3 && p.setupLanding !== 'dashboard') { router.push('/dashboard/onboarding'); return; }
      setEmailVerified(!!p.emailVerified);
      setOnboardingStepNum(p.onboardingStep);
    }).catch(() => setStatusError(true));
    loadCourseStatus(false);
    fetch('/api/operator/agreement').then(r => r.ok ? r.json() : null).then(d => {
      setAgreementAccepted(!!d?.agreement);
      setAgreementChecked(true);
    }).catch(() => setAgreementChecked(true));
    sharedRead<{ status?: { signed: number; total: number } }>('/api/operator/sign?status=1').then(({ data: d }) => {
      if (d?.status) setAgreementsCount({ signed: d.status.signed, total: d.status.total });
    }).catch(() => { /* the count is a label on the setup checklist only; the checklist reads "Review & sign" without it */ });
    // Admin can flip a course live while this tab sits open in the
    // background — refresh live/draft status when the operator tabs back in
    // instead of showing whatever was true at page load.
    const onFocus = () => loadCourseStatus(true);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [router, loadCourseStatus]);

  useEffect(() => { loadTimes(selectedDate); }, [selectedDate, loadTimes]);
  useEffect(() => { if (searchParams.get('tab') === 'analytics') router.replace('/dashboard/analytics'); }, [searchParams, router]);
  // DASH-C search: a result opens the sheet on its day, filtered to the golfer.
  useEffect(() => {
    const d = searchParams.get('date');
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) { urlDateRef.current = d; setSelectedDate(d); }
    const q = searchParams.get('q');
    if (q) setSearch(q.slice(0, 80));
    // Home audit: ?tt=<tee time> (Home's times and late groups) opens that time's card once the sheet has it.
    const tt = searchParams.get('tt');
    if (tt && /^[A-Za-z0-9_-]{8,40}$/.test(tt)) pendingTtRef.current = tt;
  }, [searchParams]);
  useEffect(() => {
    const tt = pendingTtRef.current;
    if (tt && teeTimes.some(t => t.id === tt)) { pendingTtRef.current = null; setPanelId(tt); }
  }, [teeTimes]);

  async function saveConditions() {
    setSavingConditions(true);
    const r = await dfetch('/api/operator/conditions', { method: 'PATCH', body: JSON.stringify({ conditions: conditionsInput }) });
    setSavingConditions(false);
    if (!r.ok) { toast(r.error); alertFb.fail(); return; } // the modal stays open with the text intact
    // SAVE-1: the check pops in the button and the pop-up closes after it; everything after runs as before.
    setConditions(conditionsInput); alertFb.ok(() => setShowConditions(false));
    // Cam 2026-10-19: the alert can also go to everyone booked today, through
    // the same Message golfers route (its own permission check and send log).
    if (alertEmail && conditionsInput.trim()) {
      setAlertEmail(false);
      const m = await dfetch<{ sentEmail: number; unreachable: number; failed: { name: string; error: string }[] }>('/api/operator/golfer-messages', { method: 'POST', body: JSON.stringify({ date: today(), body: `Course notice: ${conditionsInput.trim()}`, sms: false }) });
      if (!m.ok) { toast(`Course alert saved, but the email to today’s golfers did not send — ${m.error}`); return; }
      // The route answers 200 even when some emails failed — never toast a partial send as success.
      const d = m.data;
      if (!d || !Array.isArray(d.failed) || d.failed.length) {
        toast(`Course alert saved. Emailed ${d?.sentEmail ?? 0}; ${d?.failed?.length ?? 'some'} didn’t go through${d?.failed?.[0] ? ` — ${d.failed[0].name}: ${d.failed[0].error}` : ''}. Open Message today’s golfers to see who.`);
        return;
      }
      toast(`Course alert saved and emailed to ${d.sentEmail} golfer${d.sentEmail === 1 ? '' : 's'} booked today${d.unreachable ? ` (${d.unreachable} with no email on file)` : ''}.`, 'ok');
      return;
    }
    toast(conditionsInput.trim() ? 'Course alert saved — golfers see it on your page.' : 'Course alert cleared.', 'ok');
  }

  // Re-read the clock every minute so the Now line moves and gone times drop to the bottom on their own.
  const [, setClockTick] = useState(0);
  useEffect(() => { const i = setInterval(() => setClockTick(t => t + 1), 60_000); return () => clearInterval(i); }, []);
  // Revamp 3 dead end 17: two counters see the same sheet — it re-reads its bookings every
  // 30 seconds while the tab is in front, and as soon as it comes back to the front. Never
  // mid-action: a check-in, a row being changed or a modal open waits for the next round.
  const busyRef = useRef(false);
  busyRef.current = !!(checkingInId || rowBusy || cardModalBooking || moveTarget);
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible' && !busyRef.current) loadTimes(selectedDate, true); };
    const i = setInterval(tick, 30_000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(i); document.removeEventListener('visibilitychange', tick); };
  }, [loadTimes, selectedDate]);
  const nowHM = clockIn(courseTz); // SD-3: the course's clock, not the browser's
  const onCourseNow = onCourse(teeTimes, today(), nowHM);
  // B-8: a group is late when its tee time went off 10+ minutes ago today and
  // nobody in it is checked in. Read straight off the sheet already loaded.
  const nowMin = Number(nowHM.slice(0, 2)) * 60 + Number(nowHM.slice(3, 5)); // the course's clock, like nowHM
  const lateGroups = selectedDate === today()
    ? teeTimes.flatMap(tt => {
        const [h, m] = tt.time.split(':').map(Number);
        const ago = nowMin - (h * 60 + m);
        if (tt.status === 'blocked' || ago < 10) return [];
        return (tt.bookings ?? [])
          .filter(b => b.status === 'confirmed' && !b.noShowAt)
          .map(b => ({ tt, b, ago }));
      })
    : [];
  const nextUpId = selectedDate === today()
    ? (teeTimes.find(t => t.time >= nowHM && t.status !== 'blocked')?.id ?? null)
    : null;

  const q = search.trim().toLowerCase();
  const visibleTimes = q
    ? teeTimes.filter(t => t.bookings?.some(b => b.golferName.toLowerCase().includes(q) || b.golferEmail.toLowerCase().includes(q)))
    : teeTimes;

  useEffect(() => { setPanelId(null); }, [selectedDate]);
  useEffect(() => {
    // Esc closes the panel — not while a dialog opened from it is on top.
    if (!panelId || moveTarget || walkInSlot || cardModalBooking) return;
    const esc = (e: KeyboardEvent) => { if (e.defaultPrevented) return; if (e.key === 'Escape' && !document.querySelector('[data-checkout-screen]')) setPanelId(null); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [panelId, moveTarget, walkInSlot, cardModalBooking]);
  const panelSlot = panelId ? teeTimes.find(t => t.id === panelId) ?? null : null;
  // One group in the time's card (TT-CARD, Cam 2026-10-19 "do your idea"):
  // who, how many, where the money stands, then the actions in one line —
  // the main one first, the rest as plain links, cancel last.
  const groupRow = (b: Booking, tt: TeeTime) => {
    const bStatus = getBookingStatus(b.status, b.paymentStatus);
    const declined = b.status === 'confirmed' && !!b.checkInFailReason;
    const late = b.status === 'confirmed' && !b.noShowAt && (selectedDate < today() || (selectedDate === today() && tt.time < nowHM));
    const teedOff = selectedDate < today() || (selectedDate === today() && tt.time <= nowHM);
    // Tee audit 26: "Mark no-show" waits 10 minutes past the time, as the late bar does — a group still
    // walking to the tee isn't one stray tap from a no-show.
    const mins = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
    const noShowReady = late && (selectedDate < today() || mins(nowHM) - mins(tt.time) >= 10);
    const link = 'text-[13px] font-medium text-ink-soft hover:text-ink disabled:opacity-50';
    // DASH-D till (Cam 2026-11-01, "more POS like"): one big pay button, the other ways to pay
    // as a grid under it, the rest as quiet links. Every button and condition is the one the
    // card had before — only the layout changed.
    const tile = 'px-3 min-h-[44px] rounded-[7px] bg-white border border-line text-[13px] font-medium text-ink hover:bg-paper disabled:opacity-50 transition-colors';
    const herePlayers = Math.min(here[b.id] ?? b.players, b.players);
    const prepaid = b.paymentStatus === 'paid';
    // PARTIAL-1 (Cam 2026-11-04): checking in some of the group splits the rest off, still booked — priced as the server
    // splits it (lib/split-booking splitShares). A group that can't be split is charged for who's here (SD-5).
    const splitSrc = { players: b.players, greenFeeTotal: b.greenFeeTotal ?? (b.totalAmount - (b.accessFeeTotal ?? 0)), cartFeeTotal: b.cartFeeTotal ?? 0, rangeBallsTotal: b.rangeBallsTotal ?? 0, accessFeeTotal: b.accessFeeTotal ?? 0, totalAmount: b.totalAmount, residentPlayers: b.residentPlayers ?? 0, residentRateCents: b.residentRateCents ?? null, memberRateCents: b.memberRateCents ?? null, memberCartCents: b.memberCartCents ?? null, cartRiders: b.cartRiders ?? null, cartUnitCents: b.cartUnitCents ?? null };
    const keepsRest = herePlayers < b.players && b.appliedRate !== 'pack' && !tt.event && !b.roundPaid && !b.shopLocked && !b.noShowAt;
    const restSplit = keepsRest ? splitShares(splitSrc, b.players - herePlayers, { greenFeeCents: Math.round(tt.greenFee * 100), cartFeeCents: Math.round(tt.cartFee * 100) }) : null;
    // The amounts the existing confirms quote: the card (round + booking fee for who's here, shop items whole)…
    const cardDue = (restSplit ? restSplit.keep.totalAmount : herePlayers < b.players ? partRound(b, herePlayers, true) : b.totalAmount) + shopExtra(b);
    // …and cash (no GreenReserve fee on a counter payment — PAY-2).
    const cashDue = (restSplit ? restSplit.keep.totalAmount - restSplit.keep.accessFeeTotal : herePlayers < b.players ? partRound(b, herePlayers, false) : b.totalAmount - (b.accessFeeTotal ?? 0)) + (b.shopTotalCents ?? 0) + (b.shopTaxCents ?? 0);
    const parentGroup = b.splitFromId ? tt.bookings?.find(p => p.id === b.splitFromId) : undefined;
    const partsOff = (tt.bookings ?? []).filter(c => c.splitFromId === b.id);
    const groupOf = partsOff.reduce((n, c) => n + c.players, b.players);
    const showMoney = access.can('money.payments');
    // STRESS-1110 (Cam 2026-11-10, "show what this group owes"): whoever can take the payment sees what this group owes,
    // the cash due and the change; what was already paid (and day totals) stays behind money.payments.
    const seesDue = showMoney || access.can('sheet.counter_payment') || access.can('sheet.checkin');
    // A group checked in short (only some showed) paid for those players only — show that, not the booked total.
    const partlyPlayed = b.status === 'completed' && b.checkedInPlayers != null && b.checkedInPlayers < b.players;
    const paidShownCents = partlyPlayed
      ? (b.paidOffline ? partRound(b, b.checkedInPlayers!, false) + (b.shopTotalCents ?? 0) + (b.shopTaxCents ?? 0) : partRound(b, b.checkedInPlayers!, true) + shopExtra(b))
      // Cash collects no GreenReserve fee (PAY-2) — a group paid at the counter shows what the counter took.
      : b.paidOffline ? (b.totalAmount ?? 0) - (b.accessFeeTotal ?? 0) + (b.shopTotalCents ?? 0) + (b.shopTaxCents ?? 0)
      : (b.totalAmount ?? 0) + shopExtra(b);
    const unpaid = b.status === 'confirmed' && b.paymentStatus !== 'paid' && b.paymentStatus !== 'paid_offline' && b.paymentStatus !== 'on_account';
    const canCash = b.status === 'confirmed' && b.paymentStatus !== 'manual' && b.paymentStatus !== 'paid' && b.paymentStatus !== 'paid_offline' && access.can('sheet.counter_payment');
    const canAccount = b.status === 'confirmed' && !b.noShowAt && !b.roundPaid && b.paymentStatus !== 'paid' && b.paymentStatus !== 'paid_offline' && hasAccounts && access.can('sheet.counter_payment');
    const canReader = b.status === 'confirmed' && b.paymentStatus !== 'paid' && b.paymentStatus !== 'paid_offline' && hasReader && selectedDate === today() && access.can('sheet.checkin') && access.can('shop.sell');
    // Cam 2026-11-04 ("no option to send it to the card reader"): the reader is always on the card for a group
    // that still pays — usable, or saying why not (none connected, or not this group's day yet).
    const readerWanted = b.status === 'confirmed' && b.paymentStatus !== 'paid' && b.paymentStatus !== 'paid_offline' && b.paymentStatus !== 'on_account' && !b.noShowAt && access.can('sheet.checkin') && access.can('shop.sell');
    // No reader at all → say so on any day it could pay (owners get the link to connect one); a reader but not its day → "on the day".
    const readerWhyNot = canReader || !readerWanted || selectedDate < today() ? null : !hasReader ? 'none' : 'day';
    const canSizeGroup = b.status === 'confirmed' && !b.noShowAt && !b.paidOffline && !b.roundPaid && !b.shopLocked && b.paymentStatus !== 'paid' && b.paymentStatus !== 'cancellation_fee_charged' && access.can('sheet.counter_payment');
    // A declined card can be sent a pay link too (the route allows it; Home and Money already offer it).
    const canTextLink = b.status === 'confirmed' && (b.hasCard === false || !!b.checkInFailReason) && access.can('sheet.checkin') && b.hasPhone && selectedDate <= today();
    const canEmailLink = b.status === 'confirmed' && (b.hasCard === false || !!b.checkInFailReason) && b.paymentStatus !== 'manual' && access.can('sheet.checkin') && !b.golferEmail.endsWith('@noemail.greenreserve.app') && selectedDate <= today();
    // In the check-in steps — only while the group still has something to do (it closes itself once paid).
    const inFlow = flow?.id === b.id && b.status === 'confirmed' && unpaid && !prepaid;
    // Edit group (Cam 2026-11-08: one menu): each item keeps exactly its old permission and condition.
    const canMove = ((b.status === 'confirmed' && !b.noShowAt) || (b.status === 'completed' && selectedDate >= today())) && access.can('sheet.move');
    const canResidents = b.status === 'confirmed' && tt.residentRateCents != null && !b.noShowAt && !b.paidOffline && !b.roundPaid && !b.shopLocked && b.paymentStatus !== 'paid'
      && (!b.appliedRate || b.appliedRate === 'standard' || b.appliedRate === 'resident') && access.can('sheet.counter_payment');
    // Part 4b: at a counter these may also be done with a manager's PIN (mayDoOnSheet).
    const canCancel = b.status === 'confirmed' && !teedOff && mayDoOnSheet(access, 'booking.cancel');
    const canRemove = b.status === 'confirmed' && teedOff && mayDoOnSheet(access, 'booking.cancel', true);
    // Part 4b: refund a round paid by card from the tee sheet — only at a counter tablet (email logins refund on Money).
    const canRefundHere = !!access.counter && b.paymentStatus === 'paid' && mayDoOnSheet(access, 'booking.refund_round');
    // When a fee could be kept and this login may waive it, Edit group offers both cancels (each confirms once).
    const canWaive = mayDoOnSheet(access, 'booking.cancel', true) && ((b.cancellationFeeTotal ?? 0) > 0 || !!b.noShowAt);
    const editRow = 'w-full flex items-center justify-between gap-3 py-2.5 text-left text-[14px] text-ink hover:text-ink-soft disabled:opacity-50';
    const bookedHow = `${b.source === 'phone' ? 'Phone booking' : b.source === 'walk_in' ? 'Walk-in' : 'Booked online'} · ${b.hasCard ? 'card saved' : 'no card saved'}`;
    // SPLIT-1: the route re-checks all of this (lib/split-booking splitRefusal); this only hides the door.
    return (
      <li key={b.id} className={(justCheckedIn.has(b.id) ? 'sig-lit ' : '') + 'py-4 ' + (declined ? 'pl-3 shadow-[inset_3px_0_0_var(--color-bad)]' : '')}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[15px] text-ink">
              {/* The golfer record (Cam 2026-10-29), opened by this booking — the key never reaches the page. */}
              <Link href={`/dashboard/golfers/b:${b.id}`} onClick={e => e.stopPropagation()} className="font-semibold hover:underline">{b.golferName}</Link>
              <span className="text-ink-muted"> · {b.players} player{b.players !== 1 ? 's' : ''}</span>
              {(b.residentPlayers ?? 0) > 0 && <span className="text-ink-muted"> · {b.residentPlayers} resident{b.residentPlayers === 1 ? '' : 's'}</span>}
              {(b.source === 'walk_in' || b.source === 'phone') && !parentGroup && !(b.status === 'confirmed' && !b.noShowAt && !declined && unpaid) && <span className="text-ink-muted"> · {b.source === 'phone' ? 'Phone' : 'Walk-in'}</span>}
              {parentGroup && !b.golferName.startsWith(parentGroup.golferName) && <span className="text-ink-muted"> · with {parentGroup.golferName}</span>}
              {b.status === 'completed' && partsOff.length > 0 && <span className="text-ink-muted"> · {b.players} of {groupOf} checked in</span>}
            </p>
            {/* Cam 2026-11-08: how they booked and whether a card is saved, then the contact — the money state is the steps below. */}
            {b.status === 'confirmed' && !b.noShowAt && !declined && unpaid && (
              <p className="text-[12.5px] text-ink-muted truncate">
                {bookedHow}
                {access.can('sheet.golfer_contact') && (b.golferPhone || !b.golferEmail.endsWith('@noemail.greenreserve.app')) ? ` · ${b.golferPhone || b.golferEmail}` : ''}
              </p>
            )}
            {!(b.status === 'confirmed' && !b.noShowAt && !declined && unpaid) && access.can('sheet.golfer_contact') && <p className="text-[12.5px] text-ink-muted truncate">{b.golferEmail.endsWith('@noemail.greenreserve.app') ? (b.golferPhone || 'No contact on file') : b.golferEmail}</p>}
            {/* Staff notes on this golfer or this booking (dead end 25). */}
            {(b.notes?.length ?? 0) > 0 && <p className="text-[12.5px] text-ink mt-0.5">{b.notes!.join(' · ')}</p>}
          </div>
          {showMoney && !(unpaid && !b.noShowAt) && <span className="shrink-0 text-[14px] font-semibold text-ink tabular-nums">${(paidShownCents / 100).toFixed(2)}</span>}
          {seesDue && unpaid && !b.noShowAt && !inFlow && <span className="shrink-0 text-[14px] font-semibold text-ink tabular-nums">${(cashDue / 100).toFixed(2)}</span>}
        </div>
        {/* Only what isn't plain "booked, not paid": a no-show, a declined card, paid ahead, checked in, on account. */}
        {(b.noShowAt || declined || !unpaid || b.status !== 'confirmed') && (
          <p className="mt-1 flex items-baseline gap-1.5 text-[13px] text-ink">
            {b.noShowAt && b.status === 'confirmed'
              ? <><StatusDot status="bad" /><span>No-show</span></>
              : declined
                ? <><StatusDot status="bad" /><span>Card declined<span className="text-ink-muted"> · {b.checkInFailReason}</span></span></>
                : <><StatusDot {...statusDot(bStatus.tone)} /><span className={b.status === 'completed' ? 'sig-in' + (justCheckedIn.has(b.id) ? ' sig-turn' : '') : undefined}>{b.paymentStatus === 'on_account' && b.accountName ? `Checked In · on ${b.accountName}’s account` : bStatus.label}{partlyPlayed && <span className="text-ink-muted"> · {b.checkedInPlayers} of {b.players} played</span>}</span></>}
          </p>
        )}

        {(() => {
          // CHECKIN-1 (Cam 2026-11-08: "it should go in order: how many people are here to check in, are they adding
          // anything else with their order, how are they paying, confirmation"). One button opens the steps; each step
          // is one question. Every way to pay keeps exactly its old permission and condition and charges exactly what
          // the server charges (cardDue / cashDue — unchanged). The round's price is shown without GreenReserve's
          // booking fee; the fee appears only on the card rows, where it is charged (cash carries none — PAY-2).
          const cardOk = b.status !== 'completed' && b.status !== 'cancelled' && access.can('sheet.checkin');
          // CASH-OFF-WORDS (Cam 2026-12-11): no Cash tile, keypad or "Take cash" when the course doesn't take cash.
          const cashOk = access.takesCash && (canCash || (b.status === 'confirmed' && b.paymentStatus === 'manual' && access.can('sheet.counter_payment')));
          const noCard = b.hasCard === false || b.paymentStatus === 'no_payment_method';
          const anyWay = cardOk || cashOk || canReader || canTextLink || canEmailLink || canAccount;
          const rest = b.players - herePlayers;
          // A no-show can still be checked in and paid (the server clears it), as before.
          const canCheckIn = b.status === 'confirmed' && (prepaid ? cardOk : anyWay && unpaid);
          const step = inFlow ? flow!.step : 0;
          const go = (s: 1 | 2 | 3) => setFlow({ id: b.id, step: s });
          const start = () => prepaid ? checkInBooking(b, cardDue) : go(b.players > 1 ? 1 : b.checkInFailReason ? 3 : 2);
          const shopEditable = b.status === 'confirmed' && !b.paidOffline && !b.shopLocked && !(b.roundPaid && (b.paymentStatus === 'paid' || b.paymentStatus === 'refunded'));
          const givenRaw = Number(cashGiven[b.id] || 0);
          const garbled = !Number.isFinite(givenRaw);
          const givenCents = garbled ? 0 : Math.round(givenRaw * 100);
          // The bills they'd hand over: the next $20, $50 and $100 above what's owed.
          const quick = [...new Set([2000, 5000, 10000].map(u => Math.ceil((cashDue + 1) / u) * u))].sort((x, y) => x - y);
          const takeCash = (tendered?: number) => bookingLifecycle(b, 'take_cash', cashDue, { tenderedCents: tendered && tendered > cashDue ? tendered : undefined });
          const next = 'w-full min-h-[48px] rounded-[7px] bg-pine hover:bg-pine-hover text-white text-[15px] font-semibold disabled:opacity-50';
          // CHECKOUT-FS: the full screen's own state — paid (its finish screen takes over), a payment or send in flight
          // (Exit and Esc wait), the card amount when a card tender is picked, cash short, and the reader to send to.
          const finished = justDone?.bookingId === b.id;
          const payBusy = checkingInId === b.id || rowBusy === b.id || readerBusy || accountBusy || (onReader?.bookingId === b.id && onReader.state === 'waiting');
          const cardTender = tender === 'saved' || tender === 'typed' || tender === 'reader';
          const cashShort = givenCents > 0 && givenCents < cashDue;
          const restNote = restSplit ? `The other ${rest} ${rest === 1 ? 'stays' : 'stay'} booked.` : `The other ${rest} won’t be charged.`;
          const hereLabel = `How many of ${b.golferName}'s group are here`;
          const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
          const cashNote = garbled ? 'Check the amount' : cashShort ? `Short ${usd(cashDue - givenCents)}` : '';
          // Several readers and none remembered: staff pick one (Send stays off until they do); one reader is the one.
          // On account puts the WHOLE group on the member's account (charge_account sends no headcount). Its amount
          // (lib/counter-pay accountDueCents) nets a fee already paid, which the sheet can't see — so no figure is shown
          // for it, only who and where; the finish screen shows the server's amount.
          const accountTender = tender === 'account' && canAccount;
          const dueNow = cardTender ? cardDue : cashDue;
          // On account bills the whole group, so the order panel counts b.players and shows no ticket figure (as the total line).
          const orderPlayers = accountTender ? b.players : herePlayers;
          const orderLabel = `Order · ${orderPlayers} player${orderPlayers === 1 ? '' : 's'}`;
          const readerChoice = readers.some(x => x.id === readerPick) ? readerPick : (readers.find(x => x.id === lastReader()) ?? (readers.length === 1 ? readers[0] : undefined))?.id ?? '';
          return (
            <div onClick={e => e.stopPropagation()}>
              {!inFlow && canCheckIn && (
                <button type="button" onClick={start} disabled={checkingInId === b.id} className={next + ' mt-3' + (b.checkInFailReason ? ' bg-bad hover:bg-bad/90' : '')}>
                  {b.checkInFailReason ? 'Card declined · take payment again' : prepaid ? (checkingInId === b.id ? 'Checking in…' : 'Check in · paid ahead') : 'Check in'}
                </button>
              )}
              {/* Items already on a round that's paid, checked in or past its steps — still listed (and editable by the server's own lock). */}
              {!inFlow && !(unpaid && !b.noShowAt) && (b.shopItems?.length ?? 0) > 0 && (
                <div className="mt-2.5">
                  <ShopItemsForGroup bookingId={b.id} lines={b.shopItems ?? []} shopFeeCents={b.shopFeeCents ?? 0} shopTaxCents={b.shopTaxCents ?? 0}
                    editable={shopEditable} canSell={access.can('shop.sell')} showMoney={unpaid ? seesDue : showMoney}
                    onChanged={() => loadTimes(selectedDate, true)} />
                </div>
              )}
              {!inFlow && b.paymentStatus === 'on_account' && access.can('sheet.counter_payment') && (
                <div className="mt-2"><ChangeAccount target={{ bookingId: b.id }} className={tile} inputClass="bg-white border border-line rounded-md px-2 py-1.5 text-ink placeholder-ink-faint focus:border-pine/40 focus:ring-2 focus:ring-pine/10" onDone={async msg => { toast(msg, 'ok'); await loadTimes(selectedDate, true); }} /></div>
              )}

              {/* CHECKOUT-FS (Cam 2026-12-01): the same three steps, each filling the screen like a register. Every button
                  below is the one the card had, with its old permission, condition, handler and amount — only the layout moved. */}
              {inFlow && !finished && (
                <CheckoutScreen time={fmtTime(tt.time)} meta={`${fmtDate(selectedDate)} · ${tt.tee && teeTimes.some(t => t.tee !== tt.tee) ? `${tt.tee} · ` : ''}${roundName(tt)}`}
                  who={<><b className="font-semibold text-ink">{b.golferName}</b> · {bookedHow}</>}
                  step={step} busy={payBusy} blocked={!!cardModalBooking || !!textAsk} onExit={() => setFlow(null)}>

                  {step === 1 && (
                    <CheckoutStage title="How many are here?" hint={`${b.golferName}’s group · booked ${b.players}`}
                      footer={<button type="button" onClick={() => go(b.checkInFailReason ? 3 : 2)} className={PAY_BTN + ' sm:max-w-[420px]'}>Next</button>}>
                      <BigStepper value={herePlayers} of={b.players} label={hereLabel} onChange={n => setHere(h => ({ ...h, [b.id]: n }))} />
                      {rest > 0 && <p className={'text-[14px] ' + (restSplit ? 'text-ink-muted' : 'text-warn')}>{restNote}</p>}
                    </CheckoutStage>
                  )}

                  {step === 2 && (
                    <div className="min-h-full flex flex-col">
                      <div className="flex-1 w-full max-w-[1180px] mx-auto px-4 sm:px-6 py-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] items-start">
                        <div className="min-w-0 space-y-4">
                          <h2 className="font-serif !text-[30px] sm:!text-[38px] !leading-[1.1] text-ink">Anything to add?</h2>
                          {/* POS-1a: pro-shop items charged with this round. Same lock as the server (lib/shop shopLockedReason). */}
                          <ShopItemsForGroup part="picker" bookingId={b.id} lines={b.shopItems ?? []} shopFeeCents={b.shopFeeCents ?? 0} shopTaxCents={b.shopTaxCents ?? 0}
                            editable={shopEditable} canSell={access.can('shop.sell')} showMoney={seesDue}
                            onChanged={() => loadTimes(selectedDate, true)} />
                        </div>
                        <div className="min-w-0 rounded-[10px] bg-white border border-line">
                          <p className="px-4 pt-3.5 text-[13px] font-semibold text-ink-muted">{orderLabel}</p>
                          {seesDue && <div className="px-4"><GroupTicket booking={b} here={orderPlayers} withFee={false} noFigures={accountTender} /></div>}
                          <div className="px-4 border-t border-line">
                            <ShopItemsForGroup part="lines" bookingId={b.id} lines={b.shopItems ?? []} shopFeeCents={b.shopFeeCents ?? 0} shopTaxCents={b.shopTaxCents ?? 0}
                              editable={shopEditable} canSell={access.can('shop.sell')} showMoney={seesDue}
                              onChanged={() => loadTimes(selectedDate, true)} />
                          </div>
                          {/* CART-3 (Cam 2026-11-09): who rides and the range-ball buckets, set before they pay. */}
                          <div className="px-1 pb-1">
                            <CheckoutExtras booking={b} date={tt.date} onNumbersNeeded={setNumbersNeeded} cartFeeCents={Math.round(tt.cartFee * 100)} walkingAllowed={tt.walkingAllowed !== false}
                              locked={b.roundPaid || b.shopLocked || b.paidOffline || b.paymentStatus === 'paid' || b.status !== 'confirmed' ? 'Paid.'
                                : b.noShowAt ? 'No-show.'
                                : b.appliedRate === 'pack' ? 'Round pack.'
                                : tt.event ? 'Event time.'
                                : !access.can('sheet.counter_payment') ? 'Not allowed for your login.' : null}
                              onChanged={() => loadTimes(selectedDate, true)} />
                          </div>
                          {seesDue && !accountTender && (
                            <div className="flex items-baseline justify-between border-t border-line px-4 py-3">
                              <span className="text-[15px] font-semibold text-ink">Total</span>
                              <span className="text-[28px] leading-none font-semibold text-ink tabular-nums">${(cashDue / 100).toFixed(2)}</span>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="sticky bottom-0 bg-page border-t border-line px-4 sm:px-6 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
                        <div className="w-full max-w-[1180px] mx-auto flex gap-3">
                          {b.players > 1 && <button type="button" onClick={() => go(1)} className={QUIET_BTN + ' min-h-[64px] px-6'}>Back</button>}
                          <button type="button" disabled={numbersNeeded} onClick={() => go(3)} className={PAY_BTN + ' lg:ml-auto lg:max-w-[400px]'}>Continue to payment</button>
                        </div>
                      </div>
                    </div>
                  )}

                  {step === 3 && (
                    <div className="min-h-full flex flex-col md:grid md:grid-cols-[58fr_42fr]">
                      {/* The order, on the left (on top on a phone). */}
                      <div className="min-w-0 px-4 sm:px-6 py-5 md:border-r border-line">
                        <p className="text-[13px] font-semibold text-ink-muted">{orderLabel}</p>
                        <div className="mt-2 rounded-[10px] bg-white border border-line px-4 py-1">
                          {seesDue && <GroupTicket booking={b} here={orderPlayers} withFee={false} noFigures={accountTender} />}
                          <div className={seesDue ? 'border-t border-line' : ''}>
                            <ShopItemsForGroup part="lines" bookingId={b.id} lines={b.shopItems ?? []} shopFeeCents={b.shopFeeCents ?? 0} shopTaxCents={b.shopTaxCents ?? 0}
                              editable={false} canSell={access.can('shop.sell')} showMoney={seesDue} onChanged={() => loadTimes(selectedDate, true)} />
                          </div>
                        </div>
                        {(!b.checkInFailReason || b.players > 1) && (
                          <button type="button" disabled={payBusy} onClick={() => go(b.checkInFailReason ? 1 : 2)} className={QUIET_BTN + ' mt-4'}>Back</button>
                        )}
                      </div>

                      {/* The total, how they're paying, and one pay button. */}
                      <div className="flex-1 min-w-0 flex flex-col gap-4 px-4 sm:px-6 pt-5">
                        {b.checkInFailReason && (
                          <p role="alert" className="flex items-baseline gap-2 rounded-[10px] border border-bad/40 bg-bad-fill px-4 py-3 text-[14px] text-ink"><StatusDot status="bad" /><span>Card declined · {b.checkInFailReason}</span></p>
                        )}
                        <div className="rounded-[10px] bg-white border border-line px-4 py-4">
                          <div className="flex items-baseline justify-between gap-3">
                            {accountTender
                              ? <span className="text-[15px] text-ink">{accountLine(b.players)}</span>
                              : <span className="text-[15px] text-ink">Due now<span className="text-ink-muted"> · {herePlayers} player{herePlayers === 1 ? '' : 's'}</span></span>}
                            {seesDue && !accountTender && <b className="text-[36px] leading-none font-semibold text-ink tabular-nums">{usd(dueNow)}</b>}
                          </div>
                          {seesDue && cardDue !== cashDue && !cardTender && !accountTender && <p className="mt-2 text-[13px] text-ink-muted tabular-nums">{usd(cardDue)} with booking fee</p>}
                        </div>

                        <p className="text-[13px] font-semibold text-ink-muted">How are they paying?</p>
                        <div className="grid grid-cols-2 gap-2.5">
                          {canReader && <TenderTile k="reader" on={tender === 'reader'} disabled={payBusy && tender !== 'reader'} onClick={() => setTender('reader')} />}
                          {readerWhyNot === 'day' && <div className={tileCls(false) + ' opacity-60'}><TenderText k="readerDay" /></div>}
                          {readerWhyNot === 'none' && !access.isStaff && <Link href="/dashboard/settings?section=Pro+shop" className={tileCls(false)}><TenderText k="readerConnect" /></Link>}
                          {readerWhyNot === 'none' && access.isStaff && <div className={tileCls(false) + ' opacity-60'}><TenderText k="readerNone" /></div>}
                          {cardOk && !noCard && !b.checkInFailReason && <TenderTile k="saved" on={tender === 'saved'} disabled={payBusy && tender !== 'saved'} onClick={() => setTender('saved')} />}
                          {cardOk && <TenderTile k={b.checkInFailReason ? 'typedAgain' : 'typed'} on={tender === 'typed'} disabled={payBusy && tender !== 'typed'} onClick={() => setTender('typed')} />}
                          {cashOk && <TenderTile k="cash" on={tender === 'cash'} disabled={payBusy && tender !== 'cash'} onClick={() => setTender('cash')} />}
                          {b.players > 1 && <TenderTile k="split" on={splitOpen} disabled={payBusy} onClick={() => setSplitOpen(o => !o)} />}
                          {canTextLink && <TenderTile k="text" on={tender === 'text'} disabled={payBusy && tender !== 'text'} onClick={() => setTender('text')} />}
                          {canEmailLink && <TenderTile k="email" on={tender === 'email'} disabled={payBusy && tender !== 'email'} onClick={() => setTender('email')} />}
                          {canAccount && <TenderTile k="account" on={tender === 'account'} disabled={payBusy && tender !== 'account'} onClick={() => setTender('account')} />}
                        </div>

                        {/* SPLIT (CHECKIN-1 replaced SPLIT-1's button with the headcount): who pays now — the rest stay booked
                            and pay on their own, split off by the server exactly as when fewer are here (PARTIAL-1). */}
                        {splitOpen && b.players > 1 && (
                          <div className="rounded-[10px] bg-white border border-line px-4 py-4 flex flex-col items-center gap-3 text-center">
                            <p className="text-[14px] text-ink">How many are paying now?</p>
                            <BigStepper value={herePlayers} of={b.players} label={hereLabel} disabled={payBusy} onChange={n => setHere(h => ({ ...h, [b.id]: n }))} />
                            {rest > 0 && !accountTender && <p className={'text-[13.5px] ' + (restSplit ? 'text-ink-muted' : 'text-warn')}>{restNote}</p>}
                          </div>
                        )}

                        {tender === 'cash' && cashOk && seesDue && (
                          <div className="rounded-[10px] bg-white border border-line px-4 py-4 space-y-3">
                            <div className="flex items-baseline justify-between gap-3">
                              <label htmlFor={`cash-given-${b.id}`} className="text-[14px] text-ink-muted">Cash received</label>
                              <span className="relative w-40">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-ink-muted">$</span>
                                <input id={`cash-given-${b.id}`} aria-label="Cash given" inputMode="decimal" value={cashGiven[b.id] ?? ''} onChange={e => setCashGiven(c => ({ ...c, [b.id]: e.target.value.replace(/[^\d.]/g, '') }))}
                                  className="w-full bg-white border border-line rounded-[8px] pl-7 pr-3 py-2 text-right text-[24px] font-semibold tabular-nums text-ink" />
                              </span>
                            </div>
                            <div className="flex items-baseline justify-between gap-3 text-[15px]">
                              <span className="text-ink-muted">Change</span>
                              <span className={'tabular-nums font-semibold ' + (garbled || cashShort ? 'text-bad' : givenCents > cashDue ? 'text-ink' : 'text-ink-muted')} aria-live="polite">
                                {cashNote || (givenCents > cashDue ? usd(givenCents - cashDue) : givenCents === cashDue ? usd(0) : 'Exact')}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button type="button" onClick={() => setCashGiven(g => ({ ...g, [b.id]: '' }))} className={QUIET_BTN + ' flex-1'}>Exact</button>
                              {quick.map(c => <button key={c} type="button" onClick={() => setCashGiven(g => ({ ...g, [b.id]: (c / 100).toFixed(2) }))} className={QUIET_BTN + ' flex-1 tabular-nums'}>${c / 100}</button>)}
                            </div>
                            <CashKeypad dollars={cashGiven[b.id] ?? ''} onChange={v => setCashGiven(g => ({ ...g, [b.id]: v }))} />
                          </div>
                        )}

                        {(tender === 'text' || tender === 'email') && access.can('sheet.golfer_contact') && (tender === 'text' ? b.golferPhone : b.golferEmail) && (
                          <p className="text-[14px] text-ink-soft">{tender === 'text' ? b.golferPhone : b.golferEmail}</p>
                        )}
                        {tender === 'account' && canAccount && (
                          <ChargeToAccount booking={b} startOpen onBusy={setAccountBusy} className={tileCls(false)}
                            onDone={async (msg, note) => { if (note) toast(note, 'warn'); toast(msg, 'ok'); setJustDone({ bookingId: b.id, name: b.golferName, players: b.players, how: msg.split(' — ')[0], account: true }); await loadTimes(selectedDate, true); }} />
                        )}

                        {tender === 'reader' && canReader && readers.length > 1 && onReader?.bookingId !== b.id && (
                          <div role="radiogroup" aria-label="Which card reader" className="rounded-[10px] bg-white border border-line divide-y divide-line">
                            {readers.map(rd => (
                              <button key={rd.id} type="button" role="radio" aria-checked={readerChoice === rd.id} onClick={() => setReaderPick(rd.id)}
                                className="w-full flex items-center justify-between gap-3 px-4 min-h-[48px] text-left text-[15px] text-ink">
                                <span>{rd.label}{!rd.online ? <span className="text-ink-muted"> · offline</span> : ''}</span>
                                <span aria-hidden="true" className={'w-4 h-4 rounded-full border ' + (readerChoice === rd.id ? 'border-ink bg-ink' : 'border-line-strong')} />
                              </button>
                            ))}
                          </div>
                        )}
                        {onReader?.bookingId === b.id && (
                          <div className="rounded-[10px] bg-white border border-line px-4 py-4 space-y-2" role="status">
                            <p className="text-[16px] font-semibold text-ink flex items-baseline gap-2">
                              <StatusDot status={onReader.state === 'waiting' ? 'warn' : 'bad'} />
                              {onReader.state === 'waiting' ? `Tap, insert or swipe on the card reader${readers.length > 1 ? ` (${readers.find(x => x.id === onReader.readerId)?.label ?? ''})` : ''}${onReader.dueCents ? ` · $${(onReader.dueCents / 100).toFixed(2)}` : ''}`
                                : onReader.state === 'declined' ? 'Declined' : onReader.state === 'cancelled' ? 'Stopped' : 'The reader didn’t take it'}
                            </p>
                            {onReader.message && <p className={'text-[13.5px] ' + (onReader.state === 'waiting' ? 'text-ink-muted' : 'text-bad')}>{onReader.message}</p>}
                            {readerTest && onReader.state === 'waiting' && (
                              <div className="flex flex-wrap gap-2 pt-1">
                                <button type="button" disabled={readerBusy} onClick={() => readerAct('simulate', 'ok')} className={QUIET_BTN}>Simulate a tap</button>
                                <button type="button" disabled={readerBusy} onClick={() => readerAct('simulate', 'declined')} className={QUIET_BTN}>Simulate a decline</button>
                              </div>
                            )}
                          </div>
                        )}

                        {/* One pay button, sticky at the bottom on a phone. */}
                        <div className="mt-auto sticky bottom-0 -mx-4 sm:-mx-6 px-4 sm:px-6 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] bg-page border-t border-line md:border-0 flex gap-2">
                          {onReader?.bookingId === b.id ? (<>
                            {onReader.state !== 'waiting' && <button type="button" disabled={readerBusy} onClick={() => roundToReader(b, onReader.readerId, herePlayers)} className={PAY_BTN}>Try again</button>}
                            {onReader.state === 'waiting' || onReader.state === 'error'
                              ? <button type="button" disabled={readerBusy} onClick={() => readerAct('cancel')} className={QUIET_BTN + (onReader.state === 'waiting' ? ' w-full min-h-[64px] text-[17px]' : ' min-h-[64px] px-6')}>{readerBusy ? '…' : 'Cancel'}</button>
                              : <button type="button" onClick={() => setOnReader(null)} className={QUIET_BTN + ' min-h-[64px] px-6'}>Close</button>}
                          </>) : tender === 'cash' && cashOk ? (
                            <button type="button" disabled={rowBusy === b.id || garbled || cashShort} onClick={() => takeCash(givenCents > 0 ? givenCents : undefined)} className={PAY_BTN}>
                              {rowBusy === b.id ? 'Saving…' : cashNote || `Take ${seesDue ? `${usd(cashDue)} ` : ''}cash${givenCents > cashDue ? ` · change ${usd(givenCents - cashDue)}` : ''}`}
                            </button>
                          ) : tender === 'saved' && cardOk && !noCard && !b.checkInFailReason ? (
                            <button type="button" disabled={checkingInId === b.id} onClick={() => checkInBooking(b, cardDue)} className={PAY_BTN}>{checkingInId === b.id ? 'Charging…' : `Charge card on file${seesDue ? ` · ${usd(cardDue)}` : ''}`}</button>
                          ) : tender === 'typed' && cardOk ? (
                            <button type="button" disabled={payBusy} onClick={() => openCardModal(b, b.checkInFailReason ?? '')} className={PAY_BTN}>{`Enter the card${seesDue ? ` · ${usd(cardDue)}` : ''}`}</button>
                          ) : tender === 'reader' && canReader ? (
                            <button type="button" disabled={readerBusy || !readerChoice} onClick={() => roundToReader(b, readerChoice, herePlayers)} className={PAY_BTN}>{readerBusy ? 'Sending…' : `Send ${seesDue ? `${usd(cardDue)} ` : ''}to the reader`}</button>
                          ) : tender === 'text' && canTextLink ? (
                            <button type="button" disabled={rowBusy === b.id} onClick={() => sendPayLink(b, 'sms')} className={PAY_BTN}>{rowBusy === b.id ? 'Sending…' : 'Text the pay link'}</button>
                          ) : tender === 'email' && canEmailLink ? (
                            <button type="button" disabled={rowBusy === b.id} onClick={() => sendPayLink(b)} className={PAY_BTN}>{rowBusy === b.id ? 'Sending…' : 'Email the pay link'}</button>
                          ) : (
                            <button type="button" disabled className={PAY_BTN}>Take payment</button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </CheckoutScreen>
              )}
            </div>
          );
        })()}

        {/* Late, no-show and the group's own changes: one quiet row; changes sit behind "Edit group" (Cam 2026-11-08). */}
        {!inFlow && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2" onClick={e => e.stopPropagation()}>
            {(canMove || canSizeGroup || canResidents || canCancel || canRemove || canRefundHere) && (
              <button type="button" aria-expanded={moreFor === b.id} onClick={() => { setMoreFor(moreFor === b.id ? null : b.id); setEditGroupId(null); }} className={link}>Edit group</button>
            )}
            {/* TT-CARD (Cam 2026-11-12): "Still coming" is now "Undo no-show" — only on a group already marked a no-show;
                the same still_coming action (it refunds the no-show fee as before). */}
            {b.status === 'confirmed' && b.noShowAt && mayDoOnSheet(access, 'booking.no_show') && (
              <button onClick={() => bookingLifecycle(b, 'still_coming')} disabled={rowBusy === b.id} className={link}>{rowBusy === b.id ? '…' : 'Undo no-show'}</button>
            )}
            {/* A group past its time and not checked in: "Mark no-show" records it — the no-show fee's path.
                (Cam 2026-11-08: no local "late" hide — it recorded nothing.) */}
            {noShowReady && mayDoOnSheet(access, 'booking.no_show') && (
              <button onClick={() => bookingLifecycle(b, 'no_show')} disabled={rowBusy === b.id} className="text-[13px] font-medium text-bad hover:underline disabled:opacity-50">{rowBusy === b.id ? '…' : 'Mark no-show'}</button>
            )}
          </div>
        )}
        {!inFlow && moreFor === b.id && (
          <div className="mt-2 rounded-[7px] bg-paper/70 px-3 divide-y divide-line" onClick={e => e.stopPropagation()}>
            {canMove && (
              <button type="button" className={editRow} onClick={() => setMoveTarget({ booking: { id: b.id, golferName: b.golferName, players: b.players, emailable: !b.golferEmail.endsWith('@noemail.greenreserve.app'), checkedIn: b.status === 'completed' }, fromTeeTimeId: tt.id })}>
                <span>Move to another time</span><span className="text-ink-muted">›</span>
              </button>
            )}
            {canSizeGroup && (
              editGroupId === b.id
                ? (
                  // Dead end 19: the BOOKED party size (4 became 3 before they came) — same action and rules as before.
                  <label className="flex items-center justify-between gap-3 py-2.5 text-[14px] text-ink">
                    Number of players
                    <select value={b.players} disabled={rowBusy === b.id} onChange={e => changePlayers(b, Number(e.target.value))}
                      className="bg-white border border-line rounded-md px-2 py-1 text-[13px] text-ink disabled:opacity-50">
                      {Array.from({ length: Math.max(b.players, tt.playersAvailable - tt.playersBooked + b.players) }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1} player{i ? 's' : ''}</option>)}
                    </select>
                  </label>
                )
                : <button type="button" className={editRow} onClick={() => setEditGroupId(b.id)}><span>Change number of players</span><span className="text-ink-muted">{b.players} ›</span></button>
            )}
            {canResidents && (
              // RES-1: residents in the group, while the round's price can still change.
              <label className="flex items-center justify-between gap-3 py-2.5 text-[14px] text-ink">
                <span>Residents <span className="text-ink-muted text-[12.5px]">${((tt.residentRateCents ?? 0) / 100).toFixed(2)} each with a card</span></span>
                <select value={b.residentPlayers ?? 0} disabled={rowBusy === b.id} onChange={e => setResidents(b, Number(e.target.value))}
                  className="bg-white border border-line rounded-md px-2 py-1 text-[13px] text-ink disabled:opacity-50">
                  {Array.from({ length: b.players + 1 }, (_, i) => <option key={i} value={i}>{i}</option>)}
                </select>
              </label>
            )}
            {canRefundHere && (
              <div className="py-2.5 text-[14px] text-ink">
                <RefundForm bookingId={b.id} kind="round" onDone={m => { toast(m, 'ok'); loadTimes(selectedDate, true); }}
                  askPin={needsManagerPinFor(access, 'booking.refund_round') ? (cents, go) => setPinAsk({ ask: { action: 'booking.refund_round', bookingId: b.id, name: b.golferName, amountCents: cents }, go }) : undefined} />
              </div>
            )}
            {/* Cam 2026-10-27: after the tee time a group checks in or is a no-show — no cancel. A booking
                made by mistake can still come off, with no fee, for logins that can waive (cancel-booking.ts). */}
            {canRemove && (
              <button type="button" className={editRow} onClick={() => cancelGroup(b, true)} disabled={rowBusy === b.id}><span>Remove — booked by mistake</span><span className="text-ink-muted">›</span></button>
            )}
            {canCancel && canWaive && (
              <button type="button" className={editRow} onClick={() => cancelGroup(b, true)} disabled={rowBusy === b.id}><span>Cancel, waive the fee</span><span className="text-ink-muted">›</span></button>
            )}
            {canCancel && (
              <button type="button" className={editRow.replace('text-ink hover:text-ink-soft', 'text-bad hover:text-bad/80')} onClick={() => cancelGroup(b, false)} disabled={rowBusy === b.id}><span>{canWaive ? 'Cancel, keep the fee' : 'Cancel booking'}</span><span>›</span></button>
            )}
          </div>
        )}
      </li>
    );
  };

  // The sidebar's "Course alert" opens the alert pop-up here, in place (it goes to the tee sheet from every other page).
  useCourseAlertClick(access.can('sheet.course_alert') ? () => { setAlertEmail(false); setShowConditions(true); } : undefined);

  return (
    <div className="flex flex-col flex-1 min-h-0 md:overflow-hidden">
      {/* Tee audit 16: on a wide screen the time's card sits beside the sheet — the sheet narrows instead of being covered. */}
      <main className={`flex-1 md:overflow-y-auto pb-24 md:pb-0 ${panelSlot ? 'xl:pr-[536px]' : ''}`}>
        {/* #791 (Cam 2026-12-18): approving the page is the owner's alone, the person who opened the setup link; never a
            counter tablet (any PIN) or a staff login. isStaff reads true until access loads, so it never flashes. */}
        {courseDraft && !courseArchived && access.loaded && !access.isStaff && (
          <div className="bg-pine/5 border-b border-pine/20 px-6 py-3">
            <div className="flex items-center gap-2 text-sm text-ink-soft flex-wrap">
                            <span>{pageApprovalStatus === 'approved'
                              ? stripeAccountActive ? 'You approved your page. We’ll check everything and take your course live.' : PAYMENTS_BLOCK_LIVE
                              : pageApprovalStatus === 'changes_requested'
                                ? 'We’re making your changes and will send your page back.'
                                : 'Your course isn’t live yet. Golfers can book once you approve your page.'}</span>
              <div className="flex items-center gap-2 ml-auto">
                {pageApprovalStatus === 'approved' ? (
                  <span className="text-xs text-ink font-medium inline-flex items-center gap-1.5"><span className="w-[5px] h-[5px] rounded-full bg-ok" aria-hidden="true"/>You approved this page</span>
                ) : (
                  <button onClick={approvePage} disabled={approvingPage}
                    className="text-xs font-medium text-white bg-pine hover:bg-pine-hover px-3 py-1.5 rounded-md disabled:opacity-50 transition-colors">
                    {approvingPage ? 'Submitting...' : 'Looks good — approve my page'}
                  </button>
                )}
                {pageApprovalStatus === 'changes_requested' ? (
                  <span className="text-[13px] text-warn font-medium">Changes requested</span>
                ) : (
                  <button onClick={() => setShowChangesModal(true)}
                    className="text-xs font-medium text-ink-soft bg-white border border-line hover:border-line-strong px-3 py-1.5 rounded-md transition-colors">
                    Request changes
                  </button>
                )}
              </div>
            </div>
            {approveError && <p className="text-xs text-bad mt-1.5">{approveError}</p>}
            {changesConfirmMsg && <p className="text-xs text-ok mt-1.5">{changesConfirmMsg}</p>}
          </div>
        )}
        {showChangesModal && (
          <div className="fixed inset-0 flex items-center justify-center z-50 p-4">
            <Scrim />
            <div className="bg-white rounded-lg p-6 max-w-md w-full shadow-card max-h-[85vh] overflow-y-auto">
              <div className="text-ink font-medium mb-1">What would you like changed?</div>
              <div className="text-xs text-ink-muted mb-3">Check everything that applies — you can add a note for each.</div>
              <div className="space-y-2 mb-3">
                {CHANGE_CATEGORIES.map(cat => {
                  const checked = changesChecked.has(cat.key);
                  return (
                    <div key={cat.key} className="border border-line rounded-md p-3">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={checked} onChange={() => toggleChangeCategory(cat.key)} />
                        <span className="text-sm font-medium text-ink">{cat.label}</span>
                      </label>
                      {checked && (
                        <textarea
                          value={changesDetails[cat.key] || ''}
                          onChange={e => setChangesDetails(prev => ({ ...prev, [cat.key]: e.target.value }))}
                          rows={2}
                          placeholder="What should change?"
                          className="w-full mt-2 bg-paper border border-line rounded-md px-3 py-2 text-sm text-ink placeholder-ink-faint outline-none focus:border-pine/40 focus:ring-2 focus:ring-pine/10 resize-none"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
              {changesError && <p className="text-xs text-bad mb-2">{changesError}</p>}
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => { setShowChangesModal(false); setChangesChecked(new Set()); setChangesDetails({}); setChangesError(''); }}
                  className="text-xs text-ink-muted hover:text-ink px-3 py-2"
                >
                  Cancel
                </button>
                <button
                  onClick={submitChanges}
                  disabled={sendingChanges || changesChecked.size === 0}
                  className="text-xs font-medium text-white bg-pine hover:bg-pine-hover px-4 py-2 rounded-md disabled:opacity-50 transition-colors"
                >
                  {sendingChanges ? 'Sending...' : 'Send'}
                </button>
              </div>
            </div>
          </div>
        )}
        {statusError && (
          <div className="bg-warn/5 border-b border-warn/20 px-6 py-2.5 flex items-center gap-2 text-[13px] text-warn">
            <span>We couldn&apos;t load your course&apos;s status (live, Stripe, setup). The tee sheet still works.</span>
            <button onClick={() => { setStatusError(false); loadCourseStatus(true); }} className="ml-auto underline font-medium">Retry</button>
          </div>
        )}
        {courseArchived && (
          <div className="bg-bad/5 border-b border-bad/20 px-6 py-3 flex items-center gap-2 text-sm text-bad">
            <span>This course is archived and its booking page is offline. Contact support to restore it.</span>
          </div>
        )}
        {conditions && (
          <div className="bg-warn/10 border-b border-warn/20 px-6 py-2 flex items-center gap-2 text-sm font-medium text-warn">
            <span>Course alert: {conditions}</span>
            {access.can('sheet.course_alert') && <button onClick={() => { setAlertEmail(false); setShowConditions(true); }} className="ml-auto underline text-xs">Update</button>}
          </div>
        )}

        {/* SHEET-2: the board gets the screen's width, so more of the day shows at once. */}
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-6">

          {/* AN-1 (Cam: no "Getting Started" banner on the sheet): it shows only
              while a step that blocks taking bookings or money is unfinished —
              verify email, approve the page, connect Stripe, sign the agreement.
              A fully set-up course never sees it. */}
          {/* #791: every step here is the owner's (approve, Stripe, sign); a counter tablet or staff login never sees it. */}
          {tab === 'teesheet' && !courseArchived && access.loaded && !access.isStaff && (!emailVerified || courseDraft || !stripeAccountActive || (agreementChecked && !agreementAccepted)) && (
            <GettingStartedChecklist
              startCollapsed
              emailVerified={emailVerified}
              onboardingStep={onboardingStepNum}
              courseDraft={courseDraft}
              pageApprovalStatus={pageApprovalStatus}
              onApprovePage={approvePage}
              approvingPage={approvingPage}
              approveError={approveError}
              onRequestChanges={() => setShowChangesModal(true)}
              stripeAccountActive={stripeAccountActive}
              onConnectStripe={connectStripeFromChecklist}
              connectingStripe={connectingStripe}
              onNavigate={(href) => href === '#preview' ? viewOwnPreview() : router.push(href)}
              agreementAccepted={agreementAccepted}
              onAcceptAgreement={acceptAgreement}
              acceptingAgreement={acceptingAgreement}
              agreementsSigned={agreementsCount?.signed}
              agreementsTotal={agreementsCount?.total}
            />
          )}

          {/* AGREEMENT = GO-LIVE GATE (RUN_QUEUE) item 3 — legacy operators
              (predate the clickwrap) with an ALREADY-LIVE course get a
              prominent accept prompt at next login. The course stays live —
              this never blocks anything, it's a nudge, not a gate (going
              live retroactively isn't a thing; the gate only applies to the
              NEXT time a course goes live). Dismissed only by accepting. */}
          {/* Revamp 3 fix 4 (Cam 2026-10-29): it covered the sheet with no way out, and staff
              can't sign — every staff login was locked out. Staff get one line; the owner can
              put it off for this visit. */}
          {agreementChecked && !agreementAccepted && !courseDraft && !courseArchived && access.isStaff && (
            <Card className="mb-4 border-l-[3px] border-l-warn px-4 py-2.5 text-[13.5px] text-ink">
              The course owner needs to sign the updated Operator Agreement.
            </Card>
          )}
          {agreementChecked && !agreementAccepted && !courseDraft && !courseArchived && !access.isStaff && !agreementLater && (
            <div className="fixed inset-0 flex items-center justify-center z-50 px-4">
              <Scrim />
              <div className="bg-white rounded-lg border border-line max-w-md w-full p-6">
                <h2 className="text-[18px] font-serif font-semibold text-ink mb-2">Please sign the Operator Agreement</h2>
                <p className="text-sm text-ink-soft mb-5">
                  Sign the updated agreement to keep your account in good standing. {courseName || 'Your course'} stays live.
                </p>
                <div className="flex items-center gap-3">
                  <a href="/operator-agreement" target="_blank" className="text-sm text-pine hover:underline">Read the agreement</a>
                  <button onClick={() => setAgreementLater(true)} className="text-sm text-ink-soft hover:text-ink">Later</button>
                  {/* AG-2: signing captures legal name, signer and the text
                      read to the end — it lives on its own page now. */}
                  <button
                    onClick={() => router.push('/dashboard/sign')}
                    className="ml-auto bg-pine hover:bg-pine-hover text-white px-4 py-2 rounded-md text-sm font-medium transition-colors"
                  >
                    Review and sign
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ── Tee Sheet ── */}
          {tab === 'teesheet' && (
            <>
              {/* U-O (UI_REVISE_SPEC §1b): page header — serif title, then one
                  sentence carrying the day's numbers, then the day's actions. */}
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div className="min-w-0">
                  {/* CLUB-3b: the day is the title (the course name lives in the top bar). */}
                  <h1 className="text-[30px] sm:text-[38px] font-serif leading-none text-ink">
                    {new Date(selectedDate + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
                  </h1>
                </div>
              </div>

              {/* DENSE-4b: the day strip — players, checked in, and (money.payments) paid / not paid yet.
                  TT-CARD (Cam 2026-11-12, the approved tee sheet): each number its own card; Not paid yet in red. */}
              {/* SHELL-SPEED: while the day's first rows load, the strip's outline holds its place (no jump when it lands). */}
              {loading && teeTimes.length === 0 && sheetView !== 'calendar' && <TeeSheetStatsSkeleton n={canSeeMoney ? (selectedDate <= today() ? 5 : 4) : 3} />}
              {/* Phone day strip (Cam 2026-12-03: "those 5 boxes on top look terrible"): on a phone the five cards become one slim
                  card with the three numbers the counter needs (players booked, checked in, not paid yet); the full cards stay on desktop. */}
              {teeTimes.length > 0 && (
                <div className={CARD + ' md:hidden mb-3 grid divide-x divide-line ' + (dayMoney && dayMoney.date === selectedDate && selectedDate <= today() ? 'grid-cols-3' : 'grid-cols-2')} role="group" aria-label="The day">
                  <div className="px-3 py-2.5"><div className="text-[12px] text-ink-soft">Players</div><div className="text-[17px] font-semibold text-ink tabular-nums leading-tight">{livePlayers}<span className="text-[12.5px] font-normal text-ink-muted">/{spotsOffered}</span></div></div>
                  <div className="px-3 py-2.5"><div className="text-[12px] text-ink-soft">Checked in</div><div className="text-[17px] font-semibold text-ink tabular-nums leading-tight">{checkedInPlayers}<span className="text-[12.5px] font-normal text-ink-muted">/{livePlayers}</span></div></div>
                  {dayMoney && dayMoney.date === selectedDate && selectedDate <= today() && <div className="px-3 py-2.5"><div className="text-[12px] text-ink-soft">Not paid yet</div><div className={'text-[17px] font-semibold tabular-nums leading-tight ' + (dayMoney.outstandingCents > 0 ? 'text-bad' : 'text-ink')}>${(dayMoney.outstandingCents / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })}</div></div>}
                </div>
              )}
              {teeTimes.length > 0 && (
                // SHEET-3 (Cam 2026-11-06: "paid and unpaid should make more sense, like all metrics"; the groups-booked count
                // moves up from under the sheet): every number the same shape — label, value, one line under it — spread across the row.
                <div className={'grid gap-3 grid-cols-2 sm:grid-cols-3 ' + (dayMoney && dayMoney.date === selectedDate ? (selectedDate <= today() ? 'lg:grid-cols-5' : 'lg:grid-cols-4') : 'lg:grid-cols-3') + ' ui-stats mb-4 max-md:hidden'} role="group" aria-label="The day">
                  <div className={CARD + ' px-4 py-3'}><div className="text-[12.5px] text-ink-soft">Players</div><div className="text-[20px] font-semibold text-ink tabular-nums leading-tight">{livePlayers}<span className="text-[13px] font-normal text-ink-muted"> of {spotsOffered}</span></div><div className="text-[12px] text-ink-muted">spots booked</div></div>
                  {/* ONCOURSE-1 (Cam 2026-11-06, "rounds on the course now"): today, who is out playing; another day, the groups booked. */}
                  {selectedDate === today() ? (
                    <div className={CARD + ' px-4 py-3'}><div className="text-[12.5px] text-ink-soft">On the course</div><div className="text-[20px] font-semibold text-ink tabular-nums leading-tight">{onCourseNow.groups}<span className="text-[13px] font-normal text-ink-muted"> {onCourseNow.groups === 1 ? 'group' : 'groups'}</span></div><div className="text-[12px] text-ink-muted tabular-nums">{onCourseNow.players} {onCourseNow.players === 1 ? 'player' : 'players'}</div></div>
                  ) : (
                    <div className={CARD + ' px-4 py-3'}><div className="text-[12.5px] text-ink-soft">Groups booked</div><div className="text-[20px] font-semibold text-ink tabular-nums leading-tight">{dayGroups}</div><div className="text-[12px] text-ink-muted tabular-nums">on {timesBooked} of {teeTimes.filter(x => x.status !== 'blocked').length} tee times</div></div>
                  )}
                  <div className={CARD + ' px-4 py-3'}><div className="text-[12.5px] text-ink-soft">Checked in</div><div className="text-[20px] font-semibold text-ink tabular-nums leading-tight">{checkedInPlayers}<span className="text-[13px] font-normal text-ink-muted"> of {livePlayers}</span></div><div className="text-[12px] text-ink-muted">players</div></div>
                  {dayMoney && dayMoney.date === selectedDate && (<>
                    <div className={CARD + ' px-4 py-3'}><div className="text-[12.5px] text-ink-soft">Paid</div><div className="text-[20px] font-semibold text-ink tabular-nums leading-tight">${(dayMoney.paidCents / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })}</div><div className="text-[12px] text-ink-muted tabular-nums">{dayMoney.paidGroups} {dayMoney.paidGroups === 1 ? 'group' : 'groups'}{dayMoney.refundedGroups ? ` · ${dayMoney.refundedGroups} refunded` : ''}</div></div>
                    {/* STRESS-1110 #15: Not paid yet is today or earlier only (lib/analytics notPaid); a future day has none. */}
                    {selectedDate <= today() && <div className={CARD + ' px-4 py-3'}><div className="text-[12.5px] text-ink-soft">Not paid yet</div><div className={'text-[20px] font-semibold tabular-nums leading-tight ' + (dayMoney.outstandingCents > 0 ? 'text-bad' : 'text-ink')}>${(dayMoney.outstandingCents / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })}</div><div className="text-[12px] text-ink-muted tabular-nums">{dayMoney.outstandingGroups} {dayMoney.outstandingGroups === 1 ? 'group' : 'groups'}{dayMoney.lateGroups > 0 && <span className="text-warn"> · {dayMoney.lateGroups} past</span>}</div></div>}
                  </>)}
                </div>
              )}

              {sheetError && <LoadError message={sheetError} onRetry={() => loadTimes(selectedDate)} />}
              <RegisterClosedNotice />

              {/* FLOW-1 (Cam 2026-10-01: "why does the dashboard not look like the
                  greenreserve.app demo"): the sheet IS the homepage demo now — one
                  sheet with its own bar (course, date, arrows), Time / Group /
                  Status columns, check-in on the row, and a count underneath. */}
              {/* No overflow-hidden: it would clip the date picker's popover. */}
              <div className={CARD}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 border-b border-line max-md:flex-nowrap max-md:justify-between">
                  <div className="flex items-center gap-2 text-[13.5px] text-ink">
                    {/* SD-3: back is never clamped — yesterday's sheet must stay reachable. */}
                    <button onClick={() => setSelectedDate(addDays(selectedDate, -1))} aria-label="Previous day"
                      className="w-7 h-7 rounded-md inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-paper transition-colors">
                      <ChevronLeft className="w-4 h-4"/>
                    </button>
                    <MonthPicker value={selectedDate} onChange={setSelectedDate} today={today()}
                      label={new Date(selectedDate + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} />
                    <button onClick={() => setSelectedDate(addDays(selectedDate, 1))} aria-label="Next day"
                      className="w-7 h-7 rounded-md inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-paper transition-colors">
                      <ChevronRight className="w-4 h-4"/>
                    </button>
                    {selectedDate !== today() && (
                      <button onClick={() => setSelectedDate(today())} className="ml-1 text-[12.5px] font-semibold text-pine hover:underline underline-offset-4">Today</button>
                    )}
                  </div>
                  {/* Cam 2026-10-19: Find golfer sits in the sheet's own bar, and
                      refresh is a small icon beside it instead of a button. */}
                  <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                    {/* POS-7 (Cam 2026-11-09, "use it on other tab bars"): the underline slides to the view picked. */}
                    <SlidingTabs label="Sheet view" value={sheetView} onChange={setSheetView} className="mr-1 !gap-3 !border-b-0 !shadow-none max-md:hidden" tabClassName="!pb-1 !pt-0.5 !text-[13px] md:!h-10"
                      tabs={SHEET_VIEWS.map(v => [v.id, v.label] as const)} />
                    <label className="sr-only" htmlFor="sheet-search">{FIND_LABEL}</label>
                    <div className="relative max-md:hidden">
                      <Search aria-hidden="true" className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink-faint pointer-events-none" />
                      <input id="sheet-search" type="search" value={sheetView === 'calendar' ? '' : search} onChange={e => setSearch(e.target.value)}
                        // Search reads one day's sheet; the month has nothing to search (Cam 2026-11-06).
                        disabled={sheetView === 'calendar'} placeholder={sheetView === 'calendar' ? 'Pick a day to search' : FIND_LABEL}
                        className="ui-search w-32 sm:w-56 disabled:opacity-70 disabled:cursor-not-allowed bg-paper op-well rounded-md pl-8 pr-2.5 py-1.5 text-[13px] text-ink placeholder-ink-faint border border-transparent focus:bg-white focus:border-pine/40 focus:ring-2 focus:ring-pine/10 outline-none transition-colors"/>
                    </div>
                    <button onClick={() => loadTimes(selectedDate)} ref={refreshBtn} aria-label="Refresh the sheet" title="Refresh the sheet"
                      className="max-md:hidden w-8 h-8 rounded-md inline-flex items-center justify-center text-[16px] leading-none text-ink-muted hover:text-ink hover:bg-paper transition-colors">
                      <span aria-hidden="true">↻</span>
                    </button>
                    {/* Cam 2026-11-09 ("this should just be like a little message bubble"): the day's two actions are icon
                        buttons in the sheet's bar — a cloud for weather delay or cancel, a speech bubble for messaging the
                        day's golfers. Each keeps its old permission. */}
                    {selectedDate >= today() && wxTabs.length > 0 && (
                      <button type="button" aria-label={WX_LABEL} title={WX_LABEL} onClick={() => { setFrostOpen(true); setWxMode(wxTabs[0][0]); setWxSpan(selectedDate === today() ? 'rest' : 'day'); setFrostPlan(null); setFrostPlanKey(''); setFrostErr(''); setFrostApplyErr(''); setFrostResult(null); setWxPlan(null); setWxPlanKey(''); setWxErr(''); setWxApplyErr(''); setWxResult(null); }}
                        className="max-md:hidden w-8 h-8 rounded-md inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-paper transition-colors"><Cloud className="w-4 h-4" aria-hidden="true" /></button>
                    )}
                    {/* CART-4: the starter's day sheet for this date, in the columns the course picked. */}
                    <a href={`/dashboard/starter?date=${selectedDate}`} target="_blank" rel="noreferrer" aria-label={STARTER_LABEL} title={STARTER_LABEL}
                      className="max-md:hidden w-8 h-8 rounded-md inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-paper transition-colors"><Printer className="w-4 h-4" aria-hidden="true" /></a>
                    {access.can('sheet.message_golfers') && (
                      <button type="button" aria-label={msgLabel(selectedDate === today())} title={msgLabel(selectedDate === today())} onClick={() => setMessageOpen(true)}
                        className="max-md:hidden w-8 h-8 rounded-md inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-paper transition-colors"><MessageCircle className="w-4 h-4" aria-hidden="true" /></button>
                    )}
                    <button type="button" aria-label={MORE_LABEL} title={MORE_LABEL} onClick={() => setBarMenuOpen(true)}
                      className="md:hidden w-11 h-11 rounded-md inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-paper transition-colors"><span aria-hidden="true" className="text-[18px] leading-none">…</span></button>
                    {access.can('sheet.edit_times') && (
                      <button type="button" onClick={() => setShowAddModal(true)} className="ui-fab whitespace-nowrap px-2.5 py-1.5 rounded-md text-[13px] font-semibold text-pine hover:bg-paper transition-colors">+ Time</button>
                    )}
                  </div>
                </div>
                {/* Cam 2026-10-19: the bar under the date says what needs doing now
                    (groups past their time and not checked in — tap one to open its
                    time and check in, mark still coming or no-show) and holds the
                    color key, where it is seen. */}
                <div className={'flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 border-b border-line text-[12.5px] ' + (sheetView === 'calendar' ? 'hidden' : 'flex')}>
                  {lateGroups.length > 0 ? (
                    // SHEET-3 (Cam 2026-11-06, "more clean"): one line — the count, then the groups as plain links.
                    <>
                    <button type="button" onClick={() => setLateOpen(true)} className="md:hidden inline-flex items-center text-ink">
                      <StatusDot status="warn" label={lateLabel(lateGroups.length)} />
                    </button>
                    <div className="max-md:hidden flex flex-wrap items-center gap-x-1.5 gap-y-1 min-w-0">
                      <StatusDot status="warn" label={lateLabel(lateGroups.length)} />
                      {lateGroups.slice(0, 4).map(({ tt, b, ago }, i) => (
                        <span key={b.id} className="inline-flex items-center">
                          <span aria-hidden="true" className="text-ink-faint mr-1.5">{i === 0 ? '·' : ','}</span>
                          <button type="button" onClick={() => setPanelId(tt.id)} className="text-ink hover:text-pine hover:underline underline-offset-2">
                            {fmtTime(tt.time)} {b.golferName}<span className="text-ink-muted"> {ago < 60 ? `${ago}m` : `${Math.floor(ago / 60)}h`}</span>
                          </button>
                        </span>
                      ))}
                      {lateGroups.length > 4 && <span className="text-ink-muted">and {lateGroups.length - 4} more</span>}
                    </div>
                    </>
                  ) : (
                    <span className="text-ink-soft">{selectedDate === today() ? 'All on time' : ''}</span>
                  )}
                  {/* Tee audit 32: an overdue checklist is today's to-do — on today's sheet, not every day browsed. */}
                  {selectedDate === today() && eventsDue.map(ev => (
                    <Link key={ev.id} href={`/dashboard/events?id=${ev.id}`} className="inline-flex items-center gap-1.5 text-ink hover:underline">
                      <StatusDot status="bad" label={`${ev.name}: ${ev.tasksOverdue} checklist item${ev.tasksOverdue === 1 ? '' : 's'} overdue`} />
                    </Link>
                  ))}
                  {/* SHEET-3 / FILL-1 (Cam 2026-11-06, "more understandable", "fully filled"): the colour of a group is the money; In, M and R say who they are. */}
                  <div className="ml-auto max-md:hidden flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-soft">
                    <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="w-3.5 h-3.5 rounded-sm bg-paid-fill shadow-[0_0_0_1px_var(--color-line)]" />Paid</span>
                    <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="w-3.5 h-3.5 rounded-sm bg-owes-fill shadow-[0_0_0_1px_var(--color-line)]" />Owes</span>
                    <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="w-3.5 h-3.5 rounded-sm bg-bad-fill shadow-[0_0_0_1px_var(--color-line)]" />Declined or no-show</span>
                    <span aria-hidden="true" className="w-px h-3.5 bg-line-strong mx-1" />
                    <span><b className="font-semibold text-ink">In</b> checked in</span>
                    <span><b className="font-semibold text-ink">M</b> member</span>
                    <span><b className="font-semibold text-ink">R</b> resident</span>
                  </div>
                </div>
              {sheetView === 'calendar' ? (
                <div className="bg-paper/70 p-3 sm:p-4 rounded-b-lg">
                  <TeeSheetCalendar selectedDate={selectedDate} today={today()} onPick={d => { setSelectedDate(d); setSheetView('grid'); }} />
                </div>
              ) : loading ? (
                // SHELL-SPEED (Cam 2026-11-30): the rows' grey outline, not a spinner.
                <div className="p-3 sm:p-4"><TeeSheetRowsSkeleton rows={10} /></div>
              ) : sheetError ? null : teeTimes.length === 0 ? (
                <div className="text-center py-16">
                  <p className="font-medium text-ink mb-4">No tee times this day</p>
                  {access.can('sheet.edit_times') && <button onClick={() => setShowAddModal(true)} className="bg-pine hover:bg-pine-hover text-white px-5 py-2.5 rounded-md text-[12.5px] font-medium transition-colors">Add tee time</button>}
                </div>
              ) : (
                <div className="bg-paper/70 p-3 sm:p-4 rounded-b-lg max-md:pb-28">
                  {q && visibleTimes.length === 0 && <p className="text-center py-6 text-ink-muted text-sm">No bookings match &quot;{search}&quot; on this date.</p>}
                  {sheetView === 'list' ? (
                    <TeeSheetList
                      slots={visibleTimes}
                      litIds={justCheckedIn}
                      isPast={t => selectedDate < today() || (selectedDate === today() && t.time <= nowHM)}
                      selectedId={panelId}
                      showMoney={access.can('money.payments') || access.can('sheet.counter_payment') || access.can('sheet.checkin')}
                      onSelect={setPanelId} />
                  ) : (
                  <TeeSheetRows
                    slots={visibleTimes}
                    litIds={justCheckedIn}
                    isPast={t => selectedDate < today() || (selectedDate === today() && t.time <= nowHM)}
                    isGone={selectedDate === today() && !q ? (t => lateForAdding(t.time, nowHM)) : undefined}
                    nextUpId={nextUpId}
                    selectedId={panelId}
                    canMove={access.can('sheet.move')}
                    canMoveCheckedIn={selectedDate >= today()}
                    onMove={(g: BoardGroup, fromId, toId) => setMoveTarget({
                      booking: { id: g.id, golferName: g.golferName, players: g.players, emailable: !g.golferEmail.endsWith('@noemail.greenreserve.app'), checkedIn: g.status === 'completed' },
                      fromTeeTimeId: fromId, toTeeTimeId: toId,
                    })}
                    onSelect={setPanelId} />
                  )}
                </div>
              )}
              </div>
            </>
          )}
        </div>
      </main>

      {/* ── MSG-1: message the day's golfers ── */}
      {barMenuOpen && (
        <Modal title={MORE_LABEL} onClose={() => setBarMenuOpen(false)} size="sm">
          <div className="flex flex-col gap-1">
            <label className="sr-only" htmlFor="sheet-search-phone">{FIND_LABEL}</label>
            <div className="relative mb-2">
              <Search aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-faint pointer-events-none" />
              <input id="sheet-search-phone" type="search" value={search} onChange={e => setSearch(e.target.value)}
                className="ui-search w-full bg-paper op-well rounded-md pl-9 pr-3 py-2 text-[14px] text-ink border border-transparent focus:border-pine/40 outline-none" />
            </div>
            {selectedDate >= today() && wxTabs.length > 0 && (
              <button type="button" onClick={() => { setBarMenuOpen(false); setFrostOpen(true); setWxMode(wxTabs[0][0]); setWxSpan(selectedDate === today() ? 'rest' : 'day'); setFrostPlan(null); setFrostPlanKey(''); setFrostErr(''); setFrostApplyErr(''); setFrostResult(null); setWxPlan(null); setWxPlanKey(''); setWxErr(''); setWxApplyErr(''); setWxResult(null); }}
                className="w-full min-h-[44px] px-2 flex items-center text-left text-[14px] text-ink rounded-md hover:bg-paper">{WX_LABEL}</button>
            )}
            <a href={`/dashboard/starter?date=${selectedDate}`} target="_blank" rel="noreferrer" onClick={() => setBarMenuOpen(false)}
              className="w-full min-h-[44px] px-2 flex items-center text-[14px] text-ink rounded-md hover:bg-paper">{STARTER_LABEL}</a>
            <button type="button" onClick={() => { setBarMenuOpen(false); refreshBtn.current?.click(); }}
              className="w-full min-h-[44px] px-2 flex items-center text-left text-[14px] text-ink rounded-md hover:bg-paper">Refresh the sheet</button>
            {access.can('sheet.message_golfers') && (
              <button type="button" onClick={() => { setBarMenuOpen(false); setMessageOpen(true); }}
                className="w-full min-h-[44px] px-2 flex items-center text-left text-[14px] text-ink rounded-md hover:bg-paper">{msgLabel(selectedDate === today())}</button>
            )}
          </div>
        </Modal>
      )}
      {lateOpen && (
        <Modal title={lateLabel(lateGroups.length)} onClose={() => setLateOpen(false)} size="sm">
          <div className="flex flex-col">
            {lateGroups.map(({ tt, b, ago }) => (
              <button key={b.id} type="button" onClick={() => { setLateOpen(false); setPanelId(tt.id); }}
                className="w-full min-h-[44px] py-2 flex items-baseline justify-between gap-3 text-left text-[14px] text-ink border-b border-line last:border-b-0">
                <span>{fmtTime(tt.time)} {b.golferName}</span><span className="text-ink-muted tabular-nums">{ago < 60 ? `${ago}m` : `${Math.floor(ago / 60)}h`}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {messageOpen && <GolferMessageModal date={selectedDate} onClose={() => setMessageOpen(false)} />}

      {/* ── TT-CARD (Cam 2026-10-19, "do your idea"): the time's card. On a
          laptop it sits beside the sheet with no backdrop, so staff still see
          who's next, can tap another time or drag a group; on a phone it is a
          full sheet that slides up. Everything for the time in one place. ── */}
      {panelSlot && (() => {
        // PARTIAL-1: a part split off a group sits right under that group.
        const groups = (() => {
          const all = panelSlot.bookings ?? [];
          const top = all.filter(g => !g.splitFromId || !all.some(p => p.id === g.splitFromId));
          const under = (id: string): Booking[] => all.filter(g => g.splitFromId === id).flatMap(g => [g, ...under(g.id)]);
          return top.flatMap(g => [g, ...under(g.id)]);
        })();
        const open = panelSlot.playersAvailable - panelSlot.playersBooked;
        const past = selectedDate < today() || (selectedDate === today() && panelSlot.time < nowHM);
        const nobodyBooked = !(panelSlot.bookings ?? []).some(b => b.status === 'confirmed' || b.status === 'completed');
        return (
          // TT-CARD mockup: on a laptop the card is as tall as what it holds (up to the screen), not a full-height drawer.
          <div className="fixed inset-0 z-40 md:inset-auto md:top-4 md:right-4 md:max-h-[calc(100dvh-2rem)] md:flex md:flex-col md:w-[min(520px,calc(100vw-2rem))]">
            {/* FOCUS-1: dimmed on a phone, where the card is a sheet over the page; on a computer the card sits beside
                the sheet, which stays live so the next time can be picked. */}
            <Scrim className="md:hidden" onDismiss={() => setPanelId(null)} />
            <aside role="dialog" aria-label={`${fmtTime(panelSlot.time)} tee time`}
              className="tt-card absolute inset-x-0 bottom-0 top-12 md:static md:min-h-0 md:max-h-full flex flex-col bg-white rounded-t-lg md:rounded-lg shadow-card overflow-hidden">
              <div className="px-5 pt-4 pb-3 border-b border-line-soft">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-sans font-bold text-ink text-[26px] leading-none tabular-nums">
                      {fmtTime(panelSlot.time)}
                      {panelSlot.id === nextUpId && <span className="ml-2 align-middle text-[12.5px] font-semibold text-pine">Next up</span>}
                    </h2>
                    <p className="text-[13px] text-ink-soft mt-1.5">{fmtDate(selectedDate)}</p>
                  </div>
                  <button onClick={() => setPanelId(null)} className="shrink-0 -mr-1 p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-paper" aria-label="Close"><X className="w-5 h-5" /></button>
                </div>
                <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink">
                  <span>{panelSlot.status === 'blocked' ? <span className="italic text-ink-muted">{panelSlot.event ? `Held for ${panelSlot.event.name}` : 'Blocked'}</span> : <>{panelSlot.playersBooked} of {panelSlot.playersAvailable + (panelSlot.seatsClosed ?? 0)} players · {open > 0 ? `${open} open` : (panelSlot.seatsClosed ?? 0) > 0 ? `${panelSlot.seatsClosed} closed` : <span className="text-bad font-medium">Full</span>}</>}</span>
                  <span className="text-ink-soft">{panelSlot.tee && (teeTimes ?? []).some(t => t.tee !== panelSlot.tee) ? `${panelSlot.tee} · ` : ''}{roundName(panelSlot)} · ${panelSlot.greenFee.toFixed(2)} a player{panelSlot.cartFee > 0 ? ` + $${panelSlot.cartFee.toFixed(2)} cart` : ''}</span>
                  {panelSlot.residentRateCents != null && <span className="text-ink-soft">Residents ${(panelSlot.residentRateCents / 100).toFixed(2)}</span>}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-5">
                {/* Cam 2026-11-08: who checked in, how they paid, and the receipt — no "Next group" button. */}
                {justDone && groups.some(g => g.id === justDone.bookingId) && (() => {
                  return (
                    <div role="status" className="mt-4 rounded-[7px] bg-ok-fill px-4 py-3.5">
                      <p className="flex items-baseline gap-2 text-[15px] font-semibold text-ink"><StatusDot status="ok" />{justDone.name} · {justDone.players} checked in</p>
                      <p className="mt-0.5 text-[13px] text-ink-soft">{justDone.how}</p>
                      {access.can('sheet.checkin') && (() => {
                        const g = groups.find(x => x.id === justDone.bookingId);
                        const hasEmail = !!g && !g.golferEmail.endsWith('@noemail.greenreserve.app');
                        const btn = 'px-3 min-h-[34px] rounded-[7px] border border-line bg-white text-[13px] font-medium text-ink hover:bg-paper disabled:opacity-50';
                        if (receiptDone) return <p className="mt-2 text-[13px] text-ink">{receiptDone === 'Printing' ? 'Receipt opened to print.' : `${receiptDone}.`}</p>;
                        return (
                          <div className="mt-2.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[13px] text-ink-soft mr-1">Receipt</span>
                              <button type="button" disabled={receiptBusy} onClick={() => sendReceipt(justDone.bookingId, 'print')} className={btn}>Print</button>
                              <button type="button" disabled={receiptBusy} onClick={() => g?.hasPhone ? sendReceipt(justDone.bookingId, 'sms') : setReceiptFor({ via: 'sms', to: '' })} className={btn}>Text</button>
                              <button type="button" disabled={receiptBusy} onClick={() => hasEmail ? sendReceipt(justDone.bookingId, 'email') : setReceiptFor({ via: 'email', to: '' })} className={btn}>Email</button>
                              <button type="button" onClick={() => setReceiptDone('No receipt')} className="px-2 min-h-[34px] text-[13px] font-medium text-ink-soft hover:text-ink">No receipt</button>
                            </div>
                            {receiptFor && (
                              <form className="mt-2 flex items-center gap-2" onSubmit={e => { e.preventDefault(); sendReceipt(justDone.bookingId, receiptFor.via, receiptFor.to); }}>
                                <input autoFocus aria-label={receiptFor.via === 'sms' ? 'Mobile number' : 'Email'} inputMode={receiptFor.via === 'sms' ? 'tel' : 'email'} value={receiptFor.to}
                                  onChange={e => setReceiptFor({ ...receiptFor, to: e.target.value })} placeholder={receiptFor.via === 'sms' ? 'Mobile number' : 'Email'}
                                  className="flex-1 bg-white border border-line rounded-[7px] px-2.5 py-1.5 text-[14px] text-ink placeholder-ink-faint" />
                                <button type="submit" disabled={receiptBusy || !receiptFor.to.trim()} className="px-3 min-h-[34px] rounded-[7px] bg-pine hover:bg-pine-hover text-white text-[13px] font-semibold disabled:opacity-50">{receiptBusy ? 'Sending…' : 'Send'}</button>
                              </form>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}
                {groups.length > 0
                  ? <ul className="divide-y divide-line-soft">{groups.map(b => groupRow(b, panelSlot))}</ul>
                  : <p className="py-6 text-[13.5px] text-ink-soft">{panelSlot.status === 'blocked'
                      ? (panelSlot.event
                        ? <>Held for {access.can('events.manage') ? <Link href={`/dashboard/events?id=${panelSlot.event.id}`} className="text-ink underline">{panelSlot.event.name}</Link> : panelSlot.event.name} — golfers can’t book it. To sell this time, change the event.</>
                        : 'This time is blocked — golfers can’t book it.')
                      : 'Nobody is booked yet.'}</p>}
              </div>

              <div className="px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] border-t border-line-soft flex flex-wrap items-center gap-2">
                {/* Cam 2026-10-27: nobody new joins a time LATE_ADD_MINUTES after it went off (claimTeeTime refuses it too). */}
                {panelSlot.status !== 'blocked' && open > 0 && access.can('sheet.walkin') && (selectedDate > today() || (selectedDate === today() && !lateForAdding(panelSlot.time, nowHM))) && (
                  <button onClick={() => { setWalkInLate(false); setWalkInSlot(panelSlot); }} className="px-3.5 min-h-[36px] rounded-md bg-pine hover:bg-pine-hover text-white text-[13px] font-medium">Add players</button>
                )}
                {/* TT-CARD (Cam 2026-11-12): the late walk-in button is gone from the card; LATE-ADD's route path stays. */}
                {/* SEATS-1 (Cam 2026-11-08: "close it by one individual spot or as many as there are"): − closes an open seat,
                    + reopens one. Booked groups are never touched. A full time with nothing closed has nothing to decide. */}
                {access.can('sheet.block') && !panelSlot.event && !past && panelSlot.status !== 'blocked' && (open > 0 || (panelSlot.seatsClosed ?? 0) > 0) && (() => {
                  const closed = panelSlot.seatsClosed ?? 0;
                  const size = panelSlot.playersAvailable + closed;
                  const freeSeats = size - panelSlot.playersBooked; // seats not taken by a group: open + closed
                  return (
                    <div className="w-full flex items-center justify-between gap-3">
                      <span className="text-[13px] text-ink-soft">Open seats{closed > 0 ? <span className="text-ink-muted"> · {closed} closed</span> : ''}</span>
                      <div className="flex items-center gap-1 rounded-lg bg-[var(--op-field)]" role="group" aria-label="Open seats on this time">
                        <button type="button" aria-label="Close a seat" disabled={slotBusy === panelSlot.id || open <= 0} onClick={() => setSeatsClosed(panelSlot, closed + 1)}
                          className="w-9 h-9 rounded-lg text-[16px] text-ink hover:bg-ink/10 active:scale-[.92] transition-transform duration-[120ms] disabled:opacity-40">−</button>
                        <span className="min-w-[4.5rem] text-center text-[14px] tabular-nums text-ink" aria-live="polite"><b>{open}</b> of {freeSeats}</span>
                        <button type="button" aria-label="Reopen a seat" disabled={slotBusy === panelSlot.id || closed <= 0} onClick={() => setSeatsClosed(panelSlot, closed - 1)}
                          className="w-9 h-9 rounded-lg text-[16px] text-ink hover:bg-ink/10 active:scale-[.92] transition-transform duration-[120ms] disabled:opacity-40">+</button>
                      </div>
                    </div>
                  );
                })()}
                {access.can('sheet.block') && !panelSlot.event && !past && panelSlot.status === 'blocked' && (
                  <button type="button" onClick={() => setSeatAccess(panelSlot, 'anyone')} disabled={slotBusy === panelSlot.id} className="px-2 min-h-[36px] text-[13px] font-medium text-pine hover:underline disabled:opacity-50">Closed · reopen this time</button>
                )}
                {access.can('sheet.block') && !panelSlot.event && !past && panelSlot.status !== 'blocked' && panelSlot.staffOnly && (
                  <button type="button" onClick={() => setSeatAccess(panelSlot, 'anyone')} disabled={slotBusy === panelSlot.id} className="px-2 min-h-[36px] text-[13px] font-medium text-pine hover:underline disabled:opacity-50">Hidden online · show it</button>
                )}
                {/* TT-CLOSE (Cam 2026-11-12): Delete time only on a time with nobody booked — the route refuses closing, hiding
                    or deleting a booked time (lib/tee-time-close). The seat stepper and the undo rows above are unchanged. */}
                {nobodyBooked && access.can('sheet.edit_times') && !past && !panelSlot.event && (
                  <button onClick={() => deleteTime(panelSlot)} disabled={slotBusy === panelSlot.id} className="px-2 min-h-[36px] rounded-md text-[13px] font-medium text-bad hover:underline underline-offset-4 disabled:opacity-50">Delete time</button>
                )}
              </div>
            </aside>
          </div>
        );
      })()}

      {/* CHECKOUT-FS (Cam 2026-12-01: "make sure the last thing has that option for the whole receipt thing"): the finish
          screen. The receipt choices and rules are RECEIPT-1's (the card's box below): Text, Email, Print, No receipt — each
          the same send_receipt call, texts only to a number that agreed (the server asks, SmsConsentDialog gets the yes) —
          plus Both, which is the Email send and then the Text send. */}
      {flow && justDone && justDone.bookingId === flow.id && (() => {
        const tt = teeTimes.find(t => t.bookings?.some(x => x.id === justDone.bookingId));
        const g = tt?.bookings?.find(x => x.id === justDone.bookingId);
        const hasEmail = !!g && !g.golferEmail.endsWith('@noemail.greenreserve.app');
        const id = justDone.bookingId;
        return (
          <CheckoutScreen time={tt ? fmtTime(tt.time) : ''} meta={`${fmtDate(selectedDate)}${tt ? ` · ${roundName(tt)}` : ''}`}
            who={<b className="font-semibold text-ink">{justDone.name}</b>}
            step={0} busy={receiptBusy || bothBusy} blocked={receiptAsk} onExit={() => setFlow(null)}>
            <CheckoutStage title={FINISH_TITLE[justDone.account ? 'account' : 'paid']} hint={<span className="inline-flex items-baseline gap-2"><StatusDot status="ok" />{justDone.name} · {justDone.players} checked in · {justDone.how}</span>}
              footer={<button type="button" disabled={receiptBusy || bothBusy} onClick={() => setFlow(null)} className={PAY_BTN + ' sm:max-w-[420px]'}>Done</button>}>
              {access.can('sheet.checkin') && (
                <ReceiptChoices busy={receiptBusy || bothBusy} picked={receiptPick} canBoth={!!g?.hasPhone && hasEmail} ask={receiptFor} done={receiptDone}
                  onAsk={to => receiptFor && setReceiptFor({ ...receiptFor, to })} onSend={() => receiptFor && sendReceipt(id, receiptFor.via, receiptFor.to)}
                  onPick={async k => {
                    setReceiptPick(k); setReceiptFor(null); receiptBoth.current = k === 'both'; if (k === 'both') setReceiptDone('');
                    if (k === 'text') { if (g?.hasPhone) sendReceipt(id, 'sms'); else setReceiptFor({ via: 'sms', to: '' }); }
                    else if (k === 'email') { if (hasEmail) sendReceipt(id, 'email'); else setReceiptFor({ via: 'email', to: '' }); }
                    else if (k === 'both') { setBothBusy(true); try { await sendReceipt(id, 'email'); await sendReceipt(id, 'sms'); } finally { setBothBusy(false); } }
                    else if (k === 'print') sendReceipt(id, 'print');
                    else setReceiptDone('No receipt');
                  }} />
              )}
            </CheckoutStage>
          </CheckoutScreen>
        );
      })()}

      {/* ── ACT-1: move a group to another time ── */}
      {pinAsk && <ManagerPinDialog ask={pinAsk.ask} onClose={() => setPinAsk(null)} onApproved={a => { const go = pinAsk.go; setPinAsk(null); go(a); }} />}
      {moveTarget && (
        <MoveGroupModal booking={moveTarget.booking} fromTeeTimeId={moveTarget.fromTeeTimeId} initialPickId={moveTarget.toTeeTimeId} date={selectedDate} today={today()} nowHM={nowHM}
          onClose={() => setMoveTarget(null)}
          onMoved={toDate => { setMoveTarget(null); if (toDate !== selectedDate) setSelectedDate(toDate); else loadTimes(selectedDate, true); }} />
      )}

      {/* ── Add Tee Time Modal ── */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <Scrim />
          <div className="bg-white border border-line w-full sm:max-w-sm rounded-t-lg sm:rounded-lg p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-serif font-semibold text-ink text-[17px]">Add tee time — {fmtDate(selectedDate)}</h3>
              <button onClick={() => setShowAddModal(false)} className="text-ink-muted hover:text-ink" aria-label="Close"><X className="w-5 h-5"/></button>
            </div>
            {/* ADDTIME-1: a new time opens its card, ready to book. */}
            <AddTeeTimeForm date={selectedDate} dayTimes={teeTimes} canPrice={!access.isStaff} onSave={async id => { setShowAddModal(false); await loadTimes(selectedDate); setPanelId(id); }} onCancel={()=>setShowAddModal(false)}/>
          </div>
        </div>
      )}

      {/* ── SMS-1: ask before texting a pay link to a number that never agreed ── */}
      {receiptAsk && justDone && (
        <SmsConsentDialog what="the receipt" courseName={courseName} name={justDone.name} busy={receiptBusy} yes={receiptAskYes} onYes={setReceiptAskYes}
          onSend={() => sendReceipt(justDone.bookingId, 'sms', receiptFor?.to ?? '', true)} onClose={() => setReceiptAsk(false)} />
      )}
      {textAsk && (
        <SmsConsentDialog courseName={courseName} name={textAsk.golferName} busy={rowBusy === textAsk.id} yes={textAskYes} onYes={setTextAskYes}
          onEmail={textAsk.golferEmail && !textAsk.golferEmail.endsWith('@noemail.greenreserve.app') ? () => { const b = textAsk; setTextAsk(null); sendPayLink(b, 'email'); } : undefined}
          onSend={() => sendPayLink(textAsk, 'sms', true)} onClose={() => setTextAsk(null)} />
      )}

      {/* ── WX-1 Weather: cancel times, or B-9 delay start — preview, then confirm ── */}
      {frostOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <Scrim busy={frostBusy || wxBusy} />
          <div className="bg-white w-full sm:max-w-md rounded-t-lg sm:rounded-lg shadow-card p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-serif font-semibold text-ink text-[17px]">Weather delay or cancel — {fmtDate(selectedDate)}</h3>
              <button onClick={() => setFrostOpen(false)} disabled={frostBusy || wxBusy} className="text-ink-muted hover:text-ink disabled:opacity-40" aria-label="Close"><X className="w-5 h-5"/></button>
            </div>
            {!frostResult && !wxResult && wxTabs.length > 1 && (
              <div role="tablist" aria-label="What do you need to do?" className="grid grid-cols-2 gap-1 border-b border-line mb-4">
                {wxTabs.map(([k, l]) => (
                  <button key={k} role="tab" aria-selected={wxMode === k} disabled={frostBusy || wxBusy} onClick={() => setWxMode(k)}
                    className={'py-2.5 -mb-px border-b-2 text-[13px] font-medium transition-colors ' + (wxMode === k ? 'text-ink border-[var(--op-focus,var(--color-pine))]' : 'text-ink-muted border-transparent hover:text-ink')}>{l}</button>
                ))}
              </div>
            )}
            {wxMode === 'cancel' ? (wxResult ? (
              <div>
                <p className="text-[13.5px] text-ink mb-3"><b>Play called off.</b> {wxResult.cancelled} group{wxResult.cancelled === 1 ? '' : 's'} cancelled with no fee, {wxResult.blocked} time{wxResult.blocked === 1 ? '' : 's'} blocked.</p>
                {wxResult.feeRefundsFailed > 0 && <p className="text-[13px] text-bad mb-3">{wxResult.feeRefundsFailed} hold fee{wxResult.feeRefundsFailed === 1 ? '' : 's'} could not be refunded automatically — refund {wxResult.feeRefundsFailed === 1 ? 'it' : 'them'} from Money → Cancellations.</p>}
                {wxResult.calls.length > 0 ? (
                  <>
                    <p className="text-[13px] text-bad font-semibold mb-1.5">Call these golfers:</p>
                    <ul className="divide-y divide-line border-y border-line text-[13px] mb-4">
                      {wxResult.calls.map((c, i) => <li key={i} className="flex justify-between gap-3 py-1.5"><span>{c.name} · {c.players}</span><span className="text-ink-soft text-right">{c.why}</span></li>)}
                    </ul>
                  </>
                ) : <p className="text-[13px] text-ink-soft mb-4">Every cancelled golfer was emailed.</p>}
                <button onClick={() => { setFrostOpen(false); setWxResult(null); }} className="w-full bg-pine hover:bg-pine-hover text-white py-2.5 rounded-md text-[13px] font-semibold">Done</button>
              </div>
            ) : (<>
            <div role="radiogroup" aria-label="Which times" className={'grid gap-1 mb-3 text-[13px] ' + (selectedDate === today() ? 'grid-cols-3' : 'grid-cols-2')}>
              {(selectedDate === today() ? [['rest', 'Rest of today'], ['day', 'Whole day'], ['custom', 'Custom']] as const : [['day', 'Whole day'], ['custom', 'Custom']] as const).map(([v, l]) => (
                <button key={v} type="button" role="radio" aria-checked={wxSpan === v} disabled={wxBusy} onClick={() => setWxSpan(v)}
                  className={'py-2 rounded-md border font-medium transition-colors disabled:opacity-50 ' + (wxSpan === v ? 'border-pine/40 bg-pine/5 text-ink' : 'border-line text-ink-soft hover:border-line-strong')}>{l}</button>
              ))}
            </div>
            {wxSpan === 'custom' && (
              <div className="grid grid-cols-2 gap-2 mb-3">
                <div><label htmlFor="wx-from" className="block text-[12.5px] text-ink-muted mb-1.5">From</label>
                  <input id="wx-from" type="time" value={wxFrom} disabled={wxBusy} onChange={e => setWxFrom(e.target.value)} className={iCls}/></div>
                <div><label htmlFor="wx-to" className="block text-[12.5px] text-ink-muted mb-1.5">To <span className="text-ink-faint">(blank = close)</span></label>
                  <input id="wx-to" type="time" value={wxTo} disabled={wxBusy} onChange={e => setWxTo(e.target.value)} className={iCls}/></div>
              </div>
            )}
            <label htmlFor="wx-note" className="block text-[12.5px] text-ink-muted mb-1.5">Note in the email <span className="text-ink-faint">(optional)</span></label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {WX_NOTES.map(n => (
                <button key={n} type="button" disabled={wxBusy} onClick={() => setWxReason(n)} aria-pressed={wxReason === n}
                  className={'px-2.5 py-1 rounded-md border text-[12.5px] transition-colors ' + (wxReason === n ? 'border-pine/40 bg-pine/5 text-ink' : 'border-line text-ink-soft hover:border-line-strong')}>{n}</button>
              ))}
            </div>
            <input id="wx-note" value={wxReason} maxLength={200} disabled={wxBusy} onChange={e => setWxReason(e.target.value)} placeholder="Or write your own" className={iCls + ' w-full mb-4'}/>
            {wxApplyErr && <p role="alert" className="text-[13px] text-bad mb-3">{wxApplyErr}</p>}
            {wxErr && <p className="text-[13px] text-bad mb-3">{wxErr}</p>}
            <div className="mb-4" aria-live="polite">
              {!wxPlan ? <p className="text-[13px] text-ink-muted">{wxChecking ? 'Checking the sheet…' : ''}</p>
                : wxPlan.groups.length === 0 ? <p className="text-[13px] text-ink-soft">No groups booked{wxPlan.teeTimeIds.length ? ` · ${wxPlan.teeTimeIds.length} time${wxPlan.teeTimeIds.length === 1 ? '' : 's'} blocked` : ''}.</p>
                : (<>
                  <p className="text-[13.5px] text-ink mb-1.5"><b>{wxPlan.groups.length} group{wxPlan.groups.length === 1 ? '' : 's'} · {wxPlan.groups.reduce((n, g) => n + g.players, 0)} players</b> cancelled · {wxPlan.teeTimeIds.length} time{wxPlan.teeTimeIds.length === 1 ? '' : 's'} blocked</p>
                  <ul className="divide-y divide-line text-[13px] border-y border-line max-h-48 overflow-y-auto">
                    {wxPlan.groups.map(g => (
                      <li key={g.bookingId} className="flex justify-between gap-3 py-1.5"><span>{g.name} · {g.players}</span><span className={'tabular-nums ' + (g.noEmail ? 'text-bad' : 'text-ink-soft')}>{fmtTime(g.time)}{g.noEmail ? ' · no email, call' : ''}</span></li>
                    ))}
                  </ul>
                </>)}
              {wxPlan?.startedBefore && <p className="text-[12px] text-ink-muted mt-1.5">Times up to {fmtTime(wxPlan.startedBefore)} have gone out and stay as they are.</p>}
            </div>
            <p className="text-[12.5px] text-ink-soft mb-2">No fees · holds refunded · golfers emailed</p>
            <div className="flex gap-2">
              <button onClick={() => setFrostOpen(false)} disabled={wxBusy} className="flex-1 border border-line text-ink-soft py-2.5 rounded-md text-[13px] font-medium hover:border-line-strong disabled:opacity-50">Close</button>
              <button disabled={!wxPlan || wxBusy || wxChecking || wxPlanKey !== wxKey || wxPlan.teeTimeIds.length === 0} onClick={async () => {
                if (!wxPlan || wxBusy || wxPlanKey !== wxKey) return;
                setWxBusy(true); setWxApplyErr('');
                // The window the plan on screen was made for — Rest of today keeps the start it was previewed with.
                const win = wxSpan === 'day' ? {} : { from: wxPlan.from, to: wxPlan.to };
                const r = await dfetch<{ cancelled: WxGroup[]; failed: (WxGroup & { error: string })[]; feeRefundsFailed: number; blocked: number }>('/api/operator/weather-cancel', { method: 'POST', body: JSON.stringify({ date: selectedDate, ...win, reason: wxReason, apply: true }) });
                setWxBusy(false);
                if (!r.ok) {
                  // Review 2026-10-04: a failure partway used to read "Nothing was changed" —
                  // some groups may already be cancelled and emailed. Say so and refresh.
                  setWxApplyErr(r.status >= 500 || r.status === 0
                    ? `The cancellation stopped partway${r.status ? ` (error ${r.status})` : ''}. Some groups may already be cancelled and emailed — the sheet has been refreshed; check it, then run Weather again for any still booked.`
                    : r.error);
                  loadTimes(selectedDate); return;
                }
                const calls: FrostCall[] = [
                  ...r.data.failed.map(f => ({ name: f.name, players: f.players, why: `${fmtTime(f.time)} — NOT cancelled: ${f.error}` })),
                  ...r.data.cancelled.filter(c => c.noEmail).map(c => ({ name: c.name, players: c.players, why: `${fmtTime(c.time)} — cancelled, no email on file` })),
                ];
                toast(`Play called off: ${r.data.cancelled.length} group${r.data.cancelled.length === 1 ? '' : 's'} cancelled.`, calls.length ? 'warn' : 'ok');
                setWxPlan(null); setWxPlanKey(''); setWxResult({ cancelled: r.data.cancelled.length, blocked: r.data.blocked, feeRefundsFailed: r.data.feeRefundsFailed, calls }); loadTimes(selectedDate, true);
              }} className="flex-1 bg-bad hover:bg-bad/90 text-white py-2.5 rounded-md text-[13px] font-semibold disabled:opacity-50">
                {wxBusy ? 'Cancelling…' : wxSpan === 'custom' && !/^\d\d:\d\d$/.test(wxFrom) ? 'Pick a start time' : !wxPlan || wxPlanKey !== wxKey ? (wxErr ? 'Fix the times' : 'Checking…')
                  : wxPlan.groups.length > 0 ? `Cancel ${wxPlan.groups.length} group${wxPlan.groups.length === 1 ? '' : 's'}`
                  : wxPlan.teeTimeIds.length > 0 ? `Block ${wxPlan.teeTimeIds.length} time${wxPlan.teeTimeIds.length === 1 ? '' : 's'}` : 'Nothing to cancel'}
              </button>
            </div>
            </>)) : frostResult ? (
              <div>
                <p className="text-[13.5px] text-ink mb-3"><b>Frost delay set.</b> {frostResult.moved} group{frostResult.moved === 1 ? '' : 's'} moved, {frostResult.blocked} time{frostResult.blocked === 1 ? '' : 's'} blocked.</p>
                {frostResult.calls.length > 0 ? (
                  <>
                    <p className="text-[13px] text-bad font-semibold mb-1.5">Call these golfers:</p>
                    <ul className="divide-y divide-line border-y border-line text-[13px] mb-4">
                      {frostResult.calls.map((c, i) => <li key={i} className="flex justify-between py-1.5"><span>{c.name} · {c.players}</span><span className="text-ink-soft">{c.why}</span></li>)}
                    </ul>
                  </>
                ) : <p className="text-[13px] text-ink-soft mb-4">Every moved golfer was emailed their new time.</p>}
                <button onClick={() => { setFrostOpen(false); setFrostResult(null); }} className="w-full bg-pine hover:bg-pine-hover text-white py-2.5 rounded-md text-[13px] font-semibold">Done</button>
              </div>
            ) : (<>
            <label htmlFor="frost-time" className="block text-[12.5px] text-ink-muted mb-1.5">New first tee time</label>
            <input id="frost-time" type="time" value={frostTime} disabled={frostBusy} onChange={e => setFrostTime(e.target.value)} className={iCls + ' w-full mb-4'}/>
            {frostApplyErr && <p role="alert" className="text-[13px] text-bad mb-3">{frostApplyErr}</p>}
            {frostErr && <p className="text-[13px] text-bad mb-3">{frostErr}</p>}
            {frostPlan && (
              <div className="mb-4">
                {frostPlan.moves.length + frostPlan.unplaced.length === 0 ? (
                  <p className="text-[13px] text-ink-soft">No groups are booked before {fmtTime(frostTime)}. {frostPlan.blockTeeTimeIds.length} empty time{frostPlan.blockTeeTimeIds.length === 1 ? '' : 's'} will be blocked.</p>
                ) : (
                  <ul className="divide-y divide-line text-[13px] border-y border-line">
                    {frostPlan.moves.map(m => (
                      <li key={m.bookingId} className="flex justify-between py-1.5"><span>{m.name} · {m.players}</span><span className="tabular-nums text-ink-soft">{fmtTime(m.fromTime)} → <b className="text-ink">{fmtTime(m.toTime)}</b></span></li>
                    ))}
                    {frostPlan.unplaced.map(u => (
                      <li key={u.bookingId} className="flex justify-between py-1.5 text-bad"><span>{u.name} · {u.players}</span><span>{fmtTime(u.time)} — no open time fits, call them</span></li>
                    ))}
                  </ul>
                )}
                <p className="text-[12px] text-ink-soft mt-2">{frostPlan.blockTeeTimeIds.length} time{frostPlan.blockTeeTimeIds.length === 1 ? '' : 's'} before {fmtTime(frostTime)} will be blocked.</p>
              </div>
            )}
            <p className="text-[12.5px] text-ink-soft mb-2">Nobody cancelled · prices kept · moved golfers emailed</p>
            <div className="flex gap-2">
              <button onClick={() => setFrostOpen(false)} disabled={frostBusy} className="flex-1 border border-line text-ink-soft py-2.5 rounded-md text-[13px] font-medium hover:border-line-strong disabled:opacity-50">Close</button>
              <button disabled={!frostPlan || frostBusy || frostChecking || frostPlanKey !== `${selectedDate}|${frostTime}` || frostPlan.blockTeeTimeIds.length + frostPlan.moves.length === 0} onClick={async () => {
                if (frostBusy || frostPlanKey !== `${selectedDate}|${frostTime}`) return;
                setFrostBusy(true); setFrostApplyErr('');
                const r = await dfetch<{ moved: { name: string; players: number; toTime: string; emailed: boolean | null }[]; unplaced: { name: string; players: number; time: string }[]; blocked: number }>('/api/operator/frost-delay', { method: 'POST', body: JSON.stringify({ date: selectedDate, newStart: frostTime, apply: true }) });
                setFrostBusy(false);
                if (!r.ok) { setFrostApplyErr(r.error); return; }
                const calls: FrostCall[] = [
                  ...r.data.unplaced.map(u => ({ name: u.name, players: u.players, why: `${fmtTime(u.time)} — no open time fit` })),
                  ...r.data.moved.filter(m => m.emailed !== true).map(m => ({ name: m.name, players: m.players, why: `moved to ${fmtTime(m.toTime)} — ${m.emailed === false ? 'email failed' : 'no email on file'}` })),
                ];
                toast(`Frost delay set: ${r.data.moved.length} group${r.data.moved.length === 1 ? '' : 's'} moved.`, calls.length ? 'warn' : 'ok');
                setFrostPlan(null); setFrostPlanKey(''); setFrostResult({ moved: r.data.moved.length, blocked: r.data.blocked, calls }); loadTimes(selectedDate, true);
              }} className="flex-1 bg-pine hover:bg-pine-hover text-white py-2.5 rounded-md text-[13px] font-semibold disabled:opacity-50">
                {frostBusy ? 'Applying…' : !/^\d\d:\d\d$/.test(frostTime) ? 'Pick a time' : !frostPlan || frostPlanKey !== `${selectedDate}|${frostTime}` ? (frostErr ? 'Pick another time' : 'Checking…')
                  : frostPlan.moves.length > 0 ? `Move ${frostPlan.moves.length} group${frostPlan.moves.length === 1 ? '' : 's'}`
                  : frostPlan.blockTeeTimeIds.length > 0 ? `Block ${frostPlan.blockTeeTimeIds.length} time${frostPlan.blockTeeTimeIds.length === 1 ? '' : 's'}` : 'Nothing to do'}
              </button>
            </div>
            {frostPlan && frostPlan.moves.length === 0 && frostPlan.blockTeeTimeIds.length === 0 && (
              <p className="text-[12px] text-ink-soft mt-2">There are no tee times before {fmtTime(frostTime)} to move or block{frostPlan.unplaced.length ? ' — the groups in red have nowhere to go; call them' : ''}.</p>
            )}
            </>)}
          </div>
        </div>
      )}

      {/* ── SD-5: Walk-in / phone booking ── */}
      {walkInSlot && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <Scrim />
          <div className="bg-white border border-line w-full sm:max-w-sm rounded-t-lg sm:rounded-lg p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-serif font-semibold text-ink text-[17px]">{walkInLate ? 'Already played' : 'Walk-in'} — {fmtTime(walkInSlot.time)}</h3>
              <button onClick={() => setWalkInSlot(null)} className="text-ink-muted hover:text-ink"><X className="w-5 h-5"/></button>
            </div>
            <WalkInForm slot={walkInSlot} late={walkInLate} courseName={courseName} onSave={(msg, tone) => { setWalkInSlot(null); toast(msg, tone ?? 'ok'); loadTimes(selectedDate, true); }} onCancel={() => setWalkInSlot(null)} />
          </div>
        </div>
      )}

      {/* ── Card Check-In Modal ── */}
      {cardModalBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <Scrim />
          <CardStripe onCancel={() => { setCardModalBooking(null); setCardModalReason(''); setCardModalShowed(undefined); }}>
            <CardCheckInModal booking={cardModalBooking} reason={cardModalReason} showed={cardModalShowed} onConfirm={(pmId) => checkInWithCard(cardModalBooking, pmId)} onCancel={() => { setCardModalBooking(null); setCardModalReason(''); setCardModalShowed(undefined); }}/>
          </CardStripe>
        </div>
      )}

      {/* ── Course Alert Modal ── */}
      {showConditions && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <Scrim />
          <div className="bg-white border border-line w-full max-w-sm rounded-lg p-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-serif font-semibold text-ink text-[17px]">Course alert</h3>
              <button onClick={() => setShowConditions(false)} className="text-ink-muted hover:text-ink"><X className="w-5 h-5"/></button>
            </div>
            <p className="text-sm text-ink-soft mb-3">A short notice at the top of your booking page, like “Cart path only today”. Leave blank to clear.</p>
            <textarea value={conditionsInput} onChange={e=>setConditionsInput(e.target.value)} rows={3} maxLength={280}
              placeholder="e.g. Cart paths only through Sunday"
              className={iCls + ' w-full mb-1 resize-none'}/>
            <p className="text-[12px] text-ink-muted mb-3 text-right">{conditionsInput.length}/280</p>
            {access.can('sheet.message_golfers') && (
              <label className="flex items-start gap-2 mb-4 text-[13px] text-ink cursor-pointer">
                <input type="checkbox" checked={alertEmail} onChange={e => setAlertEmail(e.target.checked)} disabled={!conditionsInput.trim()} className="mt-0.5 accent-pine"/>
                <span>Also email everyone booked today<span className="block text-[12px] text-ink-muted">Sends this notice to today’s golfers who have an email on file.</span></span>
              </label>
            )}
            <div className="flex gap-3">
              <button onClick={() => setShowConditions(false)} className="flex-1 border border-line text-ink-soft py-2.5 rounded-md text-[12.5px] font-medium hover:border-line-strong transition-colors">Cancel</button>
              <SaveButton holdWhileSaved onClick={saveConditions} busy={savingConditions} state={alertFb.state}
                className="flex-1 bg-pine hover:bg-pine-hover text-white py-2.5 rounded-md text-[12.5px] font-medium disabled:opacity-50 transition-colors">
                {conditionsInput ? 'Save alert' : 'Clear alert'}
              </SaveButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardRouteSkeleton />}>
      <DashboardPageInner/>
    </Suspense>
  );
}

/* ─── SD-5: Walk-in / phone booking form ───────────────────────────────── */
function WalkInForm({ slot, late, courseName, onSave, onCancel }: { slot: TeeTime; late: boolean; courseName: string; onSave: (msg: string, tone?: 'ok' | 'warn') => void; onCancel: () => void }) {
  const spots = Math.max(0, slot.playersAvailable - slot.playersBooked);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  // SMS-1: staff read the script; ticked only after the golfer says yes. Never on by default.
  const [smsYes, setSmsYes] = useState(false);
  const [email, setEmail] = useState('');
  const [players, setPlayers] = useState(Math.min(2, spots) || 1);
  // CART-1: a cart-only tee time charges the cart for everyone (the route forces it too).
  const cartForced = slot.walkingAllowed === false;
  // Tee audit 11: unticked unless the time can't be walked (cartForced) — a walking group was charged a cart by default.
  const [cartPick, setCart] = useState(false);
  const cart = cartForced || cartPick;
  const [source, setSource] = useState<'walk_in' | 'phone'>('walk_in');
  // Cam 2026-10-01: "when one person gets checked in it's automatically
  // checking in other people — this has to be separate." No code path checks
  // in more than one booking; this box being ON by default did — every walk-in
  // added to a slot arrived already checked in and paid. Each group is now
  // checked in on its own row, by choice, unless staff tick this.
  // Tee audit 21: a walk-in who already played (late) is usually paying now — ticked for them, so they
  // aren't left unpaid and flagged late. Only for logins that can take payment at the counter.
  const access = useDashboardAccess();
  const canCash = access.takesCash && access.can('sheet.counter_payment'); // CASH-OFF-WORDS: no "Paying cash now" when cash is off
  const [checkInNow, setCheckInNow] = useState(late);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  // Revamp 3 dead end 20: the rate staff pick — the time's standard, resident, senior or junior price, or a membership.
  const [rate, setRate] = useState('standard');
  // PRICE-1: a promo code the golfer gives — priced and checked by the server.
  const [promo, setPromo] = useState('');
  // Members (Cam 2026-10-29): the member shows their membership and is picked by name; a course
  // that allows it (Settings) can also pick any membership. Rate 'member' = picking one now.
  const [tiers, setTiers] = useState<{ id: string; name: string }[]>([]);
  const [memberQ, setMemberQ] = useState('');
  const [memberHits, setMemberHits] = useState<{ id: string; name: string; tier: string }[]>([]);
  const [member, setMember] = useState<{ id: string; name: string; tier: string } | null>(null);
  // PRICE-3: rounds from a golfer's round pack.
  const [pack, setPack] = useState<Holding | null>(null);
  // Member / resident prices switched off in Settings aren't offered (the server refuses them too).
  const [switches, setSwitches] = useState<{ membersOn: boolean; residentsOn: boolean }>({ membersOn: true, residentsOn: true });
  useEffect(() => { dfetch<{ tiers: { id: string; name: string }[]; membersOn?: boolean; residentsOn?: boolean }>('/api/operator/counter-members').then(r => { if (r.ok) { setTiers(r.data.tiers); setSwitches({ membersOn: r.data.membersOn !== false, residentsOn: r.data.residentsOn !== false }); } }); }, []);
  useEffect(() => {
    if (rate !== 'member' || memberQ.trim().length < 2) { setMemberHits([]); return; }
    const t = setTimeout(() => { dfetch<{ members: { id: string; name: string; tier: string }[] }>(`/api/operator/counter-members?q=${encodeURIComponent(memberQ.trim())}`).then(r => { if (r.ok) setMemberHits(r.data.members); }); }, 250);
    return () => clearTimeout(t);
  }, [rate, memberQ]);
  const perCents: Record<string, number | null | undefined> = { resident: switches.residentsOn ? slot.residentRateCents : null, senior: slot.seniorRateCents, junior: slot.juniorRateCents };
  const rates = [['standard', `Standard $${slot.greenFee}`], ...(['resident', 'senior', 'junior'] as const).filter(k => perCents[k] != null).map(k => [k, `${k[0].toUpperCase()}${k.slice(1)} $${((perCents[k] as number) / 100).toFixed(0)}`]), ...(switches.membersOn ? [['member', 'Member']] : []), ...(ROUND_PACKS_ON ? [PACK_RATE] : []), ...tiers.map(t => [`tier:${t.id}`, t.name])];
  const sentRate = rate === 'member' ? (member ? `member:${member.id}` : 'standard') : rate === 'pack' ? (pack ? `pack:${pack.lineId}` : 'standard') : rate;
  const inp = 'bg-paper border border-line rounded-md px-3 py-2 text-sm text-ink outline-none focus:border-pine/40 focus:ring-2 focus:ring-pine/10 transition-colors w-full';
  // A membership is priced by the server (its member and guest rules); the rest show here.
  const green = rate in perCents && perCents[rate] != null ? (perCents[rate] as number) / 100 : slot.greenFee;
  const total = rate.startsWith('tier:') || rate === 'member' || rate === 'pack' ? null : (green + (cart ? slot.cartFee : 0)) * players;

  // DUPLICATE-GUARD (Build 2026-12-08): the server refuses the same booking made a moment ago; staff see why and can
  // add it anyway (two real groups can share a name), which resends with allowDuplicate.
  const [dup, setDup] = useState(false);
  async function save(anyway = false) {
    setSaving(true); setErr(''); setDup(false);
    const r = await dfetch<{ emailSent: boolean | null; cashError?: string }>('/api/operator/bookings', {
      method: 'POST', body: JSON.stringify({ teeTimeId: slot.id, golferName: name, golferPhone: phone, golferEmail: email, ...(smsYes && phone.replace(/\D/g, '').length >= 10 ? { smsConsent: 'verbal' } : {}), players, cartSelected: cart, source, rate: sentRate, ...(promo.trim() ? { promoCode: promo.trim() } : {}), checkInNow: source === 'walk_in' && checkInNow && canCash, ...(late ? { late: true } : {}), ...(anyway ? { allowDuplicate: true } : {}) }),
    });
    setSaving(false);
    if (!r.ok) { setErr(r.error); setDup(r.code === 'duplicate_booking'); return; }
    if (r.data?.cashError) { onSave(r.data.cashError, 'warn'); return; }
    const sent = r.data?.emailSent;
    onSave(`${name} added${source === 'walk_in' && checkInNow && canCash ? ' — cash taken, checked in' : ''}${sent === true ? ' — confirmation emailed' : sent === false ? ' — the confirmation email did not send' : ''}.`);
  }

  return (
    <div className="space-y-3">
      <div className={'flex gap-1 bg-paper border border-line rounded-md p-1' + (late ? ' hidden' : '')}>
        {([['walk_in', 'Walk-in'], ['phone', 'Phone booking']] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setSource(k)}
            className={'flex-1 py-1.5 rounded-md text-[12.5px] font-medium transition-colors ' + (source === k ? 'bg-white text-ink border border-line' : 'text-ink-muted hover:text-ink')}>{label}</button>
        ))}
      </div>
      <div>
        <label className="block text-[13px] font-semibold text-ink mb-1">Name</label>
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Golfer’s name" autoFocus className={inp} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-[13px] font-semibold text-ink mb-1">Phone <span className="font-normal text-ink-muted">(optional)</span></label>
          <input value={phone} onChange={e => { setPhone(e.target.value); setSmsYes(false); }} className={inp} />
        </div>
        <div>
          <label className="block text-[13px] font-semibold text-ink mb-1">Players <span className="font-normal text-ink-muted">({spots} open)</span></label>
          <input type="number" min={1} max={Math.max(1, spots)} value={players} onChange={e => setPlayers(Math.max(1, Math.min(Math.max(1, spots), Number(e.target.value) || 1)))} className={inp} />
        </div>
      </div>
      {phone.replace(/\D/g, '').length >= 10 && <SmsConsentAsk courseName={courseName} checked={smsYes} onChange={setSmsYes} />}
      <div>
        <label className="block text-[13px] font-semibold text-ink mb-1">Email <span className="font-normal text-ink-muted">{late ? '(optional)' : '(optional — sends a confirmation with a check-in link)'}</span></label>
        <input type="email" value={email} onChange={e => setEmail(e.target.value)} className={inp} />
      </div>
      {slot.cartFee > 0 && (
        <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
          <input type="checkbox" checked={cart} disabled={cartForced} onChange={e => setCart(e.target.checked)} className="accent-pine" />Cart (${slot.cartFee} / player){cartForced ? ' — required on this time' : ''}
        </label>
      )}
      {rates.length > 1 && (
        <label className="block"><span className="block text-[13px] font-semibold text-ink mb-1">Rate</span>
          <select value={rate} onChange={e => { setRate(e.target.value); setMember(null); setPack(null); }} className={inp}>{rates.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
      )}
      {rate === 'member' && (member ? (
        <p className="text-[13px] text-ink">{member.name} · {member.tier} <button type="button" onClick={() => setMember(null)} className="text-pine font-medium hover:underline">Change</button></p>
      ) : (
        <div>
          <input value={memberQ} onChange={e => setMemberQ(e.target.value)} placeholder="Find the member" aria-label="Find the member" className={inp} />
          {memberHits.map(m => <button key={m.id} type="button" onClick={() => { setMember(m); if (!name.trim()) setName(m.name); }} className="block w-full text-left px-2 py-1.5 text-[13px] text-ink hover:bg-paper">{m.name} <span className="text-ink-muted">· {m.tier}</span></button>)}
        </div>
      ))}
      {rate === 'pack' && <PackHolderPick value={pack} onPick={h => { setPack(h); if (h && !name.trim()) setName(h.holderName); }} inputClass={inp} />}
      <label className="block"><span className="block text-[13px] font-semibold text-ink mb-1">Promo code</span>
        <input value={promo} onChange={e => setPromo(e.target.value.toUpperCase())} className={inp} />
      </label>
      {source === 'walk_in' && canCash && (
        <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
          <input type="checkbox" checked={checkInNow} onChange={e => setCheckInNow(e.target.checked)} className="accent-pine" />Paying cash now — take it and check this group in
        </label>
      )}
      <div className="text-[12.5px] text-ink-muted">Due: <b className="text-ink">{total === null ? (rate === 'pack' ? PACK_RATE[1] : 'member rate') : `$${total.toFixed(2)}`}</b> — {access.takesCash ? 'cash, card reader or pay link' : 'card reader or pay link'}. No booking fee.</div>
      {err && (dup ? (
        <p className="text-sm text-ink">{err} <button type="button" onClick={() => save(true)} disabled={saving} className="text-pine font-medium hover:underline disabled:opacity-50">Add it anyway</button></p>
      ) : <p className="text-sm text-bad">{err}</p>)}
      <div className="flex gap-2 pt-1">
        <button onClick={onCancel} disabled={saving} className="flex-1 px-4 py-2.5 border border-line text-ink-soft hover:text-ink rounded-md text-[12.5px] font-medium transition-colors">Cancel</button>
        <button onClick={() => save()} disabled={saving || name.trim().length < 2 || spots === 0 || (rate === 'member' && !member) || (rate === 'pack' && !pack)}
          className="flex-1 px-4 py-2.5 bg-pine hover:bg-pine-hover disabled:opacity-50 text-white rounded-md text-[12.5px] font-medium transition-colors">
          {saving ? 'Adding…' : source === 'walk_in' && checkInNow && canCash ? (total === null ? 'Add + take cash' : `Add + take $${total.toFixed(2)} cash`) : 'Add booking'}
        </button>
      </div>
    </div>
  );
}

/** WX-2: the notes staff pick most for a weather email; they can still write their own. */
const WX_NOTES = ['Rain', 'Lightning in the area', 'Course is flooded', 'High winds', 'Frost'];

/* ─── Add Tee Time Form ─────────────────────────────────────────────────── */
// ADDTIME-1 (Cam 2026-11-06, "what is it really doing"): an extra tee time the schedule doesn't make. It starts
// from the day's real prices — copied from the nearest time that day (round, holes, every rate) — and either
// opens to golfers online or is kept for staff. Owners can change the price; staff never price a time (SD-11).
const minsOf = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
function AddTeeTimeForm({ date, dayTimes, canPrice, onSave, onCancel }: { date: string; dayTimes: TeeTime[]; canPrice: boolean; onSave: (id: string) => void; onCancel: () => void }) {
  const [time,     setTime]     = useState('08:00');
  const [players,  setPlayers]  = useState(4);
  const [online,   setOnline]   = useState(true);
  const [ownPrice, setOwnPrice] = useState(false);
  const [holes,    setHoles]    = useState(18);
  const [greenFee, setGreenFee] = useState(0);
  const [cartFee,  setCartFee]  = useState(0);
  const [walking,  setWalking]  = useState(true);
  const [saving,   setSaving]   = useState(false);
  const fb = useSaveFeedback();
  const [err,      setErr]      = useState('');

  const inp = 'bg-paper border border-line rounded-md px-3 py-2 text-sm text-ink outline-none focus:border-pine/40 focus:ring-2 focus:ring-pine/10 transition-colors w-full';
  // The nearest time that day, not an event's — its price is the day's price at that hour.
  const pool = dayTimes.filter(t => !t.event);
  const like = pool.length ? pool.reduce((a, b) => Math.abs(minsOf(b.time) - minsOf(time)) < Math.abs(minsOf(a.time) - minsOf(time)) ? b : a) : null;
  const manual = !like || ownPrice;
  useEffect(() => { if (like && !ownPrice) { setHoles(like.holes); setGreenFee(like.greenFee); setCartFee(like.cartFee); setWalking(like.walkingAllowed); } }, [like?.id, ownPrice]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cam 2026-10-19: a time squeezed within a few minutes of another group asks once before it's added.
  const close = timesTooClose(time, dayTimes.filter(t => t.status !== 'blocked').map(t => t.time));
  const [confirmedClose, setConfirmedClose] = useState('');
  const needsConfirm = close.length > 0 && confirmedClose !== time;

  async function save() {
    if (needsConfirm) { setConfirmedClose(time); return; }
    setSaving(true); setErr('');
    const r = await dfetch<{ id: string }>('/api/operator/tee-times', { method:'POST', body:JSON.stringify({
      date, time, playersAvailable: players, staffOnly: !online,
      ...(like ? { copyFrom: like.id } : {}),
      ...(manual && canPrice ? { holes, greenFee, cartFee, walkingAllowed: walking } : {}),
    }) });
    setSaving(false);
    // SD-10: this closed the modal and refetched no matter what the server said.
    if (!r.ok) { setErr(r.error); fb.fail(); return; }
    // SAVE-1: the check in the button, then the new time's card opens as before.
    fb.ok(); await savedPause();
    onSave(r.data.id);
  }

  const what = like ? [like.tee, like.product?.label || `${like.holes} holes`].filter(Boolean).join(' · ') : '';
  return (
    <div className="space-y-3">
      {err && <p className="text-xs text-bad bg-bad/5 border border-bad/20 rounded-md px-3 py-2">{err}</p>}
      <div className="grid grid-cols-2 gap-3">
        <div><label htmlFor="add-time" className="block text-[13px] font-semibold text-ink mb-1.5">Time</label><input id="add-time" type="time" value={time} onChange={e=>setTime(e.target.value)} className={inp}/></div>
        <div><label htmlFor="add-players" className="block text-[13px] font-semibold text-ink mb-1.5">Players</label><input id="add-players" type="number" value={players} min={1} max={8} onChange={e=>setPlayers(Number(e.target.value))} className={inp}/></div>
      </div>
      {like && !ownPrice ? (
        <div className="rounded-md bg-paper/70 px-3 py-2.5 text-[13px]">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-ink">Priced like {fmtTime(like.time)}</span>
            {canPrice && <button type="button" onClick={() => setOwnPrice(true)} className="text-[12.5px] font-medium text-pine hover:underline underline-offset-4">Change</button>}
          </div>
          <div className="text-ink-soft tabular-nums">{what} · ${like.greenFee}{like.cartFee ? ` · cart $${like.cartFee}` : ''}{like.walkingAllowed ? '' : ' · riding only'}</div>
        </div>
      ) : canPrice ? (
        <>
          <div className="grid grid-cols-3 gap-3">
            <div><label htmlFor="add-holes" className="block text-[13px] font-semibold text-ink mb-1.5">Holes</label><select id="add-holes" value={holes} onChange={e=>setHoles(Number(e.target.value))} className={inp}><option value={9}>9</option><option value={18}>18</option></select></div>
            <div><label htmlFor="add-green" className="block text-[13px] font-semibold text-ink mb-1.5">Green $</label><input id="add-green" type="number" value={greenFee} min={0} onChange={e=>setGreenFee(Number(e.target.value))} className={inp}/></div>
            <div><label htmlFor="add-cart" className="block text-[13px] font-semibold text-ink mb-1.5">Cart $</label><input id="add-cart" type="number" value={cartFee} min={0} onChange={e=>setCartFee(Number(e.target.value))} className={inp}/></div>
          </div>
          <label className="flex items-center gap-2 text-[13px] text-ink cursor-pointer"><input type="checkbox" checked={walking} onChange={e => setWalking(e.target.checked)} className="accent-pine"/>Walking allowed</label>
          {like && <button type="button" onClick={() => setOwnPrice(false)} className="text-[12.5px] font-medium text-pine hover:underline underline-offset-4">Use the {fmtTime(like.time)} price</button>}
        </>
      ) : <p className="text-[13px] text-ink-soft">Schedule price</p>}
      <div role="radiogroup" aria-label="Who can book it" className="grid grid-cols-2 gap-1 p-1 bg-paper rounded-md">
        {([[true, 'Anyone'], [false, 'Counter only']] as const).map(([v, l]) => (
          <button key={l} type="button" role="radio" aria-checked={online === v} onClick={() => setOnline(v)}
            className={'py-1.5 rounded-md text-[13px] font-semibold transition-colors ' + (online === v ? 'bg-white text-ink shadow-card' : 'text-ink-muted hover:text-ink')}>{l}</button>
        ))}
      </div>
      {close.length > 0 && (
        <p role="status" className="text-[13px] text-ink bg-white border border-line border-l-[3px] border-l-warn rounded-md px-3 py-2.5">
          {close[0].gap === 0
            ? `There's already a ${fmtTime(close[0].time)} time on this day.`
            : `This is ${close[0].gap} min from the ${fmtTime(close[0].time)} tee time${close.length > 1 ? ` (and ${close.length - 1} more nearby)` : ''}.`}{' '}
          Groups this close can stack up on the first tee.{confirmedClose === time ? ' Tap Add anyway to add it.' : ''}
        </p>
      )}
      <div className="flex gap-3 pt-1">
        <button onClick={onCancel} className="flex-1 border border-line text-ink-soft py-2.5 rounded-md text-[12.5px] font-medium hover:border-line-strong transition-colors">Cancel</button>
        <SaveButton holdWhileSaved onClick={save} busy={saving} state={fb.state} savedLabel="Added" disabled={players < 1 || players > 8} className="flex-1 bg-pine hover:bg-pine-hover text-white py-2.5 rounded-md text-[12.5px] font-medium disabled:opacity-50 transition-colors">
          {close.length > 0 && confirmedClose === time ? 'Add anyway' : 'Add tee time'}
        </SaveButton>
      </div>
    </div>
  );
}

/* ─── Card Check-In Modal ───────────────────────────────────────────────── */
/** Stripe's card field for the check-in pop-up. When Stripe.js can't be loaded, the pop-up says so and offers Retry
 *  (it used to sit there with Charge greyed out and no word why). */
function CardStripe({ children, onCancel }: { children: React.ReactNode; onCancel: () => void }) {
  const [attempt, setAttempt] = useState(0);
  const [promise, setPromise] = useState(() => getStripe());
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    promise.then(st => { if (live && !st) setFailed(true); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [promise]);
  if (failed) return (
    <div role="alert" className="bg-white border border-line w-full max-w-sm rounded-lg p-6">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-serif font-semibold text-ink text-[17px]">Check in</h3>
        <button onClick={onCancel} aria-label="Close" className="text-ink-muted hover:text-ink"><X className="w-5 h-5"/></button>
      </div>
      <p className="text-[13.5px] text-ink mb-4">Couldn&apos;t load card payments.</p>
      <button type="button" onClick={() => { setFailed(false); setAttempt(a => a + 1); setPromise(getStripe()); }}
        className="w-full bg-pine hover:bg-pine-hover text-white py-3 rounded-md text-[12.5px] font-medium transition-colors">Retry</button>
    </div>
  );
  // Elements can't take a new Stripe promise, so a retry mounts a fresh one.
  return <Elements key={attempt} stripe={promise}>{children}</Elements>;
}

function CardCheckInModal({ booking, reason, showed, onConfirm, onCancel }: {
  booking: Booking;
  /** Part of the group that showed — charged for them only (dead end 19). */
  showed?: number;
  /** SD-4: why this opened — the decline message when it is a retry. */
  reason?: string;
  onConfirm: (paymentMethodId: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const { takesCash } = useDashboardAccess(); // CASH-OFF-WORDS: the decline note offers cash only when the course takes it
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const cardStyle = { style: { base: { fontSize: '14px', color: '#141814', '::placeholder': { color: '#979B94' } }, invalid: { color: '#A3452F' } } };

  async function handleCharge() {
    if (!stripe || !elements) return;
    const card = elements.getElement(CardElement);
    if (!card) return;
    setLoading(true); setError('');
    try {
      const { error: pmError, paymentMethod } = await stripe.createPaymentMethod({ type: 'card', card, billing_details: { name: booking.golferName } });
      if (pmError) { setError(pmError.message || 'Card error.'); setLoading(false); return; }
      const err = await onConfirm(paymentMethod.id);
      if (err) { setError(err); setLoading(false); }
    } catch { setError('Something went wrong — try again.'); setLoading(false); }
  }

  const due = (showed ? partRound(booking, showed, true) : booking.totalAmount) + shopExtra(booking);
  return (
    <div className="bg-white border border-line w-full max-w-sm rounded-lg p-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="font-serif font-semibold text-ink text-[17px]">{reason ? 'Retry with a new card' : 'Check in'} — {booking.golferName}</h3>
          <p className="text-xs text-ink-soft mt-0.5">Enter golfer&apos;s card to charge ${(due / 100).toFixed(2)}{showed ? ` for ${showed} of ${booking.players} players` : ''}</p>
        </div>
        <button onClick={onCancel} className="text-ink-muted hover:text-ink"><X className="w-5 h-5"/></button>
      </div>
      {reason && (
        <div className="mb-4 text-xs text-bad bg-bad/5 border border-bad/20 rounded-md px-3 py-2">
          {reason} The booking still stands — {takesCash ? 'try another card, or take cash.' : 'try another card, or use the card reader or a pay link.'}
        </div>
      )}
      <div className="mb-4">
        <label className="block text-[13px] font-semibold text-ink mb-1.5">Card details</label>
        {/* Stripe draws the field in its own frame, which can't follow the dark tokens — the box stays light. */}
        <div className="op-keep-light w-full px-4 py-3.5 rounded-md border border-line bg-paper focus-within:border-pine/40 transition-colors">
          <CardElement options={cardStyle}/>
        </div>
      </div>
      {error && <p className="text-bad text-xs mb-3">{error}</p>}
      <button onClick={handleCharge} disabled={loading || !stripe}
        className="w-full bg-pine hover:bg-pine-hover text-white py-3 rounded-md text-[12.5px] font-medium disabled:opacity-50 flex items-center justify-center gap-2 mb-2 transition-colors">
        {loading ? <><Loader2 className="w-4 h-4 animate-spin"/>Charging…</> : `Charge $${(due / 100).toFixed(2)}`}
      </button>
      <div className="flex items-center justify-center gap-1.5 text-ink-muted text-xs">
        <span>Powered by Stripe</span>
      </div>
    </div>
  );
}
