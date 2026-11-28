import type { Metadata } from 'next';
import { previewFor } from '@/lib/seo';
import MarketingHeader from '@/components/home/MarketingHeader';
import HomeCloser from '@/components/home/HomeCloser';
import ScoreCard from '@/components/home/ScoreCard';
import { shopFeeVersionLive } from '@/lib/shop-fee';
import s from '@/app/home.module.css';

// Pricing (Cam 2026-11-28): the "Free for your course" band is gone from every page and becomes this page, with the Payments
// page's old cost list. Every money sentence is word for word from legal/LQ-2_FEE_COPY.md's allowed lists; banned
// phrases stay out. The page lists ALL of GreenReserve's current fees: the pro-shop line shows only once an Operator
// Agreement version that names it is in effect (SHOP-FEE-1), re-checked hourly.
export const revalidate = 3600;

const DESCRIPTION = 'GreenReserve is free for your course. Here is how that works, and how GreenReserve is paid.';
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
          <p>GreenReserve is free for your course. Here is how that works, and how GreenReserve is paid.</p>
        </section>
        <div className={`${s.wrap} ${s.price}`}>
          <div className={s.priceRow}>
            <div>
              <h2 className={s.display}>Free to list and to run.</h2>
              <p>No setup fee, no monthly fee, no commission on your green fees.</p>
            </div>
            <ScoreCard />
          </div>
          <div className={s.priceRow}>
            <div>
              <h2 className={s.display}>How GreenReserve is paid.</h2>
              <p>Golfers pay a per-player fee on online bookings, and memberships carry 1%. These fees, added to what golfers and members pay, are how GreenReserve is paid.</p>
            </div>
            <ul className={s.priceFees}>
              <li>Golfers pay $1.50 per player on each online booking, added to your price.</li>
              <li>Membership dues collected through GreenReserve carry 1% of the dues (and any initiation fee), added to what the member pays.</li>
              {shopFee && <li>Pro-shop items paid by card carry a GreenReserve service fee of 1% of the items; cash carries none.</li>}
            </ul>
          </div>
          <div className={s.priceRow}>
            <div>
              <h2 className={s.display}>How a payment works.</h2>
              <p>Your course is the seller, and the money goes to your own Stripe account.</p>
            </div>
            <ul className={s.priceFees}>
              <li>Your green fee and our fee are collected in one card payment to your own Stripe account; our $1.50 per player is then passed to GreenReserve.</li>
              <li>Stripe&apos;s standard card-processing fee applies to the payment, the same as any card you take today. GreenReserve charges you nothing on top of it.</li>
            </ul>
          </div>
        </div>
      </main>
      <HomeCloser />
    </div>
  );
}
