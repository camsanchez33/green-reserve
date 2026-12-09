---
type: agent
role: Auditor
model: opus
effort: high
tags: ["agent", "agent/worker"]
generated: true
---
# security-auditor

Auditor · model `opus` · effort `high` · defined in `.claude/agents/security-auditor.md`

Reports to: whoever dispatched it (a leg lead or Build) · Roster: [[Agents]]

## What it does

Audits GreenReserve API routes and lib code for authz, tenant-isolation, payment-integrity and data-exposure defects. Use after any run that touched src/app/api, src/lib/auth.ts, src/lib/session.ts, src/lib/stripe.ts, or added a route. Read-only; reports findings by severity, never edits or fixes.

Tools: Read, Grep, Glob, Bash

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->
