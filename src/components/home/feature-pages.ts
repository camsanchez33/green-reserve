// Homepage redo (Cam 2026-11-18): the seven feature pages, one template (src/app/features/[slug]/page.tsx).
// Cam 2026-11-28 review: every page's sub-line and headings are short, direct and benefit-led for a course owner, and
// each claim was checked against the real feature (src/app/dashboard/**, the golfer pages, src/lib). Every picture is a
// real screenshot of the seeded test course, taken by scripts/screenshots/capture.ts into
// public/home/shots/features/<slug>-<n>.png. Cam 2026-11-29: short and direct, one line on what it does and why it
// matters, then three one-sentence sections, so a course owner books a call; the detail is for the call. No fee wording lives here: it is on /pricing (legal/LQ-2_FEE_COPY.md).
import type { FeatureSlug } from './features';

export type FeatureSection = {
  h: string;
  p: string[];
  /** A short list under the paragraphs. */
  bullets?: string[];
  /** A text link under the section. */
  link?: { href: string; label: string };
  /** A laptop or phone screenshot, or 'none' for a text-only section. */
  media: { device: 'laptop' | 'phone'; shot: string; alt: string } | { device: 'none' };
};

/** A small labelled strip at the bottom of a page (the Pro shop page's payment types), plain text labels. */
export type FeatureStrip = { h: string; items: string[]; note?: string };

export type FeaturePage = { slug: FeatureSlug; title: string; line: string; sections: FeatureSection[]; tryIt?: boolean; strip?: FeatureStrip };

export const FEATURE_PAGES: FeaturePage[] = [
  {
    slug: 'tee-sheet', title: "Tee sheet and online booking.", line: "One sheet for every booking, and an easy way for golfers to book online.",
    tryIt: true,
    sections: [
      { h: "Every booking on one sheet.", p: ["Online, phone and walk-ins in one place, with who has checked in and who has paid at a glance."], media: { device: 'laptop', shot: 'tee-sheet-1', alt: "The tee sheet for Tuesday with the day’s numbers along the top and groups by tee time" } },
      { h: "Golfers book online, any time.", p: ["They pick a day, players and holes, and see only the times that fit. Link it from your own website."], media: { device: 'phone', shot: 'tee-sheet-2', alt: "The golfer booking page listing morning tee times with prices" } },
      { h: "Check groups in from the tee sheet.", p: ["Open a group and check them in, right from the sheet."], media: { device: 'laptop', shot: 'payments-3', alt: "A group opened on the tee sheet with its players, price and Check in button" } },
    ],
  },
  {
    slug: 'payments', title: "Payments.", line: "Golfers pay on their phone or at the counter, and card payments go into your own Stripe account.",
    sections: [
      { h: "Golfers pay before they tee off.", p: ["Text the group a pay link and each golfer pays on their own phone, by card, Apple Pay or Google Pay."], media: { device: 'phone', shot: 'payments-1', alt: "A golfer’s phone showing the check-in page with the itemized total and a card field" } },
      { h: "Your no-show policy, agreed up front.", p: ["Golfers agree to your cancellation policy before they book, and a card is saved when your policy has fees."], media: { device: 'phone', shot: 'payments-2', alt: "The booking page with range balls, the total, the course’s cancellation policy and the agree box" } },
      { h: "Every payment in one place.", p: ["Card reader, cash or pay link at the counter, and every payment listed by day."], link: { href: "/pricing", label: "What GreenReserve costs" }, media: { device: 'laptop', shot: 'payments-4', alt: "The Revenue page listing today’s payments" } },
    ],
  },
  {
    slug: 'pro-shop', title: "Pro shop and range.", line: "One register for the shop and the range, with stock and cash kept straight.",
    sections: [
      { h: "Sell from one register.", p: ["Tap items, add a discount, and take cash, a card reader or a pay link."], media: { device: 'laptop', shot: 'pro-shop-1', alt: "The pro shop register with item tiles and a sale of a large range bucket and a hot dog" } },
      { h: "Know when to reorder.", p: ["Set a number and get an email when an item runs low."], media: { device: 'laptop', shot: 'pro-shop-2', alt: "The Stock tab listing items with how many are in stock, and one item open to add stock" } },
      { h: "Over or short, at a glance.", p: ["Count the drawer at close and see right away if it is over or short."], media: { device: 'laptop', shot: 'pro-shop-3', alt: "The Close out tab with the drawer count and what should be in the drawer" } },
    ],
    strip: { h: "Ways to take payment", items: ['Card', 'Apple Pay', 'Google Pay', 'Pay link by text', 'Stripe card reader', 'Cash', 'Pay at the course', 'Member account'],
      note: "Apple Pay and Google Pay show on golfers’ phones that have one set up. Card payments go through your own Stripe account." },
  },
  {
    slug: 'memberships', title: "Memberships and log-in.", line: "Every membership, member and dues payment in one place, with member prices on your booking page.",
    sections: [
      { h: "Each membership, its own price and rules.", p: ["Set its rates and how far ahead its members can book."], media: { device: 'laptop', shot: 'memberships-1', alt: "The Memberships page with Full Member, Senior and Junior, the residents list and member pricing" } },
      { h: "Know who has paid their dues.", p: ["See every member’s dues and remind everyone overdue in one step."], media: { device: 'laptop', shot: 'memberships-2', alt: "The Full Member page listing members with their dues status" } },
      { h: "Members log in. Guests just book.", p: ["Members log in to book further ahead, and everyone else books with no account."], media: { device: 'phone', shot: 'memberships-4', alt: "The booking page logged in as a Senior member, showing how far ahead members can book" } },
    ],
  },
  {
    slug: 'events', title: "Events.", line: "Leagues, tournaments and outings, set up step by step, with online sign-up.",
    sections: [
      { h: "Every event on one page.", p: ["Sign-ups, what is owed and what is still to do."], media: { device: 'laptop', shot: 'events-1', alt: "The Events page listing a league, a tournament and an outing with players and money owed" } },
      { h: "Set up step by step.", p: ["Tee times, a price per player and what is included, with a checklist until it is ready."], media: { device: 'laptop', shot: 'events-2', alt: "A tournament page with registration, money collected and its checklist" } },
      { h: "Golfers sign up online.", p: ["From the event’s own page, and they can pay then if you choose."], media: { device: 'phone', shot: 'events-3', alt: "The event sign-up page with the entry price, what’s included and the sign-up form" } },
    ],
  },
  {
    slug: 'analytics', title: "Analytics and the AI assistant.", line: "See where your empty tee times are and what they are costing you.",
    sections: [
      { h: "Your numbers against last period.", p: ["Revenue, bookings, rounds and how full the sheet was, day by day."], media: { device: 'laptop', shot: 'analytics-2', alt: "Analytics with revenue drawn day by day against the period before, with the average and the best and slowest days" } },
      { h: "Find the empty times.", p: ["Unsold spots, what they were worth, and your busiest and quietest hours."], media: { device: 'laptop', shot: 'analytics-1', alt: "Analytics showing unsold spots, busiest and quietest hours and projections for the next 30 days" } },
      { h: "Ask about your course.", p: ["The assistant answers from your own tee sheet, and nothing changes until you confirm."], media: { device: 'laptop', shot: 'analytics-3', alt: "The assistant answering who is still to check in and drafting a pay link to confirm" } },
    ],
  },
  {
    slug: 'team', title: "Team and permissions.", line: "A log-in for every person on your staff, with only the access they need.",
    sections: [
      { h: "A log-in for each person.", p: ["Invite your staff and put each one in a role."], media: { device: 'laptop', shot: 'team-1', alt: "The Team page with the owner, a manager, front desk and a starter" } },
      { h: "Set what each role can do.", p: ["Access area by area, from the tee sheet to the money."], media: { device: 'laptop', shot: 'team-2', alt: "The Roles tab listing what each role can do" } },
      { h: "Money areas need your OK.", p: ["Areas that move money are marked, and giving one out asks you to confirm."], media: { device: 'laptop', shot: 'team-3', alt: "A staff member’s permissions by area, with areas that move money marked" } },
    ],
  },
];

export const featurePage = (slug: string) => FEATURE_PAGES.find(p => p.slug === slug);
