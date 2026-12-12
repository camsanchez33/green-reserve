// Bump this whenever /terms materially changes so old bookings keep an
// honest record of which version the golfer actually agreed to.
// LEGAL PAGES V2 (RUN_QUEUE) — /terms rewritten with card-authorization
// language, communications consent, and governing law/arbitration.
// LEGAL-PLAIN (Cam 2026-11-30): one version of /terms, effective December 1, 2026, the day GreenReserve starts
// (no live course and no real golfer before it; every earlier booking is test data cleared by the launch wipe).
// The page lists no earlier versions. The text is the v2026-11-30 text unchanged; only the label and date moved.
// LEGAL-1211 (Cam 2026-12-11, "Draft and publish"): v2026-12-12 adds, in section 1, logging in at a course and the
// first-log-in agree box. Nothing else in /terms changed. MemberTermsAgreement rows are per version (hasAgreed matches
// the version exactly), so a golfer who ticked the box under v2026-12-01 is asked once more at their next log-in.
// Effective date: as LEGAL-PLAIN (decided Nov 30, effective the next day, Dec 1), the day after it was written, which
// is the earliest day Cam can review and merge it. The label and the date are the same day. If it merges later, move
// both (here, SHOP_FEE_TERMS_VERSION, privacy's effective=, legal-plain-test and booking-consent-test) to the merge day.
export const CURRENT_TERMS_VERSION = '2026-12-12';
/** The day CURRENT_TERMS_VERSION took effect (noon UTC, so it is December 12 in every US time zone). */
export const CURRENT_TERMS_EFFECTIVE = new Date('2026-12-12T12:00:00Z');

/**
 * NS-MIDNIGHT (Cam 2026-11-30: "at midnight at the end of the day anyone who has not checked in or paid for that day
 * is marked a no show and is charged that fee ... to match the terms the golfer agreed to"). The first /terms version
 * that carries the end-of-day no-show rule. A booking is subject to it only when the golfer agreed to this version or
 * a later one (Booking.termsVersion, stamped at booking): the terms version IS the record of what they agreed to, so
 * no new column is needed, and a booking made under an older version keeps its old terms exactly.
 * Versions are YYYY-MM-DD (older ones YYYY-MM), so a string comparison orders them.
 */
export const NO_SHOW_DAY_END_TERMS_VERSION = '2026-11-30'; // LEGAL-PLAIN: the Dec 1 version (2026-12-01) and LEGAL-1211's 2026-12-12 sort after it, so both are covered
/** Whether a booking's recorded terms carry the end-of-day no-show rule. Client-safe, pure. */
export const agreedToDayEndNoShow = (termsVersion: string | null | undefined): boolean =>
  !!termsVersion && termsVersion >= NO_SHOW_DAY_END_TERMS_VERSION;

/**
 * SHOP-FEE-1 (Cam 2026-11-16): /terms names the 1% service fee on card pro-shop items only once the
 * Operator Agreement version naming it is in effect (lib/shop-fee.ts shopFeeVersionLive). From then on a
 * golfer agrees to this version; until then to CURRENT_TERMS_VERSION. Stamp bookings with termsVersionNow().
 * It is CURRENT_TERMS_VERSION plus the fee, so it sorts after it (and after NO_SHOW_DAY_END_TERMS_VERSION).
 * LEGAL-PLAIN (2026-11-30): it was '2026-12-01', which is now the single current version, so it became
 * '2026-12-01-shop-fee'. Never live: the fee needs the Operator Agreement draft relabelled and published first
 * (docs/DECISIONS.md LEGAL-PLAIN). Give it the real date when that happens.
 * LEGAL-1211 (2026-12-11): renamed '2026-12-12-shop-fee' with the current version, so it still sorts after it. Never live.
 */
export const SHOP_FEE_TERMS_VERSION = '2026-12-12-shop-fee';

/**
 * The /terms version a golfer is shown right now, the day it took effect (the page's "Effective" line), and
 * whether it names the shop fee. The shop-fee version's day is when the Operator Agreement version naming the
 * fee took effect. Never throws.
 */
export async function termsNow(now: Date = new Date()): Promise<{ version: string; effective: Date; shopFee: boolean }> {
  const { shopFeeLiveSince } = await import('./shop-fee');
  let since: Date | null = null;
  try { since = await shopFeeLiveSince(); } catch { since = null; }
  if (since && since.getTime() <= now.getTime()) return { version: SHOP_FEE_TERMS_VERSION, effective: since, shopFee: true };
  return { version: CURRENT_TERMS_VERSION, effective: CURRENT_TERMS_EFFECTIVE, shopFee: false };
}

/** The /terms version a golfer agrees to right now; stamp bookings and consents with it. Never throws. */
export async function termsVersionNow(): Promise<string> {
  return (await termsNow()).version;
}

/** A legal page's date line: 'Effective December 1, 2026' (the day in New York). LEGAL-PLAIN: the only version line. */
export function effectiveLabel(effective: Date): string {
  const day = effective.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' });
  return `Effective ${day}`;
}
// prior: '2026-12-01'; // LEGAL-PLAIN: the single launch version (the v2026-11-30 text), effective December 1, 2026
// prior: '2026-11-30'; // NS-MIDNIGHT (Cam 2026-11-30): a group not checked in or paid by the end of its day is a no-show
// prior: '2026-11-29'; // Privacy and Terms v2026-11-29: no golfer accounts, member codes by email, alert texts (Cam 2026-11-29)
// prior: '2026-11-05'; // A2P: an 'SMS Terms' heading + no selling/sharing opt-in data (Twilio carrier review)
// prior: '2026-11-02'; // SMS-1: texts only with a separate opt-in, up to 4 per booking
// prior: '2026-10-19'; // legal rewrite: GreenReserve LLC (NY), fee timing, card authorizations, SMS terms
// prior: '2026-10-08'; // membership fee: 1% of dues, member-paid (was $0.50)
// prior: '2026-09-29'; // FB-3: booking fee charged on its own on a no-show / counter payment
