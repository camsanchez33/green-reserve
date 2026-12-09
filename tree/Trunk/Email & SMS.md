---
type: trunk
owner: build
model: fable
tags: [trunk]
---
# Email & SMS

Resend for email, Twilio for texts. Part of [[Build]].

- Send email only through `getResend()` (`src/lib/email.ts`); addresses only from `src/lib/contact.ts`.
- Texts only to numbers that agreed, only through `sendSms()` (`src/lib/twilio.ts`).
- Never fire-and-forget a send in a route: await it or use `after()`.
- The approved wording is in `lanes/build.md` → "Emails and texts redo".

## Libs in this system
<!-- generated -->
| Lib | Lines | Imported by |
|---|---|---|
| `src/lib/check-in-email.ts` | 40 | 2 |
| `src/lib/contact.ts` | 22 | 35 |
| `src/lib/email-failed-notice.ts` | 9 | 2 |
| `src/lib/email-golfer.ts` | 596 | 1 |
| `src/lib/email-layout.ts` | 297 | 6 |
| `src/lib/email-staff.ts` | 897 | 4 |
| `src/lib/email.ts` | 1003 | 85 |
| `src/lib/golfer-messages.ts` | 142 | 2 |
| `src/lib/inquiry-email-failed.ts` | 16 | 2 |
| `src/lib/member-welcome.ts` | 60 | 4 |
| `src/lib/no-show-charged-email.ts` | 139 | 1 |
| `src/lib/no-show-heads-up.ts` | 90 | 1 |
| `src/lib/notice-draft.ts` | 35 | 1 |
| `src/lib/notice-templates.ts` | 12 | 1 |
| `src/lib/outreach-address.ts` | 10 | 1 |
| `src/lib/outreach-server.ts` | 650 | 12 |
| `src/lib/outreach.ts` | 467 | 9 |
| `src/lib/send-caps.ts` | 77 | 1 |
| `src/lib/sent-messages.ts` | 47 | 3 |
| `src/lib/sms-consent-copy.ts` | 85 | 13 |
| `src/lib/sms-consent.ts` | 137 | 9 |
| `src/lib/sms-copy.ts` | 187 | 10 |
| `src/lib/team-welcome.ts` | 69 | 3 |
| `src/lib/twilio.ts` | 116 | 8 |
<!-- /generated -->
