import ProductShot from './ProductShot';
import { SHOTS, sceneShots, type FeaturePage } from './feature-pages';
import s from '@/app/home.module.css';

// Feature films (Cam 2026-11-29): the plain version of a film, for reduced motion, no script and search engines: the title and
// line, then each scene as a section with its heading, sentence and screenshot(s), as the feature pages were before. It is in the
// server's HTML always; film-base.css shows it instead of the film when the visitor asked for less motion. The page's Book a
// call block (HomeCloser) follows it. A server component.
export default function FilmStatic({ page }: { page: FeaturePage }) {
  return (
    <div className="gr-static">
      <section className={`${s.wrap} ${s.fhero}`}>
        <h1 className={s.display}>{page.title}</h1>
        <p>{page.line}</p>
      </section>
      <div className={`${s.wrap} ${s.fsecs}`}>
        {page.scenes.map((sc, i) => (
          <div key={sc.h} className={i % 2 ? `${s.fsec} ${s.fsecFlip}` : s.fsec}>
            <div className={s.fsecTxt}>
              <h2 className={s.display}>{sc.h}</h2>
              <p>{sc.p}</p>
            </div>
            <div className={s.fsecMedia} style={{ flexDirection: 'column', alignItems: 'center', gap: 24 }}>
              {sceneShots(sc).map(shot => (
                <ProductShot key={shot} shot={`features/${shot}`} device={SHOTS[shot].device} alt={SHOTS[shot].alt} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
