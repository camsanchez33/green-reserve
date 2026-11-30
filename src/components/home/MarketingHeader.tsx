'use client';
import Link from 'next/link';
import Image from 'next/image';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FEATURE_MENU, featureHref } from './features';
import s from '@/app/home.module.css';

// One slim header for every marketing page (home, the seven feature pages, Pricing, Contact). Logo left; centre nav:
// Features (a dropdown listing the seven feature pages by name only — Cam 2026-11-30: cleaner; click in for more), Pricing and Contact; Book a call right.
// On a phone the centre nav becomes a Menu button that opens the same list as a sheet under the header.
// Keyboard: the button opens on click or Enter/Space and puts focus on the first link; Arrow keys move between links,
// Escape closes and returns focus to the button, and Tab out of the panel closes it. `overlay` sits transparent over a
// hero; `markOnly` (Pricing and Contact only, Cam 2026-11-30) shows just the golfer mark and no Book a call, since those pages carry their own; `solid` is the plain bar; `dark` is the near-black bar over a feature film (FilmHeader). `bookHref` is where the button goes: #demo on pages that carry the Book a call block,
// /demo elsewhere (it redirects to Cal.com, tagged source=homepage).
type Which = 'features' | 'menu' | null;

export default function MarketingHeader({ variant, bookHref = '#demo', markOnly = false }: { variant: 'overlay' | 'solid' | 'dark'; bookHref?: string; markOnly?: boolean }) {
  const overlay = variant === 'overlay';
  const light = overlay || variant === 'dark'; // cream logo and button, for a dark background
  const [open, setOpen] = useState<Which>(null);
  const root = useRef<HTMLElement>(null);
  const featBtn = useRef<HTMLButtonElement>(null);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const featPanel = useRef<HTMLDivElement>(null);
  const menuPanel = useRef<HTMLDivElement>(null);
  const openRef = useRef<Which>(null);
  openRef.current = open;

  const close = useCallback((returnFocus: boolean) => {
    const was = openRef.current;
    setOpen(null);
    if (returnFocus && was) (was === 'features' ? featBtn : menuBtn).current?.focus();
  }, []);

  // Open: focus the first link of the panel. Escape and a click outside close it.
  useEffect(() => {
    if (!open) return;
    (open === 'features' ? featPanel : menuPanel).current?.querySelector<HTMLElement>('a')?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close(true); } };
    const down = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) close(false); };
    document.addEventListener('keydown', key);
    document.addEventListener('mousedown', down);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('mousedown', down); };
  }, [open, close]);

  // Tab out of the header closes whatever is open.
  const onBlur = (e: React.FocusEvent) => {
    const next = e.relatedTarget as Node | null;
    if (next && !root.current?.contains(next)) close(false);
  };
  const arrows = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const links = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('a'));
    const at = links.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    links[(at + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length]?.focus();
  };
  const toggle = (w: Exclude<Which, null>) => setOpen(o => (o === w ? null : w));

  const list = (
    <ul className={s.mhList}>
      {FEATURE_MENU.map(f => (
        <li key={f.slug}>
          <Link href={featureHref(f.slug)} className={s.mhItem} onClick={() => close(false)}>
            <b>{f.title}</b>
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <header ref={root} className={overlay ? `${s.mh} ${s.mhOverlay}` : variant === 'dark' ? `${s.mh} ${s.mhDark}` : `${s.mh} ${s.mhSolid}`} onBlur={onBlur}>
      <div className={s.mhIn}>
        <Link href="/" aria-label="GreenReserve home" className={s.mhLogoLink}>
          {markOnly
            ? <Image src={light ? '/brand/golfer-cream.svg' : '/brand/golfer.svg'} unoptimized alt="GreenReserve" width={31} height={38} priority className={s.mhMark} />
            : <Image src={light ? '/brand/lockup-cream.svg' : '/brand/lockup.svg'} unoptimized alt="" width={190} height={40} priority className={s.mhLogo} />}
        </Link>
        <nav aria-label="Site" className={s.mhNav}>
          <div className={s.mhFeat}>
            <button ref={featBtn} type="button" className={`${s.mhLink} ${s.mhDrop}`} aria-expanded={open === 'features'} aria-controls="mh-features" onClick={() => toggle('features')}>
              Features
              <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
            </button>
            <div ref={featPanel} id="mh-features" className={s.mhPanel} hidden={open !== 'features'} onKeyDown={arrows}>{list}</div>
          </div>
          <Link href="/pricing" className={s.mhLink}>Pricing</Link>
          <Link href="/contact" className={s.mhLink}>Contact</Link>
        </nav>
        <div className={s.mhEnd}>
          <button ref={menuBtn} type="button" className={`${s.mhLink} ${s.mhMenuBtn}`} aria-expanded={open === 'menu'} aria-controls="mh-menu" onClick={() => toggle('menu')}>Menu</button>
          {!markOnly && <a href={bookHref} className={`${s.btn} ${s.mhBtn} ${light ? s.cream : ''}`}>Book a call</a>}
        </div>
      </div>
      <div ref={menuPanel} id="mh-menu" className={s.mhSheet} hidden={open !== 'menu'} onKeyDown={arrows} aria-label="Menu" role="region">
        <div className={s.mhSheetIn}>
          {list}
          <div className={s.mhSheetLinks}>
            <Link href="/pricing" className={s.mhItem} onClick={() => close(false)}><b>Pricing</b></Link>
            <Link href="/contact" className={s.mhItem} onClick={() => close(false)}><b>Contact</b></Link>
          </div>
        </div>
      </div>
    </header>
  );
}
