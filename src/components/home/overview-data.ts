// The overview on Home ("What's in GreenReserve."): per feature, the laptop screenshot and short bullets. Every bullet
// restates a fact already on that feature's own page (feature-pages.ts); no new claims and no fee wording here.
import type { FeatureSlug } from './features';

export type OverviewItem = { slug: FeatureSlug; tab: string; title: string; shot: string; alt: string; bullets: string[]; /** Where a thumbnail is cropped to (CSS object-position), for a tall phone screenshot. */ pos?: string };

export const OVERVIEW: OverviewItem[] = [
  { slug: 'tee-sheet', tab: 'Tee sheet', title: 'Tee sheet and online booking', shot: 'tee-sheet-1', alt: 'The tee sheet with the day’s numbers along the top and groups by tee time',
    bullets: ['Every booking on one sheet', 'Golfers see only the times that fit', 'Check groups in from the sheet'] },
  { slug: 'booking-page', tab: 'Booking page', title: 'Golfer booking page', shot: 'tee-sheet-2', alt: 'The golfer booking page listing morning tee times with prices', pos: 'left bottom',
    bullets: ['Your course’s own page', 'Walk or ride, and range balls', 'The total before they book'] },
  { slug: 'payments', tab: 'Payments', title: 'Payments', shot: 'payments-3', alt: 'A group opened on the tee sheet with its players, price and Check in button',
    bullets: ['Golfers pay on their phone or at the counter', 'Your cancellation policy agreed up front', 'Card payments go into your own Stripe account'] },
  { slug: 'pro-shop', tab: 'Pro shop', title: 'Pro shop and range', shot: 'pro-shop-1', alt: 'The pro shop register with item tiles and a sale',
    bullets: ['One register for shop and range', 'Low-stock emails', 'Count the cash drawer at close'] },
  { slug: 'memberships', tab: 'Members', title: 'Memberships and log-in', shot: 'memberships-1', alt: 'The Memberships page with member types, residents and member pricing',
    bullets: ['Each membership with its own price and rules', 'Every member, their dues and details in one list', 'Member prices on your booking page'] },
  { slug: 'events', tab: 'Events', title: 'Events', shot: 'events-1', alt: 'The Events page listing a league, a tournament and an outing',
    bullets: ['Every event on one page', 'Step-by-step setup', 'Online sign-up'] },
  { slug: 'analytics', tab: 'Analytics', title: 'Analytics and the AI assistant', shot: 'analytics-1', alt: 'Analytics showing unsold spots, busiest and quietest hours and projections',
    bullets: ['Each number against the period before', 'How golfers book', 'A written review every month'] },
  { slug: 'team', tab: 'Team', title: 'Team and permissions', shot: 'team-1', alt: 'The Team page with the owner, a manager, front desk and a starter',
    bullets: ['A log-in for each person', 'Access set area by area', 'Invite staff and put each in a role'] },
];
