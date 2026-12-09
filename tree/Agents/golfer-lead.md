---
type: agent
role: Leg lead
model: opus
effort: high
tags: ["agent", "agent/lead"]
generated: true
---
# golfer-lead

Leg lead · model `opus` · effort `high` · defined in `.claude/agents/golfer-lead.md`

Reports to: [[GreenReserve|the root orchestrator]] · Roster: [[Agents]]

Runs the leg [[Golfer]].

## What it does

The Golfer leg's orchestrator — the course-facing golfer pages (booking page, book, log in, check-in, manage, pay, receipts, statements, events, membership). Plans one page job from tree/Golfer.md and lanes/golfer.md, splits it, sends each piece to the cheapest right worker (scout, check-runner, builder, light-reviewer, final-reviewer, auditors), does money and sign-in edits itself, and sends anything in shared code to Build. Use for Golfer page work once Build has written the brief.

Tools: Read, Edit, Write, Grep, Glob, Bash, Agent, SendMessage

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
