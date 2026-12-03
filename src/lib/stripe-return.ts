// Where an owner lands after Stripe's onboarding (the connect route's refresh_url and return_url, and the
// callback's redirect). `from` is matched against this allow-list only; anything else (missing, unknown, a URL)
// is the default, so the parameter can never send anyone off-site. Client-safe: no imports.
//   onboarding: the old onboarding page (/dashboard/onboarding), as before.
//   setup:      onboarding v2's frame, on its Get paid step (/dashboard/setup?step=paid), so the owner returns to
//               where they were instead of Money (Build 2026-12-03, onboarding v2 PR 3).
//   default:    Money → Payouts (SD-8).
export const STRIPE_FROM = ['onboarding', 'setup'] as const;
export type StripeFrom = typeof STRIPE_FROM[number] | 'settings';

export function stripeFrom(v: string | null | undefined): StripeFrom {
  return (STRIPE_FROM as readonly string[]).includes(v ?? '') ? (v as StripeFrom) : 'settings';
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
