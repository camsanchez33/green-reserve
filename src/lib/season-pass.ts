// Memberships item 4 (Cam 2026-11-16, lanes/build.md "Memberships data" 4; lanes/dashboard.md "Memberships" setup:
// Name and colour → Price and dates → What it gives): a season pass is a MembershipTier with kind 'pass' and fixed
// dates. ONE place for its rules, read by the tiers route, every dues payment (pay link, typed card, card reader,
// cash), the renewal reminder and member pricing:
//  • Fixed dates: passStartsOn..passEndsOn, the course's calendar days. Every pass ends on the end date, whenever it
//    was bought; member rates apply only from the start day through the end day (CourseMembership.validFrom /
//    validUntil), with none of the course's grace days.
//  • Paid once: no initiation fee, no renewal, no auto-renew, no renewal reminder. A pass whose end date has passed
//    can't be sold. Next season is a new pass.
//  • The 1% GreenReserve fee rides on top, exactly like dues (lib/membership-dues amountsDue).
//  • Sold at the course only for now (Build 2026-12-11): golfers joining online was retired (GOLFER-SIGNIN-RETIRED,
//    Join online gone), so "buy online" waits for Cam.
import { todayIn } from './course-time';

export const PASS_KIND = 'pass';
export const MEMBERSHIP_KIND = 'membership';
export type TierKind = typeof PASS_KIND | typeof MEMBERSHIP_KIND;

export type PassTier = { kind: string; passStartsOn: string | null; passEndsOn: string | null };

export const isPass = (t: { kind: string } | null | undefined): boolean => t?.kind === PASS_KIND;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (s: unknown): s is string => typeof s === 'string' && DAY_RE.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** Midnight UTC of a course calendar day: the convention every typed end date uses (lib/member-rates lapseCutoff). */
export const dayStart = (day: string): Date => new Date(`${day}T00:00:00Z`);

/**
 * A pass's dates from a form. Both are required, real days, the end on or after the start, a season of at most
 * 13 months, and (when made or moved) an end date not already past in the course's own timezone.
 */
export function validatePassDates(start: unknown, end: unknown, today: string): { startsOn: string; endsOn: string } | { error: string } {
  if (!realDay(start) || !realDay(end)) return { error: 'A season pass needs its first and last day.' };
  if (end < start) return { error: 'The last day of the pass is before its first day.' };
  if (end < today) return { error: 'That season has already ended. Pick dates that end today or later.' };
  const longest = new Date(dayStart(start));
  longest.setUTCMonth(longest.getUTCMonth() + 13);
  if (dayStart(end).getTime() > longest.getTime()) return { error: 'A season pass runs at most 13 months.' };
  return { startsOn: start, endsOn: end };
}

/** What a paid pass stamps on the membership: its dates, the end as the "runs until". Null for a membership tier. */
export function passStamp(tier: PassTier | null | undefined): { validFrom: Date; validUntil: Date; expiresAt: Date } | null {
  if (!tier || !isPass(tier) || !tier.passStartsOn || !tier.passEndsOn) return null;
  return { validFrom: dayStart(tier.passStartsOn), validUntil: dayStart(tier.passEndsOn), expiresAt: dayStart(tier.passEndsOn) };
}

/** Why this pass can't be sold now, or null. A membership tier is always null. */
export function passNotSellable(tier: PassTier | null | undefined, timezone: string | null | undefined, now: Date = new Date()): string | null {
  if (!tier || !isPass(tier)) return null;
  if (!tier.passStartsOn || !tier.passEndsOn) return 'This season pass has no dates yet. Set them in its Edit first.';
  if (tier.passEndsOn < todayIn(timezone, now)) return 'This season pass has ended. Next season is a new pass.';
  return null;
}

/** A pass already paid is paid for its whole season: nothing more is ever due on it. */
export function passPaid(p: { paymentStatus: string; lastPaidAt: Date | null }): boolean {
  return (p.paymentStatus === 'paid' || p.paymentStatus === 'paid_offline') && !!p.lastPaidAt;
}

/** Every way of taking a pass's price asks this first: why it can't be paid now (already paid, ended, no dates), or null. */
export function seasonPassRefusal(m: { paymentStatus: string; lastPaidAt: Date | null; tier: PassTier | null }, timezone: string | null | undefined, now: Date = new Date()): string | null {
  if (!m.tier || !isPass(m.tier)) return null;
  if (passPaid(m)) return 'This season pass is already paid for the whole season.';
  return passNotSellable(m.tier, timezone, now);
}
