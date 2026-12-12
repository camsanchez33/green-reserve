# The GreenReserve agent system

Three layers. Each has exactly one job, and the boundaries between them are the
whole design.

```
CLAUDE.md            the facts        what is true about this codebase
.claude/commands/    the rituals      main-thread work that writes and commits
.claude/agents/      the judgments    investigations and scoped builders, run in parallel
```

## The one rule

**Agents and commands carry behavior. They never carry facts.**

A fact is anything that could change without anyone thinking about this folder: a
color token, a route path, a model name, a session TTL, a banned class. Facts live in
`CLAUDE.md`, the `*_SPEC.md` files, and `docs/CODEMAP.md`. Every agent's first action
is to *read* the fact it needs, not recall it.

Behavior is how to work: what order to check things in, what counts as evidence, when
to stop, what to report and in what shape. That's what belongs in these files, because
it doesn't rot.

This rule is not theoretical. The previous command files hardcoded `emerald-600`,
`bg-gray-950` and `font-black` as the house style. Five weeks later all three were on
the BANNED list in `docs/DECISIONS.md`, and `/gr-build` was actively instructing Claude to
violate the project's own design system. Copies rot. Pointers don't.

## The roster (WORKFLOW-2, Cam 2026-12-12)

Cam's main session thinks, walks the app and decides; it delegates by task type to the
in-session agents below. A subagent cannot ask Cam, so every question comes back in its
report and the main session asks him. Models are pinned in each file's frontmatter; the
main session overrides only where the table says.

### Commands — main thread, can write

| Command | Purpose |
|---|---|
| `/gr-run <item>` | The main session builds one item itself (the usual path is an issue → `builder`). |
| `/gr-review <item>` | A wide audit: fan the auditors out over a run's diff and collate. Never fixes. |
| `/gr-debug <bug>` | Fix one bug, smallest change, nothing else; issue → branch → `reviewer` → PR. |
| `/gr-next` | Read the status board, recommend one next item, wait for Cam's pick. (Reads `STATUS.md`, built from `RUN_QUEUE.md`; that queue is moving into GitHub issues in a separate step.) |

### Agents — own context window

| Agent | Job | Model · effort |
|---|---|---|
| `lookup` | Where is X, who calls/writes Y — facts with `path:line`; absence claims name their searches | Sonnet · low |
| `builder` | Builds one GitHub issue in its own worktree on `fix/<issue>-<slug>`, opens a draft PR held for Cam | Sonnet · medium; **Opus · high** when the issue touches bookings, payments, sign-in, migrations or schema |
| `reviewer` | Every PR before Cam sees it: given only the issue and the diff; checks every caller and the done criteria; BLOCK or PASS. Batch mode for a walkthrough's PRs | Opus · high; **Fable** for money, sign-in, migrations or schema |
| `security` | Auth, tenant isolation, payments, webhooks, secrets, data exposure | Opus · high |
| `ui-final` | Big UI changes only: approved mockup, lane spec, Look rules, accessibility, phone width | Fable · high |
| `design-auditor`, `admin-ux-auditor`, `spec-conformance` | Optional narrow checks the reviewer may suggest | Sonnet |

Only `builder` can edit. That's deliberate: an agent that fixes what it just judged is
how unreviewed changes ship. The reviewer is never the agent that wrote the change.

## Two rules every agent shares

**Evidence.** No finding from a grep hit alone. Open the file, read the context,
confirm it's live code. This project has burned build runs on confident findings that
evaporated on inspection — a false positive costs more than a miss.

**`UNVERIFIED` is a valid answer.** Anything that can't be judged from code — visual,
timing, live-data, third-party — comes back as a named manual check, not a guess
promoted to a verdict.

## When to add another agent

Only when the answer to all three is yes:

1. Is this a judgment CI genuinely cannot make? Migrations, perf budgets and type
   safety already have deterministic gates (`schema-check.yml`, `perf-audit.yml`,
   `typecheck.yml`). An agent that duplicates a CI check is strictly worse than the
   check — non-deterministic, no red X, no history.
2. Does it need its own context window, or is it two greps inside an existing agent?
3. Is its `description` narrow enough to dispatch correctly? Claude Code picks
   subagents by description. A broad one gets picked for everything and does every
   job badly.

## Maintenance

These files are read by every run, so drift in them is expensive. Re-read this folder
whenever the **BANNED** list, the **session policy** table, or the
**no-silent-failures** rule in `docs/DECISIONS.md` changes — those are the three sections the
agents lean on hardest. If an agent restates something instead of reading it, that's
the bug.

## Retired (WORKFLOW-2, 2026-12-12)

The batch layer (`/gr-batch`, `reskin-worker`), the leg leads (`admin-lead`, `dashboard-lead`,
`golfer-lead`, `homepage-lead`), `scout`, `check-runner`, `light-reviewer`, `final-reviewer` and
`security-auditor` are gone; their jobs are in the table above. `scripts/batch-plan.mjs` and
`scripts/reskin-guard.mjs` remain but no agent dispatches them.
