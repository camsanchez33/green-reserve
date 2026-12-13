---
type: agent
role: Worker · checks
model: haiku
effort: low
tags: ["agent", "agent/worker"]
generated: true
---
# check-runner

Worker · checks · model `haiku` · effort `low` · defined in `.claude/agents/check-runner.md`

Reports to: whoever dispatched it (a leg lead or Build) · Roster: [[Agents]]

## What it does

Runs the repo's fast checks on a set of changed files and reports the raw results — parse-check, tsc, words-guard, design-guard, and the scripts/*-test.ts that name those files. No judgement, no fixes. Use before a review so the expensive reviewer doesn't spend its time running commands.

Tools: Read, Grep, Glob, Bash

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
