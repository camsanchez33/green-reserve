---
type: page
leg: Homepage
lane: homepage
owner: homepage-lead
model: opus
routes: ["/for-courses", "/for-courses/details", "/for-courses/details/* (layout)"]
tags: ["page", "leg/homepage"]
generated: true
---
# For courses

Leg: [[Homepage]] · Lead: [[homepage-lead]] · Rules: `lanes/homepage.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/for-courses` | `src/app/for-courses/page.tsx` | public |  |
| `/for-courses/details` | `src/app/for-courses/details/page.tsx` | public (token) |  |
| `/for-courses/details/* (layout)` | `src/app/for-courses/details/layout.tsx` | — | layout: wraps every page under it |

## Source files

- `src/app/for-courses/ForCoursesContent.tsx`
- `src/app/for-courses/details/layout.tsx`
- `src/app/for-courses/details/page.tsx`
- `src/app/for-courses/page.tsx`
- `src/components/PlainHeader.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/inquiries/details` | GET, PATCH, POST | public · token | `src/app/api/inquiries/details/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/inquiries` | POST | public · public | `src/app/api/inquiries/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/inquiries/signin-code` | POST | public · public | `src/app/api/inquiries/signin-code/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/inquiries/signin-verify` | POST | public · public | `src/app/api/inquiries/signin-verify/route.ts` | [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/inquiries/upload` | POST | public · token | `src/app/api/inquiries/upload/route.ts` | [[Email & SMS]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `calcom-url.ts`, `calcom.ts`, `call-answers.ts`, `call-invite.ts`, `image-resize.ts`, `inquiry-status.ts`, `like-exact.ts`, `seo.ts`, `setup-sheet-recap.ts`
- [[Sign-in]]: `inquiry-signin.ts`, `rate-limit.ts`, `security-events.ts`, `sheet-token.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `contact.ts`, `email.ts`, `inquiry-email-failed.ts`

## Data its API routes write

[[Schema]]: `CourseInquiry`, `InquiryStatusEvent`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `CLUB-0` — defined under "Homepage direction — READ HOMEPAGE_SPEC.md §0 FIRST"
- `FLOW-1` — defined under "Design system — ONE look for every page"
- `LQ-2` — mentioned under "Payment flow"

## Who does the work

- **Plans and splits the work:** [[homepage-lead]] (Opus), from `lanes/homepage.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Edits:** the lead itself for `src/app/for-courses/details/**` (on [[builder]]'s excluded list); [[builder]] (Sonnet) for the other files from an exact plan.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]]; [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]].

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
