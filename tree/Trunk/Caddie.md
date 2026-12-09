---
type: trunk
owner: build
model: fable
tags: [trunk]
---
# Caddie

The in-product assistants: the course's assistant ("Caddie", `src/lib/caddie*.ts`, `src/lib/assistant/`), Birdie (`src/lib/birdie/`), admin Ask, and the owner-only read-only support agent (SUPPORT-AGENT). Part of [[Build]].

- An assistant never moves money or signs anyone in; it points to the page that does.
- Course data it answers from is tenant-scoped ([[Sign-in]]).

## Libs in this system
<!-- generated -->
| Lib | Lines | Imported by |
|---|---|---|
| `src/lib/admin-ask-links.ts` | 15 | 1 |
| `src/lib/admin-ask.ts` | 168 | 3 |
| `src/lib/assistant/admin.ts` | 78 | 1 |
| `src/lib/assistant/brief.ts` | 301 | 7 |
| `src/lib/assistant/caps.ts` | 59 | 6 |
| `src/lib/assistant/golfer.ts` | 110 | 1 |
| `src/lib/assistant/prompt.ts` | 67 | 5 |
| `src/lib/assistant/save.ts` | 74 | 3 |
| `src/lib/assistant/settings.ts` | 132 | 9 |
| `src/lib/assistant/switches.ts` | 26 | 4 |
| `src/lib/birdie/access.ts` | 71 | 1 |
| `src/lib/birdie/ask.ts` | 33 | 6 |
| `src/lib/birdie/course-context.ts` | 75 | 0 |
| `src/lib/birdie/guardrails.ts` | 68 | 7 |
| `src/lib/birdie/knowledge-operator.ts` | 81 | 3 |
| `src/lib/birdie/proposal-types.ts` | 67 | 7 |
| `src/lib/birdie/proposals.ts` | 467 | 2 |
| `src/lib/birdie/tools.ts` | 458 | 3 |
| `src/lib/caddie-accept.ts` | 31 | 3 |
| `src/lib/caddie-guard.ts` | 93 | 2 |
| `src/lib/caddie-help.ts` | 73 | 1 |
| `src/lib/caddie-links.ts` | 27 | 1 |
| `src/lib/caddie-login.ts` | 33 | 3 |
| `src/lib/caddie-tools.ts` | 348 | 2 |
| `src/lib/caddie-words.ts` | 5 | 2 |
| `src/lib/caddie.ts` | 645 | 5 |
| `src/lib/shop-ai-import.ts` | 108 | 1 |
| `src/lib/support-agent-guard.ts` | 272 | 2 |
| `src/lib/support-agent.ts` | 371 | 2 |
<!-- /generated -->
