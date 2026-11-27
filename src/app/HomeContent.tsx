import Link from 'next/link';
import Image from 'next/image';
import HomeCloser from '@/components/home/HomeCloser';
import RevealHeader from '@/components/home/RevealHeader';
import HomeOverview, { type OverviewVariant } from '@/components/home/HomeOverview';
import ScoreCard from '@/components/home/ScoreCard';
import { featureHref } from '@/components/home/features';
import s from './home.module.css';

// Homepage (Cam 2026-11-27): the hero is only the photo and the big logo; the slim site header slides in once it has
// scrolled away; "What's in GreenReserve." shows what is in the app (HomeOverview; ?ov=a|b|c picks a layout while
// Cam chooses); then the compact Free block and the shared Book a call block. Copy rules still hold: NO durations,
// NO contract terms, fee sentences only from legal/LQ-2_FEE_COPY.md. The client pieces are the header's reveal,
// the overview, the Cal.com calendar (CalEmbed) and the Contact us pop-up (ContactDialog).

export default function HomeContent({ overview = 'a' }: { overview?: OverviewVariant }) {
  return (
    <div data-home-root="" className={s.root}>
      <RevealHeader />
      <section className={s.heroA} id="home-hero" aria-label="Introduction">
        <Image src="/home/hero-coast.jpg" alt="" fill priority sizes="100vw" quality={50} className={s.heroAImg} />
        <div className={s.heroAIn}>
          <h1 className={s.heroLogo}>
            <Image src="/brand/logo-cream.svg" unoptimized alt="GreenReserve" width={1530} height={286} priority className={s.heroALogo} />
          </h1>
        </div>
      </section>

      <section className={`${s.wrap} ${s.what}`} id="features">
        <h2 className={`${s.display} ${s.h2}`}>What&apos;s in GreenReserve.</h2>
        <div className={s.ovWrap}><HomeOverview variant={overview} /></div>
      </section>

      <section className={`${s.wrap} ${s.freeline}`} id="free">
        <div>
          <h2 className={`${s.display} ${s.h2s}`}>Free for your course.</h2>
          <p>
            No setup fee, no monthly fee, no commission on your green fees. Stripe&apos;s standard card-processing fee
            applies to the payment, the same as any card you take today. GreenReserve charges you nothing on top of it.
          </p>
          <p><Link className={s.quietLink} href={featureHref('payments')}>How golfers pay</Link></p>
        </div>
        <ScoreCard />
      </section>

      <HomeCloser />
    </div>
  );
}
