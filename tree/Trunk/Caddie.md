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
- `src/lib/admin-ask-links.ts`
- `src/lib/admin-ask.ts`
- `src/lib/assistant/admin.ts`
- `src/lib/assistant/brief.ts`
- `src/lib/assistant/caps.ts`
- `src/lib/assistant/golfer.ts`
- `src/lib/assistant/prompt.ts`
- `src/lib/assistant/save.ts`
- `src/lib/assistant/settings.ts`
- `src/lib/assistant/switches.ts`
- `src/lib/birdie/access.ts`
- `src/lib/birdie/ask.ts`
- `src/lib/birdie/course-context.ts`
- `src/lib/birdie/guardrails.ts`
- `src/lib/birdie/knowledge-operator.ts`
- `src/lib/birdie/proposal-types.ts`
- `src/lib/birdie/proposals.ts`
- `src/lib/birdie/tools.ts`
- `src/lib/caddie-accept.ts`
- `src/lib/caddie-guard.ts`
- `src/lib/caddie-help.ts`
- `src/lib/caddie-links.ts`
- `src/lib/caddie-login.ts`
- `src/lib/caddie-tools.ts`
- `src/lib/caddie-words.ts`
- `src/lib/caddie.ts`
- `src/lib/shop-ai-import.ts`
- `src/lib/support-agent-guard.ts`
- `src/lib/support-agent.ts`
<!-- /generated -->
