---
type: agent
role: Worker · edits
model: sonnet
effort: medium
tags: ["agent", "agent/worker"]
generated: true
---
# builder

Worker · edits · model `sonnet` · effort `medium` · defined in `.claude/agents/builder.md`

Reports to: whoever dispatched it (a leg lead or Build) · Roster: [[Agents]]

## What it does

Implements an exact, file-scoped plan written by the overseer for LOW-RISK code only — UI pages and components, copy, admin/dashboard screens, new tests, docs. Never touches src/lib, src/app/api, payment pages, schema, config or deploy files. Use when the plan is already decided and the work is mechanical enough that the overseer would only be typing.

Tools: Read, Edit, Write, Grep, Glob, Bash

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
