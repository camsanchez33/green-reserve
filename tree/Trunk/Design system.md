---
type: cross
owner: build
tags: [cross, design]
---
# Design system

Every page, every leg. The full rules and tokens: `docs/DECISIONS.md` → "Design system"; each leg's pages and looks: `lanes/<lane>.md`. From [[GreenReserve]].

- Course dashboard ([[Dashboard]]): charcoal glass by default and a Light look that is glass too; both looks get every change (LIGHT-PARITY).
- Admin ([[Admin]]): dark green glass only.
- Fonts: EB Garamond for headlines only, Libre Franklin for everything else.
- Colour only where it means something: green paid/good, amber soon/close, red problem/unpaid, blue rain.
- No subheadings above headings; one Filter button instead of chip rows; search bars without placeholder words; `<StatusDot>` not pills; no emojis or decorative icons; no gradients behind pages; no `rounded-xl/2xl/3xl`, `font-black`, `tracking-widest`.
- Checked by [[design-auditor]]; shared components in `src/components/ui/**` belong to [[Build]].
