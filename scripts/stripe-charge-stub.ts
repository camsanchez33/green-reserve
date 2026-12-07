// Test helper (not a test): lib/stripe's refundOnConnectedAccount reads the charge from Stripe before it
// refunds (paymentIntents.retrieve with latest_charge expanded) to decide refund_application_fee. A test
// that stubs refunds.create calls this so that read answers too. `chargeOf` says what a PaymentIntent's
// charge took and the application fee on it; without one (or when it answers undefined) the charge is read
// off the test's own paymentIntents.retrieve stub (amount, application_fee_amount or fee). A retrieve
// without the expand goes to the stub that was there.
import { stripe } from '../src/lib/stripe';

export type StubCharge = { amount: number; fee?: number; refunded?: number };

export function stubChargeFacts(chargeOf?: (paymentIntentId: string) => StubCharge | null | undefined): { reads: string[] } {
  const reads: string[] = [];
  const pis = stripe.paymentIntents as unknown as { retrieve: (id: string, params?: { expand?: string[] }, opts?: unknown) => Promise<unknown> };
  const before = pis.retrieve.bind(stripe.paymentIntents);
  pis.retrieve = async (id, params, opts) => {
    if (!params?.expand?.includes('latest_charge')) return before(id, params, opts);
    reads.push(id);
    let c = chargeOf?.(id);
    if (c === undefined) {
      const pi = await before(id, undefined, opts) as { amount?: number; application_fee_amount?: number | null; fee?: number | null; status?: string } | undefined;
      c = pi && pi.status !== 'requires_payment_method' && pi.status !== 'canceled' ? { amount: pi.amount ?? 0, fee: pi.application_fee_amount ?? pi.fee ?? 0 } : null;
    }
    if (!c) return { id, status: 'requires_payment_method', amount: 0, latest_charge: null };
    return { id, status: 'succeeded', amount: c.amount, application_fee_amount: c.fee ?? null, latest_charge: { id: `ch_${id}`, amount: c.amount, application_fee_amount: c.fee ?? null, amount_refunded: c.refunded ?? 0 } };
  };
  return { reads };
}
