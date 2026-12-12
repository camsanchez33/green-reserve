---
description: Execute one GreenReserve queue item end to end — commit dirty docs, restate the plan, build, validate, push, update the queue.
argument-hint: <queue item or spec phase, e.g. "REVISE A-07" or "ONBOARDING_V2 V13">
---

# GR Run — $ARGUMENTS

This runs in the main thread so Cam can steer mid-run. Under WORKFLOW-2 (CLAUDE.md "How
work runs") the usual path for a fix is a GitHub issue built by the `builder` agent; use
this command when the main session builds a queue item itself. Money, sign-in and
schema work stays on the strongest model.

## 0. Before anything else

`git status`. Apply the **Doc-file commit rule** in `docs/DECISIONS.md` (summarised in CLAUDE.md "Commits and PRs") exactly as written —
it distinguishes doc files (commit, never discard) from everything else. Do this
before reading the queue, because Cowork edits the queue between runs.

If the tree is dirty in a way the rule doesn't cover, stop and ask. Never guess at
discarding work.

## 1. Load context

Read, in this order:

1. `CLAUDE.md` and the area's `lanes/<area>.md` in full, then the sections of `docs/DECISIONS.md` your task touches. Everything you need to know about architecture, the design
   system, build validation, shipping rules and known gotchas lives there. **This
   file is the source of truth — nothing in this command restates it, because a copy
   would rot.**
2. `RUN_QUEUE.md` and `REVISE_QUEUE.md` — find the item named in $ARGUMENTS and read
   its full spec block. If it points at a `*_SPEC.md` phase, read that too.
3. `git log --oneline -10` — know what shipped recently.

## 2. Restate before building

Before touching code, output:

- the item you're running, and the atomic claims you extracted from its spec
- the files you expect to touch
- **whether this item requires a schema change** — if it does, stop here and say so.
  Schema changes follow the migration checklist in `docs/SHIPPING.md` (the
  never-bend rules are in the Shipping section of `docs/DECISIONS.md`) and are run attended,
  never swept into a batch.
- anything in the spec that is ambiguous or that conflicts with current code

Then build. Cam can interrupt at this point, which is the entire reason this step
exists.

## 3. Build

- Read every file fully before editing it. Never edit blind.
- Match the patterns in adjacent code before inventing new ones.
- Design system: obey the design rules (CLAUDE.md "Look", `docs/DECISIONS.md` "Design system"), including its BANNED
  list. If the spec asks for something that section forbids, surface the conflict
  rather than silently picking one.
- Respect the **no-silent-failures rule** on every admin/dashboard action you add.
- Follow the **Known gotchas** section of `docs/DECISIONS.md` for file-writing hazards —
  especially the rules on `sed -i`, large-file truncation, and JSX ternaries.
- Stay inside the spec. Anything the spec did not ask for becomes a new queue item,
  not a bonus commit.

## 4. Validate before committing

- Run the `@babel/parser` SWC-parity check (`node scripts/parse-check.js`) on **every** `.tsx` you
  touched. `ignoreBuildErrors: true` means type errors won't stop a broken deploy —
  parse errors are the only thing that will.
- `npx tsc --noEmit` — CI runs this, so a red type-check is a red PR.
- Confirm the line count of every file you wrote matches what you intended. Truncation
  is silent.

## 5. Ship and record

- Regenerate the generated artifacts, together, because they rot the same way:

  ```bash
  node scripts/codemap.mjs && node scripts/status.mjs && node scripts/status-html.mjs   # the code map is regenerated (never committed)
  ```

  The code map is not committed (it is rebuilt at every session start), so it never conflicts.
- **Review.** Dispatch `reviewer` with the item and the diff (`git diff`) — model
  fable when it touches money, sign-in, migrations or schema — plus `security` for
  auth, payments or webhooks and `ui-final` for a big UI change. BLOCK → fix →
  re-review until PASS. Nothing goes to Cam without a PASS.
- Commit with a message naming the queue item.
- Push your branch and open the PR (never push to main). It merges only on Cam's yes; Vercel deploys `main` on merge.
- Update the item in the queue file: append the commit sha, and **leave the box
  unchecked**. A shipped-but-unreviewed item is not a done item, and a checked box
  is the only signal anyone reads. `/gr-review` checks it off when the review passes.
  Commit that as `queue/spec update`.

## 6. Hand off

Finish with:

- one line per thing you changed
- the parse/type-check results
- **the manual checks Cam must do on the live site** — be specific about URL and what
  to look at
- `Next: /gr-review <this item>` — the box does not get checked until review passes
