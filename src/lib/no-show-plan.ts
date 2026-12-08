// What the end-of-day no-show charge takes for the course. Pure (no Stripe, no database), so Analytics and the
// tee sheet's money read it without loading the payment code; lib/no-show-fee re-exports it and charges by it.
import { agreedToDayEndNoShow } from './terms';
import { noShowCourseCents } from './cancel-policy';

/**
 * NS-MIDNIGHT (Cam's ruling 2026-11-30): the course's part of a no-show charge. Under the terms that say so
 * (agreedToDayEndNoShow) a cutoff hold already kept counts toward the no-show fee (noShowCourseCents); a booking
 * made under older terms is charged as those terms said (the full no-show fee). GreenReserve's booking fee is
 * charged with it either way (chargeAccessFeeSeparately).
 */
export function noShowPlan(b: { noShowFeeTotal: number; termsVersion: string | null; paymentStatus: string; cancellationFeeChargeId: string; cancellationFeeTotal: number; holdKeptCents: number | null }): { courseCents: number } {
  return { courseCents: agreedToDayEndNoShow(b.termsVersion) ? noShowCourseCents(b) : Math.max(0, Math.round(b.noShowFeeTotal)) };
}
