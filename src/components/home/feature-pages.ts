// Homepage redo (Cam 2026-11-18): the seven feature pages, one template (src/app/features/[slug]/page.tsx).
// Cam 2026-11-28 review: every page's sub-line and headings are short, direct and benefit-led for a course owner, and
// each claim was checked against the real feature (src/app/dashboard/**, the golfer pages, src/lib). Every picture is a
// real screenshot of the seeded test course, taken by scripts/screenshots/capture.ts into
// public/home/shots/features/<slug>-<n>.png. No fee wording lives here: it is on /pricing (legal/LQ-2_FEE_COPY.md).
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
    slug: 'tee-sheet', title: "Tee sheet and online booking.", line: "Every booking on one sheet, and an easy way for golfers to book online.",
    tryIt: true,
    sections: [
      { h: "Every booking on one sheet.", p: ["Online, phone and walk-in bookings land in one place. The top line shows players booked, groups on the course, who has checked in and what is paid. Each group’s color shows whether it has paid."], media: { device: 'laptop', shot: 'tee-sheet-1', alt: "The tee sheet for Tuesday with the day’s numbers along the top and groups by tee time" } },
      { h: "An easy booking experience for your golfers.", p: ["Golfers pick a day, their players, holes and walking or riding, and see only the times that fit. Choose a light or dark page and an outline color, and link it from your own website."], media: { device: 'phone', shot: 'tee-sheet-2', alt: "The golfer booking page listing morning tee times with prices" } },
      { h: "Full days still fill.", p: ["When a day is booked up, golfers can ask to hear when a time opens. They get an email, or a text if they agree, the moment one does. The first golfer to book gets it, and nothing is held."], media: { device: 'phone', shot: 'tee-sheet-3', alt: "The tee time alert form over the booking page" } },
    ],
  },
  {
    slug: 'payments', title: "Payments.", line: "Golfers pay from their phone or at the counter, and card payments go into your own Stripe account.",
    sections: [
      { h: "Golfers pay on their phone before they reach the course.", p: ["On the day of the round, text a group a pay link. Each golfer checks in and pays on their own phone, with a card, or Apple Pay or Google Pay where their phone has one set up. They see every line, including the booking fee, before they pay."], media: { device: 'phone', shot: 'payments-1', alt: "A golfer’s phone showing the check-in page with the itemized total and a card field" } },
      { h: "Cancellation and no-show policies set by you.", p: ["Golfers see your policy in plain words and tick a box to agree before they book. When your policy has late-cancel or no-show fees, golfers save a card when they book, so the fee is covered."], media: { device: 'phone', shot: 'payments-2', alt: "The booking page with range balls, the total, the course’s cancellation policy and the agree box" } },
      { h: "At the counter: a card reader or cash.", p: ["Staff open a group on the tee sheet and check it in. Take payment with a Stripe card reader or cash, or text the golfer a pay link."], media: { device: 'laptop', shot: 'payments-3', alt: "A group opened on the tee sheet with its players, price and Check in button" } },
      { h: "Every payment, stored and organized.", p: ["Revenue lists every payment by day, with your payouts, the ledger and cancellations beside it."], link: { href: '/pricing', label: 'What GreenReserve costs' }, media: { device: 'laptop', shot: 'payments-4', alt: "The Revenue page listing today’s payments" } },
    ],
  },
  {
    slug: 'pro-shop', title: "Pro shop and range.", line: "Sell items in your pro shop in one place.",
    sections: [
      { h: "Sell everything from one register.", p: ["Tap items to build a sale, add a discount if you need one, and charge it. Take cash, use a Stripe card reader or text the customer a pay link."], media: { device: 'laptop', shot: 'pro-shop-1', alt: "The pro shop register with item tiles and a sale of a large range bucket and a hot dog" } },
      { h: "Organize stock, with pricing and costs.", p: ["Keep your items and prices in one list. Count stock if you want to, add new stock with what it cost you, and set a number to get an email when an item runs low."], media: { device: 'laptop', shot: 'pro-shop-2', alt: "The Stock tab listing items with how many are in stock, and one item open to add stock" } },
      { h: "Keep track of the cash, day to day.", p: ["At the end of the day, count the drawer by bill and coin. You see what should be in it and whether it is over or short, with card sales listed for reference. Starting cash carries over from the last close-out."], media: { device: 'laptop', shot: 'pro-shop-3', alt: "The Close out tab with the drawer count and what should be in the drawer" } },
      { h: "Range balls with the round, or at the shop.", p: ["Set your own buckets, with the balls and the price for each. Golfers can add one when they book, if you turn that on, and the same buckets sell at the register."], media: { device: 'phone', shot: 'pro-shop-4', alt: "The booking page with the golfer’s details, cart choice and range buckets" } },
    ],
    strip: { h: "Ways to take payment", items: ['Card', 'Apple Pay', 'Google Pay', 'Pay link by text', 'Stripe card reader', 'Cash', 'Pay at the course', 'Member account'],
      note: "Apple Pay and Google Pay show on golfers’ phones that have one set up. Card payments go through your own Stripe account." },
  },
  {
    slug: 'memberships', title: "Memberships and log-in.", line: "Manage your memberships all in one place.",
    sections: [
      { h: "Set each membership’s benefits and pricing.", p: ["Every membership has its own price, its own rates and its own booking window, the days ahead its members can book. Residents get the resident rate once you add them."], media: { device: 'laptop', shot: 'memberships-1', alt: "The Memberships page with Full Member, Senior and Junior, the residents list and member pricing" } },
      { h: "All your members and their details, in one place.", p: ["Add new members and manage their details. Each membership lists its members, whether their dues are paid and through when, and you can remind everyone who is overdue in one step."], media: { device: 'laptop', shot: 'memberships-2', alt: "The Full Member page listing members with their dues status" } },
      { h: "Member log-in on your booking page.", p: ["Members and residents log in with their email and a 6-digit code, and everyone else books as a guest, with no account. You can turn member log-in off at any time."], media: { device: 'phone', shot: 'memberships-3', alt: "The Log in page on the course’s booking page" } },
      { h: "Members see further ahead, and their own prices.", p: ["Once logged in, every tee time shows the member’s price beside the public one, and members can book as far ahead as you allow them."], media: { device: 'phone', shot: 'memberships-4', alt: "Tee times showing member prices beside the public price" } },
    ],
  },
  {
    slug: 'events', title: "Events.", line: "Manage all your upcoming events.",
    sections: [
      { h: "Every upcoming event on one page.", p: ["See what’s coming up, how many players have signed up, what’s owed and what is still to do."], media: { device: 'laptop', shot: 'events-1', alt: "The Events page listing a league, a tournament and an outing with players and money owed" } },
      { h: "Set up each event step by step.", p: ["Each event holds its tee times, sets the price per player and what’s included, like carts, and walks you through a checklist until it’s ready."], media: { device: 'laptop', shot: 'events-2', alt: "A tournament page with registration, money collected and its checklist" } },
      { h: "Golfers sign up online, or you add them.", p: ["Open sign-up and golfers enter themselves and their group from the event’s own page, and can pay then if you choose. Or add the players yourself, whichever suits the event."], media: { device: 'phone', shot: 'events-3', alt: "The event sign-up page with the entry price, what’s included and the sign-up form" } },
    ],
  },
  {
    slug: 'analytics', title: "Analytics and the AI assistant.", line: "See how full your tee sheet is, what it brings in, and where the empty times are.",
    sections: [
      { h: "Your key numbers, against the period before.", p: ["Four numbers at the top: revenue, bookings, rounds played and how full the tee sheet was, each compared with the period before. Pick one to see it day by day, with weekends shaded, the average marked, and your best and slowest days named."], media: { device: 'laptop', shot: 'analytics-2', alt: "Analytics with revenue drawn day by day against the period before, with the average and the best and slowest days" } },
      { h: "See where the empty times are.", p: ["Unsold player spots, and what they were worth. A map of how full each hour was, Monday to Sunday, names your busiest and quietest hours.", "Then look ahead: the next 30 days of rounds, revenue and how full the sheet will be, against the last 30, and the next 7 days day by day, showing which days are behind where they usually are by now."], media: { device: 'laptop', shot: 'analytics-1', alt: "Analytics showing unsold spots, busiest and quietest hours and projections for the next 30 days" } },
      { h: "Know who books, who pays and who doesn’t show.", p: ["Every tab can be downloaded as a CSV for the dates you pick."], bullets: [
        "Bookings: how far ahead golfers book, average group size, online, phone and walk-in, and cart or walking.",
        "Where golfers paid: online or at the course, card or cash.",
        "Golfers: first-timers and returning golfers, members and the public, and who books the most.",
        "No-shows: your no-show rate, the value lost, the fees you recovered, and how many cancelled spots filled again.",
        "Pro shop: items sold, revenue, margin when you enter costs, best sellers and what isn’t selling.",
      ], media: { device: 'none' } },
      { h: "A written review every month.", p: ["Each month you get a written review of the month before, built only from your own numbers: a summary, where it beat expectations, where it fell short and what to try next. Download any month as a PDF."], media: { device: 'none' } },
      { h: "Ask the assistant about your course.", p: ["Ask who’s still to check in or how last week went, and it answers from your own tee sheet. It can draft a change, like a pay link, and nothing happens until you confirm it."], media: { device: 'laptop', shot: 'analytics-3', alt: "The assistant answering who is still to check in and drafting a pay link to confirm" } },
    ],
  },
  {
    slug: 'team', title: "Team and permissions.", line: "A log-in for every person on your staff, and control over what each one can do.",
    sections: [
      { h: "Give each person their own log-in.", p: ["Invite your staff and put each person in a role. You see when each person was last active."], media: { device: 'laptop', shot: 'team-1', alt: "The Team page with the owner, a manager, front desk and a starter" } },
      { h: "Set what each role can do.", p: ["Each role sets access area by area: the tee sheet, money, the pro shop, memberships and events, and course settings."], media: { device: 'laptop', shot: 'team-2', alt: "The Roles tab listing what each role can do" } },
      { h: "Change one person, not the whole role.", p: ["Open a person to change any area for just them. Areas that move money are marked, and adding one asks you to confirm."], media: { device: 'laptop', shot: 'team-3', alt: "A staff member’s permissions by area, with areas that move money marked" } },
    ],
  },
];

export const featurePage = (slug: string) => FEATURE_PAGES.find(p => p.slug === slug);
