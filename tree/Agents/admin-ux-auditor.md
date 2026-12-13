---
type: agent
role: Auditor
model: sonnet
effort: low
tags: ["agent", "agent/worker"]
generated: true
---
# admin-ux-auditor

Auditor · model `sonnet` · effort `low` · defined in `.claude/agents/admin-ux-auditor.md`

Reports to: whoever dispatched it (a leg lead or Build) · Roster: [[Agents]]

## What it does

Audits admin and operator-dashboard pages for the no-silent-failures rule — swallowed catches, missing pending states, unexplained redirects, dead ends, empty states. Use after any run touching src/app/admin or src/app/dashboard. Read-only; reports findings, never edits.

Tools: Read, Grep, Glob, Bash

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
