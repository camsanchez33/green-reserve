---
type: page
leg: Build
lane: build
owner: build
model: fable
routes: ["/* (layout)"]
tags: ["page", "leg/build"]
generated: true
---
# Root layout

Leg: [[Build]] · Rules: `lanes/build.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/* (layout)` | `src/app/layout.tsx` | — | layout: wraps every page under it |

## Source files

- `src/app/layout.tsx`
- `src/components/Footer.tsx`
- `src/components/MainOffset.tsx`
- `src/components/Nav.tsx`

## API routes it calls

- none found in its code

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Booking engine]]: `booking-mode.ts`
- [[Email & SMS]]: `contact.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `BOOKING-LOOK-1` — defined under "Postgres on 5499"
- `BRAND-2` — defined under "PWA-INSTALL — the dashboard and admin are installable web apps"
- `FLOW-1` — defined under "Design system — ONE look for every page"
- `LOGO-1` — defined under "Rules"
- `TYPE-1` — defined under "Staff-page type scale"
- `UI-KIT-4` — defined under "Postgres on 5499"

## Who does the work

- **Owned by:** [[Build]] (no page lane owns this path); Build plans it on the root session [[GreenReserve]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Mechanical UI edits from an exact plan:** [[builder]] (Sonnet), on files that send no write (POST/PATCH/PUT/DELETE) to an API route unless the plan clears it.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]]; [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]].

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
