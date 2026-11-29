import type { Metadata } from 'next';
import { previewFor } from '@/lib/seo';
import Link from 'next/link';
import { ADMIN_EMAIL, SUPPORT_EMAIL } from '@/lib/contact';
import MarketingHeader from '@/components/home/MarketingHeader';
import { PHONE, TEL } from '@/components/home/contact-info';
import s from '@/app/home.module.css';

// Contact (Cam 2026-11-28: "a lot more direct", "more organized, look better"): the three ways to reach us for a course
// (Book a call, phone, email) side by side, one "what to expect" line, then the two other readers: a course already on
// GreenReserve and a golfer with a booking (sent to their course: GreenReserve doesn't run the tee sheet). One phone
// number and the one inbox per audience (lib/contact.ts, MAIL-1): courses admin@, golfers support@.
const DESCRIPTION = 'Talk to GreenReserve: book a call for your course, get help with your tee sheet, or find out who to call about a booking.';

export const metadata: Metadata = {
  title: 'Contact',
  description: DESCRIPTION,
  // Link previews carry this page's own title, not the homepage's.
  ...previewFor('Contact | GreenReserve', DESCRIPTION),
};

export default function ContactPage() {
  return (
    <div data-home-root="" className={s.root}>
      <MarketingHeader variant="solid" bookHref="/demo" />
      <main>
        <section className={`${s.wrap} ${s.fhero}`}>
          <h1 className={s.display}>Contact us.</h1>
          <p>A real person answers the phone and reads every email.</p>
        </section>
        <div className={`${s.wrap} ${s.contact}`}>
          <div className={s.contactWays}>
            <div className={`${s.contactWay} ${s.contactMain}`}>
              <h2 className={s.display}>Book a call</h2>
              <p>Pick a time that suits you.</p>
              <a href="/demo" className={`${s.btn} ${s.cream}`}>Choose a time</a>
            </div>
            <div className={s.contactWay}>
              <h2 className={s.display}>Phone</h2>
              <p>Call or text us.</p>
              <a href={`tel:${TEL}`} className={s.contactVal}>{PHONE}</a>
            </div>
            <div className={s.contactWay}>
              <h2 className={s.display}>Email</h2>
              <p>We write back.</p>
              <a href={`mailto:${ADMIN_EMAIL}`} className={s.contactVal}>{ADMIN_EMAIL}</a>
            </div>
          </div>
          <p className={s.contactExpect}>On a call, we walk through GreenReserve with your own course&apos;s times, rates and members, and answer your questions.</p>

          <div className={s.contactMore}>
            <div>
              <h2 className={s.display}>Already on GreenReserve?</h2>
              <p>Call, text or email us. If you&apos;re signed in, you can also message us from Support in your dashboard.</p>
              <Link href="/dashboard/login" className={s.ovLink}>Sign in to your dashboard</Link>
            </div>
            <div>
              <h2 className={s.display}>Booked a tee time?</h2>
              <p>Your course runs its own tee sheet, so the course is who can help with your round. Open Manage my booking from your confirmation email to change players, move your time or cancel, and to find the course&apos;s phone number.</p>
              <p>Can&apos;t find your confirmation, or something went wrong with the booking itself? Email <a href={`mailto:${SUPPORT_EMAIL}`} className={s.contactLink}>{SUPPORT_EMAIL}</a> with the course name and the date of your round.</p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
