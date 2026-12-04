'use client';
// OPEN-SPLASH (Cam 2026-12-03: "every time GreenReserve opens for the course dashboard there should be a nice loading
// screen, like a good second, where you can actually see it"). OPEN-SMOOTH (Cam 2026-12-04: "the loading screen bugs
// out and shows different shit, it should be smooth — for both admin and the course"): ONE splash for both apps, and it
// is the native launch screen continued. Same charcoal (SPLASH_BG, in every look: the launch screen cannot know the
// look), same cream stacked lockup at the same size and place (scripts/brand/build-brand.py writes both the launch
// PNGs and ./open-splash-art.ts from one set of numbers), drawn from an inline data: URL so it is in the very first
// paint with no fetch.
// The one moving thing is the thin loading line under the lockup; then the whole splash fades into the page.
//
// It shows when the app opens fresh in a browser tab or the installed app (a full page load of a page that wears the
// shell, ./open-splash-paths.ts), never on an in-app tab change and never on a sign-in page. It is server-rendered
// with the layout, so it is up before any script runs; this component takes it away once the page has hydrated AND
// ~900ms have passed since the navigation began (so it never just flashes), then fades it out. The layouts stay mounted
// through soft navigations, so the "show" decision is taken once, at mount, and never again in that page load.
// If script never runs or errors, the CSS animation below fades it out on its own at 2.5s. It covers the page only
// while it is up: after that it is gone from the DOM (or visibility:hidden), so it can never block a payment or the PIN pad.
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { splashFor, type SplashArea } from './open-splash-paths';
import { SPLASH_BG, SPLASH_LOGO_FRACTION, SPLASH_LOGO_MAX, SPLASH_LOGO_RATIO, SPLASH_LOGO_SVG, SPLASH_SCREENS } from './open-splash-art';

const MIN_MS = 900;
const FADE_MS = 350;

// Where the launch screen put the lockup: centred on the whole SCREEN, SPLASH_LOGO_FRACTION of the screen's shorter
// side wide. In a tab (no launch screen) the window stands in for the screen: 43.6vmin, capped at the widest launch
// screen's lockup. In the installed iPhone/iPad app the page starts under the status bar ("black" style), so the window
// is the screen minus that bar: one media query per launch screen (the same table build-brand.py draws them from) sets
// that screen's lockup width and lifts the centre by half the bar, so the lockup does not move by a pixel.
const PLACES = SPLASH_SCREENS.flatMap(([w, h, both]) => (both ? (['portrait', 'landscape'] as const) : (['portrait'] as const)).map(o => {
  const sh = o === 'portrait' ? h : w;
  return `@media (display-mode: standalone) and (device-width: ${w}px) and (device-height: ${h}px) and (orientation: ${o}) { :root { --gr-splash-w: ${(Math.round(Math.min(w, h) * SPLASH_LOGO_FRACTION * 100) / 100)}px; --gr-splash-dy: max(0px, calc((${sh}px - 100vh) / 2)); } }`;
})).join('\n');

// The lockup as a data: URL (no fetch): %, #, < and > percent-encoded, its double quotes swapped for single ones.
const LOGO_URL = `url("data:image/svg+xml,${SPLASH_LOGO_SVG.replace(/%/g, '%25').replace(/#/g, '%23').replace(/"/g, "'").replace(/</g, '%3C').replace(/>/g, '%3E')}")`;

// Never half-drawn. The HTML parser can stop for a paint anywhere inside a big piece of markup (Chrome did, between
// the splash's charcoal and its 44KB inline lockup, so the lockup popped in a frame later). So the whole picture lives
// in this CSS, which React hoists into <head> (precedence), where it is complete before anything in the body paints:
// from the very first paint, body::before covers the window with the charcoal and the lockup (the native launch
// screen, continued), and .gr-splash draws the same picture on top once it is parsed, with the loading line, and is the
// part that fades. data-gr-opened (set when the fade starts) retires body::before for the rest of the page's life; the
// <style> is only on a page that opened on the splash. The lockup is in the CSS once (--gr-splash-img), for both rules.
const PICTURE = `background: ${SPLASH_BG} var(--gr-splash-img) no-repeat; background-size: var(--gr-sw) auto; background-position: 50% calc(50% - var(--gr-splash-dy, 0px));`;
const CSS = `
:root { --gr-splash-img: ${LOGO_URL}; --gr-sw: var(--gr-splash-w, min(${+(SPLASH_LOGO_FRACTION * 100).toFixed(2)}vmin, ${SPLASH_LOGO_MAX}px)); }
${PLACES}
html:not([data-gr-opened]) body::before { content: ""; position: fixed; inset: 0; z-index: 2147482999; pointer-events: none; ${PICTURE}
  animation: gr-splash-fallback .35s ease 2.5s forwards; }
.gr-splash { position: fixed; inset: 0; z-index: 2147483000; ${PICTURE} opacity: 1; color-scheme: dark;
  animation: gr-splash-fallback .35s ease 2.5s forwards; }
.gr-splash[data-leaving="true"] { opacity: 0; pointer-events: none; transition: opacity ${FADE_MS}ms ease; }
.gr-splash-line { position: absolute; left: 50%; top: calc(50% - var(--gr-splash-dy, 0px) + var(--gr-sw) * ${SPLASH_LOGO_RATIO} / 2 + 28px); width: 120px; height: 2px; margin-left: -60px;
  background: rgb(243 238 223 / .14); overflow: hidden; }
.gr-splash-line > span { display: block; height: 100%; width: 100%; background: rgb(243 238 223 / .6); transform-origin: left; animation: gr-splash-line ${MIN_MS}ms ease-out both; }
@keyframes gr-splash-line { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes gr-splash-fallback { to { opacity: 0; visibility: hidden; pointer-events: none; } }
@media (prefers-reduced-motion: reduce) {
  html:not([data-gr-opened]) body::before, .gr-splash { animation-duration: 0s; }
  .gr-splash[data-leaving="true"] { transition: none; }
  .gr-splash-line > span { animation: none; }
}
@media print { html body::before, .gr-splash { display: none; } }
`;

/** The opening splash for one app. `off` keeps it down (the admin with no session is about to go to sign-in). */
export default function OpenSplash({ area, off = false }: { area: SplashArea; off?: boolean }) {
  const pathname = usePathname();
  // Decided once, at mount: the opening page wears the shell (so the sign-in and other public pages never do), and it
  // is a full page load. In the browser the splash is only ever the server's: hydrating, its markup is already in the
  // document; a soft navigation that mounts this layout (from the homepage to /admin, say) finds none and shows none.
  const [up, setUp] = useState(() => !off && splashFor(area, pathname)
    && (typeof document === 'undefined' || document.querySelector(`.gr-splash[data-area="${area}"]`) !== null));
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!up) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // performance.now() counts from the start of the navigation, so a slow load already used part of the 900ms.
    const wait = Math.max(0, MIN_MS - performance.now());
    let t2: ReturnType<typeof setTimeout> | undefined;
    const t1 = setTimeout(() => {
      document.documentElement.setAttribute('data-gr-opened', '');
      if (reduce) { setUp(false); return; }
      setLeaving(true);
      t2 = setTimeout(() => setUp(false), FADE_MS + 50);
    }, wait);
    // Leaving the layout mid-load (or the splash going) retires body::before too, so it never covers the next page.
    return () => { clearTimeout(t1); if (t2) clearTimeout(t2); document.documentElement.setAttribute('data-gr-opened', ''); };
  }, [up]);

  if (!up) return null;
  return (
    <div className="gr-splash" data-area={area} role="status" aria-label="Loading" aria-hidden={leaving ? true : undefined} data-leaving={leaving ? 'true' : undefined}>
      <style href="gr-open-splash" precedence="high">{CSS}</style>
      <div className="gr-splash-line"><span /></div>
    </div>
  );
}
