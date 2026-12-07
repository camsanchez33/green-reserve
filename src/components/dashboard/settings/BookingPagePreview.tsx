'use client';
// The setup page's live preview of the booking page (Cam 2026-12-07: the owner fills Logo and photos in alone, so it
// shows them the result as they go). Drawn from the golfer pages' OWN parts, so it can't drift from them:
//   Course details page = CourseHeader (components/golfer/CourseFrame), exactly as /courses/[slug]/info renders it,
//                         with that page's accent (brand_color) and its description paragraph under it;
//   Tee times page      = the booking page's band and tee time cards (golfer.module.css) in the course's look
//                         (golferLookVars), as /courses/[slug] renders them.
// Each is laid out at a real page width and shrunk with CSS zoom to fit the column, so the page's own breakpoints
// apply. Nothing here fetches, saves or links anywhere: the frames are inert pictures.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { CourseHeader, type FrameCourse } from '@/components/golfer/CourseFrame';
import { golferLookVars } from '@/components/golfer/look';
import { bookingLookOf } from '@/lib/booking-look';
import g from '@/components/golfer/golfer.module.css';
import type { Course } from './ui';

const s = (v: unknown) => (v == null ? '' : String(v));
const HEX = /^#[0-9a-f]{6}$/i;

/** Lays its child out `width` px wide (the page's own breakpoints still follow the window) and zooms it to fit. */
function Scaled({ width, label, children }: { width: number; label: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.setAttribute('inert', '');
    const fit = () => setZoom(el.clientWidth / width);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width]);
  return (
    <figure className="m-0 min-w-0">
      <figcaption className="text-[12px] text-ink-muted mb-1">{label}</figcaption>
      <div ref={box} aria-hidden="true" className="w-full min-w-0 overflow-hidden rounded-[10px] border border-line">
        <div style={{ width, zoom: zoom || undefined, visibility: zoom ? 'visible' : 'hidden' } as CSSProperties}>{children}</div>
      </div>
    </figure>
  );
}

export function BookingPagePreview({ form, brandColor, fallback, detailsOnly }: {
  form: Course;
  /** The colour to draw: the saved one (or Settings' default when none), or one being picked before it is saved. */
  brandColor: string;
  /** Settings' default colour, drawn when neither colour is a valid #RRGGBB. */
  fallback: string;
  /** Only the course details page (the colour popup: the page that colour always paints). */
  detailsOnly?: boolean;
}) {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)');
    const set = () => setWide(mq.matches);
    set(); mq.addEventListener('change', set);
    return () => mq.removeEventListener('change', set);
  }, []);
  const colour = HEX.test(brandColor) ? brandColor : HEX.test(s(form.brandColor)) ? s(form.brandColor) : fallback;
  const name = s(form.name).trim() || 'Your course';
  const course: FrameCourse = {
    name, slug: s(form.slug) || 'preview', type: s(form.type) || 'public', city: s(form.city), state: s(form.state),
    holes: typeof form.holes === 'number' ? form.holes : undefined, par: typeof form.par === 'number' ? form.par : undefined,
    logo_url: s(form.logoUrl), hero_image_url: s(form.heroImageUrl),
  };
  const description = s(form.description).trim();
  // As normalizeDbCourse sends it: the saved pair, or no look (the page then wears the colour on Light).
  const bl = bookingLookOf({ bookingLook: form.bookingLook, bookingAccent: form.bookingAccent });
  const look = golferLookVars({ booking_look: bl.accent ? { look: bl.look, accent: bl.accent } : null, brand_color: colour });
  // The page's width at this window size: a laptop column shows the wide page, a phone the phone page (laid out a
  // little wider than the screen, so the picture sits above the fields without pushing them a screen down).
  const width = wide ? 680 : 540;
  const times: [string, string][] = [['7:10 AM', '$62'], ['7:40 AM', '$62']];
  return (
    <div role="img" aria-label="Preview of your booking page" className="flex flex-col gap-3 min-w-0">
      <Scaled width={width} label="Course details page">
        {/* The charcoal look's panel rule outranks .op-keep-light on the header's white logo box; the real page's box is white. */}
        <style>{'.gr-pv .bg-white.shadow-card{background-color:var(--color-white)!important}'}</style>
        <div className="op-keep-light gr-pv bg-paper pb-6">
          <CourseHeader course={course} accent={colour} active="info" prefetch={false} />
          {description && (
            <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-8">
              <h2 className="font-serif font-semibold text-ink text-[28px] leading-none mb-4">About the course</h2>
              <p className="text-ink leading-relaxed max-w-3xl line-clamp-4">{description}</p>
            </div>
          )}
        </div>
      </Scaled>
      {!detailsOnly && <Scaled width={width} label="Tee times page">
        <div className={g.root} style={{ ...look, minHeight: 0 }}>
          <div className={g.site} style={{ margin: 0, minHeight: 0, border: 0, borderRadius: 0 }}>
            <header className={g.top}><h1>{name}</h1></header>
            <div className={g.wrap}>
              <div className={g.cards}>
                {times.map(([t, p]) => (
                  <span key={t} className={g.tc}>
                    <span className={g.t}>{t}</span>
                    <span className={g.c}>18 holes · 4 open</span>
                    <span className={g.b}><span>18 holes</span><b>{p}</b></span>
                  </span>
                ))}
              </div>
              <span className={g.btn}>Book this time</span>
            </div>
          </div>
        </div>
      </Scaled>}
    </div>
  );
}
