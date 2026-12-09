---
type: trunk
owner: build
model: fable
tags: [trunk]
---
# Booking engine

Tee times, the tee sheet, prices and booking rules: everything that decides what a golfer can book and what it costs before money moves. Build only. Part of [[Build]].

- Tee times are generated nightly (`generate-tee-times`, [[Crons]]; WINDOW-GEN) from the course's schedule (SCHED-1).
- Prices: member and resident rates only while their switch is on (PRICE-SWITCH, `memberPricingOn()` / `residentPricingOn()`); demand pricing, last-minute deals, tiers, round packs.
- A golfer in two groups gets the lower price and the longer window (TWO-GROUPS-PRICE).
- Charging the price is [[Money]]'s job; this system only works it out.

## Libs in this system
<!-- generated -->
| Lib | Lines | Imported by |
|---|---|---|
| `src/lib/blackouts.ts` | 43 | 1 |
| `src/lib/booking-events.ts` | 85 | 31 |
| `src/lib/booking-look-save.ts` | 33 | 2 |
| `src/lib/booking-look.ts` | 98 | 19 |
| `src/lib/booking-mode.ts` | 24 | 3 |
| `src/lib/booking-open.ts` | 61 | 21 |
| `src/lib/booking-ref.ts` | 45 | 7 |
| `src/lib/booking-residents.ts` | 72 | 1 |
| `src/lib/booking-rules.ts` | 67 | 7 |
| `src/lib/booking-status.ts` | 81 | 1 |
| `src/lib/booking-window.ts` | 105 | 11 |
| `src/lib/business-days.ts` | 83 | 1 |
| `src/lib/calendar-days.ts` | 41 | 1 |
| `src/lib/cart-pricing.ts` | 74 | 15 |
| `src/lib/change-party.ts` | 162 | 2 |
| `src/lib/claim-tee-time.ts` | 249 | 3 |
| `src/lib/course-closure.ts` | 129 | 2 |
| `src/lib/course-time.ts` | 63 | 90 |
| `src/lib/course-timeline-groups.ts` | 16 | 2 |
| `src/lib/course-timeline.ts` | 387 | 15 |
| `src/lib/day-fill.ts` | 28 | 5 |
| `src/lib/demand-pricing-shared.ts` | 7 | 2 |
| `src/lib/demand-pricing.ts` | 206 | 10 |
| `src/lib/frost-delay.ts` | 102 | 1 |
| `src/lib/last-minute.ts` | 55 | 10 |
| `src/lib/late-add.ts` | 13 | 2 |
| `src/lib/member-rates.ts` | 109 | 17 |
| `src/lib/move-booking.ts` | 354 | 4 |
| `src/lib/old-sheet.ts` | 285 | 1 |
| `src/lib/pricing-switch.ts` | 79 | 17 |
| `src/lib/public-tee-times.ts` | 135 | 4 |
| `src/lib/range-balls.ts` | 23 | 1 |
| `src/lib/range-buckets.ts` | 181 | 10 |
| `src/lib/residents.ts` | 66 | 9 |
| `src/lib/round-packs-switch.ts` | 8 | 5 |
| `src/lib/round-packs.ts` | 290 | 12 |
| `src/lib/schedule-conflict.ts` | 143 | 4 |
| `src/lib/schedule-plans.ts` | 98 | 1 |
| `src/lib/schedule-preview.ts` | 153 | 1 |
| `src/lib/schedule-service.ts` | 391 | 8 |
| `src/lib/schedule-wire.ts` | 104 | 3 |
| `src/lib/sheet-vs-live.ts` | 108 | 1 |
| `src/lib/starter-sheet.ts` | 58 | 6 |
| `src/lib/tee-colour.ts` | 22 | 2 |
| `src/lib/tee-rounds.ts` | 67 | 3 |
| `src/lib/tee-sheet-engine.ts` | 329 | 10 |
| `src/lib/tee-time-alerts.ts` | 497 | 10 |
| `src/lib/tee-time-close.ts` | 70 | 3 |
| `src/lib/tee-time-fit.ts` | 19 | 1 |
| `src/lib/tee-time-seats.ts` | 29 | 1 |
| `src/lib/tee-time-utils.ts` | 54 | 13 |
| `src/lib/tier-price-list.ts` | 39 | 1 |
| `src/lib/tier-rates.ts` | 140 | 11 |
| `src/lib/tier-wire.ts` | 46 | 1 |
| `src/lib/two-groups.ts` | 47 | 4 |
| `src/lib/walking.ts` | 23 | 5 |
| `src/lib/weather-cancel.ts` | 89 | 1 |
| `src/lib/weather.ts` | 67 | 4 |
| `src/lib/window-generation.ts` | 91 | 5 |
<!-- /generated -->
