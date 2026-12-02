'use client';
// FOCUS-1 (Cam 2026-12-02: "with any pop-up ... it should dim the background ... if everything's loud, then nothing's
// loud"). Every surface the user works IN — a dialog, a drawer, a bottom or top sheet, a confirm, an inline create or
// edit panel — sits over one dimming scrim. Passive toasts, tooltips and small pick-and-close menus do not.
//
// One look for the scrim: the colour is the --scrim token of the look it sits in (globals.css: Light, Charcoal, the
// admin and the golfer looks each set it), a 150ms fade, and the 2px blur only where floating glass already blurs.
// This file only draws and dims: what closes a surface stays the surface's own business. Pass `onDismiss` only where
// the surface already closed on an outside click, and `busy` while a save or a payment is in flight (nothing closes
// then). The page behind is locked by overflow only, so a dialog taller than the screen still scrolls in its own box.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';

// Ref-counted: two stacked surfaces (a confirm over a pop-up) release the page only when the last one closes.
const held = new Map<HTMLElement, { count: number; overflow: string; padding: string }>();
function hold(el: HTMLElement) {
  const h = held.get(el);
  if (h) { h.count++; return; }
  const root = el === document.documentElement;
  const cs = getComputedStyle(el);
  // The scrollbar's width, so hiding it doesn't shift the page sideways.
  const gutter = root ? window.innerWidth - document.documentElement.clientWidth : el.offsetWidth - el.clientWidth - (parseFloat(cs.borderLeftWidth) || 0) - (parseFloat(cs.borderRightWidth) || 0);
  held.set(el, { count: 1, overflow: el.style.overflow, padding: el.style.paddingRight });
  if (gutter > 0) el.style.paddingRight = `${(parseFloat(cs.paddingRight) || 0) + gutter}px`;
  el.style.overflow = 'hidden';
}
function release(el: HTMLElement) {
  const h = held.get(el);
  if (!h) return;
  if (--h.count > 0) return;
  el.style.overflow = h.overflow;
  el.style.paddingRight = h.padding;
  held.delete(el);
}

/** Whether the element is drawn at this width; re-read when the window changes size (a scrim that is md:hidden under a
 *  card that docks beside the page on a computer locks nothing there, and locks again on a phone). */
function useShown(el: RefObject<HTMLElement | null>) {
  // Unknown until the element is measured (before paint), so a scrim hidden at this width never locks, not even once.
  const [shown, setShown] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    const read = () => setShown(!el.current || getComputedStyle(el.current).display !== 'none');
    read();
    const mq = window.matchMedia('(min-width: 768px)');
    mq.addEventListener('change', read);
    window.addEventListener('resize', read);
    return () => { mq.removeEventListener('change', read); window.removeEventListener('resize', read); };
  }, [el]);
  return shown;
}

/** Lock the page behind a surface: the document, plus every box that scrolls between the surface and the page (on a
 *  computer the dashboard scrolls inside its own box, not the body). `from` is where the walk up starts; `skipHost`
 *  leaves the surface's own host (it may scroll a tall dialog) alone. */
export function useScrollLock(from: RefObject<HTMLElement | null>, active = true, skipHost = true) {
  const shown = useShown(from);
  useEffect(() => {
    if (!active || shown !== true || typeof document === 'undefined') return;
    const els = new Set<HTMLElement>([document.documentElement, document.body]);
    const start = from.current?.parentElement;
    let n: HTMLElement | null = (skipHost ? start?.parentElement : start) ?? null;
    while (n && n !== document.body && n !== document.documentElement) {
      const oy = getComputedStyle(n).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight) els.add(n);
      n = n.parentElement;
    }
    els.forEach(hold);
    return () => els.forEach(release);
  }, [active, shown, from, skipHost]);
}

/** The dimming layer. Inside a fixed host (the usual case) it sits behind the host's panel (z-index -1 in the host's
 *  stacking context), so the panel needs no change. Standalone (a sheet drawn beside it), give it `z`. */
export function Scrim({ onDismiss, busy = false, z, className = '' }: {
  /** Close on a click on the scrim — only where the surface already closed on an outside click. */
  onDismiss?: () => void;
  /** A save or payment is in flight: the scrim closes nothing. */
  busy?: boolean;
  /** Standalone scrim's stacking order (the surface beside it sits one above). */
  z?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onDismiss); cb.current = onDismiss;
  const busyRef = useRef(busy); busyRef.current = busy;
  useScrollLock(ref, true, z == null);
  const style: CSSProperties | undefined = z != null ? { zIndex: z } : undefined;
  return (
    <div ref={ref} aria-hidden="true" data-scrim="" className={'gr-scrim ' + className} style={style}
      onClick={onDismiss ? () => { if (!busyRef.current) cb.current?.(); } : undefined} />
  );
}
