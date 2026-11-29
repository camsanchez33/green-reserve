import type { Metadata } from 'next';
import { previewFor } from '@/lib/seo';
import MarketingHeader from '@/components/home/MarketingHeader';
import HomeCloser from '@/components/home/HomeCloser';
import { shopFeeVersionLive } from '@/lib/shop-fee';
import s from '@/app/home.module.css';

// Pricing (Cam 2026-11-28): the "Free for your course" band is gone from every page and becomes this page, with the Payments
// page's old cost list. Every money sentence is word for word from legal/LQ-2_FEE_COPY.md's allowed lists; banned
// phrases stay out. The page lists ALL of GreenReserve's current fees: the pro-shop line shows only once an Operator
// Agreement version that names it is in effect (SHOP-FEE-1), re-checked hourly.
export const dynamic = 'force-dynamic';

const DESCRIPTION = 'Free for your course. A small fee is added to what golfers pay, and payments run through your own Stripe account.';
export const metadata: Metadata = {
  title: 'Pricing',
  description: DESCRIPTION,
  ...previewFor('Pricing | GreenReserve', DESCRIPTION),
};

export default async function PricingPage() {
  const shopFee = await shopFeeVersionLive();
  return (
    <div data-home-root="" className={s.root}>
      <MarketingHeader variant="solid" />
      <main>
        <section className={`${s.wrap} ${s.fhero}`}>
          <h1 className={s.display}>Pricing.</h1>
          <p>Free for your course. A small fee is added to what golfers pay.</p>
        </section>
        <div className={`${s.wrap} ${s.pcards}`}>
          <section className={s.pcard} aria-labelledby="pc1">
            <h2 id="pc1" className={s.display}>Your course</h2>
            <p className={s.pbig}>Free for your course.</p>
            <p>No setup fee, no monthly fee, no commission on your green fees.</p>
          </section>
          <section className={s.pcard} aria-labelledby="pc2">
            <h2 id="pc2" className={s.display}>Your golfers</h2>
            <p className={s.pbig}>A small fee on top.</p>
            <ul>
              <li>Golfers pay $1.50 per player on each online booking, added to your price.</li>
              <li>Membership dues collected through GreenReserve carry 1% of the dues (and any initiation fee), added to what the member pays.</li>
              {shopFee && <li>Pro-shop items paid by card carry a GreenReserve service fee of 1% of the items; cash carries none.</li>}
            </ul>
          </section>
          <section className={s.pcard} aria-labelledby="pc3">
            <h2 id="pc3" className={s.display}>Payments</h2>
            <p className={s.pbig}>Run through Stripe.</p>
            <ul>
              <li>Your green fee and our fee are collected in one card payment to your own Stripe account; our $1.50 per player is then passed to GreenReserve.</li>
              <li>Stripe&apos;s standard card-processing fee applies to the payment, the same as any card you take today. GreenReserve charges you nothing on top of it.</li>
            </ul>
          </section>
        </div>
      </main>
      <HomeCloser />
    </div>
  );
}
