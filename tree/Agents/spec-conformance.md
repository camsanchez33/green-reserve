---
type: agent
role: Auditor
model: sonnet
effort: medium
tags: ["agent", "agent/worker"]
generated: true
---
# spec-conformance

Auditor · model `sonnet` · effort `medium` · defined in `.claude/agents/spec-conformance.md`

Reports to: whoever dispatched it (a leg lead or Build) · Roster: [[Agents]]

## What it does

Verifies that shipped code actually implements a given spec block from RUN_QUEUE.md, REVISE_QUEUE.md or a *_SPEC.md phase, item by item. Use after a build run completes and before checking the box. Read-only; returns a per-item verdict, never edits.

Tools: Read, Grep, Glob, Bash

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
