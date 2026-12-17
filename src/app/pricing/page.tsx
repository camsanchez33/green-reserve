import type { Metadata } from 'next';
import { previewFor } from '@/lib/seo';
import MarketingHeader from '@/components/home/MarketingHeader';
import s from '@/app/home.module.css';

// Pricing (Cam 2026-11-30, PRICING-2, approved mockup "A. Four lines"): a title, four ruled rows, how the money moves, one
// Book a call. Every money sentence is a shortened form of an allowed sentence in legal/LQ-2_FEE_COPY.md (it says strictly
// less); the exact text is recorded in docs/DECISIONS.md. Book a call goes to /demo, which sends the course to Cal.com
// (tagged source=homepage) or to the inquiry form when Cal.com is off.
const DESCRIPTION = 'Courses pay no software fees. Golfers pay a $1.50 booking fee per player on online bookings, and payments run through your own Stripe account.';
export const metadata: Metadata = {
  title: 'Pricing',
  description: DESCRIPTION,
  ...previewFor('Pricing | GreenReserve', DESCRIPTION),
};

const ROWS: Array<{ k: string; fig: string; line: string; link?: boolean }> = [
  { k: 'Your course', fig: 'Free', line: 'No software fees: no setup fee, no monthly fee, no commission on your green fees.' },
  { k: 'Golfers', fig: '$1.50', line: 'Booking fee per player on each online booking, added to your price.' },
  { k: 'Members', fig: '1%', line: 'Added to dues and initiation fees paid through GreenReserve.' },
  { k: 'Card payments', fig: 'Stripe', line: 'Stripe’s standard card-processing fee still applies, paid by the course.', link: true },
];

export default function PricingPage() {
  return (
    <div data-home-root="" className={s.root}>
      <MarketingHeader variant="solid" />
      <main>
        <div className={`${s.wrap} ${s.plain}`}>
          <h1 className={s.display}>Pricing</h1>
          <div className={s.rules}>
            {ROWS.map(r => (
              <div key={r.k} className={s.rule}>
                <span className={s.ruleK}>{r.k}</span>
                <span className={`${s.display} ${s.fig}`}>{r.fig}</span>
                <span className={s.ruleV}>
                  {r.line}
                  {r.link && <> <a href="https://stripe.com/pricing" target="_blank" rel="noopener">See Stripe&rsquo;s fees</a></>}
                </span>
              </div>
            ))}
          </div>
          <section className={s.where} aria-labelledby="paid">
            <h2 id="paid" className={s.display}>How you get paid</h2>
            <ol className={s.steps}>
              <li><b>A golfer pays by card.</b> Online when they check in, or at your counter.</li>
              <li><b>It goes into your Stripe account.</b> Your own account, in your course&rsquo;s name.</li>
              <li><b>Stripe sends it to your bank.</b> On Stripe&rsquo;s normal payout schedule.</li>
            </ol>
            <p className={s.stepNote}><b>Our fee is split off the moment the golfer pays.</b> Stripe divides each payment right then: our $1.50 per player to us, the rest to your Stripe account. We never hold your money and never send you a bill. Stripe&rsquo;s card fee applies to the whole payment, the same as any card you take.</p>
          </section>
        </div>
        <section className={s.callBand} aria-label="Book a call">
          <div className={`${s.wrap} ${s.callIn}`}>
            <p>Learn more</p>
            <a href="/demo" className={s.btn}>Book a call</a>
          </div>
        </section>
      </main>
    </div>
  );
}
