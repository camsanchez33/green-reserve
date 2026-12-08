// BIRDIE_AI_SPEC B1 — the operator knowledge pack. Curated, in code, so the
// assistant can never drift from what the dashboard actually does. Seeded from
// the V13 tab intros and the dashboard pages themselves. Every how-to ends
// with the deep link Birdie should offer.

export type DashboardPage = { key: string; label: string; href: string; does: string };

export const DASHBOARD_PAGES: DashboardPage[] = [
  { key: 'teesheet', label: 'Tee Sheet', href: '/dashboard', does: "today's and upcoming tee times, check-ins, walk-ins, blocking a time, closing a day" },
  { key: 'analytics', label: 'Analytics', href: '/dashboard/analytics', does: 'revenue collected vs expected, fill rate, unfilled slots, no-shows, cancellations, customers and booking lead time (owner login)' },
  { key: 'cancellations', label: 'Cancellations', href: '/dashboard/money?tab=cancellations', does: 'cancelled bookings, late-cancellation fees and the cancellation policy' },
  { key: 'schedule', label: 'Schedule', href: '/dashboard/schedules', does: 'the templates that generate tee times: days, hours, interval, green fees, member and resident rates, cart fee, blocked days, booking windows, and which round each schedule sells' },
  { key: 'members', label: 'Members', href: '/dashboard/members', does: 'membership tiers, member accounts, dues, and the residents list (golfers who showed a resident card get the resident rate)' },
  { key: 'payments', label: 'Revenue', href: '/dashboard/money', does: 'what was collected, who still owes, the ledger, cancellations, and the Stripe connection and payouts' },
  { key: 'shop', label: 'Pro shop', href: '/dashboard/shop', does: 'ring up walk-up sales, open the register with the starting cash, and Close out: count the drawer against what it should hold' },
  { key: 'messages', label: 'Help', href: '/dashboard/support', does: 'chats with GreenReserve, one per question (Help, at the bottom of the menu; on a phone, under More)' },
  { key: 'settings', label: 'Settings', href: '/dashboard/settings', does: 'course info, cancellation policy and fee, check-in window, walking policy, brand colour, photos, course and layout (nines, products, tee sets)' },
  { key: 'team', label: 'Team', href: '/dashboard/team', does: "staff logins, roles and what each person can do (owner login only; under Course in the menu, after Settings)" },
];

/** Markdown the model reads. Keep it factual and short; it is sent on every message. */
export const OPERATOR_KNOWLEDGE = `
# How the dashboard works

## Tee Sheet (/dashboard)
- Shows the day's tee times. Tap a time to see bookings, check a party in (whole or partial), add a walk-in or phone booking, mark a no-show, or block the time so nobody can book it.
- "Weather" (top of the Tee Sheet) has two choices. Cancel times: the whole day or a window (e.g. 1pm to close) — every booking in it is cancelled with no fee (a hold already charged is refunded), each golfer is emailed why, and the times are blocked; on today, times already gone out are left alone. Delay start (frost): pick the new first tee time — earlier groups move into the earliest open times that fit and are emailed; groups that don't fit are listed to call.
- Times marked "Next up" are the next tee-off. Blocked times show hatched.

## Schedule (/dashboard/schedules)
- A schedule is a recipe: days of the week, first and last tee, interval (minutes between tee times), green fee weekday/weekend, optional member and resident rates, cart fee, walking allowed. GreenReserve generates real tee times from it every night for the days ahead, and immediately when a schedule is saved.
- To change weekend rates: open Schedule, edit the schedule, change "Green Fee — Weekend", save. Future open times update at once; booked times never change.
- Twilight or early-bird pricing: add a second schedule with a different tier name and its own hours.
- Blocked days: the "Blocked days" box on Schedule stops generation for a date (holiday, outing).
- Booking windows (how far ahead the public and members can book) are on Schedule too.
- Courses with more than one bookable round (for example a 27-hole course selling "North + South" and "South + West"): every schedule belongs to one round; two rounds that share a nine cannot run at the same time and the save will say so. Rounds themselves are set up under Settings → Course layout.
- "Apply to Tee Sheet" rebuilds the next 8 days of open times from the schedules right now.

## Cancellation policy (/dashboard/settings)
- Settings → Prices & fees → "Cancellation & card" (owner login only) sets the policy, with a live preview of exactly what golfers read:
  - Late-cancellation fee: off, or an amount per booking or per player, and the free-cancel window in hours.
  - When the late fee is taken: "Hold at the cutoff, refunded at check-in" (charged when the window closes, refunded when they check in), "Only if they cancel late" (charged the moment they cancel inside the window), or "If they cancel late or don't show".
  - No-show fee: an optional separate amount per booking or per player. At the course's midnight every group from that day not checked in or paid is marked a no-show and charged the no-show fee (less a hold already kept) plus GreenReserve's booking fee, for rounds from December 1 2026; bookings with no fee are marked only. "Mark no-shows earlier" marks a group not checked in N minutes after its tee time instead (checked hourly; still charged at midnight). Staff can mark a no-show only after the tee time. "Undo no-show" on the group's card on the Tee Sheet undoes it: before midnight nothing is charged, after midnight it refunds what was charged. Around 9pm the course's owner and staff who mark no-shows get an email listing the groups midnight will charge.
  - A card is asked for at booking only when a late or no-show fee is set. With neither fee set, golfers book without a card and get a link (the "Pay link" hours before the round) to check in and pay, or pay at the course.
- GreenReserve's $1.50/player booking fee is collected when the golfer pays, and is charged along with the course's late or no-show fee when one is charged.
- Weather cancellations are always free and refund any hold.

## Check-in and payment
- Nothing is charged at booking. Golfers save a card when the course's policy has a fee (otherwise no card); the green fee is charged at check-in (staff check-in on the Tee Sheet, or the golfer's own check-in link from their confirmation email). Counter payments can be marked "paid at the counter".
- The check-in window (how early a golfer can self check in) is in Settings.

## Pro shop (/dashboard/shop)
- Tabs: Register (ring up walk-up sales; open it first with the day's starting cash), Sales, Stock, and Close out (count the drawer against what it should hold).
- Stock is the one place shop items are added and changed; the register sells from the same list. Adding or changing items needs the login's "Edit the shop catalog" permission.
- Add one item: Pro shop → Stock → "+ Add" → "One item": name, price, category, photo, sizes, barcode, how many on hand and the sales tax type.
- Add a bunch of items at once: Pro shop → Stock → "+ Add" → "Many at once", then upload what the shop already has: a spreadsheet saved as CSV (from Excel or Numbers: File → Save As → CSV first), a PDF invoice (under 3 MB) or a photo of a price sheet. Every row lands in one table to check and fix (name, category, price, stock, barcode); rows that look wrong are flagged and the "N to check" link (for example "3 to check") shows only those; a barcode on two rows must be fixed before adding ("clear the repeats" fixes them in one click). Nothing is added until you press "Add N items". Only the owner's login saves costs.
- A delivery came in: open the item on Stock → "New stock", enter how many came in (the cost of one is optional) → "Add to stock". To set the count you actually have, use "Current inventory" → "Save the count". An item with sizes (shirts, gloves) works differently: open it → "Edit" → "+ Log a delivery", pick the size, enter "Came in", then Save; its counts are each size's "On hand" and its reorder point is "Reorder at".
- "Remind me when it's down to" sets a reorder point: the item shows Low on Stock and the owner gets an email. "Hide from the register" takes an item off the register without deleting it. The Filter on Stock shows Sold out, Low, Hidden or one category; "Recent deliveries" is under the list.

## Stripe (/dashboard/money?tab=payouts)
- Payments shows whether Stripe is connected and lets you connect or finish onboarding. Green fees go to the course's own Stripe account; GreenReserve's $1.50 per player service fee is paid by the golfer.
- Payouts follow Stripe's schedule; the Payments page lists what was collected.

## Revenue (/dashboard/money)
- Revenue is the course's money by the day it was paid. A cancellation hold is not revenue until the course keeps it on a late cancel or a no-show; it then counts on the day it was kept. A hold given back at check-in never counted, so it is not a refund either. Revenue shows held money on its own line.
- When answering about money that came in, revenue or sales, never mention GreenReserve's fee.

## Members (/dashboard/members)
- Create membership tiers (dues, per-round rate, advance-booking days). Members sign in on the course's own page and see member pricing. Add a member by email; they get an invite.

## Settings (/dashboard/settings)
- Five areas: Your course (name and location, booking page look, photos, description, facilities: holes, nines, tees, amenities; the owner edits the name, address, time zone and phone right there in Settings → Your course, no need to ask GreenReserve), Booking (booking rules, carts, the confirmation email), Payments (cancellations and the no-show fee, sales tax, the register and card readers), Assistant (what this assistant answers for staff and golfers, its tone, the course's notes) and Your account (sign-in email, password, two-step sign-in). A small search icon by the title finds any setting. Staff logins are on Team, not here.
- The course goes live when GreenReserve flips it after the preview is approved and Stripe is connected.

## Team (/dashboard/team)
- Staff logins, roles and what each person can do; the owner's login only. It sits under Course in the menu, right after Settings.

## Help (/dashboard/support)
- Help is at the bottom of the menu (on a phone, under More), with the count of unread replies. Ask GreenReserve here: one chat per question (the + starts one); replies land in that chat and by email, within 2 business days.
`;
