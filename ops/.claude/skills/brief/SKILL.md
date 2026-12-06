---
name: brief
description: Cam's morning brief - today's calls with what each course told us, replies waiting on Cam, setups stuck, anything broken. Read-only plus a Notion note. Use when Cam types /brief or asks what's on today.
---

# Morning brief

Read-only, except the Notion steps at the end. Never send anything.

1. **Health.** Fetch https://greenreserve.app/api/health with the web fetch tool (there is no shell). Expect `"ok":true` and `"db":"up"`. If not, that is the
   first line of the brief, with what it returned, and point Cam to Notion "When something breaks".
2. **Today's calls.** Google Calendar, today in America/New_York. For each call with a course: time, course, who,
   and what they told us. Find the matching Cal.com booking email in Gmail (search the attendee's email and
   "cal.com") and pull their answers: course name, town and state, website, role, anything else. If the course's
   website is given, read its home page and add one line: holes, public or private, and how they take tee times
   today if the site shows it. Then the agenda line: "Open with what they wrote; cover setup and the $1.50 model."
3. **Replies waiting on Cam.** Gmail, last 3 days, inbox, from people (not newsletters or alerts) where the last
   message in the thread isn't from Cam. One line each: who, course, what they want, how long they've waited.
   Mark any that mention money, a complaint, legal, or cancelling.
4. **Alerts.** Gmail, last 24 hours, from Vercel, GitHub, Stripe, Resend, Twilio, Neon, Google: failed deploys,
   failed checks, payment or dispute notices, bounces, billing. One line each, only if something needs action.
5. **Questions waiting on Cam.** Read the Notion page "Questions waiting on you" and list any still open.
6. **Notion.** Add any new invoice emails to Invoices (see the `notion` skill). Don't do the rest of `/notion`.

Report in this order, short: Health, Calls, Replies waiting, Alerts, Questions. Say plainly that admin numbers
(Pipeline, setups, fees missed) aren't in the brief until the admin digest email exists.
