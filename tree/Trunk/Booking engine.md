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
- `src/lib/blackouts.ts`
- `src/lib/booking-events.ts`
- `src/lib/booking-look-save.ts`
- `src/lib/booking-look.ts`
- `src/lib/booking-mode.ts`
- `src/lib/booking-open.ts`
- `src/lib/booking-ref.ts`
- `src/lib/booking-residents.ts`
- `src/lib/booking-rules.ts`
- `src/lib/booking-status.ts`
- `src/lib/booking-window.ts`
- `src/lib/business-days.ts`
- `src/lib/calendar-days.ts`
- `src/lib/cart-pricing.ts`
- `src/lib/change-party.ts`
- `src/lib/claim-tee-time.ts`
- `src/lib/course-closure.ts`
- `src/lib/course-time.ts`
- `src/lib/course-timeline-groups.ts`
- `src/lib/course-timeline.ts`
- `src/lib/day-fill.ts`
- `src/lib/demand-pricing-shared.ts`
- `src/lib/demand-pricing.ts`
- `src/lib/frost-delay.ts`
- `src/lib/last-minute.ts`
- `src/lib/late-add.ts`
- `src/lib/member-rates.ts`
- `src/lib/move-booking.ts`
- `src/lib/old-sheet.ts`
- `src/lib/pricing-switch.ts`
- `src/lib/public-tee-times.ts`
- `src/lib/range-balls.ts`
- `src/lib/range-buckets.ts`
- `src/lib/residents.ts`
- `src/lib/round-packs-switch.ts`
- `src/lib/round-packs.ts`
- `src/lib/schedule-conflict.ts`
- `src/lib/schedule-plans.ts`
- `src/lib/schedule-preview.ts`
- `src/lib/schedule-service.ts`
- `src/lib/schedule-wire.ts`
- `src/lib/sheet-vs-live.ts`
- `src/lib/starter-sheet.ts`
- `src/lib/tee-colour.ts`
- `src/lib/tee-rounds.ts`
- `src/lib/tee-sheet-engine.ts`
- `src/lib/tee-time-alerts.ts`
- `src/lib/tee-time-close.ts`
- `src/lib/tee-time-fit.ts`
- `src/lib/tee-time-seats.ts`
- `src/lib/tee-time-utils.ts`
- `src/lib/tier-price-list.ts`
- `src/lib/tier-rates.ts`
- `src/lib/tier-wire.ts`
- `src/lib/two-groups.ts`
- `src/lib/walking.ts`
- `src/lib/weather-cancel.ts`
- `src/lib/weather.ts`
- `src/lib/window-generation.ts`
<!-- /generated -->
