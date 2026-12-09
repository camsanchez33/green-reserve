---
type: agent
role: Worker · lookups
model: haiku
effort: low
tags: ["agent", "agent/worker"]
generated: true
---
# scout

Worker · lookups · model `haiku` · effort `low` · defined in `.claude/agents/scout.md`

Reports to: whoever dispatched it (a leg lead or Build) · Roster: [[Agents]]

## What it does

Cheap, fast, read-only lookups for the overseer — "where is X handled", "which files write model Y", "what does route Z check". Returns file:line references and short facts, never opinions or fixes. Use instead of reading many files in the main thread when only the answer is needed.

Tools: Read, Grep, Glob, Bash

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
