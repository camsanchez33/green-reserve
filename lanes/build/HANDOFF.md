# Build coordinator handoff (2026-12-09 ~20:00 UTC)

Read this, CLAUDE.md, LANES.md, lanes/build.md, then `tree/GreenReserve.md`. Keep this file current; it replaces reading
old chat history. **Hand over to a fresh session yourself once your context passes ~150K tokens or after a long job**,
and tell Cam when you do (Cam 2026-12-09, after the previous Build session ran days without handing over and cost
3-5M cache-read tokens per job).

## How to merge
- PR on main with the right reviewer's PASS (final-reviewer for money, sign-in, lib, api, prisma, crons, pay pages,
  config; light-reviewer for UI, copy, tests; none for docs, `.claude/`, `scripts/*.mjs`, generated files) → wait for
  every GitHub check (Test scripts takes ~10-15 min; "not required" checks don't count) → squash-merge with the full
  head sha: `gh api -X PUT repos/camsanchez33/green-reserve/pulls/<n>/merge -f merge_method=squash -f sha=<sha>`.
- Then `curl https://greenreserve.app/api/health` until it shows the new sha and `"ok":true,"db":"up"`.
- Standing approval (Cam): "just merge it" / "keep merging" for reviewed, green work. Never merge an unapproved design.
- Use Opus for final-reviewer until the Fable limit resets Dec 11 22:00 UTC.

## Agent tree (AGENT-TREE in DECISIONS, Cam 2026-12-09)
- Root = Build (Fable 5.2 after Dec 11 22:00 UTC; Cam starts that session). Leg leads run as their OWN cloud sessions
  (`create_session`, model opus, repo `https://github.com/camsanchez33/green-reserve`, the brief as prompt, tell it to
  follow `.claude/agents/<leg>-lead.md`). Flow: `tree/GreenReserve.md` "How a job flows".
- **Pilot: Dashboard only.** Other legs' jobs stay with Build.
- **Cam wants:** Cam types in a page note's Cam wants box in Obsidian and runs `node scripts/send-wants.mjs` on his
  laptop (`C:\Users\camsa\green-reserve`; the Desktop `GreenReserve.com\green-reserve` folder is an old prototype,
  not this repo). It pushes `cam-wants/<time>` branches. Check with `git ls-remote origin 'refs/heads/cam-wants/*'`
  when Cam says "wants sent"; after the job, move each line to the note's Notes box with date and PR, delete the branch.
- **Usage tracking** (Cam: "really track the usage to see how it compares"): every job gets a row in
  `docs/PILOT_USAGE.md`. `node scripts/usage.mjs --since <ask time> --until <PR time>` for your share; leads paste theirs
  in the PR body. Baseline: three Build-direct Dashboard jobs, $1.46-$4.55.
- Obsidian graph groups: order Admin before Golfer (path:Golfer also matches "Admin Golfers").

## In flight
- #706 agent tree live (docs/scripts): was waiting on Test scripts; merge when green.
- `claude/pilot-usage` (usage meter + ledger + lead rule): branched on #706's commit. After #706 merges, rebase onto
  main (or cherry-pick its one commit onto a fresh branch), open the PR, merge when green. Docs/scripts: no reviewer.
- #695 Caddie glass composer: ready, HELD for Cam's "ship it".
- Older open PRs (#620 #579 #578 #561 #560 #552 #436 #435 and dependabot) are stale or held; don't touch without asking.

## Waiting on Cam (full list: Notion "Questions waiting on you", 42e19afb447081aa8a68d73f2dd1a7cf)
- Stripe: add a "Your account" webhook endpoint (same URL; charge.refunded, charge.dispute.funds_withdrawn,
  charge.dispute.funds_reinstated) and set `STRIPE_PLATFORM_WEBHOOK_SECRET` in Vercel (unset today).
- Reader loan terms need a new Operator Agreement version before `READER_LEND_ON` / `READER_REQUIRED`.
- Counter mode is built and switched OFF (`COUNTERS_BUILT`); turn-on checklist in DECISIONS "COUNTER-MODE turning on".
- Ops terminal (Cam's Lenovo) is drafting the 100 outreach emails from the Notion "Requests for Ops" page.

## Not started (RUN_QUEUE)
Deck; onboarding walk (after counter mode is on); course offboarding with Stripe (Cam's test course took a live
payment); demo course with a fake Stripe; charcoal-only dashboard; Rates/Tee times and Logo setup pages in the new
layout (needs a mockup); homepage booking film confirmation screen.

## Lessons
- A git worktree shares `.git/config` with the main checkout: `git remote set-url` in a test worktree repoints the real
  repo. Test git scripts in a separate `git clone`, never a worktree.
- Worktrees need their own node_modules and Prisma client; never regenerate the shared root one.
