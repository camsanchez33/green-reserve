'use client';
// Feature films (Cam 2026-11-29, the approved mockups): the first full screen of a feature page. The words are plain HTML
// here, so the server's page already carries every heading and sentence; film-engine.ts (loaded after the page is up) adds
// the moving laptop or phone, the dots and the gestures. With reduced motion, or without script, film-base.css hides this
// and shows FilmStatic instead. The Book a call button scrolls to the page's Book a call block (HomeCloser, #demo).
import { useEffect, useRef } from 'react';
import { CALL, type FeaturePage } from './feature-pages';
import './film-base.css';
import './film-shots.css';

export default function FeatureFilm({ page }: { page: FeaturePage }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let stop = () => {}, gone = false;
    import('./film-engine').then(m => { if (!gone) stop = m.mountFilm(el, page); });
    return () => { gone = true; stop(); };
  }, [page]);
  return (
    <section id="film" className="gr-box" aria-label={page.title}>
      <div ref={host} className="gr-film gr-shots">
        <div className="bgl" aria-hidden="true" />
        <div className="cam" />
        <div className="vig" aria-hidden="true" />
        <div className="scrim" aria-hidden="true" />
        <div className="copy">
          <div className="tx tx0 in"><h1 className="a">{page.title}</h1><p className="a" style={{ '--d': '120ms' } as React.CSSProperties}>{page.line}</p></div>
          {page.scenes.map(sc => (
            <div className="tx" key={sc.h}><h2 className="a">{sc.h}</h2><p className="a" style={{ '--d': '120ms' } as React.CSSProperties}>{sc.p}</p></div>
          ))}
          <div className="tx cta"><h2 className="a">{CALL.h}</h2><p className="a" style={{ '--d': '120ms' } as React.CSSProperties}>{CALL.p}</p>
            <button type="button" className="try a" data-call style={{ '--d': '240ms' } as React.CSSProperties}>Book a call</button></div>
        </div>
        <div className="lb lbT" aria-hidden="true" />
        <div className="lb lbB" aria-hidden="true"><span id="cue">Scroll, swipe or use the arrow keys.</span></div>
        <nav className="dots" aria-label="Scenes" />
      </div>
    </section>
  );
}
