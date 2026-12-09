---
type: agent
role: Leg lead
model: opus
effort: high
tags: ["agent", "agent/lead"]
generated: true
---
# admin-lead

Leg lead · model `opus` · effort `high` · defined in `.claude/agents/admin-lead.md`

Reports to: [[GreenReserve|the root orchestrator]] · Roster: [[Agents]]

Runs the leg [[Admin]].

## What it does

The Admin leg's orchestrator — GreenReserve's own back office under /admin. Plans one page job from tree/Admin.md and lanes/admin.md, splits it, sends each piece to the cheapest right worker (scout, check-runner, builder, light-reviewer, final-reviewer, auditors), does money and sign-in edits itself, and sends anything in shared code to Build. Use for Admin page work once Build has written the brief.

Tools: Read, Edit, Write, Grep, Glob, Bash, Agent, SendMessage

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
