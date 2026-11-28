// @brain money-movement
// WALLET-1: Apple Pay and Google Pay on the golfer pay pages need the site's domain registered
// with Stripe as a "payment method domain". Registration is per Stripe account, and the account
// that counts is the one whose publishable key opens the wallet sheet in the browser.
//
// On GreenReserve that is the PLATFORM. Every golfer page loads Stripe.js with the platform key
// and no `stripeAccount` (book, check-in, event and shop pay links, statements), so the wallet's
// PaymentMethod is made on the platform, and the server clones it onto the course's account for
// the direct charge (lib/stripe.ts). The clone is server to server: no domain is checked there.
// Registering on each connected account is what Stripe's docs say for pages that load Stripe.js
// WITH `stripeAccount`; we don't, so it is optional here (the script's --connected flag) and is
// not wired into onboarding.
//
// Nothing here moves money. It only creates or re-enables the domain record, and reads its status.
import type Stripe from 'stripe';

/** The hosts golfers pay on. www.greenreserve.app redirects to the apex, so it never shows a wallet. */
export const WALLET_DOMAINS = ['greenreserve.app'] as const;

/** The slice of the Stripe client this file uses, so a test can pass a fake one. */
export type DomainsClient = { paymentMethodDomains: Pick<Stripe.PaymentMethodDomainsResource, 'list' | 'create' | 'update'> };

export type DomainResult = {
  domain: string;
  account: string; // 'platform' or the acct_ id
  action: 'created' | 'enabled' | 'already';
  id: string;
  applePay: string; // 'active' | 'inactive'
  googlePay: string;
  /** Stripe's reason when Apple Pay is not active (shown as is; never golfer-facing). */
  applePayError?: string;
};

/**
 * Registers each domain on one Stripe account if it isn't there yet. Safe to run any number of
 * times: an existing record is reused, a disabled one is re-enabled, nothing is duplicated.
 * `stripeAccount` omitted = the platform; given = that connected account (the Stripe-Account header).
 */
export async function ensurePaymentMethodDomains(
  client: DomainsClient,
  opts: { stripeAccount?: string; domains?: readonly string[] } = {},
): Promise<DomainResult[]> {
  const reqOpts = opts.stripeAccount ? { stripeAccount: opts.stripeAccount } : undefined;
  const account = opts.stripeAccount ?? 'platform';
  const out: DomainResult[] = [];
  for (const domain of opts.domains ?? WALLET_DOMAINS) {
    const found = await client.paymentMethodDomains.list({ domain_name: domain, limit: 1 }, reqOpts);
    let pmd = found.data[0];
    let action: DomainResult['action'] = 'already';
    if (!pmd) {
      // The key makes a retried run (a timeout, a second terminal) return the same record.
      pmd = await client.paymentMethodDomains.create(
        { domain_name: domain, enabled: true },
        { ...reqOpts, idempotencyKey: `pmd-${account}-${domain}` },
      );
      action = 'created';
    } else if (!pmd.enabled) {
      pmd = await client.paymentMethodDomains.update(pmd.id, { enabled: true }, reqOpts);
      action = 'enabled';
    }
    out.push({
      domain, account, action, id: pmd.id,
      applePay: pmd.apple_pay?.status ?? 'unknown',
      googlePay: pmd.google_pay?.status ?? 'unknown',
      ...(pmd.apple_pay?.status_details?.error_message ? { applePayError: pmd.apple_pay.status_details.error_message } : {}),
    });
  }
  return out;
}

/** Read-only: what Stripe has for each domain on one account, without creating anything. */
export async function paymentMethodDomainStatus(
  client: DomainsClient,
  opts: { stripeAccount?: string; domains?: readonly string[] } = {},
): Promise<{ domain: string; account: string; registered: boolean; enabled: boolean; applePay: string; googlePay: string }[]> {
  const reqOpts = opts.stripeAccount ? { stripeAccount: opts.stripeAccount } : undefined;
  const out = [];
  for (const domain of opts.domains ?? WALLET_DOMAINS) {
    const pmd = (await client.paymentMethodDomains.list({ domain_name: domain, limit: 1 }, reqOpts)).data[0];
    out.push({
      domain, account: opts.stripeAccount ?? 'platform', registered: !!pmd, enabled: !!pmd?.enabled,
      applePay: pmd?.apple_pay?.status ?? 'none', googlePay: pmd?.google_pay?.status ?? 'none',
    });
  }
  return out;
}
