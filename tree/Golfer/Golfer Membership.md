---
type: page
leg: Golfer
lane: golfer
owner: golfer-lead
model: opus
routes: ["/membership/[id]"]
tags: ["page", "leg/golfer", "money"]
generated: true
---
# Membership

Leg: [[Golfer]] · Lead: [[golfer-lead]] · Rules: `lanes/golfer.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/membership/[id]` | `src/app/membership/[id]/page.tsx` | public (token) |  |

## Source files

- `src/app/membership/[id]/page.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/membership/[id]/auto-renew` | POST | public · public | `src/app/api/membership/[id]/auto-renew/route.ts` | [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/membership/[id]` | GET, POST | public · token | `src/app/api/membership/[id]/route.ts` | [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `membership-renewal.ts`
- [[Money]]: `dues-payment.ts`, `membership-autorenew.ts`, `membership-dues.ts`
- [[Sign-in]]: `rate-limit.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `email.ts`, `member-welcome.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- none named in its code

## Who does the work

- **Plans and splits the work:** [[golfer-lead]] (Opus), from `lanes/golfer.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Edits:** the lead itself, never a cheaper model (money page; [[builder]] never touches payment pages).
- **Review before push:** [[final-reviewer]] (Fable, high), every change.
- **Audits:** [[security-auditor]] (Opus) after a change to its routes; [[design-auditor]] for the look.
- **Rules:** [[Reviewers]] · [[Design system]].

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
