// Homepage redo (Cam 2026-11-18, lanes/homepage.md "Homepage redo — APPROVED"): the seven features,
// in the mockup's three groups. Home lists each with its one line and a Learn more link to its own page
// (/features/<slug>). Copy is the mockup's, word for word; no durations, no contract terms, and the
// assistant is "the AI assistant", never by name.

export type FeatureSlug = 'tee-sheet' | 'payments' | 'pro-shop' | 'memberships' | 'events' | 'analytics' | 'team';

export type Feature = { slug: FeatureSlug; title: string; line: string; menu: string };

export const FEATURE_GROUPS: { label: string; items: Feature[] }[] = [
  {
    label: 'Run the day',
    items: [
      { slug: 'tee-sheet', title: 'Tee sheet and online booking', line: 'Online, phone and walk-in bookings on one sheet, and a booking page in your course’s own look. Golfers can ask to hear when a full time opens.', menu: 'Every booking on one sheet, and your booking page.' },
      { slug: 'payments', title: 'Payments', line: 'Text a pay link, take Apple Pay and Google Pay, and cover late-cancel and no-show fees with a saved card.', menu: 'Pay links, the counter and every payment in one place.' },
      { slug: 'pro-shop', title: 'Pro shop and range', line: 'A register with stock counts and a daily close-out, and range buckets golfers can add when they book.', menu: 'Register, stock and range balls together.' },
    ],
  },
  {
    label: 'Your golfers',
    items: [
      { slug: 'memberships', title: 'Memberships and log-in', line: 'Members and residents log in on your booking page and get their own rates and booking window. Dues go by pay link or renew on their own.', menu: 'Members, dues, rates and log-in.' },
      { slug: 'events', title: 'Events', line: 'Tournaments, leagues and outings, with online sign-up and entry fees.', menu: 'Tournaments, leagues and outings.' },
    ],
  },
  {
    label: 'Run the business',
    items: [
      { slug: 'analytics', title: 'Analytics and the AI assistant', line: 'See how full the sheet was and what it brought in, get a written review each month, and ask questions about your day.', menu: 'Fill, revenue, no-shows and monthly reviews.' },
      { slug: 'team', title: 'Team and permissions', line: 'A login for each person on your staff, with permissions you set for each one.', menu: 'A log-in and permissions for each person.' },
    ],
  },
];

export const featureHref = (slug: FeatureSlug) => `/features/${slug}`;

export const FEATURE_MENU: Feature[] = FEATURE_GROUPS.flatMap(g => g.items);
