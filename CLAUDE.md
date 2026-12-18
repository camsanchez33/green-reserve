# GreenReserve — Claude Code Context

This file is loaded into EVERY session and every helper agent, so it holds only what all of them need. Keep it short (Cam 2026-11-14): a new rule goes here only if every session must know it; everything else goes in `docs/DECISIONS.md` (the full decision history, verbatim, by ID and date) or in a lane file under `lanes/`.

## What this is
GreenReserve is a golf tee sheet platform: courses list for free, golfers book online. Revenue is a $1.50/player booking fee paid by the golfer; courses keep 100% of green fees; membership dues paid through us carry a 1% fee. Live at https://greenreserve.app. Launch: Thanksgiving (Nov 26 2026); outreach starts Mon Nov 30 (`LAUNCH_PLAN_SPEC.md`).

**Stack:** Next.js 15 (App Router), TypeScript, Prisma on Postgres (Neon), Stripe Connect (Express, direct charges on the course's account), Resend (email), Twilio (SMS), Vercel.

## How work runs (WORKFLOW-2, Cam 2026-12-12)
Cam's main session is where he thinks, walks through the app and decides. It delegates by task type to in-session subagents; a subagent can't ask Cam, so its questions come back in its report and the main session asks him. Each walkthrough fix: GitHub issue first → `builder` on its own `fix/<issue>-<slug>` branch in a worktree → `reviewer` (+ `security` / `ui-final` when relevant) → PR with the Vercel preview link to Cam → merge only on Cam's yes (the PR closes its issue) → when a walkthrough's fixes are all merged, a re-walk checklist. Nothing sends email, merges to main, deploys to production, touches money or deletes data without Cam's yes. GitHub issues are the to-do list (labels `walkthrough`, `needs-cam`, `queued`, plus an area: `dashboard`, `admin`, `golfer`, `homepage`, `build`). Notion keeps company, call and meeting notes and Cam's Questions page; no repo content goes to Notion. `lanes/<area>.md` stay as each page area's spec and approved decisions; before changing behaviour in an area, grep `docs/DECISIONS.md` for it. The whole operating plan (Cam's phases 1-6, what is done, every workflow decision) is `docs/OPERATIONS_PLAN.md`; open work is `lanes/build/HANDOFF.md`.

| Task | Agent | Model · effort |
|---|---|---|
| Think, plan, decide, talk to Cam | main session | session model |
| Lookups: where is X, who calls or writes Y | `lookup` | Sonnet · low |
| Build one issue | `builder` | Sonnet · medium; Opus · high for bookings, payments, sign-in, migrations, schema |
| Review every PR (batch mode per walkthrough) | `reviewer` | Opus · high; Fable for money, sign-in, migrations, schema |
| Auth, tenant isolation, payments, webhooks, secrets | `security` | Opus · high |
| Big UI changes against the approved mockup | `ui-final` | Fable · high |

## Where things are
`docs/CODEMAP.md` (and `docs/codemap.json`) maps every route with its auth, every lib with its exports and importers, every model with its writers. It is generated, not committed: a SessionStart hook runs `node scripts/codemap.mjs`, but a copy on disk can be stale, so run it again before relying on the map after code changes (it takes ~2 s). Read the map before grepping or opening files.

## Rules that never bend
- **Money and sign-in.** Admin never charges, retries, refunds or cancels a golfer's booking; the course is the seller. Every dollar that moves goes through `recordMove()` (`src/lib/money-ledger.ts`). Deferred payments: card saved at booking only when the course's policy can charge it; charged at check-in. Cash goes through the register (`settleAtCounter` skips `performCheckIn()`, so anything every check-in needs must cover it). Never delegate money, auth, tenant isolation, charging crons or schema to a cheaper model.
- **Every staff route** gates with `requirePermission(session, key)`; every admin route with its role check plus `areaGate(session, '<area>')`. The client only hides. A test course never counts in platform numbers (spread `REAL_COURSE` / `ON_REAL_COURSE`). A new model goes in `WIPED_TABLES` or `KEPT_TABLES`.
- **Every sign-in or second-factor path** writes `securityEvent()`. No sign-in reveals whether an email has an account.
- **Schema:** real Prisma migrations only, additive (new tables, nullable or defaulted columns), tested from scratch on a local Postgres; never `db push`, `migrate reset` or direct writes on prod. A backfill needs Cam. Merging to main runs `migrate deploy` on prod; after it, `/api/health` must return `{"ok":true,"db":"up"}`.
- **Never fire-and-forget in a route** (await it or use `after()`); send email only through `getResend()`; addresses only from `src/lib/contact.ts`; texts only to numbers that agreed (`sendSms()`). Golfer-facing policy wording only from `describePolicy()`. A new cron uses `cronRoute()` and goes in `vercel.json`.
- **Build validation:** TypeScript errors don't fail the Vercel build, only SWC parse errors do. Before pushing: `npx tsc --noEmit` and `node scripts/parse-check.js <files>` (the edit hook covers Edit/Write, not Bash edits).
- **Review before any PR goes to Cam** (the builder opens it as a draft), by an agent that didn't write it: `reviewer` on every code PR, run with model fable when it touches money, sign-in, migrations or schema; plus `security` on anything touching auth, payments or webhooks; none for docs or generated files. BLOCK → fix → re-review.
- **Commits and PRs:** never push to main; one PR per issue (`Closes #<n>`); PRs are held for Cam and merged only on his yes. Commit doc edits (`*.md`, `lanes/`, `company/`, `.claude/`, `scripts/*.mjs`, `legal/`) as "queue/spec update", but never edit a published agreement file under `legal/` (its hash is the signature record; add a new version); never discard code you didn't write; ask.
- **Never** paste secrets or customer data anywhere (chat, specs, Control Room). `AUDIT_MASTER.md` is gitignored and private.

## Look (every page)
Course dashboard: charcoal glass only (CHARCOAL-ONLY, Cam 2026-12-11; the Light look and LIGHT-PARITY are retired). Admin: dark green glass only. Fonts: EB Garamond for headlines only, Libre Franklin for everything else. Colour only where it means something: green paid/good, amber soon/close, red problem/unpaid, blue rain. No subheadings above headings, one Filter button instead of chip rows, search bars without placeholder words, `<StatusDot>` not pills, no emojis or decorative icons, no gradients behind pages, no `rounded-xl/2xl/3xl`, `font-black`, `tracking-widest`. Pages and tokens: `lanes/<area>.md` and `docs/DECISIONS.md` → "Design system".

## Session policy (per surface)

| Surface | Cookie | JWT TTL | Renewal |
|---------|--------|---------|---------|
| Admin employees (viewer/support/manager) | `admin_session` | 12h absolute | None — re-authenticate after 12h |
| Admin owner | `gr_owner` → an `OwnerSession` row | 4h absolute | None — signs in only at `/admin/cam` (inside the admin app; `/cam` redirects there) (password → approved device → second factor); `/admin/login` refuses the owner |
| Operator/staff dashboard | `gr_operator` | 7 days sliding | Reissued when >50% elapsed |
| Operator/staff dashboard on a paired counter tablet (#794) | `gr_operator` bound to the tablet's `gr_counter_device` | 7 min 30 s from the last touch, 12h cap | Only the page's activity ping while someone touches the screen; idle → PIN pad (`src/lib/paired-login.ts`) |
| Golfer | none (retired Cam 2026-11-18) | — | No GreenReserve golfer sign-in; guests manage a booking by its emailed link |
| Member (per-course) | `gr_member` | 7 days absolute (R-AUTH-009, Cam 2026-10-26) | None |

## Known gotchas
Large tool writes can truncate (check line count and parse). Use Python, not `sed -i`, for edits on these files. JSX: no multi-line `? [...]` ternaries; a parse error usually means a missing `</div>` earlier. Do NOT run `scripts/route-inventory.ts`.

## People and preferences
Cam is the founder and the only one who approves. Concise, direct answers in plain words; challenge ideas instead of agreeing; no bullet lists in conversation; no emojis.
