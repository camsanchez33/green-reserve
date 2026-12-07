// READER-1 (Cam 2026-12-07): the two card readers GreenReserve sells in setup, and every word the owner reads
// about them. Pure and client-safe (the setup page imports it): no database, no Stripe, no secrets.
//
// Only these two. Both are Stripe smart readers, which the server-driven register (POS-3, lib/card-reader) can
// drive. The M2 is a Bluetooth reader that needs Stripe's SDK in an app, so it can't work here and is not offered.
// The price is GreenReserve's price to the course, charged on GreenReserve's own Stripe account.

export type ReaderModel = 's700' | 's710';
export const READER_MODELS: readonly ReaderModel[] = ['s700', 's710'];
export const isReaderModel = (v: unknown): v is ReaderModel => typeof v === 'string' && (READER_MODELS as readonly string[]).includes(v);

export type ReaderInfo = {
  model: ReaderModel;
  /** The name on the card, on the Checkout page and in admin's list. */
  name: string;
  priceCents: number;
  /** How it reaches the internet, in a few words. */
  connects: string;
  /** Who it is the better pick for, in plain words. */
  betterFor: string;
};

export const READERS: Record<ReaderModel, ReaderInfo> = {
  s700: {
    model: 's700', name: 'Stripe Reader S700', priceCents: 29_900,
    connects: 'Wi-Fi',
    betterFor: 'Pro shops with good Wi-Fi at the counter.',
  },
  s710: {
    model: 's710', name: 'Stripe Reader S710', priceCents: 29_900,
    connects: 'Wi-Fi and built-in cellular',
    betterFor: 'Counters where the Wi-Fi is weak or there is none. It is the same reader with its own cellular connection.',
  },
};

export const readerPrice = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;

/** The order's life, in order. 'pending' = Checkout open and nothing paid; 'cancelled' = a Checkout never paid;
 *  'refunded' = paid, then refunded or called off. */
export type ReaderOrderStatus = 'pending' | 'paid' | 'ordered' | 'shipped' | 'registered' | 'cancelled' | 'refunded';
/** An order that still holds the course's one open slot. */
export const OPEN_ORDER_STATUSES: readonly ReaderOrderStatus[] = ['pending', 'paid', 'ordered', 'shipped'];
/** Paid for and not registered yet: GreenReserve owes the course a reader. */
export const OWED_ORDER_STATUSES: readonly ReaderOrderStatus[] = ['paid', 'ordered', 'shipped'];

export type ShipTo = { name: string; line1: string; line2: string; city: string; state: string; zip: string };
export const shipToLine = (s: ShipTo) => [s.name, s.line1, s.line2, `${s.city}, ${s.state} ${s.zip}`].map(p => p.trim()).filter(Boolean).join(', ');

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const US_STATE = /^[A-Z]{2}$/;
const US_ZIP = /^\d{5}(-\d{4})?$/;

/** A US street address GreenReserve can ship to, or the reason it can't. */
export function parseShipTo(v: unknown): { ok: true; value: ShipTo } | { ok: false; error: string } {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const value: ShipTo = {
    name: clean(o.name, 100), line1: clean(o.line1, 120), line2: clean(o.line2, 120),
    city: clean(o.city, 80), state: clean(o.state, 2).toUpperCase(), zip: clean(o.zip, 10),
  };
  if (!value.name) return { ok: false, error: 'Add who the reader should be sent to.' };
  if (!value.line1) return { ok: false, error: 'Add the street address to ship to.' };
  if (!value.city) return { ok: false, error: 'Add the city to ship to.' };
  if (!US_STATE.test(value.state)) return { ok: false, error: 'Add the state as two letters, like OH.' };
  if (!US_ZIP.test(value.zip)) return { ok: false, error: 'Add a 5-digit ZIP code.' };
  return { ok: true, value };
}

/** What the owner's page shows (GET /api/operator/setup `reader`, lib/reader-orders readerStepView). */
export type ReaderStepView = {
  /** READER_REQUIRED applies to this course (never a test course): Go live waits for a reader. */
  required: boolean;
  /** A registered reader has been seen online: Go live's row is Ready. */
  ready: boolean;
  /** The course has at least one reader registered on its Stripe account. */
  hasReader: boolean;
  /** Paid for, or a reader is already registered: Continue may move on. */
  passed: boolean;
  /** Stripe is connected, so a reader can be registered (and bought). */
  stripeReady: boolean;
  /** The open or latest order, or null. */
  /** `unsure`: a pending order whose payment Stripe could not confirm either way just now (never say "nothing was charged"). */
  order: { id: string; model: ReaderModel; status: ReaderOrderStatus; unsure?: boolean; amountCents: number; taxCents: number; shipTo: ShipTo; paidAt: string | null; shippedAt: string | null } | null;
  /** The address the form starts from: the course's own. */
  defaultShipTo: ShipTo;
  /** Sales tax is added at checkout (READER_TAX_ON). */
  taxOn: boolean;
};

/** Every sentence of the owner's page (kept here so the page stays short: scripts/words-guard). */
export const READER_SAY = {
  intro: 'Every course takes cards at the counter with a Stripe reader. Pick one and we’ll order it, ship it to you and set it up for your course.',
  yours: 'The reader is yours. If you ever leave GreenReserve, you keep it.',
  shipTitle: 'Where should we send it?',
  shipNote: 'We ship to your course unless you change it.',
  needStripe: 'Connect Stripe on Get paid first. Your reader is set up on your own Stripe account.',
  ownerOnly: 'The course owner orders the reader from their own login.',
  taxNote: 'Sales tax is added at checkout.',
  paidTo: 'Paid to GreenReserve by card, on Stripe’s secure page.',
  pending: 'Your payment didn’t finish. Nothing was charged. You can pay again below.',
  unsure: 'We’re checking your payment with Stripe. Refresh this page in a minute before paying again.',
  notOpen: 'Card reader orders aren’t open yet. GreenReserve is finishing its setup; try again soon.',
  paid: 'Paid. We’re ordering your reader now.',
  ordered: 'Your reader is ordered. It ships in 3 to 7 days.',
  shipped: 'Your reader is on its way. When it arrives, plug it in and connect it to the internet.',
  wait: 'Your reader ships in 3 to 7 days. You can go live once it’s plugged in and online.',
  arrive: 'When it arrives: plug it in, connect it to Wi-Fi, and it shows up here. If it asks for a code, enter it below.',
  ready: 'Your reader is connected and online.',
  offline: 'Your reader is connected. Turn it on and connect it to the internet once so we can see it online.',
  haveOne: 'Already have a Stripe reader?',
  cancelled: 'Stripe’s page was closed before paying. Nothing was charged.',
  checking: 'Checking your payment…',
} as const;
