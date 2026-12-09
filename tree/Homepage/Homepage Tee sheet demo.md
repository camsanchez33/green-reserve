---
type: page
leg: Homepage
lane: homepage
owner: homepage-lead
model: opus
routes: ["/teesheet"]
tags: ["page", "leg/homepage"]
generated: true
---
# Tee sheet demo

Leg: [[Homepage]] · Lead: [[homepage-lead]] · Rules: `lanes/homepage.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/teesheet` | `src/app/teesheet/page.tsx` | public |  |

## Source files

- `src/app/teesheet/page.tsx`
- `src/components/home/ProductShot.tsx`

## API routes it calls

- none found in its code

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `faq.ts`, `seo.ts`
- [[Email & SMS]]: `contact.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `HOME-2` — defined under "Rules"
- `JSON-LD` — mentioned under "Homepage direction — READ HOMEPAGE_SPEC.md §0 FIRST"

## Who does the work

- **Plans and splits the work:** [[homepage-lead]] (Opus), from `lanes/homepage.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Mechanical UI edits from an exact plan:** [[builder]] (Sonnet), on files that send no write (POST/PATCH/PUT/DELETE) to an API route unless the plan clears it.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]]; [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]].

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
