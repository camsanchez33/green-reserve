---
type: roster
owner: build
tags: [agents]
---
# Agents

The agent roster as a tree. Models are fixed in `.claude/agents/*.md`; the generated table below is read from those files. From [[GreenReserve]].

## The tree
- **Root orchestrator** — the main Build session on Claude Fable 5.2 (`claude-fable-5-2`). A session model, not a sub-agent. Plans, splits work across the legs, owns the trunk ([[Build]]), decides merges, holds Cam's decisions. See [[GreenReserve]].
  - **Leg leads (Opus)** — one per leg; each plans its page work and sends pieces to the cheapest right worker. They never touch shared code.
    - [[golfer-lead]] → [[Golfer]]
    - [[dashboard-lead]] → [[Dashboard]]
    - [[admin-lead]] → [[Admin]]
    - [[homepage-lead]] → [[Homepage]]
      - **Workers**, called by a lead or by Build:
        - Lookups: [[scout]] (Haiku)
        - Checks before review: [[check-runner]] (Haiku)
        - Mechanical edits from an exact plan: [[builder]] (Sonnet); [[reskin-worker]] (Opus, only through `/gr-batch`)
        - Mockups from the live code: `general-purpose` with `model: "sonnet"` (no file of its own)
      - **Reviewers** ([[Reviewers]]): [[light-reviewer]] (Sonnet) for UI, copy, tests; [[final-reviewer]] (Fable) for money, sign-in, shared code
      - **Auditors** (read-only): [[security-auditor]] (Opus), [[design-auditor]], [[admin-ux-auditor]], [[spec-conformance]] (Sonnet)

Money, sign-in, schema, tenant isolation and charging crons are never handed to a cheaper model: the lead or Build does them itself.

Each page note's "Who does the work" section says which of these acts on that page.

## Roster
<!-- generated -->
| Agent | Role | Model | Effort |
|---|---|---|---|
| [[admin-lead]] | Leg lead | opus | high |
| [[admin-ux-auditor]] | Auditor | sonnet | low |
| [[builder]] | Worker · edits | sonnet | medium |
| [[check-runner]] | Worker · checks | haiku | low |
| [[dashboard-lead]] | Leg lead | opus | high |
| [[design-auditor]] | Auditor | sonnet | low |
| [[final-reviewer]] | Reviewer | fable | high |
| [[golfer-lead]] | Leg lead | opus | high |
| [[homepage-lead]] | Leg lead | opus | high |
| [[light-reviewer]] | Reviewer | sonnet | medium |
| [[reskin-worker]] | Worker · edits (/gr-batch only) | opus | medium |
| [[scout]] | Worker · lookups | haiku | low |
| [[security-auditor]] | Auditor | opus | high |
| [[spec-conformance]] | Auditor | sonnet | medium |
<!-- /generated -->
