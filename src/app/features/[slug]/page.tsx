import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import FilmHeader from '@/components/home/FilmHeader';
import FilmStatic from '@/components/home/FilmStatic';
import HomeCloser from '@/components/home/HomeCloser';
import { FEATURE_PAGES, featurePage } from '@/components/home/feature-pages';
import '@/components/home/film-base.css';
import s from '@/app/home.module.css';

// Homepage redo (Cam 2026-11-18): the seven feature pages from one template. Feature films (Cam 2026-11-29, the approved
// mockups): each page opens as a film, one full screen (FeatureFilm, or TeeSheetFilm for the tee sheet's live sheet) with one
// scroll gesture per scene, ending in Book a call; after the last scene the page scrolls on to the shared Book a call block
// (HomeCloser). A page's strip (Pro shop: ways to take payment) sits under the film, before Book a call. The plain version of the same copy (FilmStatic) is in the HTML for search engines and shows instead of the
// film with reduced motion or without script. Copy and pictures come from src/components/home/feature-pages.ts. No durations,
// no contract terms, and no fee wording: fees live on /pricing.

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
  // Only the film this page needs is loaded.
  const Film = page.slug === 'tee-sheet'
    ? (await import('@/components/home/TeeSheetFilm')).default
    : (await import('@/components/home/FeatureFilm')).default;

  return (
    <div data-home-root="" className={s.root}>
      <noscript><style>{'.gr-box{display:none}.gr-static{display:block}'}</style></noscript>
      <FilmHeader targetId="film" />
      <main>
        <Film page={page} />
        <FilmStatic page={page} />
        {page.strip && (
          <section className={`${s.wrap} gr-strip`} aria-labelledby="stripH">
            <div className={s.payStrip}>
              <h2 id="stripH" className={s.display}>{page.strip.h}</h2>
              <ul>{page.strip.items.map(i => <li key={i}>{i}</li>)}</ul>
              {page.strip.note && <p>{page.strip.note}</p>}
            </div>
          </section>
        )}
      </main>
      <HomeCloser />
    </div>
  );
}
