---
type: page
leg: Homepage
lane: homepage
owner: homepage-lead
model: opus
routes: ["/"]
tags: ["page", "leg/homepage"]
generated: true
---
# Home

Leg: [[Homepage]] · Lead: [[homepage-lead]] · Rules: `lanes/homepage.md`

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/` | `src/app/page.tsx` | public |  |

## Source files

- `src/app/HomeContent.tsx` (38 lines)
- `src/app/page.tsx` (15 lines)
- `src/components/home/CalEmbed.tsx` (91 lines)
- `src/components/home/ContactDialog.tsx` (102 lines)
- `src/components/home/HomeCloser.tsx` (30 lines)
- `src/components/home/HomeOverview.tsx` (42 lines)
- `src/components/home/MarketingHeader.tsx` (104 lines)
- `src/components/home/RevealHeader.tsx` (22 lines)
- `src/components/home/features.ts` (39 lines)
- `src/components/home/overview-data.ts` (25 lines)

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/inquiries` | POST | public · public | `src/app/api/inquiries/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `calcom.ts`, `call-invite.ts`, `inquiry-status.ts`, `like-exact.ts`
- [[Money]]: `tax-categories.ts`
- [[Sign-in]]: `rate-limit.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `contact.ts`, `email.ts`, `inquiry-email-failed.ts`

## Data its API routes write

[[Schema]]: `CourseInquiry`, `InquiryStatusEvent`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `HOME-2` — defined under "Rules" (line 495)
- `JSON-LD` — mentioned under "Homepage direction — READ HOMEPAGE_SPEC.md §0 FIRST" (line 417)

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
