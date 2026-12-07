'use client';
// Onboarding v2, Logo and photos (CourseArea setup="look"). Cam 2026-12-07: "we arent going to be with them when this
// is going on" — the owner fills this in alone, so it explains itself and shows the result:
//   three cards in order (Your brand; Photos; About your course), each row's line saying what good looks like,
//   the booking page look drawn as choices on the card, and a live preview of the booking page beside the cards on a
//   laptop (above them on a phone).
// Every row opens CourseArea's own popup, so what is stored and how it saves are exactly Settings'. Nothing here is
// required: Continue on this page always passes (lib/setup-owner pageDataMissing 'look'), and Go live's "Logo added"
// reads Course.logoUrl and Can wait.
import type { ReactNode } from 'react';
import { bookingLookOf } from '@/lib/booking-look';
import { type Ctx, Group, Row, Muted } from './ui';
import { BookingLookInline } from './BookingLookSetting';
import { BookingPagePreview } from './BookingPagePreview';

/** What good looks like, one line per row (Settings' Booking Page rows share them). */
export const PAGE_HELP = {
  logo: 'Square, at least 400 px. A PNG with a clear background looks best.',
  colour: 'On your receipts, emails and course details page.',
  look: 'Your tee times page: a light or dark page, and its button colour.',
  hero: 'A wide photo of the course, at least 1600 px across. A short strip across the middle shows.',
  photos: 'Landscape photos, at least 1200 px across. Up to 8.',
  desc: 'Three to five plain sentences: the course, its story, what golfers love.',
  web: 'Your own site, starting with https://',
  dress: 'One rule per line, such as Collared shirts.',
} as const;

export type LookPop = 'logo' | 'colour' | 'hero' | 'photos' | 'desc' | 'web' | 'dress';

const s = (v: unknown) => (v == null ? '' : String(v));

export function BookingPageSetup({ ctx, photos, open, defaultColour }: {
  ctx: Ctx; photos: { url: string }[] | null; open: (p: LookPop) => (() => void) | undefined; defaultColour: string;
}) {
  const f = ctx.form;
  const notSet = <Muted>Not added</Muted>;
  const colour = s(f.brandColor) || defaultColour;
  const lookSet = !!bookingLookOf({ bookingLook: f.bookingLook, bookingAccent: f.bookingAccent }).accent;
  const dress = ((f.dresscode as string[]) || []).map(l => l.trim()).filter(Boolean);
  const thumb = (src: string, wide = false): ReactNode =>
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className={(wide ? 'w-16 h-8 object-cover' : 'w-8 h-8 object-contain bg-white p-0.5') + ' rounded-[6px] border border-line'} />;
  return (
    <div className="grid gap-5 min-[1100px]:grid-cols-[minmax(0,1fr)_400px] items-start">
      <div className="min-w-0 min-[1100px]:order-2 min-[1100px]:sticky min-[1100px]:top-4"><BookingPagePreview form={f} brandColor={colour} fallback={defaultColour} /></div>
      <div className="flex flex-col gap-3.5 min-w-0 min-[1100px]:order-1">
        <Group id="page" title="Your brand">
          <Row id="page-logo" setup="logo" label="Logo" note={PAGE_HELP.logo} value={f.logoUrl ? thumb(s(f.logoUrl)) : notSet} onOpen={open('logo')} />
          <Row id="page-look" label="Colour" note={lookSet ? PAGE_HELP.colour : 'On receipts, emails and both booking pages, until you pick a look below.'}
            value={<span className="inline-flex items-center gap-2"><i aria-hidden="true" className="w-4 h-4 rounded-full border border-line" style={{ background: colour }} /><span className="font-mono text-[12.5px]">{colour}</span></span>}
            onOpen={open('colour')} />
          <div className="border-t border-line">
            <div className="px-3 pt-[11px] pb-2 text-[13.5px]">
              <span id="page-booking-look" className="block font-medium text-ink">Booking page look</span>
              <small className="block mt-0.5 text-[12.5px] leading-snug text-ink-soft">{PAGE_HELP.look}</small>
            </div>
            <BookingLookInline ctx={ctx} />
          </div>
        </Group>
        <Group id="photos" title="Photos">
          <Row id="page-hero" setup="hero" label="Banner photo" note={PAGE_HELP.hero} value={f.heroImageUrl ? thumb(s(f.heroImageUrl), true) : notSet} onOpen={open('hero')} />
          <Row id="page-photos" setup="gallery" label="Photos" note={PAGE_HELP.photos} value={photos ? `${photos.length} of 8` : '…'} onOpen={open('photos')} />
        </Group>
        <Group id="about" title="About your course">
          <Row id="page-desc" setup="description" label="Description" note={PAGE_HELP.desc} value={s(f.description).trim() ? <span className="line-clamp-2 font-normal">{s(f.description)}</span> : notSet} onOpen={open('desc')} />
          <Row id="page-web" label="Website" note={PAGE_HELP.web} value={s(f.website) || notSet} onOpen={open('web')} />
          <Row id="page-dress" label="Dress code" note={PAGE_HELP.dress} value={dress.length ? dress.join(' · ') : <Muted>None</Muted>} onOpen={open('dress')} />
        </Group>
      </div>
    </div>
  );
}
