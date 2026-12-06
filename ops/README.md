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
