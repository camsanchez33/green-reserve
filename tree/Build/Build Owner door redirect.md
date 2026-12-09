---
type: page
leg: Build
lane: build
owner: build
model: fable
routes: ["/cam", "/cam/approve", "/cam/* (layout)"]
tags: ["page", "leg/build", "sign-in"]
generated: true
---
# Owner door redirect

Leg: [[Build]] · Rules: `lanes/build.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/cam` | `src/app/cam/page.tsx` | public | redirects to `/admin/cam` |
| `/cam/approve` | `src/app/cam/approve/page.tsx` | public | redirects to `/admin/cam`, `/admin/cam/approve` |
| `/cam/* (layout)` | `src/app/cam/layout.tsx` | — | layout: wraps every page under it |

## Source files

- `src/app/cam/approve/page.tsx`
- `src/app/cam/layout.tsx`
- `src/app/cam/page.tsx`

## API routes it calls

- none found in its code

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- none

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `OWNER-DOOR-IN-APP` — defined under "Session policy"

## Who does the work

- **Owned by:** [[Build]] (no page lane owns this path); Build plans it on the root session [[GreenReserve]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Edits:** Build itself, never a cheaper model (sign-in page; [[builder]] never touches sign-in pages).
- **Review before push:** [[final-reviewer]] (Fable, high), every change.
- **Audits:** [[security-auditor]] (Opus) after a change to its routes; [[design-auditor]] for the look.
- **Rules:** [[Reviewers]] · [[Design system]].

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
