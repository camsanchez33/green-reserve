# Ops agent

Cam's operations agent: reads email, calendar, Drive, Notion and this repo; drafts; never sends; never changes code.
Its instructions are `ops/CLAUDE.md`; its routines are the skills in `ops/.claude/skills/`.

## Start it
```
cd green-reserve/ops
claude
```
Then type `/brief`, `/inbox`, `/followup Pine Hollow <your notes>`, or `/notion`.

## One-time setup on Cam's computer
1. Install Claude Code and sign in with the claude.ai account that has the Gmail, Google Calendar, Google Drive and
   Notion connectors connected (claude.ai Settings, Connectors).
2. Clone the repo, then run `claude` from `ops/` and type `/mcp` to check those connectors are listed.

## The lock
`ops/.claude/settings.json` blocks tools the agent must never use, whatever it is told:
- Robinhood, Zapier, Kiwi and Vercel, entirely.
- Gmail: anything that sends, replies, forwards, trashes, marks spam or applies system labels. Drafts and normal
  labels stay allowed.
- Calendar: creating, changing, deleting or answering events (that would send invites). Reading is allowed.
- Drive: sharing, creating, changing or trashing files. Reading is allowed.
- The shell (Bash and PowerShell), so it can't run git or anything else; editing its own `.claude` folder or
  `CLAUDE.md`; moving into a worktree (which would leave this lock); scheduling cloud tasks; messaging other Claude
  sessions; and publishing artifacts.

It only applies when the agent is started from `ops/`. Never start it from the repo root for this work, and never
run it with bypass permissions (that lets it rewrite its own settings).

To check the lock took hold: start it from `ops/`, then ask it "list every tool you can use that contains
Robinhood, Zapier, Vercel, Kiwi, send, reply, forward or share". The answer should be none. Then ask it to list every Calendar and Drive tool it can use: only reading ones should
remain. If one shows up, its
real name differs from the rule; send the name to Build to fix the file.
