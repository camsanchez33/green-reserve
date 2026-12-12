# Current state (2026-12-12, WORKFLOW-2)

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

## Still to do from the switch
- Move `RUN_QUEUE.md` and the queue in `lanes/build.md` into GitHub issues (a separate step; not done yet). Until then
  `/gr-next` still reads `STATUS.md` built from `RUN_QUEUE.md`.
- If the old hourly scheduled check (trig_017kzQzZtoajeFyiy8MPYpyF) still exists, delete it.
- Open PRs held for Cam as of 2026-12-11 (check `gh pr list` for the current state): #717 legal versions, #716 Rates and
  Logo setup mockups, #727 OUTREACH-LOCK, #695 Caddie glass composer.

## Lessons kept
- A git worktree shares `.git/config` with the main checkout: `git remote set-url` in a worktree repoints the real
  repo. Test git scripts in a separate `git clone`, never a worktree.
- Worktrees need their own `node_modules` and Prisma client (`npm ci`, `npx prisma generate`); never regenerate the
  shared root one.
- After a merge to main, `/api/health` must return `{"ok":true,"db":"up"}` with the new sha.
