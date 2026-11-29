# Build coordinator handoff (2026-11-29)

Read this, CLAUDE.md, LANES.md, lanes/build.md. Keep this file current; it replaces reading old chat history.

## How to merge
- `gh api repos/camsanchez33/green-reserve/pulls?state=open` → for each PR on main whose body records a final-reviewer PASS (or light-reviewer for UI-only, none for docs): wait for GitHub checks green (Vercel preview red is a known setup issue, ignore), then squash-merge with the full head sha. Stacked PRs: retarget to main after the parent merges; conflicts → a small worker merges origin/main in (no rebase).
- After a merge with a migration: `curl https://greenreserve.app/api/health` must say `"ok":true,"db":"up"`.
- Standing approval (Cam): merge approved work when green. Never merge unapproved designs.

## Usage rules (Cam 2026-11-26: usage too high)
- At most 4 worker sessions at once. Queue the rest.
- Opus only for money, sign-in, tenant isolation, crons, schema, security. Sonnet for UI-only, docs, mockups, conflict merges, screenshot captures.
- No forks from a long coordinator chat (a fork copies the whole chat). Use a fresh session or a subagent with a tight brief.
- Briefs point to files instead of pasting history. Workers report only the PR number and a one-line verdict.

## In flight (2026-11-29)
- Merged since Nov 26: the Nov 26 list plus #558 #537 #548 #559 #557 #551 (confirm each in `gh pr list`), #566 (admin charcoal look), #567 (Apple Pay / Google Pay code), #568 (marketing site), #573 #574 #575 #576 (hero, short copy, feature films), #577 (signature moments).
- Open and waiting: #571 (UI consistency sweep, dashboard) and #572 (same, admin): replace Phase 2 and follow UI-KIT-RULE; look only, no layout change.
- Closed as superseded: #570 (Phase 2 as first built: rejected for changing layout).
- #552 homepage bot: HELD until after outreach starts (Cam).
- UI kit rule: UI-KIT-RULE in DECISIONS (look only, layout stays). Reference mockup `lanes/build/ui-kit-v4-mockup.html`.
- Apple Pay: domain registered and Active; real-iPhone check pending; if no button, `scripts/payment-domains.ts --apply --connected`.
- Events fee stays off; PayPal not possible with Stripe direct charges (US).
- #435/#436 are stale branches ~1500 commits off main: left alone. Dependabot (#218 #219 #291 #292 #417): hold until after launch.
- Other sessions push to the UI style and golfer branches too; fetch before merging main into a branch, or two workers race.

## Waiting on Cam (before outreach, Mon Nov 30)
- Paste the final Twilio opt-in copy (from #544) into the Twilio console and refresh the opt-in screenshot.
- Mailing address (PO box / virtual mailbox) for the outreach footer; outreach won't send until it is set.
- Resend any owner setup link sent Nov 19-26 (#551 is merged).
- Lawyer questions in the legal corrections doc, including the "$0" Pricing line and the fee text inside product screenshots.
- CLAUDE.md still says "Admin: dark green glass only"; ADMIN-LOOK-2 (admin uses the charcoal look) supersedes it. Cam to approve the edit; Build has not touched CLAUDE.md.
- Note: SHOP-FEE-1 may still say terms 2026-11-16; Terms are 2026-11-29 and the shop-fee terms 2026-12-01 (see TERMS-VERSIONS-2026-11-29).
- Real-iPhone check of Apple Pay.
- Run "Before launch: clear test data" (admin, Systems): overdue.
- Vercel previews: untick Preview on DATABASE_URL, DIRECT_URL, Resend and Twilio keys FIRST, then add a new JWT_SECRET for Preview only.
- Confirm ANTHROPIC_API_KEY is set in Vercel production with a spend limit.
- company/ORGANIZATION.md: LLC + EIN + bank, accounts on admin@greenreserve.app, accountant call.

## Decided recently (see docs/DECISIONS.md for the full record)
Per-course log-in only (no GreenReserve golfer accounts); residents log in; Join online retired; guest passes off; alerts with separate text consent; emails Look C (Letter), golfer emails from the course via noreply@, short links on greenreserve.app; homepage Hero A + seven feature pages + Cal.com + Contact us; Dark = glass, Light = solid. Since Nov 26: UI-KIT-RULE (look only, layout stays), admin charcoal look, signature moments, new marketing site with feature films, wallet pay code (see DECISIONS).
