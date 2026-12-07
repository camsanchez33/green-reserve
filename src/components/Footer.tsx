'use client';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { isBookingMode, isCourseWorld } from '@/lib/booking-mode';
import { SUPPORT_EMAIL } from '@/lib/contact';

/** BOOKING-LOOK-1: the golfer pages that wear the course look and carry their own footer in it (LookFooter): manage,
 *  check-in, the receipt, the shop receipt, the event and shop pay links and the statement. */
function wearsCourseLook(pathname: string): boolean {
  if (/^\/(manage|checkin|receipt)\/[^/]+\/?$/.test(pathname) && pathname !== '/receipt/shop' && pathname !== '/receipt/shop/') return true;
  return /^\/(receipt\/shop|pay\/event|pay\/shop|statement)\/[^/]+\/?$/.test(pathname);
}

/** The booking-mode footer lockup (also LookFooter's, for a course that hasn't picked a look). */
export function BookingModeFooter() {
  return (
    <footer className="bg-paper border-t border-line">
      <div className="max-w-6xl mx-auto px-6 py-4 flex flex-col sm:flex-row justify-between items-center gap-2 text-xs text-ink-faint">
        <span className="flex items-center gap-1.5">
          Powered by
          <Link href="/" className="inline-flex items-center hover:opacity-80 transition-opacity">
            <Image src="/brand/wordmark.svg" unoptimized alt="GreenReserve" width={96} height={11} loading="lazy" className="w-[96px] h-auto" />
          </Link>
        </span>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-ink-soft transition-colors">{SUPPORT_EMAIL}</a>
          <Link href="/privacy" className="hover:text-ink-soft transition-colors">Privacy</Link>
          <Link href="/terms" className="hover:text-ink-soft transition-colors">Terms</Link>
        </div>
      </div>
    </footer>
  );
}

export default function Footer() {
  const pathname = usePathname();

  if (pathname.startsWith('/admin') || pathname.startsWith('/dashboard') || pathname.startsWith('/cam') || pathname === '/setup') return null;
  // GOLFER-REDO (Cam 2026-11-11): a course's booking page and its Course info tab carry the course's own footer — one footer only.
  // Its Log in and Your <Course> pages do too (golfer items 2 and 6).
  if (/^\/courses\/[^/]+(\/info|\/login|\/member)?\/?$/.test(pathname)) return null;
  // The owner/admin preview of the booking page carries the course's own footer too, with nothing of GreenReserve's (Cam 2026-12-07).
  if (/^\/preview\/[^/]+/.test(pathname)) return null;
  // The Book page wears the course's look (Light or Dark) and carries its own footer in it (BookClient).
  if (pathname === '/book' || pathname === '/book/') return null;
  // The golfer pages on the course look carry their own footer (LookFooter; wearsCourseLook above).
  if (wearsCourseLook(pathname)) return null;

  // Course-world pages (course page, member portal, golfer portal) get the
  // minimal "Powered by" footer with the small one-colour wordmark (BRAND-2) — no
  // marketing links and no golfer mark (white-label rule: this is the course's own page).
  if (isCourseWorld(pathname)) {
    return (
      <footer className="bg-paper border-t border-line">
        <div className="max-w-6xl mx-auto px-6 py-4 flex flex-col sm:flex-row justify-between items-center gap-2 text-xs text-ink-faint">
          <span>Powered by <Link href="/" className="inline-flex items-center hover:opacity-80 transition-opacity"><span role="img" aria-label="GreenReserve" className="gr-wm" /></Link></span>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
            <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-ink-soft transition-colors">{SUPPORT_EMAIL}</a>
            <Link href="/privacy" className="hover:text-ink-soft transition-colors">Privacy</Link>
            <Link href="/terms" className="hover:text-ink-soft transition-colors">Terms</Link>
          </div>
        </div>
      </footer>
    );
  }

  // Booking-mode pages (book/checkin/manage/receipt/membership) lost the
  // white GR nav bar — this small footer lockup is the only GreenReserve
  // presence left on the golfer's booking journey.
  if (isBookingMode(pathname)) return <BookingModeFooter />;

  // Homepage redo (Cam 2026-11-18, lanes/homepage.md): Pricing, Privacy, Terms and Contact centered on one line with the copyright
  // below (Cam 2026-11-28: no logo, phone or email here). No Course login link (courses use their bookmark or onboarding link; /dashboard/login still
  // works) and, as before, no fee line (legal/LQ-2_FEE_COPY.md §5).
  return (
    <footer className="bg-paper border-t border-line">
      <div className="w-[min(1160px,calc(100%-32px))] mx-auto py-8 text-center text-[14.5px] text-ink-muted">
        <nav aria-label="Footer" className="flex flex-wrap justify-center gap-x-8 gap-y-1">
          <Link href="/pricing" className="inline-flex items-center min-h-[44px] hover:underline underline-offset-4">Pricing</Link>
          <Link href="/privacy" className="inline-flex items-center min-h-[44px] hover:underline underline-offset-4">Privacy</Link>
          <Link href="/terms" className="inline-flex items-center min-h-[44px] hover:underline underline-offset-4">Terms</Link>
          <Link href="/contact" className="inline-flex items-center min-h-[44px] hover:underline underline-offset-4">Contact</Link>
        </nav>
        <p className="mt-2 text-[13px]">Product screens show a sample course; names and data are made up.</p>
        <p className="mt-1 text-[13px]">© 2026 GreenReserve. All rights reserved.</p>
      </div>
    </footer>
  );
}
