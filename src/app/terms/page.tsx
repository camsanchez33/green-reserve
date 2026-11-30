import type { Metadata } from 'next';
import { previewFor } from '@/lib/seo';
import { SUPPORT_EMAIL } from '@/lib/contact';
import { termsNow, termsVersionLabel, CURRENT_TERMS_VERSION, SHOP_FEE_TERMS_VERSION } from '@/lib/terms';
import { LegalPage, LegalSection, Summary, type TocItem } from '@/app/privacy/_legal/LegalPage';

// SHOP-FEE-1: the 1% shop fee is named here only once the Operator Agreement version naming it is in
// effect. Rendered on every request, never cached, so the page shows the version bookings are stamped with now.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: 'GreenReserve terms of service. The rules governing use of our online tee sheet platform for golf courses and golfers.',
  // Link previews carry this page's own title, not the homepage's.
  ...previewFor('Terms of Service | GreenReserve', 'GreenReserve terms of service. The rules governing use of our online tee sheet platform for golf courses and golfers.'),
};

const TOC: TocItem[] = [
  { id: 'service', n: '1', title: 'The service' },
  { id: 'fees', n: '2', title: 'Fees' },
  { id: 'card', n: '3', title: 'Card on file and what it authorizes' },
  { id: 'no-shows', n: '4', title: 'No-shows' },
  { id: 'cancellations', n: '5', title: 'Cancellations, changes and refunds' },
  { id: 'messages', n: '6', title: 'Emails and text messages (SMS Terms)' },
  { id: 'liability', n: '7', title: 'Limitation of liability' },
  { id: 'operators', n: '8', title: 'For course operators' },
  { id: 'law', n: '9', title: 'Governing law and disputes' },
  { id: 'changes', title: 'Changes to these terms' },
  { id: 'contact', title: 'Contact' },
];

export default async function TermsOfServicePage() {
  // The same termsNow() that stamps bookings (termsVersionNow), on every request: the page and the record use one
  // rule, one cached instant and the clock, so they agree except for a request in flight at the moment it flips.
  const { version, updated } = await termsNow();
  const shopFee = version === SHOP_FEE_TERMS_VERSION;
  // The summary line about the shop fee appears only once that fee is in effect (SHOP-FEE-1).
  const summary = [
                  'GreenReserve is a booking platform run by GreenReserve LLC, not a golf course. Each course sets its own prices, policies and rules (section 1).',
                  'Online bookings carry a $1.50 per-player GreenReserve booking fee, charged when you pay for your round. Nothing is charged when you book (section 2).',
                  ...(shopFee ? ['Pro-shop items paid by card carry a GreenReserve service fee of 1% of the items; cash carries none (section 2).'] : []),
                  'A card is saved only when the course has a late-cancellation or no-show fee. Saving it authorizes the charges in section 3.',
                  'A booking not checked in or paid by the end of its day is a no-show, charged at midnight the course’s no-show fee plus GreenReserve’s $1.50 per-player booking fee, and refunded if marked in error (section 4).',
                  'You can reply STOP to any text from us (section 6).',
                  'Our liability is capped at the fees you have paid us in the twelve months before a claim (section 7).',
                  'New York law. Disputes go to individual arbitration, or to small-claims court instead (section 9).',
                ];
  return (
    <LegalPage current="/terms" title="Terms of Service" version={termsVersionLabel(version, updated)} toc={TOC}
      summary={<Summary lines={summary} note="A plain-English summary, for orientation only. The numbered sections below are the terms that actually apply." />}>
              <LegalSection id="service" n="1" title="The service">
                <p>
                  GreenReserve is an online tee sheet and booking platform operated by <strong className="text-ink">GreenReserve LLC, a New York limited liability company</strong>
                  (&ldquo;GreenReserve&rdquo;, &ldquo;we&rdquo;). It lets golfers book tee times at participating golf courses.
                  <strong className="text-ink">GreenReserve is a platform, not a golf course operator</strong>: each course is run by its own staff, who set
                  its prices, policies and rules, which you agree to follow when you book. Your payments for green fees, carts and
                  anything else the course sells go to the course.
                </p>
              </LegalSection>
              <LegalSection id="fees" n="2" title="Fees">
                <p>
                  GreenReserve charges a <strong className="text-ink">$1.50 per-player booking fee</strong> on every online booking, shown before you book and
                  added to the course&apos;s price. <strong className="text-ink">Nothing is charged when you book.</strong> The fee is charged when you pay for your
                  round (at check-in, at the counter by card, or with the pay link the course sends you), usually in the same card
                  payment as your round. It is also charged, on its own, if the course charges a late-cancellation or no-show fee
                  under its posted policy; that charge may show on your statement as a separate &ldquo;BOOKING FEE&rdquo;.
                  If you pay for your round in cash at the counter, no GreenReserve fee is charged. Bookings the course enters for
                  you by phone or at the counter carry no GreenReserve fee.
                </p>
                <p>
                  Items the course&apos;s staff add to your round from its pro shop are priced by the course and are added to the
                  same payment as your round. Where a course collects membership dues through GreenReserve, a <strong className="text-ink">GreenReserve fee of 1% of the dues and any initiation fee</strong>
                  is added to what the member pays.{shopFee && <> When you pay for pro-shop items by card (on a pay link, on the course&apos;s card reader, or with your round), a <strong className="text-ink">GreenReserve service fee of 1% of the items</strong>, before sales tax, is added and shown before you pay. It is never charged on the round itself, and items paid in cash, at the counter or on a member&apos;s account carry no GreenReserve fee. If a walk-up card payment for items is refunded, or the whole payment for your round is refunded, the fee is refunded in the same proportion.</>} GreenReserve charges courses no setup fee, no monthly fee and no commission on their green fees. Card
                  processing fees apply under the course&apos;s own Stripe account.
                </p>
              </LegalSection>
              <LegalSection id="card" n="3" title="Card on file and what it authorizes">
                <p>
                  A course asks for a card when you book <strong className="text-ink">only if its policy has a late-cancellation fee or a no-show fee</strong>. The
                  policy (the free-cancellation window, the fee amounts and when they are charged) is shown before you book and in
                  your confirmation email. By saving a card you <strong className="text-ink">authorize GreenReserve to charge that card, on the course&apos;s behalf, as the posted policy says</strong>:
                </p>
                <ul className="mt-3 space-y-2 list-disc pl-5">
                  <li>Where the policy holds the fee at the cutoff: the fee is charged when the free-cancellation window closes, and refunded when you check in; it is kept if you cancel after the window or don&apos;t show;</li>
                  <li>Where the policy charges only for late cancellations: the fee is charged when you cancel after the window;</li>
                  <li>A no-show fee, if the course has one, as set out in section 4;</li>
                  <li>GreenReserve&apos;s booking fee together with any of those charges (section 2);</li>
                  <li>Your round, and any pro-shop items added to it, when you check in and pay with that card.</li>
                </ul>
                <p className="mt-3">
                  These charges happen automatically, without further notice. GreenReserve applies each course&apos;s policy for it but does not set it.
                </p>
              </LegalSection>
              <LegalSection id="no-shows" n="4" title="No-shows">
                <p>
                  <strong className="text-ink">A booking that is not cancelled, not checked in and not paid by the end of its day (midnight at the course) counts as a no-show</strong> and
                  is marked one then. Once the tee time has passed, the course&apos;s staff may also mark it a no-show earlier, or it is marked
                  automatically a set number of minutes after the tee time if the course uses that setting. A round the course calls off, a day
                  the course closes, and a round put on a member&apos;s account are never marked a no-show at the end of the day. If the course
                  charges for no-shows, <strong className="text-ink">a no-show is charged the course&apos;s no-show fee shown when you booked, plus GreenReserve&apos;s booking fee of $1.50 per player, at midnight (course time)</strong>,
                  once, or when the booking is cancelled if that is sooner. A cutoff hold already charged counts toward the no-show fee, so you
                  are never charged the hold and the full no-show fee. If you arrive and check in or pay before then, you are not charged; if a
                  no-show charge is taken while your round is being paid, it is refunded. If a no-show is marked in error, the course can reverse
                  it and any no-show charge and booking fee taken for it are refunded.
                </p>
              </LegalSection>
              <LegalSection id="cancellations" n="5" title="Cancellations, changes and refunds">
                <p>
                  You can cancel or change your booking from your confirmation email, within the course&apos;s rules. Cancelling
                  inside the free-cancellation window is free; cancelling after it is charged as the policy says, and that fee is not
                  refundable. A hold taken at the cutoff is refunded when you check in. If the course cancels play (for example for
                  weather), no fee is charged and a hold already taken is refunded. Refunds for anything else you buy from a course are
                  the course&apos;s to decide.
                </p>
              </LegalSection>
              <LegalSection id="messages" n="6" title="Emails and text messages (SMS Terms)">
                <p>
                  By booking a tee time or signing up for an event, you agree to receive emails about your bookings: confirmations and
                  changes, pay links and check-in, and notices the course sends about your booking day (such as weather or course conditions).
                </p>
                <p className="mt-2">
                  <strong className="text-ink">We text you only if you agree to it</strong> — by ticking the text-message box next to your
                  number when you book or sign up for an event (it is never ticked for you, and you can book without it), or by saying
                  yes when course staff read you our text-message terms. Texts are about your own bookings: a pay link, a day-of notice
                  from the course, a receipt, and one text confirming you signed up — up to 4 messages per booking. Texts come from your course via
                  GreenReserve. If you ask to hear when a tee time opens and agree to alert texts, you get up to 1 text per date you picked, plus one text confirming you signed up.
                  These are not marketing; we never send marketing texts without your separate opt-in. Message and data
                  rates may apply. <strong className="text-ink">Reply STOP to any text to stop texts, or HELP for help.</strong>
                </p>
                <p className="mt-2">
                  GreenReserve does not sell or share your SMS opt-in data or personal information with third parties for marketing
                  purposes. Carriers are not liable for delayed or undelivered messages.
                </p>
              </LegalSection>
              <LegalSection id="liability" n="7" title="Limitation of liability">
                <p>
                  GreenReserve is provided &ldquo;as is&rdquo;, with reasonable efforts toward uptime but no guarantee of
                  uninterrupted availability. We are not responsible for course conditions, weather, the conduct of course staff, or
                  disputes between golfers and courses. <strong className="text-ink">GreenReserve&apos;s liability for any claim arising from use of the platform is limited to the fees you have paid GreenReserve in the twelve months before the claim</strong>,
                  and neither party is liable for indirect or consequential damages.
                </p>
              </LegalSection>
              {/* ── FOR COURSE OPERATORS ── */}
              <LegalSection id="operators" n="8" title="For course operators">
                <p>
                  If you operate a golf course on GreenReserve, your relationship with us — fees, payment routing,
                  liability, indemnification, data ownership and termination — is governed by our{' '}
                  <a href="/operator-agreement" className="text-pine font-medium hover:underline">Operator Agreement</a>,
                  which every operator accepts separately. These Terms still apply to your course&apos;s golfers.
                </p>
              </LegalSection>
              <LegalSection id="law" n="9" title="Governing law and disputes">
                <p>
                  These Terms are governed by the laws of the State of New York. Any dispute will be resolved through binding
                  arbitration on an individual basis, except that either party may bring a qualifying claim in small-claims court instead.
                </p>
              </LegalSection>
              {/* <!-- NOTE: Drafted to match the product (2026-10-19) without a lawyer's review — Cam 2026-10-19 chose to launch on this draft. Text-message consent and the card-on-file authorization most need counsel. --> */}

              <LegalSection id="changes" title="Changes to these terms">
                {shopFee && <p className="text-sm mb-2">
                  <strong className="text-ink">v{SHOP_FEE_TERMS_VERSION} (current):</strong> a GreenReserve service fee of 1% on pro-shop items paid by card;
                  none on cash, at the counter or on a member&apos;s account.
                </p>}
                <p className="text-sm mb-2">
                  <strong className="text-ink">v{CURRENT_TERMS_VERSION}{shopFee ? '' : ' (current)'}:</strong> a booking not cancelled, checked in or paid by the end of its
                  day (midnight at the course) counts as a no-show and, if the course charges for no-shows, is charged at midnight the no-show fee shown
                  when you booked (less a cutoff hold already charged) plus GreenReserve&apos;s booking fee of $1.50 per player; rounds the course calls off,
                  days it closes and rounds on a member&apos;s account are never marked a no-show at the end of the day.
                </p>
                <p className="text-sm mb-2">
                  <strong className="text-ink">v2026-11-29:</strong> booking or signing up for an event (not creating an
                  account) is what agrees to booking emails; texts come from your course via GreenReserve, and tee-time alert texts,
                  1 per date you picked, go only to those who agree to them; golfers and members are no longer texted sign-in codes; courses pay no setup
                  fee, no monthly fee and no commission on their green fees.
                </p>
                <p className="text-sm mb-2">
                  <strong className="text-ink">v2026-11-05:</strong> the text-message section is headed SMS Terms and says we
                  don’t sell or share text-message opt-in data or personal information for marketing (Twilio carrier registration).
                </p>
                <p className="text-sm mb-2">
                  <strong className="text-ink">v2026-11-02:</strong> texts are sent only to numbers that agreed — an unticked box
                  when you book or sign up, or a spoken yes to course staff — at up to 4 messages per booking.
                </p>
                <p className="text-sm mb-2">
                  <strong className="text-ink">v2026-10-19:</strong> names GreenReserve LLC and moves governing law to New York;
                  describes when fees are charged (nothing at booking; a card only when a course has a late or no-show fee); authorizes
                  the cutoff hold, late-cancellation and no-show charges and the separate booking fee; no fee on cash paid at the counter;
                  pro-shop items; the 1% membership fee covers initiation fees; text-message terms with STOP and HELP.
                </p>
                <p className="text-sm mb-2">
                  <strong className="text-ink">v2026-10-08:</strong> the fee on membership-dues payments became 1% of the dues, added to what the member pays.
                </p>
                <p className="text-sm mb-2">
                  <strong className="text-ink">v2026-09-29:</strong> the booking fee charged on its own on a no-show or a counter payment.
                </p>
                <p className="text-sm">
                  <strong className="text-ink">v2026-08:</strong> card-authorization language for late-cancellation fees, communications
                  consent, governing law and arbitration; course-operator terms moved to the Operator Agreement.
                </p>
              </LegalSection>

              <LegalSection id="contact" title="Contact">
                <p>
                  Questions about these terms? Reach us at{' '}
                  <a href={`mailto:${SUPPORT_EMAIL}`} className="text-pine font-medium hover:underline">{SUPPORT_EMAIL}</a>.
                </p>
              </LegalSection>
    </LegalPage>
  );
}
