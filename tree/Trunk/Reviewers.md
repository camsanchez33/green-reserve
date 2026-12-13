---
type: cross
owner: build
tags: [cross, review]
---
# Reviewers

Review before every push, by an agent that didn't write it (CLAUDE.md). BLOCK → fix → re-review. From [[GreenReserve]].

| Diff touches | Reviewer |
|---|---|
| money, sign-in, `src/lib`, `src/app/api`, `prisma`, crons, pay pages or config | [[final-reviewer]] (Fable, high) |
| UI, copy or tests only | [[light-reviewer]] (Sonnet) |
| docs or generated files only | none |

Before review, [[check-runner]] runs the fast checks. Audits on demand: [[security-auditor]] (routes, money, sign-in), [[design-auditor]] (the look), [[admin-ux-auditor]] (no silent failures), [[spec-conformance]] (shipped vs approved). PRs are held for Cam unless he says merge.
