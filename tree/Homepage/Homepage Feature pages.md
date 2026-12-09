---
type: page
leg: Homepage
lane: homepage
owner: homepage-lead
model: opus
routes: ["/features/[slug]"]
tags: ["page", "leg/homepage"]
generated: true
---
# Feature pages

Leg: [[Homepage]] · Lead: [[homepage-lead]] · Rules: `lanes/homepage.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/features/[slug]` | `src/app/features/[slug]/page.tsx` | public |  |

## Source files

- `src/app/features/[slug]/page.tsx`
- `src/components/home/CalEmbed.tsx`
- `src/components/home/ContactDialog.tsx`
- `src/components/home/FeatureFilm.tsx`
- `src/components/home/FilmHeader.tsx`
- `src/components/home/FilmStatic.tsx`
- `src/components/home/HomeCloser.tsx`
- `src/components/home/MarketingHeader.tsx`
- `src/components/home/ProductShot.tsx`
- `src/components/home/TeeSheetFilm.tsx`
- `src/components/home/feature-pages.ts`
- `src/components/home/features.ts`
- `src/components/home/film-engine.ts`
- `src/components/home/film-input.ts`
- `src/components/home/tee-film-engine.ts`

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

- `CHECKOUT-FS` — defined under "Full-screen checkout"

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
