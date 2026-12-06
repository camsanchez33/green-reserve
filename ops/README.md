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
`ops/.claude/settings.json` blocks tools the agent must never use, whatever it is told: Robinhood, Zapier, Kiwi and
Vercel entirely, and Gmail's send, reply, forward, trash and spam tools (drafts and labels stay allowed), plus git
push/commit and gh. Check it took effect inside the agent with `/permissions`. If a connector's tools show a
different name there, update the names in that file.
