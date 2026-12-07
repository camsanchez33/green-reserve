// CANCEL-GROUPS (Cam 2026-12-07): the owner-facing values of two Cancellations rows, pure so
// scripts/settings-sections-test.ts can pin them. Never golfer wording: that is describePolicy() alone.
import { isLateFeeTiming, type LateFeeTiming } from '@/lib/cancel-policy';

type Fees = { lateCents: number; noShowCents: number; timing: unknown };

/** The timing the policy really runs on: a missing or unknown value is a hold at the cutoff, as in policyFrom(). */
export const timingOf = (timing: unknown): LateFeeTiming => (isLateFeeTiming(timing) ? timing : 'hold_at_cutoff');

/** "Card at booking": no fees, no card (SP-B cardRequired); a late fee held at the cutoff is charged before check-in. */
export function cardValue({ lateCents, noShowCents, timing }: Fees): string {
  if (lateCents <= 0 && noShowCents <= 0) return 'Not asked for';
  if (lateCents > 0 && timingOf(timing) === 'hold_at_cutoff') return 'Asked for · a hold at the cutoff, refunded at check-in';
  return 'Asked for, nothing charged until check-in';
}

/** "No-show" with no no-show fee: under a hold (kept) or "cancel late or don't show", the late fee still covers it. */
export function noShowValue({ lateCents, noShowCents, timing }: Fees, feeText: string): string {
  if (noShowCents > 0) return feeText;
  if (lateCents > 0 && timingOf(timing) !== 'late_cancel') return 'No extra fee (the late fee applies)';
  return 'Off';
}
