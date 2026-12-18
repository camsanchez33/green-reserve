// The fee sentences /pricing shows (legal/LQ-2_FEE_COPY.md allowed lists word for word, plus /pricing's own dues line), as data: the homepage bot
// answers fee questions with exactly these lines (ASSIST-5). The Pricing page keeps its own JSX copy (src/app/pricing/
// page.tsx, which scripts/homepage-demo-test.ts pins word for word); scripts/assistant-homepage-test.ts fails if the
// two ever differ. The pro-shop line shows only once Agreement v2026-12 is in effect (lib/shop-fee shopFeeVersionLive).

/** "Your course" card. */
export const PRICING_COURSE_LINE = 'No setup fee, no monthly fee, no commission on your green fees.';

/** "Your golfers" card. */
export function pricingGolferLines(shopFee: boolean): string[] {
  return [
    'Golfers pay $1.50 per player on each online booking, added to your price.',
    'Membership dues collected through GreenReserve carry 1% of the dues (and any initiation fee), added to what the member pays.',
    ...(shopFee ? ['Pro-shop items paid by card carry a GreenReserve service fee of 1% of the items; cash carries none.'] : []),
  ];
}

/** "Payments" card. */
export const PRICING_PAYMENT_LINES: readonly string[] = [
  'Your green fee and our fee are collected in one card payment to your own Stripe account; our $1.50 per player is then passed to GreenReserve.',
  "Stripe's standard card-processing fee applies to the payment, the same as any card you take today. GreenReserve charges you nothing on top of it.",
];

/** Every fee line on /pricing, in page order. */
export function pricingCostLines(shopFee: boolean): string[] {
  return [PRICING_COURSE_LINE, ...pricingGolferLines(shopFee), ...PRICING_PAYMENT_LINES];
}
