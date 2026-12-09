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
| Lib | Lines | Imported by |
|---|---|---|
| `src/lib/actor.ts` | 72 | 20 |
| `src/lib/admin-areas.ts` | 44 | 28 |
| `src/lib/admin-password.ts` | 27 | 4 |
| `src/lib/admin-roles.ts` | 17 | 16 |
| `src/lib/admin-session-context.tsx` | 96 | 21 |
| `src/lib/admin-session.ts` | 255 | 103 |
| `src/lib/auth.ts` | 154 | 11 |
| `src/lib/code-input.ts` | 56 | 3 |
| `src/lib/counter-approval.ts` | 179 | 2 |
| `src/lib/counter-device.ts` | 111 | 9 |
| `src/lib/counter-pin.ts` | 477 | 5 |
| `src/lib/counter-session.ts` | 112 | 10 |
| `src/lib/golfer-otp.ts` | 27 | 6 |
| `src/lib/inquiry-signin.ts` | 124 | 2 |
| `src/lib/login-guard.ts` | 148 | 5 |
| `src/lib/manage-access.ts` | 12 | 6 |
| `src/lib/member-login-code.ts` | 89 | 3 |
| `src/lib/member-session.ts` | 183 | 14 |
| `src/lib/operator-device.ts` | 290 | 7 |
| `src/lib/owner-door.ts` | 37 | 3 |
| `src/lib/owner-email-change.ts` | 110 | 1 |
| `src/lib/owner-passkey.ts` | 118 | 3 |
| `src/lib/owner-session.ts` | 199 | 11 |
| `src/lib/owner-totp.ts` | 103 | 3 |
| `src/lib/password-change-guard.ts` | 14 | 2 |
| `src/lib/password.ts` | 14 | 8 |
| `src/lib/preview-token.ts` | 49 | 8 |
| `src/lib/rate-limit.ts` | 88 | 79 |
| `src/lib/secret-compare.ts` | 15 | 2 |
| `src/lib/security-checklist.ts` | 67 | 2 |
| `src/lib/security-events.ts` | 180 | 29 |
| `src/lib/session.ts` | 321 | 127 |
| `src/lib/sheet-token.ts` | 52 | 2 |
| `src/lib/staff-permissions.ts` | 161 | 20 |
| `src/lib/step-up-client.ts` | 79 | 15 |
| `src/lib/team-access.ts` | 213 | 9 |
| `src/lib/team-route.ts` | 37 | 8 |
| `src/lib/token-hash.ts` | 20 | 12 |
| `src/lib/two-factor.ts` | 79 | 3 |
<!-- /generated -->
