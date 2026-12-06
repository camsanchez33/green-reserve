---
name: notion
description: Keep Cam's Notion Control Room current - log invoices from email, keep "Questions waiting on you" and "Requests for Build" tidy, check the Accounts list. Use when Cam types /notion or asks to update Notion.
---

# Keep Notion current

Never put passwords, keys, card numbers or golfers' personal details in Notion. Never copy repo rules into Notion.

1. **Invoices.** Gmail, last 35 days: invoices and receipts from Anthropic (Claude), Vercel, Twilio, Google
   Workspace, and any other vendor. For each one not already in the Invoices data source (match on service and
   date): add a row with Invoice ("<Service> <Month YYYY>"), Service, Date, Amount, and Email link (the Gmail
   thread link). Tick "Changed from last" if the amount differs from that service's previous row. Leave "In admin
   Expenses" for Cam to tick.
2. **Price changes.** If any invoice changed, add one line to "Questions waiting on you": "<Service> went from $X to
   $Y. Update admin Money > Expenses?"
3. **New services.** If an invoice comes from a service not in Accounts, add it to Accounts (Billing: Paid) and say
   so in the report.
4. **Questions waiting on you.** Remove lines Cam has clearly answered (by email or in this session); never remove
   one you aren't sure about.
5. **Requests for Build.** Add anything from this session that needs a code change, one line each with where it was
   seen.

Report what you added or changed, in a few lines.
