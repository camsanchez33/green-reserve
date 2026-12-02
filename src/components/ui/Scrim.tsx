'use client';
// FOCUS-1 (Cam 2026-12-02: "with any pop-up ... it should dim the background ... if everything's loud, then nothing's
// loud"). Every surface the user works IN — a dialog, a drawer, a bottom or top sheet, a confirm, an inline create or
// edit panel — sits over one dimming scrim. Passive toasts, tooltips and small pick-and-close menus do not.
//
// One look for the scrim: the colour is the --scrim token of the look it sits in (globals.css: Light, Charcoal, the
// admin and the golfer looks each set it), a 150ms fade, and the 2px blur only where floating glass already blurs.
// This file only draws and dims: what closes a surface stays the surface's own business. Pass `onDismiss` only where
// the surface already closed on an outside click, `escape` only where it did not handle Escape itself, and `busy`
// while a save or a payment is in flight (nothing closes then).
import { useEffect, useRef, type CSSProperties, type HTMLAttributes, type ReactNode, type RefObject } from 'react';

// Ref-counted: two stacked surfaces (a confirm over a pop-up) release the page only when the last one closes.
const held = new Map<HTMLElement, { count: number; overflow: string; padding: string }>();
function hold(el: HTMLElement) {
  const h = held.get(el);
  if (h) { h.count++; return; }
  const root = el === document.documentElement;
  // The scrollbar's width, so hiding it doesn't shift the page sideways.
  const gutter = root ? window.innerWidth - document.documentElement.clientWidth : el.offsetWidth - el.clientWidth - (parseFloat(getComputedStyle(el).borderLeftWidth) || 0) - (parseFloat(getComputedStyle(el).borderRightWidth) || 0);
  held.set(el, { count: 1, overflow: el.style.overflow, padding: el.style.paddingRight });
  if (gutter > 0) el.style.paddingRight = `${(parseFloat(getComputedStyle(el).paddingRight) || 0) + gutter}px`;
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

/** Lock the page behind a surface: the document, plus every box that scrolls between the surface and the page (on a
 *  computer the dashboard scrolls inside its own box, not the body). `from` is where the walk up starts. */
export function useScrollLock(from: RefObject<HTMLElement | null>, active = true, skipHost = true) {
  useEffect(() => {
    if (!active || typeof document === 'undefined') return;
    // A scrim hidden at this width (e.g. md:hidden under a card that docks beside the page on a computer) locks nothing.
    if (from.current && getComputedStyle(from.current).display === 'none') return;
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
  }, [active, from, skipHost]);
}

/** The dimming layer. Inside a fixed host (the usual case) it sits behind the host's panel (z-index -1 in the host's
 *  stacking context), so the panel needs no change. Standalone (a sheet drawn beside it), give it `z`. */
export function Scrim({ onDismiss, busy = false, escape = false, z, className = '' }: {
  /** Close on a click on the scrim — only where the surface already closed on an outside click. */
  onDismiss?: () => void;
  /** A save or payment is in flight: the scrim and Escape close nothing. */
  busy?: boolean;
  /** Also close on Escape — only for a surface that didn't handle Escape itself. */
  escape?: boolean;
  /** Standalone scrim's stacking order (the surface beside it sits one above). */
  z?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onDismiss); cb.current = onDismiss;
  const busyRef = useRef(busy); busyRef.current = busy;
  useScrollLock(ref, true, z == null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // A wheel or a drag on the dimmed page scrolls nothing behind it.
    const stop = (e: Event) => { if (e.cancelable) e.preventDefault(); };
    el.addEventListener('wheel', stop, { passive: false });
    el.addEventListener('touchmove', stop, { passive: false });
    return () => { el.removeEventListener('wheel', stop); el.removeEventListener('touchmove', stop); };
  }, []);
  useEffect(() => {
    if (!escape) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busyRef.current && cb.current) cb.current(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [escape]);
  const style: CSSProperties | undefined = z != null ? { zIndex: z } : undefined;
  return (
    <div ref={ref} aria-hidden="true" data-scrim="" className={'gr-scrim ' + className} style={style}
      onClick={onDismiss ? () => { if (!busyRef.current) cb.current?.(); } : undefined} />
  );
}

/** A fixed, full-screen host with the scrim behind its children. `className` carries the z-index and the layout
 *  (e.g. "z-50 flex items-center justify-center p-4"). */
export function Overlay({ children, className = '', onDismiss, busy, escape, ...rest }: {
  children: ReactNode; className?: string; onDismiss?: () => void; busy?: boolean; escape?: boolean;
} & Omit<HTMLAttributes<HTMLDivElement>, 'className' | 'children'>) {
  return (
    <div className={'fixed inset-0 ' + className} {...rest}>
      <Scrim onDismiss={onDismiss} busy={busy} escape={escape} />
      {children}
    </div>
  );
}
