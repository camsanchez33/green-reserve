---
type: trunk
owner: build
model: fable
tags: [trunk, sign-in]
---
# Sign-in

Sessions, permissions, second factors and the owner door. Build only. Part of [[Build]].

| Surface | Cookie | TTL | Renewal |
|---|---|---|---|
| Admin employees | `admin_session` | 12h absolute | none |
| Admin owner | `gr_owner` → `OwnerSession` row | 4h absolute | none; signs in only at `/admin/cam` (password → approved device → second factor) |
| Course staff | `gr_operator` | 7 days sliding | reissued past 50% |
| Golfer | none (retired 2026-11-18) | — | a booking is managed by its emailed link |
| Member (per course) | `gr_member` | 7 days absolute (R-AUTH-009) | none |

- Every sign-in or second-factor path writes `securityEvent()` (`src/lib/security-events.ts`). No sign-in reveals whether an email has an account.
- Every staff route gates with `requirePermission(session, key)` (`src/lib/session.ts`); every admin route with its role check plus `areaGate(session, '<area>')` (`src/lib/admin-session.ts`). The client only hides.
- Counters (counter mode): counter devices, manager PINs and approvals live here too (`counter-session`, `counter-pin`, `counter-device`).
- Review: [[final-reviewer]]; sweep: [[security-auditor]].

## Libs in this system
<!-- generated -->
- `src/lib/actor.ts`
- `src/lib/admin-areas.ts`
- `src/lib/admin-password.ts`
- `src/lib/admin-roles.ts`
- `src/lib/admin-session-context.tsx`
- `src/lib/admin-session.ts`
- `src/lib/auth.ts`
- `src/lib/code-input.ts`
- `src/lib/counter-approval.ts`
- `src/lib/counter-device.ts`
- `src/lib/counter-pin.ts`
- `src/lib/counter-session.ts`
- `src/lib/golfer-otp.ts`
- `src/lib/inquiry-signin.ts`
- `src/lib/login-guard.ts`
- `src/lib/manage-access.ts`
- `src/lib/member-login-code.ts`
- `src/lib/member-session.ts`
- `src/lib/operator-device.ts`
- `src/lib/owner-door.ts`
- `src/lib/owner-email-change.ts`
- `src/lib/owner-passkey.ts`
- `src/lib/owner-session.ts`
- `src/lib/owner-totp.ts`
- `src/lib/password-change-guard.ts`
- `src/lib/password.ts`
- `src/lib/preview-token.ts`
- `src/lib/rate-limit.ts`
- `src/lib/secret-compare.ts`
- `src/lib/security-checker.ts`
- `src/lib/security-checklist.ts`
- `src/lib/security-events.ts`
- `src/lib/session.ts`
- `src/lib/sheet-token.ts`
- `src/lib/staff-permissions.ts`
- `src/lib/step-up-client.ts`
- `src/lib/team-access.ts`
- `src/lib/team-route.ts`
- `src/lib/token-hash.ts`
- `src/lib/two-factor.ts`
<!-- /generated -->
