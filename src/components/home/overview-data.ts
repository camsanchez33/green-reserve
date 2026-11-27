// The overview on Home ("What's in GreenReserve."): per feature, the laptop screenshot and short bullets. Every bullet
// restates a fact already on that feature's own page (feature-pages.ts); no new claims and no fee wording here.
import type { FeatureSlug } from './features';

export type OverviewItem = { slug: FeatureSlug; tab: string; title: string; shot: string; alt: string; bullets: string[] };

export const OVERVIEW: OverviewItem[] = [
  { slug: 'tee-sheet', tab: 'Tee sheet', title: 'Tee sheet and online booking', shot: 'tee-sheet-1', alt: 'The tee sheet with the day’s numbers along the top and groups by tee time',
    bullets: ['Online, phone and walk-in bookings on one sheet', 'Players booked, groups on the course, checked in and paid', 'Each group’s color shows whether it has paid', 'A booking page in your colors, light or dark', 'Alerts when a full time opens'] },
  { slug: 'payments', tab: 'Payments', title: 'Payments', shot: 'payments-3', alt: 'A group opened on the tee sheet with its players, price and Check in button',
    bullets: ['Pay links texted to the group', 'Every line shown before golfers pay', 'Cancellation policy agreed before booking', 'Cash, a Stripe card reader or a pay link at the counter', 'Every payment listed by day'] },
  { slug: 'pro-shop', tab: 'Pro shop', title: 'Pro shop and range', shot: 'pro-shop-1', alt: 'The pro shop register with item tiles and a sale',
    bullets: ['A register with item tiles and discounts', 'Cash, a Stripe card reader or a pay link', 'Stock counts and low-stock emails', 'A close-out of the drawer at the end of the day', 'Range buckets added when golfers book'] },
  { slug: 'memberships', tab: 'Members', title: 'Memberships and log-in', shot: 'memberships-1', alt: 'The Memberships page with member types, residents and member pricing',
    bullets: ['Each membership with its price, rates and booking window', 'Dues status for every member', 'Reminders for everyone overdue in one step', 'Members and residents log in with their email and a 6-digit code', 'Their own rates beside the public price'] },
  { slug: 'events', tab: 'Events', title: 'Events', shot: 'events-1', alt: 'The Events page listing a league, a tournament and an outing',
    bullets: ['Upcoming events with sign-ups and what is owed', 'Tee times and a price per player for each event', 'A checklist until the event is ready', 'Online sign-up from the event’s own page'] },
  { slug: 'analytics', tab: 'Analytics', title: 'Analytics and the AI assistant', shot: 'analytics-1', alt: 'Analytics showing unsold spots, busiest and quietest hours and projections',
    bullets: ['Busiest and quietest hours', 'Unsold spots and what they were worth', 'Where the next 30 days are heading', 'A written review every month', 'An assistant that answers from your own tee sheet'] },
  { slug: 'team', tab: 'Team', title: 'Team and permissions', shot: 'team-1', alt: 'The Team page with the owner, a manager, front desk and a starter',
    bullets: ['A log-in for each person on your staff', 'Roles set area by area', 'Changes for one person, not the whole role', 'Areas that move money are marked', 'When each person was last active'] },
];
