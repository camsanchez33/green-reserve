# How GreenReserve runs day to day (Cam 2026-12-12 to 12-17)

The plan Cam set out on 2026-12-12, what is done, and every workflow decision made since. The short rules every session
needs are in CLAUDE.md ("How work runs"); this file holds the whole plan so nothing is lost between sessions.
Decision history: `docs/DECISIONS.md` WORKFLOW-2. Current open work: `lanes/build/HANDOFF.md`.

## How Cam works
- His main session is where he thinks, walks through the app and decides. Default model Sonnet, medium effort
  (`.claude/settings.json`); he switches to Opus, high effort, for booking logic, payments, sign-in, migrations and
  reviews (`/model opus`, `/effort high`).
- Live walkthroughs: Cam calls out fixes as he goes. For each fix: a GitHub issue first, a `builder` subagent on its own
  branch, the `reviewer` and (when it touches sign-in, payments, webhooks or secrets) `security`, then back to Cam with a
  Vercel preview link. When all fixes from a walkthrough are merged, Cam gets a re-walk checklist.
- Nothing sends email, merges to main, deploys to production, touches money or deletes data without Cam's yes. Overnight
  or away, merges happen only when he says so for that stretch ("merge reviewed, green PRs").
- Questions for Cam: asked with the question buttons (AskUserQuestion), in one batch, not scattered. When he is away or
  says "no questions", take the conservative choice, write the question down, and ask the batch when he is back.
- Work runs in cloud sessions (the Claude app / claude.ai/code), which keep going when his laptop is closed. A laptop
  terminal is only for things that need his machine (real tablets, card readers, local runs, his own logins).
- Project threads are fine for build work (Cam 2026-12-17: "an easy way to keep track of everything"). A claude.ai
  project where each task gets its own thread is not the retired lead-session tree: each thread does one task and still
  follows the per-fix flow above (issue, builder, reviewer, preview link, merge only on Cam's yes). Threads don't see
  each other's work, so the reviewer's batch check of a walkthrough's PRs before merge still applies.
- Answers in plain words, no bullet lists in conversation, challenge ideas instead of agreeing.

## The agents (Phase 1, done: #748)
Chosen by what a mistake would cost, not by price (Cam: "save and maximize the plan ... but I don't want to cut back on
effectiveness or the product"). Most cost comes from long main-session context, not reviewer model tier, so keep
sessions short and hand over (update HANDOFF.md) rather than letting one session grow huge.

| Agent | Model · effort | Job |
|---|---|---|
| `lookup` | Sonnet · low, read-only | Where is X, who calls or writes Y. Every claim with file:line; every "not found" names the exact search and folders; caller/writer claims checked against `docs/codemap.json`. |
| `builder` | Sonnet · medium; Opus · high for bookings, payments, sign-in, migrations, schema | Builds one issue in its own worktree on `fix/<issue>-<slug>`, re-checks any lookup fact it relies on, runs the checks, opens a DRAFT PR (`Closes #n`). Edits without per-edit prompts inside its worktree. Never pushes main, merges, sends, or touches prod data. |
| `reviewer` | Opus · high; Fable for money, sign-in, migrations, schema | Sees only the issue and the diff, never the builder's reasoning. Independently finds every caller of what changed, checks the result against the issue's "done looks like", runs the tests. PASS or BLOCK. Batch mode: reviews a walkthrough's PRs together before merge (cross-PR problems only show up together). |
| `security` | Opus · high, read-only | Auth, tenant isolation, payments, webhooks, secrets, data exposure. |
| `ui-final` | Fable · high, read-only | Big UI changes only, against the approved mockup and look rules. |

How lookup mistakes get caught: evidence for every claim; absence claims show the search; the code map cross-check; the
compiler and tests; the reviewer's own independent search; and no build-or-skip decision rests on lookup alone.
A draft PR becomes a real PR (with its preview link to Cam) only after the reviewer passes it.

## Where things are tracked
- GitHub issues are the to-do list. Labels: `walkthrough`, `needs-cam`, `queued`, plus `dashboard`, `admin`, `golfer`,
  `homepage`, `build`. A merged PR closes its issue, so open issues are what is left.
- `docs/DECISIONS.md` is the permanent record of what Cam decided. `lanes/<area>.md` are each area's page specs.
- Notion keeps company, call and meeting notes, Cam's Questions page and (Phase 5) the outreach tracker. No repo
  content, golfer or customer data, or secrets go into Notion.
- Retired: the Build coordinator with cloud lead sessions, the four lead agents, `tree/Wants.md`, the hourly checks and
  the Obsidian `tree/` (archived). Still to do: move the open items of `RUN_QUEUE.md` and the queue in `lanes/build.md`
  into issues, then mark both files archived.

## Phase 2: Guardrails (waiting on Cam's go-ahead; he said "not yet" on 2026-12-13)
1. Branch protection on main (Cam does it in GitHub): Settings, Rules, Rulesets, New branch ruleset named "main",
   Enforcement Active, target the default branch; tick Restrict deletions, Require a pull request before merging
   (0 approvals), Require status checks (TypeScript, Test scripts), Block force pushes.
2. A lint check on every PR, warning-only at first (TypeScript and tests already run on every PR).
3. A GitHub Action that runs an automatic Claude review and security check on every PR (Sonnet normally, Opus when money,
   sign-in or migrations are touched). Needs an `ANTHROPIC_API_KEY` repository secret, a separate key from Vercel's
   (Cam adds it: console.anthropic.com, API Keys, Create Key; then GitHub Settings, Secrets and variables, Actions).

## Phase 3: Safe testing (not started)
- Neon preview branching so every Vercel preview gets its own database; verify previews never reach the production DB.
- Previews never send real email or texts to anyone except Cam.
- A test course and a test golfer with fake data. Find what is left from Cam's live walkthroughs (his own bank, test
  bookings), report what is marked test and what needs cleanup. Delete nothing. (Cam's current test course took a real
  payment; COURSE-OFFBOARD is still undecided.)
- Check the Vercel plan: Hobby does not allow commercial use.

## Phase 4: Reliability before outreach (not started)
- Confirm onboarding emails (sign-up, approval, booking confirmation) really send through Resend.
- Confirm /courses/[slug] shows live courses.
- Bookings save the reservation and a pending-notification record in one transaction; notifications go out from a
  retryable background job, so a failed email or text never loses a booking. (Riskiest item: migration plus booking
  money; Opus builder, Fable reviewer, security; held for Cam.)
- Check Twilio texts only go to golfers who opted in.

## Phase 5: Outreach (not started)
- Outreach emails go from Gmail drafts that Cam sends himself, never Resend (Resend bans cold email). The app's own
  outreach lock (#727) was dropped for that reason.
- Outreach lives in several places today: the Notion Outreach tracker, an artifact, and the app's `/admin/inquiries`
  pipeline (`ops/outreach-tracker.md` does not exist). Proposal to Cam before changing anything: one Notion tracker with
  Course, Contact, Stage (Found, Drafted, Sent, Replied, Demo, Onboarding, Live), Last touch, Next action, Follow-up date.
  Decide what happens to the app's pipeline first.

## Phase 6: Automation (not started; all draft and report only, nothing sends or merges)
Recommendation: Claude scheduled tasks in fresh cloud sessions for anything that reads and reasons (brief, outreach,
prospects, walkthroughs); GitHub Actions for mechanical checks (dependency audit, security scan of main).
- Daily brief: PRs waiting, Vercel errors, outreach replies, what is blocked on Cam.
- Daily outreach: log replies in the Notion tracker, draft responses, draft follow-ups after 5 days with no reply.
- Weekly prospects: find 25 new courses, add them to the tracker, draft first emails.
- Weekly health: dependency vulnerabilities, security scan of main, Stripe, email and text checks, runtime errors.
- Every few days: an automatic walkthrough of golfer booking and course onboarding on a preview with test data,
  screenshots plus a list of issues for Cam's next session.

## Lessons from the overnight run (2026-12-11)
- Parallel sessions editing the same file collide: run jobs that touch the same file one after another.
- Review a batch of PRs together before merging; per-PR reviews missed eight cross-PR problems.
- A session started with create_session cannot be messaged back; briefs must say "never ask, take the safe choice,
  list it for Cam".
- Known flaky tests (send-once claim takeover, the assistant-money "two counters" date check) fail now and then; re-run
  once, and fix them for good (#747 is one).
