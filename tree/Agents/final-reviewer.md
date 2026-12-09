---
type: agent
role: Reviewer
model: fable
effort: high
tags: ["agent", "agent/worker"]
generated: true
---
# final-reviewer

Reviewer · model `fable` · effort `high` · defined in `.claude/agents/final-reviewer.md`

Reports to: whoever dispatched it (a leg lead or Build) · Roster: [[Agents]]

## What it does

The last gate before verification and push. Adversarially reviews a finished diff (any author — builder or overseer) against CLAUDE.md, docs/DECISIONS.md and the task it was meant to do. Read-only; returns BLOCK or PASS with evidence. Use before pushing any diff that touches money, sign-in, src/lib, src/app/api, prisma, crons, payment pages or config. Low-risk UI/copy/test diffs go to light-reviewer; docs-only and generated-file diffs need no review.

Tools: Read, Grep, Glob, Bash

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
