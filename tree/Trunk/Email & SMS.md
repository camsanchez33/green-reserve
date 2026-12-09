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
- `src/lib/check-in-email.ts`
- `src/lib/contact.ts`
- `src/lib/email-failed-notice.ts`
- `src/lib/email-golfer.ts`
- `src/lib/email-layout.ts`
- `src/lib/email-staff.ts`
- `src/lib/email.ts`
- `src/lib/golfer-messages.ts`
- `src/lib/inquiry-email-failed.ts`
- `src/lib/member-welcome.ts`
- `src/lib/no-show-charged-email.ts`
- `src/lib/no-show-heads-up.ts`
- `src/lib/notice-draft.ts`
- `src/lib/notice-templates.ts`
- `src/lib/outreach-address.ts`
- `src/lib/outreach-server.ts`
- `src/lib/outreach.ts`
- `src/lib/send-caps.ts`
- `src/lib/sent-messages.ts`
- `src/lib/sms-consent-copy.ts`
- `src/lib/sms-consent.ts`
- `src/lib/sms-copy.ts`
- `src/lib/team-welcome.ts`
- `src/lib/twilio.ts`
<!-- /generated -->
