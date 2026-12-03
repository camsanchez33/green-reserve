// Where an owner lands after Stripe's onboarding (the connect route's refresh_url and return_url, and the
// callback's redirect). `from` is matched against this allow-list only; anything else (missing, unknown, a URL)
// is the default, so the parameter can never send anyone off-site. 'setup' counts only while onboarding v2 is on
// (lib/onboarding-switch); while it is off it is the default too, so nobody is sent to a frame that isn't there.
//   onboarding: the old onboarding page (/dashboard/onboarding), as before.
//   setup:      onboarding v2's frame, on its Get paid step (/dashboard/setup?step=paid), so the owner returns to
//               where they were instead of Money (Build 2026-12-03, onboarding v2 PR 3).
//   default:    Money → Payouts (SD-8).
import { setupV2Switch } from './onboarding-switch';

export const STRIPE_FROM = ['onboarding', 'setup'] as const;
export type StripeFrom = typeof STRIPE_FROM[number] | 'settings';

export function stripeFrom(v: string | null | undefined): StripeFrom {
  if (v === 'setup' && !setupV2Switch.isOn()) return 'settings';
  return (STRIPE_FROM as readonly string[]).includes(v ?? '') ? (v as StripeFrom) : 'settings';
}

/** A connected account that can take card payments: the test the callback uses to set stripeAccountActive, which
 *  is the go-live Stripe check (computeStripeGoLiveCheck). */
export function isStripeFullyActive(a: { charges_enabled?: boolean | null; payouts_enabled?: boolean | null; capabilities?: { card_payments?: string | null } | null }): boolean {
  return !!(a.charges_enabled && a.payouts_enabled && a.capabilities?.card_payments === 'active');
}

/** The dashboard page (path and maybe a query) the owner goes back to. */
export function stripeReturnPage(from: StripeFrom): string {
  if (from === 'onboarding') return '/dashboard/onboarding';
  if (from === 'setup') return '/dashboard/setup?step=paid';
  return '/dashboard/money?tab=payouts';
}

/** That page with `stripe=<state>` added (joined with & when the page already has a query). */
export function stripeReturnUrl(base: string, from: StripeFrom, state: string): string {
  const page = stripeReturnPage(from);
  return `${base}${page}${page.includes('?') ? '&' : '?'}stripe=${state}`;
}
