---
type: agent
role: Reviewer
model: sonnet
effort: medium
tags: ["agent", "agent/worker"]
generated: true
---
# light-reviewer

Reviewer · model `sonnet` · effort `medium` · defined in `.claude/agents/light-reviewer.md`

Reports to: whoever dispatched it (a leg lead or Build) · Roster: [[Agents]]

## What it does

The pre-push review for LOW-RISK diffs only — pages, components, copy, CSS and new tests that touch no src/lib, src/app/api, prisma, cron, payment page, sign-in or config file. Read-only; returns BLOCK or PASS with evidence. Anything that touches money, sign-in or shared code goes to final-reviewer instead.

Tools: Read, Grep, Glob, Bash

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
