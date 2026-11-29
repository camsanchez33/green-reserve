// Feature films (Cam 2026-11-29): how a film listens, shared by the screenshot films and the tee sheet film.
// While the film fills the top of the page and is not on its last scene, ONE gesture (a wheel flick, a swipe, a key) moves
// exactly one scene: the wheel adds up to ~40px, a gesture ends after ~180ms of quiet (inertia never starts a second one),
// and anything that arrives while the camera moves, or in the cooldown after it, is eaten. After the LAST scene the next
// down gesture is not touched at all, so the page scrolls on to Book a call and the footer like any page. Scrolled back to
// the top, an up gesture steps back through the scenes. This is the only scroll-jacking on the site, it is only ever live
// while the film is at the top of the page, and it never takes Tab (focus moves normally) or keys typed into a field.

export type FilmControl = {
  /** How many scenes the film has (the last one is Book a call). */
  count: number;
  index: () => number;
  busy: () => boolean;
  go: (n: number) => boolean;
  /** True while something else has the screen (the tee sheet's full-screen demo): the film does not listen. */
  locked?: () => boolean;
};

const WHEEL_STEP = 40;
const WHEEL_IDLE = 180;
const SWIPE = 46;

/** `box` is the film's full-viewport section; `stage` is what a swipe starts on. Returns the function that removes it all. */
export function attachFilmInput(box: HTMLElement, stage: HTMLElement, ctl: FilmControl): () => void {
  const last = ctl.count - 1;
  // The film "owns" the screen only when it sits at the very top of the page.
  const engaged = () => Math.abs(box.getBoundingClientRect().top) < 2;
  // Is there a scene to move to in this direction? (At the last scene going down, or the first going up, the page keeps the gesture.)
  const hasScene = (dir: number) => (dir > 0 ? ctl.index() < last : ctl.index() > 0);

  let lastWheel = 0, acc = 0, consumed = false, mode: 'film' | 'page' = 'page';
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || ctl.locked?.()) return;
    const now = performance.now();
    if (now - lastWheel > WHEEL_IDLE) {
      // A new gesture decides, once, whether it belongs to the film or to the page; it keeps that to its end.
      acc = 0; consumed = false;
      const dir = e.deltaY > 0 ? 1 : e.deltaY < 0 ? -1 : 0;
      mode = engaged() && dir !== 0 && Math.abs(e.deltaX) <= Math.abs(e.deltaY) && (ctl.busy() || hasScene(dir)) ? 'film' : 'page';
    }
    lastWheel = now;
    if (mode === 'page') return;
    e.preventDefault();
    if (ctl.busy()) { consumed = true; return; }
    if (consumed) return;
    acc += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? box.clientHeight : 1);
    if (Math.abs(acc) >= WHEEL_STEP) {
      const dir = acc > 0 ? 1 : -1;
      acc = 0; consumed = true;
      ctl.go(ctl.index() + dir);
    }
  };

  let ty = 0, tx = 0, tOn = false, tDone = false;
  const onTouchStart = (e: TouchEvent) => {
    tOn = false;
    if (e.touches.length !== 1 || ctl.locked?.() || !engaged()) return;
    ty = e.touches[0].clientY; tx = e.touches[0].clientX; tOn = true; tDone = false;
  };
  const onTouchMove = (e: TouchEvent) => {
    if (!tOn || ctl.locked?.()) return;
    const dy = ty - e.touches[0].clientY, dx = tx - e.touches[0].clientX;
    const dir = dy > 0 ? 1 : -1;
    if (!ctl.busy() && !hasScene(dir)) return; // the page's own swipe (after the last scene, or up at the first)
    if (e.cancelable) e.preventDefault();
    if (tDone) return;
    if (Math.abs(dy) > SWIPE && Math.abs(dy) > Math.abs(dx)) { tDone = true; if (!ctl.busy()) ctl.go(ctl.index() + dir); }
  };
  const onTouchEnd = () => { tOn = false; };

  const onKey = (e: KeyboardEvent) => {
    if (ctl.locked?.() || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const el = e.target as HTMLElement | null;
    const tag = el?.tagName;
    // Keys typed into a field, a menu or a dialog are theirs.
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable || el?.closest?.('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
    if (!engaged()) return;
    const k = e.key;
    let d = 0;
    if (k === 'ArrowDown' || k === 'PageDown' || k === 'ArrowRight') d = 1;
    else if (k === 'ArrowUp' || k === 'PageUp' || k === 'ArrowLeft') d = -1;
    else if (k === ' ') { if (tag === 'BUTTON' || tag === 'A') return; d = e.shiftKey ? -1 : 1; }
    if (!d) return;
    if (!ctl.busy() && !hasScene(d)) return; // after the last scene the key scrolls the page
    e.preventDefault();
    if (!e.repeat && !ctl.busy()) ctl.go(ctl.index() + d);
  };

  // A phone's page keeps its own scroll (touch-action: pan-y) except while the film is about to take the swipe: then, and only then,
  // the stage says so with data-cap (touch-action: none). On the last scene, away from the top, or while something else has the
  // screen, nothing here blocks the page.
  const updateCap = () => { const on = !ctl.locked?.() && engaged() && ctl.index() < last; if (on !== stage.hasAttribute('data-cap')) stage.toggleAttribute('data-cap', on); };
  const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(updateCap) : null;
  mo?.observe(stage, { attributes: true, attributeFilter: ['data-scene', 'data-cta', 'class'] });
  window.addEventListener('scroll', updateCap, { passive: true });
  window.addEventListener('resize', updateCap);
  updateCap();

  window.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('keydown', onKey);
  stage.addEventListener('touchstart', onTouchStart, { passive: true });
  stage.addEventListener('touchmove', onTouchMove, { passive: false });
  stage.addEventListener('touchend', onTouchEnd, { passive: true });
  return () => {
    mo?.disconnect(); stage.removeAttribute('data-cap');
    window.removeEventListener('scroll', updateCap); window.removeEventListener('resize', updateCap);
    window.removeEventListener('wheel', onWheel);
    window.removeEventListener('keydown', onKey);
    stage.removeEventListener('touchstart', onTouchStart);
    stage.removeEventListener('touchmove', onTouchMove);
    stage.removeEventListener('touchend', onTouchEnd);
  };
}

/** Book a call button: slide the page to its Book a call block (the Cal.com calendar), as the header's button does. */
export function scrollToCall() {
  const el = document.getElementById('demo');
  if (!el) return;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
}
