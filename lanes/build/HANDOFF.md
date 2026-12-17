# Current state (2026-12-17, WORKFLOW-2)

The Build coordinator, lane sessions, leg leads, `tree/Wants.md` and the hourly checks are retired
(`docs/DECISIONS.md` WORKFLOW-2). This file is now a short note on where things stand, not a coordinator handoff.

## How work runs now
Cam's main session thinks, walks the app and decides, and delegates to in-session agents (`.claude/agents/`:
`lookup`, `builder`, `reviewer`, `security`, `ui-final`; table in CLAUDE.md "How work runs"). Each fix: GitHub issue →
`builder` on `fix/<issue>-<slug>` in a worktree → `reviewer` (+ `security` / `ui-final`) → PR with the Vercel preview
to Cam → merge only on Cam's yes → re-walk checklist when a walkthrough's fixes are all merged. Subagent questions come
back to Cam through the main session. Nothing sends email, merges, deploys, touches money or deletes data without Cam's yes.

## Where things are
- To-do list: GitHub issues (labels `walkthrough`, `needs-cam`, `queued`, and `dashboard` / `admin` / `golfer` /
  `homepage` / `build`).
- Page specs and approved decisions: `lanes/<area>.md`; decision history: `docs/DECISIONS.md`.
- Company, call and meeting notes, and Cam's Questions page ("Questions waiting on you"): Notion. No repo content goes
  to Notion.
- `tree/` and `scripts/tree.mjs` / `scripts/send-wants.mjs` are archived, not regenerated.

## Open work (2026-12-17)
- #755 pay link code (issue #750), head de7ae10: all review fixes done (send-cap order, code box after a 429,
  per-link wording, summary card, PR body). Needs one more `reviewer` (fable) + `security` pass, then Cam's yes.
- #754 bill at Save / #756 groups (issue #751): BLOCK from the last batch review. Fix: (1) organizerBillAtSave reads
  pays outside the event lock, so a save racing a recorded check can bill past the total: do the read and amount inside
  createPayLink's event FOR UPDATE (also security MEDIUM); (2) the organizer page says "Still owed" from the list while
  the bill is for players expected: give eventMoney organizerBillHeadcount when the organizer pays (Cam's rule);
  (3) PATCH `update` must call organizerBillAtSave server-side (security MEDIUM), not rely on the browser's second call;
  (4) #756 pairings_auto must lock the event and read players inside the transaction; (5) pairings_clear must only touch
  status 'in'. Reviewer scripts: /tmp/claude-0/s/711665823403/scratchpad/t/ (may be gone). Then reviewer (fable) +
  security + ui-final, then Cam.
- Questions for Cam on #751: should "Plays with" from a public sign-up join a named person's group on one mention, or
  only when both name each other (and never by typed email)? A deposit carries no $1.50/player fee, and a rest sent as
  anything but "balance" carries none: intended?
- #695 Caddie glass composer: merged 2026-12-17 (Cam: "the caddie mockup is good").
- #752 living Caddie ball (Cam's pick: direction 1, keep the mascot, moods for idle/typing/thinking/answering; he asked
  for it "interactive ... with the animations ... like Muse"): NOT built yet. Next: an animated phone mockup artifact
  (mascot PNG inlined) for Cam to approve, then `builder` on #752, `reviewer`, `ui-final`.
- #757 receipts "Fees and taxes" dropdown, 1% reads "Service fee" (Cam): build now that #753 is merged.
- New for Cam's answer 2026-12-17: phone-booked golfers get "a little box that says agree to terms and service before
  they checkout" on the pay link / check-in pay step: needs an issue and a build.
- #747 (duplicate-guard flaky test fix) is open from a suggested-task session; check it.
- Merged 2026-12-17: #753 range bucket fee (fee starts per course on accepting the published 2026-12 agreement version,
  as built; Cam: "it should just be in the agreement automatically"; only buckets sold while the fee is on carry it).
- Phase 2 (branch protection, lint, auto PR review) waits on Cam: he said "not yet". Phases 3-6 of his plan not started.
- RUN_QUEUE.md / lanes/build.md queue still to move into issues.

## Lessons kept
- A git worktree shares `.git/config` with the main checkout: `git remote set-url` in a worktree repoints the real
  repo. Test git scripts in a separate `git clone`, never a worktree.
- Worktrees need their own `node_modules` and Prisma client (`npm ci`, `npx prisma generate`); never regenerate the
  shared root one.
- After a merge to main, `/api/health` must return `{"ok":true,"db":"up"}` with the new sha.
