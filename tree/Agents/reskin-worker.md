---
type: agent
role: Worker · edits (/gr-batch only)
model: opus
effort: medium
tags: ["agent", "agent/worker"]
generated: true
---
# reskin-worker

Worker · edits (/gr-batch only) · model `opus` · effort `medium` · defined in `.claude/agents/reskin-worker.md`

Reports to: whoever dispatched it (a leg lead or Build) · Roster: [[Agents]]

## What it does

Builds ONE zero-behavior reskin item from UI_REVISE_SPEC §3 (or any spec section explicitly labeled zero-behavior) inside its own git worktree, restricted to an explicit allowed-file list. Only dispatched by /gr-batch. Never for behavior items, schema changes, bug fixes, or anything not on a §3-style list — those go through /gr-run in the main thread.

Tools: Read, Edit, Write, Grep, Glob, Bash

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
