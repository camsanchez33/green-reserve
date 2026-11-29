import type { Metadata } from 'next';
import { previewFor } from '@/lib/seo';
import { SUPPORT_EMAIL } from '@/lib/contact';
import { LegalPage, LegalSection, LegalSub, Summary, type TocItem } from './_legal/LegalPage';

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
  { id: 'changes', title: 'Changes to this policy' },
  { id: 'contact', title: 'Contact' },
];

const SUMMARY = [
                  'GreenReserve LLC, a New York company, runs GreenReserve. We collect what we need to run your bookings (section 1).',
                  'A card is saved only when the course has a late-cancellation or no-show fee, and it is stored by Stripe. We never see your full card number (section 5).',
                  'Your booking goes to the course you booked, and to the service providers listed in section 4 that run the platform. We do not sell your data.',
                  'Booking messages are not marketing. Reply STOP to stop texts (section 3).',
                  'We use only sign-in cookies, and no advertising trackers (section 6).',
                  'You can ask for a copy of your data, or ask us to delete it, by email (section 8).',
                ];

export default function PrivacyPolicyPage() {
  return (
    <LegalPage current="/privacy" title="Privacy Policy" version="Version v2026-11-29 — last updated November 29, 2026" toc={TOC}
      summary={<Summary lines={SUMMARY} note="A plain-English summary, for orientation only. The numbered sections below are the policy that actually applies." />}>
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
                  These are not marketing. <strong className="text-ink">We never send marketing texts without your separate, explicit opt-in.</strong>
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
                  staff and admin sign-ins for the dashboards, and a cookie remembering which course a staff login is viewing. When a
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

              <LegalSection id="changes" title="Changes to this policy">
                <p className="text-sm mb-2">
                  <strong className="text-ink">v2026-11-29 (current):</strong> no GreenReserve golfer accounts; members log in on their
                  course&apos;s booking page with a code sent by email; the member sign-in lasts 7 days; describes tee-time alert texts
                  and that texts come from your course via GreenReserve.
                </p>
                <p className="text-sm mb-2">
                  <strong className="text-ink">v2026-11-02:</strong> texts only with your agreement, and the record we keep of it;
                  up to 4 messages per booking.
                </p>
                <p className="text-sm mb-2">
                  <strong className="text-ink">v2026-10-19:</strong> names GreenReserve LLC (New York); lists the service providers
                  that process data, including the AI assistant; adds phone sign-in, pay pages, pro-shop items, cookies, keeping data and
                  the text-message STOP and HELP terms; says what signing the Operator Agreement records.
                </p>
                <p className="text-sm">
                  <strong className="text-ink">v2026-08:</strong> added a communications-consent section, the
                  white-label promise in writing, and a cross-reference to the Operator Agreement.
                </p>
              </LegalSection>

              <LegalSection id="contact" title="Contact">
                <p>
                  Questions about this policy? Reach us at{' '}
                  <a href={`mailto:${SUPPORT_EMAIL}`} className="text-pine font-medium hover:underline">{SUPPORT_EMAIL}</a>.
                </p>
              </LegalSection>
    </LegalPage>
  );
}
