// PHONE-TERMS (Cam 2026-12-17, #760): a round staff enter by phone or at the counter has no terms record
// (only an online booking ticks the box). Its golfer pays on the check-in link, so that pay step asks for the
// tick first. The agreement is recorded only once the payment goes through: a declined card records nothing,
// so a phone booking never becomes subject to the end-of-day no-show charge by a failed pay (NS-MIDNIGHT:
// counter and phone bookings are marked, never charged; agreedToDayEndNoShow reads Booking.termsVersion).
import { prisma } from '@/lib/prisma';
import { termsVersionNow } from '@/lib/terms';

/** Whether the pay step must ask for the terms tick: a confirmed round whose golfer never agreed. Pure. */
export function checkInTermsNeeded(b: { status: string; termsAcceptedAt: Date | null }): boolean {
  return b.status === 'confirmed' && !b.termsAcceptedAt;
}

/** Records the golfer's tick after a successful pay. Never overwrites an earlier agreement. */
export async function recordCheckInTerms(bookingId: string): Promise<void> {
  await prisma.booking.updateMany({
    where: { id: bookingId, termsAcceptedAt: null },
    data: { termsAcceptedAt: new Date(), termsVersion: await termsVersionNow() },
  });
}
