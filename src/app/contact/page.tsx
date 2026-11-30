import type { Metadata } from 'next';
import { previewFor } from '@/lib/seo';
import Link from 'next/link';
import { ADMIN_EMAIL, SUPPORT_EMAIL } from '@/lib/contact';
import MarketingHeader from '@/components/home/MarketingHeader';
import s from '@/app/home.module.css';

// Contact (Cam 2026-11-30, CONTACT-2, approved mockup "A. Email and a call"): a title, the one inbox for courses
// (lib/contact.ts, MAIL-1: admin@), Book a call (/demo, which goes to Cal.com or the inquiry form), then two small lines:
// a golfer with a booking (the support@ inbox) and a course already on GreenReserve (Course log in).
const DESCRIPTION = 'Email GreenReserve or book a call, and find out who to contact about a booking.';

export const metadata: Metadata = {
  title: 'Contact',
  description: DESCRIPTION,
  // Link previews carry this page's own title, not the homepage's.
  ...previewFor('Contact | GreenReserve', DESCRIPTION),
};

export default function ContactPage() {
  return (
    <div data-home-root="" className={s.root}>
      <MarketingHeader variant="solid" markOnly />
      <main>
        <div className={`${s.wrap} ${s.plain}`}>
          <h1 className={s.display}>Contacts</h1>
          <div className={s.rules}>
            <div className={`${s.rule} ${s.ruleTwo}`}>
              <span className={s.ruleK}>Email</span>
              <a href={`mailto:${ADMIN_EMAIL}`} className={`${s.display} ${s.big}`}>{ADMIN_EMAIL}</a>
            </div>
            <div className={`${s.rule} ${s.ruleTwo}`}>
              <span className={s.ruleK}>Call with us</span>
              <span><a href="/demo" className={s.btn}>Book a call</a></span>
            </div>
          </div>
          <div className={s.cfoot}>
            <p>Booked a tee time? Your course can help with your round. Booking problem: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
            <p>Run a course on GreenReserve? <Link href="/dashboard/login">Course log in</Link></p>
          </div>
        </div>
      </main>
    </div>
  );
}
