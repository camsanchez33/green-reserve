import type { Metadata } from 'next';
import { previewFor } from '@/lib/seo';
import { SUPPORT_EMAIL } from '@/lib/contact';
import { LegalPage, LegalSection, LegalSub, type TocItem } from './_legal/LegalPage';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'GreenReserve privacy policy. How we collect, use, and protect your personal information.',
  // Link previews carry this page's own title, not the homepage's.
  ...previewFor('Privacy Policy | GreenReserve', 'GreenReserve privacy policy. How we collect, use, and protect your personal information.'),
};

const TOC: TocItem[] = [
  { id: 'collect', n: '1', title: 'What we collect' },
  { id: 'use', n: '2', title: 'How we use it' },
  { id: 'messages', n: '3', title: 'Emails and text messages' },
  { id: 'sharing', n: '4', title: 'Who we share it with' },
  { id: 'payment', n: '5', title: 'Payment data' },
  { id: 'cookies', n: '6', title: 'Cookies' },
  { id: 'keeping', n: '7', title: 'Keeping your data' },
  { id: 'rights', n: '8', title: 'Your rights' },
  { id: 'operators', n: '9', title: 'For course operators' },
  { id: 'contact', title: 'Contact' },
];

// LEGAL-PLAIN (Cam 2026-11-30): one version on the page; no summary and no list of past versions.
// LEGAL-1211 (Cam 2026-12-11): effective December 12, 2026 (the day after it was written, as LEGAL-PLAIN); adds, in section 4, that course staff can see a golfer's
// booking and payment history at that course for support. Before it: the Dec 1 text.
export default function PrivacyPolicyPage() {
  return (
    <LegalPage title="Privacy Policy" effective="Effective December 12, 2026" toc={TOC}>
              <LegalSection id="collect" n="1" title="What we collect">
                <p>
                  GreenReserve is run by <strong className="text-ink">GreenReserve LLC, a New York limited liability company</strong>. When you book a tee time,
                  sign up for an event or a tee-time alert, or a course adds you as a member, we collect your name, email address and phone number, the booking itself (course, date, time,
                  players, prices) and its history (check-in, changes, cancellations, payments). If you are a member or resident and log in on your
                  course&apos;s booking page, we send a one-time code to your email address. If the course has a late-cancellation or no-show fee, a card is saved to
                  hold your spot; it is stored by Stripe, our payment processor, and GreenReserve never sees or stores your full card
                  number. When you pay on the course&apos;s pay page, your card or Apple Pay / Google Pay details go straight to Stripe.
                </p>
              </LegalSection>
              <LegalSection id="use" n="2" title="How we use it">
                <p>
                  To run your bookings: confirmations and changes, pay links and check-in, reminders, receipts, cancellations, and
                  charging the payments described in our Terms of Service. To let you manage each booking through the link in its
                  confirmation email, and, if you are a member or resident, to sign you in on your course&apos;s booking page. To keep the service working and secure: preventing abuse, and diagnosing errors.
                </p>
              </LegalSection>
              <LegalSection id="messages" n="3" title="Emails and text messages">
                <p>
                  We send emails about your bookings: confirmations and changes, pay links and check-in, and notices the course sends
                  about your booking day. We text you only if you agreed — a box you ticked when you booked or signed up, or a yes you
                  gave course staff — and we keep a record of that agreement (your number, when, how, and the wording you agreed to).
                  Texts come from your course via GreenReserve. Booking texts are about your own bookings, up to 4 messages per booking.
                  If you ask to hear when a tee time opens and agree to texts for that, you get alert texts, up to 1 per date you picked, plus one text confirming you signed up.
                  We do not text golfers or members a sign-in code.
                  These are not marketing. <strong className="text-ink">We never send marketing texts without your separate, explicit opt-in.</strong>{' '}
                  Reply STOP to any text to stop texts, or HELP for help. Message and data rates may apply.
                </p>
                <p className="mt-2">
                  <strong className="text-ink">We do not sell or share your SMS opt-in data or personal information with third parties for marketing purposes.</strong>
                </p>
              </LegalSection>
              <LegalSection id="sharing" n="4" title="Who we share it with">
                <p>
                  We share your booking details (name, email, phone and tee time) with <strong className="text-ink">the course you booked</strong>, so its staff can run
                  your round and contact you. We don&apos;t share them with any other course. <strong className="text-ink">We don&apos;t sell your data, ever.</strong>
                </p>
                <p className="mt-3">
                  <strong className="text-ink">Staff at a course can see your booking and payment history at that course</strong>, so they can help you with
                  your bookings and payments there (for example a question about a charge or a change to a booking). Each course decides
                  which of its staff can see payments. Staff at one course cannot see your bookings or payments at any other course.
                </p>
                <p className="mt-3">
                  We also use service providers who process data only to run GreenReserve for us: Stripe (payments), Resend (email),
                  Twilio (text messages), Vercel (hosting and file storage), our database host, Sentry (error reports, which can
                  include a recording of the page when an error happens and, for a small sample of visits, a recording of the visit
                  itself, with all text masked), Cal.com (booking calls with courses) and
                  Anthropic (the AI assistant in the course dashboard and the monthly review, which can see the course&apos;s bookings,
                  including golfer names, to answer staff questions).
                </p>
              </LegalSection>
              <LegalSection id="payment" n="5" title="Payment data">
                <p>
                  Payments are processed by Stripe. A saved card lives with Stripe under its PCI-compliant systems; GreenReserve keeps
                  only a reference to it. Your round, any pro-shop items, GreenReserve&apos;s booking fee, and any late-cancellation or
                  no-show charge under the course&apos;s policy are charged through Stripe as our Terms of Service describe. GreenReserve&apos;s
                  booking fee can appear as a separate charge labelled &ldquo;BOOKING FEE&rdquo;.
                </p>
              </LegalSection>
              <LegalSection id="cookies" n="6" title="Cookies">
                <p>
                  We use only the cookies the service needs: a member sign-in for a course (7 days),
                  staff and admin sign-ins for the dashboards, and a cookie remembering which course a staff login is viewing.
                  We also set a device cookie that identifies this computer or tablet, so the course dashboard can show the name
                  you gave it. It holds no personal information and lasts up to 400 days. When a
                  payment form loads, Stripe sets its own fraud-prevention cookies. We use no advertising or tracking cookies.
                </p>
              </LegalSection>
              <LegalSection id="keeping" n="7" title="Keeping your data">
                <p>
                  We keep booking and payment records for as long as we need them to run the service and as accounting, tax and legal
                  rules require. Error reports are kept for a short time and then deleted by our provider.
                </p>
              </LegalSection>
              <LegalSection id="rights" n="8" title="Your rights">
                <p>
                  You can ask for a copy of the data we hold on you, or ask us to delete your bookings and personal information, by
                  emailing <a href={`mailto:${SUPPORT_EMAIL}`} className="text-pine font-medium hover:underline">{SUPPORT_EMAIL}</a>.
                  We process requests within a reasonable time, except for records we must keep for accounting or legal purposes.
                </p>
              </LegalSection>
              {/* ── FOR COURSE OPERATORS ── */}
              <LegalSection id="operators" n="9" title="For course operators">
                <p className="mb-6">
                  The broader business relationship — fees, liability, termination and data ownership — is covered by
                  our{' '}
                  <a href="/operator-agreement" className="text-pine font-medium hover:underline">Operator Agreement</a>.
                  This section covers privacy specifically.
                </p>
                <div className="space-y-6">
                  <LegalSub n="9.1" title="What we collect from a course">
                    <p>
                      The contact person&apos;s name, email and phone; the course&apos;s name, address, type, schedule, rates, photos and
                      logo; staff logins and their permissions; the documents the course uploads; and the Stripe Connect identifiers that
                      route its payments. When someone signs the Operator Agreement we record their name, title, the authority they
                      confirm, the time, their IP address and browser. Banking details are handled by Stripe directly.
                    </p>
</LegalSub>
                  <LegalSub n="9.2" title="Course data and your branding">
                    <p>
                      Booking history, the contact details golfers give when booking at your course, and revenue data are held on behalf
                      of your course and belong to you. <strong className="text-ink">GreenReserve does not use your golfer data for its own
                      marketing, share it with other courses, or sell it.</strong> GreenReserve uses totals across courses to run and bill the
                      platform. Your booking page carries your name, logo, colors and photos. You can ask for a full export at any time.
                    </p>
</LegalSub>
                  <LegalSub n="9.3" title="Member data">
                    <p>
                      Member records (names, emails, tier, dues and booking history) belong to your course and are shared only with the
                      service providers in section 4 that process them for us.
                    </p>
</LegalSub>
                  <LegalSub n="9.4" title="When a course leaves">
                    <p>
                      We take the course page down and, on request, provide an export of your booking and golfer data, then delete it
                      from our active systems, except for what accounting, tax or legal rules require us to keep.
                    </p>
</LegalSub>
                  <LegalSub n="9.5" title="Stripe Connect and payment data">
                    <p>
                      Green fees and dues go to your own Stripe Connect account; GreenReserve never holds them. Card data is stored by
                      Stripe under PCI DSS; GreenReserve keeps only Stripe references and your Stripe account identifier.
                    </p>
</LegalSub>
                </div>
              </LegalSection>
              {/* <!-- NOTE: Drafted to match the product (2026-10-19) without a lawyer's review — Cam 2026-10-19 chose to launch on this draft. State privacy laws (CCPA/CPRA, NY SHIELD, NJ) and the AI-processing disclosure need counsel. --> */}

              <LegalSection id="contact" title="Contact">
                <p>
                  Questions about this policy? Reach us at{' '}
                  <a href={`mailto:${SUPPORT_EMAIL}`} className="text-pine font-medium hover:underline">{SUPPORT_EMAIL}</a>.
                </p>
              </LegalSection>
    </LegalPage>
  );
}
