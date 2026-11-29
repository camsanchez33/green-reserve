import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import MarketingHeader from '@/components/home/MarketingHeader';
import HomeCloser from '@/components/home/HomeCloser';
import ProductShot from '@/components/home/ProductShot';
import { LaptopDemo } from '@/components/home/TeeSheetDemo';
import Link from 'next/link';
import { FEATURE_PAGES, featurePage } from '@/components/home/feature-pages';
import s from '@/app/home.module.css';

// Homepage redo (Cam 2026-11-18): the seven feature pages from one template — title, one-line summary,
// sections with real product screenshots, then the shared bottom block. Copy and pictures come from
// src/components/home/feature-pages.ts. No durations, no contract terms, and no fee wording: fees live on /pricing.

export function generateStaticParams() {
  return FEATURE_PAGES.map(p => ({ slug: p.slug }));
}
export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = featurePage((await params).slug);
  if (!page) return {};
  const title = page.title.replace(/\.$/, '');
  return { title, description: page.line, openGraph: { title: `${title} | GreenReserve`, description: page.line } };
}

export default async function FeaturePageView({ params }: { params: Promise<{ slug: string }> }) {
  const page = featurePage((await params).slug);
  if (!page) notFound();

  return (
    <div data-home-root="" className={s.root}>
      <MarketingHeader variant="solid" />
      <main>
        <section className={`${s.wrap} ${s.fhero}`}>
          <h1 className={s.display}>{page.title}</h1>
          <p>{page.line}</p>
        </section>
        <div className={`${s.wrap} ${s.fsecs}`}>
          {page.sections.map((sec, i) => (
            <div key={sec.h} className={`${i % 2 ? `${s.fsec} ${s.fsecFlip}` : s.fsec}${sec.media.device === 'none' ? ` ${s.fsecText}` : ''}`}>
              <div className={s.fsecTxt}>
                <h2 className={s.display}>{sec.h}</h2>
                {sec.p.map(p => <p key={p}>{p}</p>)}
                {sec.bullets && <ul className={s.costs}>{sec.bullets.map(b => <li key={b}>{b}</li>)}</ul>}
                {sec.link && <Link className={s.ovLink} href={sec.link.href}>{sec.link.label}</Link>}
              </div>
              {sec.media.device !== 'none' && (
                <div className={s.fsecMedia}>
                  <ProductShot shot={`features/${sec.media.shot}`} device={sec.media.device} alt={sec.media.alt} />
                </div>
              )}
            </div>
          ))}
          {page.tryIt && (
            <section id="try" aria-labelledby="tryH">
              <h2 id="tryH" className={s.display}>Try it.</h2>
              <p>Move a group to another time, book from the golfer&apos;s phone, or cancel a booking. It is a demo; nothing here is real.</p>
              <LaptopDemo />
            </section>
          )}
          {page.strip && (
            <section className={s.payStrip} aria-labelledby="stripH">
              <h2 id="stripH" className={s.display}>{page.strip.h}</h2>
              <ul>{page.strip.items.map(i => <li key={i}>{i}</li>)}</ul>
              {page.strip.note && <p>{page.strip.note}</p>}
            </section>
          )}
        </div>
      </main>
      <HomeCloser />
    </div>
  );
}
