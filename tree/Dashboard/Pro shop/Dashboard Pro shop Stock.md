---
type: tab
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
parent: Dashboard Pro shop
tags: ["leg/dashboard", "tab"]
generated: true
---
# Pro shop — Stock

Leg: [[Dashboard]] · Part of: [[Dashboard Pro shop|Pro shop]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Source files

- `src/components/dashboard/ItemForm.tsx`
- `src/components/dashboard/LoadError.tsx`
- `src/components/dashboard/PageSkeletons.tsx`
- `src/components/dashboard/StockTab.tsx`
- `src/components/dashboard/UploadMany.tsx`
- `src/components/dashboard/shop/ShopMenu.tsx`
- `src/components/dashboard/shop/StockBox.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/shop-items/photo` | DELETE, POST | operator · file | `src/app/api/operator/shop-items/photo/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/operator/shop-items/read` | POST | operator · file | `src/app/api/operator/shop-items/read/route.ts` | [[Caddie]] [[Sign-in]] |
| `/api/operator/shop-items` | DELETE, GET, PATCH, POST | operator · NONE FOUND for POST/PATCH/DELETE | `src/app/api/operator/shop-items/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/shop-stock` | GET, POST | operator · file | `src/app/api/operator/shop-stock/route.ts` | [[Build]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `agreement-required.ts`, `dashboard-fetch.ts`, `image-resize.ts`, `shop-catalog.ts`, `shop-import.ts`, `shop-stock.ts`, `shop-tree.ts`, `use-dashboard-access.ts`
- [[Money]]: `tax-categories.ts`
- [[Sign-in]]: `rate-limit.ts`, `session.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `contact.ts`
- [[Caddie]]: `shop-ai-import.ts`

## Data its API routes write

[[Schema]]: `ShopItem`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `SAVE-1` — mentioned under "Design system — ONE look for every page"

## Who does the work

- **Plans and splits the work:** [[dashboard-lead]] (Opus), from `lanes/dashboard.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Mechanical UI edits from an exact plan:** [[builder]] (Sonnet), on files that send no write (POST/PATCH/PUT/DELETE) to an API route unless the plan clears it.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]], [[admin-ux-auditor]] (no silent failures); [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]] (both looks, LIGHT-PARITY).

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
