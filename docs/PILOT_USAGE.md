# Agent-tree pilot: usage per job

Cam 2026-12-09: "i want you to really track the usage to see how it compares." The Dashboard pilot (AGENT-TREE in
`docs/DECISIONS.md`) runs Dashboard jobs through the dashboard lead in its own session. Every job, piloted or not,
gets one row here so the two ways of working can be compared on the same terms.

## How each row is measured
- **Cost** is `node scripts/usage.mjs` (every model and every sub-agent, priced at API list prices so jobs compare like
  for like; the subscription bills differently). Window: from Cam's ask to the PR being opened.
- **Lead jobs count twice:** the lead's own session (the lead runs `node scripts/usage.mjs` at the end and puts the table
  in its PR body and its message to Build) **plus** the root's share (Build runs the script over the window it spent
  writing the brief and checking the result). A lead job is only cheaper if the two together are.
- **Quality:** review rounds (how many BLOCKs before PASS), and Cam corrections (times Cam had to come back on the same
  job after it shipped). A cheaper job with more corrections is not a win.

## What the baseline already shows
Build's own Dashboard jobs cost $1.50 to $4.50 each. Most of it is Build re-reading its own long conversation on every
step (3 to 5 million cache-read tokens per job), not the work itself; a job after a long idle gap also pays to rebuild
that cache (#695: $3.30 of its $4.55). A lead session starts with a small context, so this is where it should win. It
can lose on small jobs, where the brief, the start-up reading and the hand-back cost more than the edit.

## Jobs
| Date | Job | PR | Who ran it | Minutes | API-price $ | Of which top-tier model | Review rounds | Cam corrections | Notes |
|---|---|---|---|---|---|---|---|---|---|
| 2026-12-08 | Caddie reactions | #689 | Build direct | 28 | 1.46 | 0.99 (Opus, Build) | 1 | 0 | builder (Sonnet) did the edit |
| 2026-12-08 | Caddie reply formatting | #690 | Build direct | 19 | 3.79 | 3.37 (Opus) | 1 | 1 (trailing-space fix later) | window overlaps an Opus helper on another job, so this is high |
| 2026-12-08 | Caddie glass message box | #695 | Build direct | 41 | 4.55 | 4.19 (Opus, Build) | 1 | 1 (white box, then glass) | $3.30 was a cold cache after 8 h idle |
| 2026-12-11 | Security checker server side | #709 | Build worker session (Opus) | 22 | 12.38 | 12.38 (Opus: main 8.83, final-reviewer 2.47, security-auditor 1.07) | 2 (final-reviewer BLOCK then PASS) | 0 | sign-in, cron and schema; Build share (brief, merge) not metered |
| 2026-12-11 | Overnight batch (#710-#740, ~25 PRs) | many | Build worker sessions (Opus) | ~720 | not totalled | all Opus | 1-4 per PR | 0 so far | per-PR usage lines are in each PR body; Fable was at its limit all night |
