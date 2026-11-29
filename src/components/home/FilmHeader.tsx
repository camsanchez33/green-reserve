'use client';
import { useEffect, useState } from 'react';
import MarketingHeader from './MarketingHeader';
import s from '@/app/home.module.css';

// Feature pages (Cam 2026-11-29): the site header is fixed over the top of the page. Over the film (the first full
// screen, which is dark) it is the near-black `dark` bar, so the logo, nav and Book a call stay readable on every scene;
// once the film has scrolled up under it, it becomes the plain `solid` bar the other pages have. With reduced motion the
// film is not drawn (the plain page is), so the observer never sees it and the bar is the plain one.
export default function FilmHeader({ targetId }: { targetId: string }) {
  const [onFilm, setOnFilm] = useState(true);
  useEffect(() => {
    const film = document.getElementById(targetId);
    if (!film || typeof IntersectionObserver === 'undefined') { setOnFilm(false); return; }
    // The film counts while any of it is below the header's 64px.
    const io = new IntersectionObserver(([e]) => setOnFilm(e.isIntersecting), { rootMargin: '-64px 0px 0px 0px' });
    io.observe(film);
    return () => io.disconnect();
  }, [targetId]);
  return (
    <div className={s.mhFilm}>
      <MarketingHeader variant={onFilm ? 'dark' : 'solid'} />
    </div>
  );
}
