// The overview on Home ("What's in GreenReserve."): per feature, the laptop screenshot and short bullets. Every bullet
// restates a fact already on that feature's own page (feature-pages.ts); no new claims and no fee wording here.
import type { FeatureSlug } from './features';

export type OverviewItem = { slug: FeatureSlug; tab: string; title: string; shot: string; alt: string; bullets: string[] };

export const OVERVIEW: OverviewItem[] = [
  { slug: 'tee-sheet', tab: 'Tee sheet', title: 'Tee sheet and online booking', shot: 'tee-sheet-1', alt: 'The tee sheet with the day’s numbers along the top and groups by tee time',
    bullets: ['Every booking on one sheet', 'Golfers book online, any time', 'Check groups in from the sheet'] },
  { slug: 'payments', tab: 'Payments', title: 'Payments', shot: 'payments-3', alt: 'A group opened on the tee sheet with its players, price and Check in button',
    bullets: ['Golfers pay on their phone before they tee off', 'Your cancellation policy agreed up front', 'Card payments go into your own Stripe account'] },
  { slug: 'pro-shop', tab: 'Pro shop', title: 'Pro shop and range', shot: 'pro-shop-1', alt: 'The pro shop register with item tiles and a sale',
    bullets: ['One register for shop and range', 'Low-stock emails', 'Over or short at close, at a glance'] },
  { slug: 'memberships', tab: 'Members', title: 'Memberships and log-in', shot: 'memberships-1', alt: 'The Memberships page with member types, residents and member pricing',
    bullets: ['Each membership with its own price and rules', 'Dues status and one-step reminders', 'Member prices on your booking page'] },
  { slug: 'events', tab: 'Events', title: 'Events', shot: 'events-1', alt: 'The Events page listing a league, a tournament and an outing',
    bullets: ['Every event on one page', 'Step-by-step setup', 'Online sign-up'] },
  { slug: 'analytics', tab: 'Analytics', title: 'Analytics and the AI assistant', shot: 'analytics-1', alt: 'Analytics showing unsold spots, busiest and quietest hours and projections',
    bullets: ['Where the empty times are', 'What they were worth', 'An assistant that answers from your tee sheet'] },
  { slug: 'team', tab: 'Team', title: 'Team and permissions', shot: 'team-1', alt: 'The Team page with the owner, a manager, front desk and a starter',
    bullets: ['A log-in for each person', 'Access set area by area', 'Money areas need your OK'] },
];
