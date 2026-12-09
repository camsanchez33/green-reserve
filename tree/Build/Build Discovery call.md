---
type: page
leg: Build
lane: build
owner: build
model: fable
routes: ["/call/[token]", "/call/* (layout)"]
tags: ["page", "leg/build"]
generated: true
---
# Discovery call

Leg: [[Build]] · Rules: `lanes/build.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/call/[token]` | `src/app/call/[token]/page.tsx` | public |  |
| `/call/* (layout)` | `src/app/call/layout.tsx` | — | layout: wraps every page under it |

## Source files

- `src/app/call/[token]/page.tsx`
- `src/app/call/layout.tsx`
- `src/components/PlainHeader.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/call/[token]` | GET | public · public | `src/app/api/call/[token]/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `calcom.ts`, `call-invite.ts`, `inquiry-status.ts`
- [[Sign-in]]: `rate-limit.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `contact.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `FLOW-1` — defined under "Design system — ONE look for every page"

## Who does the work

- **Owned by:** [[Build]] (no page lane owns this path); Build plans it on the root session [[GreenReserve]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Edits:** Build itself for `src/app/call/**` (on [[builder]]'s excluded list); [[builder]] (Sonnet) for the other files from an exact plan.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]]; [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]].

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
