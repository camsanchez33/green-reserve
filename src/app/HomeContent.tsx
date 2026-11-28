import Image from 'next/image';
import HomeCloser from '@/components/home/HomeCloser';
import RevealHeader from '@/components/home/RevealHeader';
import HomeOverview from '@/components/home/HomeOverview';
import FreeBand from '@/components/home/FreeBand';
import s from './home.module.css';

// Homepage (Cam 2026-11-27): the hero is the photo, the big logo and the slogan; the slim site header slides in once it has
// scrolled away; "What's in GreenReserve." shows what is in the app (HomeOverview: the tee sheet row, then a grid);
// then the Free for your course band and the shared Book a call block. Copy rules still hold: NO durations,
// NO contract terms, fee sentences only from legal/LQ-2_FEE_COPY.md. The client pieces are the header's reveal, the Cal.com calendar (CalEmbed) and the Contact us pop-up (ContactDialog).

export default function HomeContent() {
  return (
    <div data-home-root="" className={s.root}>
      <RevealHeader />
      <section className={s.heroA} id="home-hero" aria-label="Introduction">
        <Image src="/home/hero-coast.jpg" alt="" fill priority sizes="100vw" quality={50} className={s.heroAImg} />
        <div className={s.heroAIn}>
          <h1 className={s.heroLogo}>
            <Image src="/brand/logo-cream.svg" unoptimized alt="GreenReserve" width={1530} height={286} priority className={s.heroALogo} />
          </h1>
          <p className={`${s.display} ${s.heroALine}`}>The tee sheet your course deserves.</p>
        </div>
        <a className={s.heroDown} href="#features" aria-label="See what's in GreenReserve">
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
        </a>
      </section>

      <section className={`${s.wrap} ${s.what}`} id="features">
        <h2 className={`${s.display} ${s.h2}`}>What&apos;s in GreenReserve.</h2>
        <p className={s.sample}>Screens show a sample course.</p>
        <div className={s.ovWrap}><HomeOverview /></div>
      </section>

      <FreeBand />
      <HomeCloser />
    </div>
  );
}
