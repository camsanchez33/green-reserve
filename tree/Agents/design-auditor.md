---
type: agent
role: Auditor
model: sonnet
effort: low
tags: ["agent", "agent/worker"]
generated: true
---
# design-auditor

Auditor · model `sonnet` · effort `low` · defined in `.claude/agents/design-auditor.md`

Reports to: whoever dispatched it (a leg lead or Build) · Roster: [[Agents]]

## What it does

Audits GreenReserve UI code for Clubhouse design-system drift — banned classes, wrong radii, emoji, missing StatusDot, wrong surface theme. Use after any run that touched .tsx/.css under src/app or src/components, or when asked whether a page is on-brand. Read-only; reports findings, never edits.

Tools: Read, Grep, Glob, Bash

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
