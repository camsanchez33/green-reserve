// Bump this whenever /terms materially changes so old bookings keep an
// honest record of which version the golfer actually agreed to.
// LEGAL PAGES V2 (RUN_QUEUE) — /terms rewritten with card-authorization
// language, communications consent, and governing law/arbitration.
export const CURRENT_TERMS_VERSION = '2026-11-29'; // Privacy and Terms v2026-11-29: no golfer accounts, member codes by email, alert texts (Cam 2026-11-29)

/**
 * SHOP-FEE-1 (Cam 2026-11-16): /terms names the 1% service fee on card pro-shop items only once the
 * Operator Agreement version naming it is in effect (lib/shop-fee.ts shopFeeVersionLive). From then on a
 * golfer agrees to this version; until then to CURRENT_TERMS_VERSION. Stamp bookings with termsVersionNow().
 * It is CURRENT_TERMS_VERSION plus the fee, so it sorts after it: 2026-12-01, the first day the Operator Agreement
 * version naming the fee (SHOP_FEE_FIRST_VERSION '2026-12') can be in effect. Was '2026-11-16', never live.
 */
export const SHOP_FEE_TERMS_VERSION = '2026-12-01';

/**
 * The /terms version a golfer is shown right now, and the day it took effect (for the page's "last updated").
 * The shop-fee version's day is when the Operator Agreement version naming the fee took effect. Never throws.
 */
export async function termsNow(now: Date = new Date()): Promise<{ version: string; updated: Date }> {
  const { shopFeeLiveSince } = await import('./shop-fee');
  let since: Date | null = null;
  try { since = await shopFeeLiveSince(); } catch { since = null; }
  if (since && since.getTime() <= now.getTime()) return { version: SHOP_FEE_TERMS_VERSION, updated: since };
  return { version: CURRENT_TERMS_VERSION, updated: new Date(`${CURRENT_TERMS_VERSION}T12:00:00Z`) };
}

/** The /terms version a golfer agrees to right now; stamp bookings and consents with it. Never throws. */
export async function termsVersionNow(): Promise<string> {
  return (await termsNow()).version;
}

/** The /terms header: 'Version v2026-11-29 — last updated November 29, 2026' (the day in New York). */
export function termsVersionLabel(version: string, updated: Date): string {
  const day = updated.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' });
  return `Version v${version} — last updated ${day}`;
}
// prior: '2026-11-05'; // A2P: an 'SMS Terms' heading + no selling/sharing opt-in data (Twilio carrier review)
// prior: '2026-11-02'; // SMS-1: texts only with a separate opt-in, up to 4 per booking
// prior: '2026-10-19'; // legal rewrite: GreenReserve LLC (NY), fee timing, card authorizations, SMS terms
// prior: '2026-10-08'; // membership fee: 1% of dues, member-paid (was $0.50)
// prior: '2026-09-29'; // FB-3: booking fee charged on its own on a no-show / counter payment
