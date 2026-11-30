// SHELL-SPEED (Cam 2026-11-30, approved mockup: "it feels like you clicked it, and even if it doesn't immediately
// show, it shows something new … like a grey outline of how it would look"). The one small set every first-load
// state is built from: a line, a block, a row, a card and table rows, each with a soft sweep (skeleton.module.css).
// The page-shaped outlines live with each lane (components/dashboard/PageSkeletons, components/admin/AdminSkeletons)
// and are sized like the real content, so the real content replaces them in place.
//
// Not for buttons doing an action (Charging…, Saving…): those keep their spinner.
import React from 'react';
import s from './skeleton.module.css';
import { CARD } from './Card';

type Size = number | string;
const px = (v: Size | undefined) => (typeof v === 'number' ? `${v}px` : v);

/** One grey bar. `w` and `h` are px (number) or any CSS length. */
export function SkLine({ w = '100%', h = 12, round, className = '', style }: { w?: Size; h?: Size; round?: boolean; className?: string; style?: React.CSSProperties }) {
  return <span aria-hidden="true" className={`${s.bar} ${round ? s.round : ''} ${className}`} style={{ width: px(w), height: px(h), ...style }} />;
}

/** A filled area: a chart, a picture, a tile. */
export function SkBlock({ h = 120, w = '100%', className = '' }: { h?: Size; w?: Size; className?: string }) {
  return <SkLine w={w} h={h} className={className} />;
}

/** One list row: an optional dot, a name line with a shorter line under it, and a short value at the end. */
export function SkRow({ dot, sub = true, end = true, className = '' }: { dot?: boolean; sub?: boolean; end?: boolean; className?: string }) {
  return (
    <div className={`flex items-center gap-3 px-4 py-3 ${className}`}>
      {dot && <SkLine w={8} h={8} round />}
      <div className="flex-1 min-w-0 flex flex-col gap-1.5">
        <SkLine w="48%" h={13} />
        {sub && <SkLine w="30%" h={10} />}
      </div>
      {end && <SkLine w={56} h={13} />}
    </div>
  );
}

/** A card holding rows. `className` replaces the card material (the admin passes its own panel class). */
export function SkCard({ rows = 3, title = true, className, children }: { rows?: number; title?: boolean; className?: string; children?: React.ReactNode }) {
  return (
    <div className={className ?? `${CARD} py-2`}>
      {title && <div className="px-4 pt-3 pb-2"><SkLine w={140} h={15} /></div>}
      {children ?? Array.from({ length: rows }, (_, i) => <SkRow key={i} className={i ? 'border-t border-line' : ''} />)}
    </div>
  );
}

/** Table rows: `cols` columns, the first wider. */
export function SkTableRows({ rows = 6, cols = 4, rowH = 44 }: { rows?: number; cols?: number; rowH?: number }) {
  return (
    <div className="flex flex-col">
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className={`grid items-center gap-4 px-4 ${r ? 'border-t border-line' : ''}`}
          style={{ gridTemplateColumns: `minmax(0,2fr) repeat(${cols - 1}, minmax(0,1fr))`, minHeight: rowH }}>
          {Array.from({ length: cols }, (_, c) => <SkLine key={c} w={c ? '60%' : `${55 + ((r * 13) % 30)}%`} h={12} />)}
        </div>
      ))}
    </div>
  );
}

/** Wraps an outline: says "Loading" to screen readers once, and marks the area busy. */
export function Skeleton({ children, className = '', label = 'Loading', id }: { children: React.ReactNode; className?: string; label?: string; id?: string }) {
  return (
    <div id={id} role="status" aria-busy="true" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}
