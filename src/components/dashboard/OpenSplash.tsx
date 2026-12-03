'use client';
// OPEN-SPLASH (Cam 2026-12-03: "every time GreenReserve opens for the course dashboard there should be a nice loading
// screen, like a good second, where you can actually see it"). Build's call: it shows when the dashboard opens fresh in
// a browser tab or the installed app (a full page load of a page that wears the sidebar), never on an in-app tab
// change and never on sign-in or the other public pages. It is server-rendered with the page, so it is in the very
// first paint before any script runs; this component takes it away once the page has hydrated AND ~900ms have passed
// since the navigation began (so it never just flashes), then fades it out. The layout stays mounted through soft
// navigations, so the "show" decision is taken once, at mount, and never again in that page load.
// If script never runs or errors, the CSS animation below fades it out on its own at 2.5s. It covers the page only
// while it is up: after that it is gone from the DOM (or visibility:hidden), so it can never block a payment or the PIN pad.
import { useEffect, useState } from 'react';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { shellPathKey } from '@/components/dashboard/shell-paths';

const MIN_MS = 900;
const FADE_MS = 350;

const CSS = `
.gr-splash { position: fixed; inset: 0; z-index: 2147483000; display: flex; align-items: center; justify-content: center; background: var(--color-page, rgb(242 242 242)); opacity: 1;
  animation: gr-splash-fallback .35s ease 2.5s forwards; }
.op-look[data-theme="dark"] .gr-splash { background: var(--color-page, rgb(20 20 20)); }
.gr-splash[data-leaving="true"] { opacity: 0; pointer-events: none; transition: opacity ${FADE_MS}ms ease; }
.gr-splash-inner { display: flex; flex-direction: column; align-items: center; gap: 28px; }
.gr-splash-logo { width: min(200px, 52vw); height: auto; }
.gr-splash-logo-cream { display: none; }
.op-look[data-theme="dark"] .gr-splash .gr-splash-logo-pine { display: none; }
.op-look[data-theme="dark"] .gr-splash .gr-splash-logo-cream { display: block; }
.gr-splash-line { width: 120px; height: 2px; background: rgb(128 128 128 / .25); overflow: hidden; }
.gr-splash-line > span { display: block; height: 100%; width: 100%; background: rgb(128 128 128 / .8); transform-origin: left; animation: gr-splash-line ${MIN_MS}ms ease-out both; }
@keyframes gr-splash-line { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes gr-splash-fallback { to { opacity: 0; visibility: hidden; pointer-events: none; } }
@media (prefers-reduced-motion: reduce) {
  .gr-splash { animation-duration: 0s; }
  .gr-splash[data-leaving="true"] { transition: none; }
  .gr-splash-line > span { animation: none; }
}
@media print { .gr-splash { display: none; } }
`;

export default function OpenSplash() {
  const pathname = usePathname();
  // Decided once, at mount: the opening page wears the sidebar (so sign-in and the other public pages never do).
  const [up, setUp] = useState(() => shellPathKey(pathname) !== null);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!up) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // performance.now() counts from the start of the navigation, so a slow load already used part of the 900ms.
    const wait = Math.max(0, MIN_MS - performance.now());
    let t2: ReturnType<typeof setTimeout> | undefined;
    const t1 = setTimeout(() => {
      if (reduce) { setUp(false); return; }
      setLeaving(true);
      t2 = setTimeout(() => setUp(false), FADE_MS + 50);
    }, wait);
    return () => { clearTimeout(t1); if (t2) clearTimeout(t2); };
  }, [up]);

  if (!up) return null;
  return (
    <div className="gr-splash" role="status" aria-label="Loading" aria-hidden={leaving ? true : undefined} data-leaving={leaving ? 'true' : undefined}>
      <style>{CSS}</style>
      <div className="gr-splash-inner">
        <Image className="gr-splash-logo gr-splash-logo-pine" src="/brand/lockup-stacked.svg" alt="" width={200} height={104} unoptimized priority />
        <Image className="gr-splash-logo gr-splash-logo-cream" src="/brand/lockup-stacked-cream.svg" alt="" width={200} height={104} unoptimized priority />
        <div className="gr-splash-line"><span /></div>
      </div>
    </div>
  );
}
