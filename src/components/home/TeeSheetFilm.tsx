'use client';
// Feature films (Cam 2026-11-29, the approved tee sheet film): the first full screen of /features/tee-sheet. A live tee sheet
// and a golfer's phone on a moving camera: a group is dragged to another time, a golfer books on the phone, a group is checked
// in, and "Know who has paid" ends in Try it yourself, the same sheet full screen with Exit or Esc back to the film. The words
// are plain HTML here (the server's page carries every heading and sentence); tee-film-engine.ts, loaded after the page is
// up, builds the sheet and runs the camera. With reduced motion, or without script, film-base.css shows FilmStatic instead.
import { useEffect, useRef } from 'react';
import { CALL, type FeaturePage } from './feature-pages';
import './film-base.css';
import './film-tee.css';

const D = (ms: number) => ({ '--d': `${ms}ms` }) as React.CSSProperties;

export default function TeeSheetFilm({ page }: { page: FeaturePage }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let stop = () => {}, gone = false;
    import('./tee-film-engine').then(m => { if (!gone) stop = m.mountTeeFilm(el); });
    return () => { gone = true; stop(); };
  }, []);
  const last = page.scenes.length - 1;
  return (
    <section id="film" className="gr-box" aria-label="How the tee sheet works">
      <div ref={host} className="gr-film gr-tee">
        <div className="bgl" aria-hidden="true" />
        <div className="cam">
          <div className="dev"><div className="bez" /></div>
          <div className="phWrap" aria-hidden="true" />
        </div>
        <div className="vig" aria-hidden="true" />
        <div className="scrim" aria-hidden="true" />
        <div className="copy">
          <div className="tx tx0 in"><h1 className="a">{page.title}</h1><p className="a" style={D(120)}>{page.line}</p></div>
          {page.scenes.map((sc, i) => (
            <div className="tx" key={sc.h}>
              <h2 className="a">{sc.h}</h2><p className="a" style={D(120)}>{sc.p}</p>
              {i === last && page.tryIt && <button type="button" className="try a" id="tryBtn" style={D(240)}>Try it yourself</button>}
            </div>
          ))}
          <div className="tx cta"><h2 className="a">{CALL.h}</h2><p className="a" style={D(120)}>{CALL.p}</p>
            <button type="button" className="try a" data-call style={D(240)}>Book a call</button></div>
        </div>
        <div className="lb lbT" aria-hidden="true" />
        <div className="lb lbB" aria-hidden="true"><span id="cue">Scroll, swipe or use the arrow keys.</span></div>
        <div className="tbar" role="region" aria-label="Try it yourself" />
        <nav className="dots" aria-label="Scenes" />
      </div>
    </section>
  );
}
