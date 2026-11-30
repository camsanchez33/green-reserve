import { ImageResponse } from 'next/og';
import { LOCKUP_STACKED_CREAM } from './opengraph-art';

// SD-7: the site had no social card at all — a shared link rendered as a bare URL. Generated at request time, so there
// is no PNG to keep in sync with copy. BRAND-2 (Cam 2026-11-30): forest ground, the cream stacked lockup (the golfer over
// "GreenReserve", outlines in ./opengraph-art, made by scripts/brand/build-brand.py), one line under it. Cream only; the
// line is set in the card renderer's own font (font files cannot be loaded here without shipping them).
export const alt = 'GreenReserve — the online tee sheet for golf courses';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          background: '#173B2A', padding: '48px 80px', color: '#F3EEDF',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={LOCKUP_STACKED_CREAM} alt="" width={520} height={271} />
        <div style={{ display: 'flex', marginTop: 44, fontSize: 40, lineHeight: 1.25, textAlign: 'center' }}>
          The tee sheet your course deserves.
        </div>
        <div style={{ display: 'flex', marginTop: 14, fontSize: 24, opacity: 0.75, textAlign: 'center' }}>
          Golfers book online. No setup fee, no monthly fee, no commission on your green fees.
        </div>
        <div style={{ display: 'flex', marginTop: 10, fontSize: 24, opacity: 0.75, textAlign: 'center' }}>
          $1.50 per player · greenreserve.app
        </div>
      </div>
    ),
    size,
  );
}
