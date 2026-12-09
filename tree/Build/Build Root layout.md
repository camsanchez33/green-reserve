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

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/* (layout)` | `src/app/layout.tsx` | — | layout: wraps every page under it |

## Source files

- `src/app/layout.tsx` (64 lines)
- `src/components/Footer.tsx` (91 lines)
- `src/components/MainOffset.tsx` (40 lines)
- `src/components/Nav.tsx` (114 lines)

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

- `BOOKING-LOOK-1` — defined under "Postgres on 5499" (line 771)
- `BRAND-2` — defined under "PWA-INSTALL — the dashboard and admin are installable web apps" (line 380)
- `FLOW-1` — defined under "Design system — ONE look for every page" (line 430)
- `LOGO-1` — defined under "Rules" (line 495)
- `TYPE-1` — defined under "Staff-page type scale" (line 476)
- `UI-KIT-4` — defined under "Postgres on 5499" (line 786)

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
