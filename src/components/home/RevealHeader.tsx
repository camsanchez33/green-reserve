'use client';
import { useEffect, useState } from 'react';
import MarketingHeader from './MarketingHeader';
import s from '@/app/home.module.css';

// Home: the slim site header stays hidden over the hero and slides in once the hero has scrolled away (every breakpoint).
export default function RevealHeader() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const hero = document.getElementById('home-hero');
    if (!hero || typeof IntersectionObserver === 'undefined') { setShow(true); return; }
    const io = new IntersectionObserver(([e]) => setShow(!e.isIntersecting && e.boundingClientRect.top < 0));
    io.observe(hero);
    return () => io.disconnect();
  }, []);
  return (
    <div className={s.mhReveal} data-show={show ? 'yes' : 'no'} aria-hidden={!show}>
      <MarketingHeader variant="solid" />
    </div>
  );
}
