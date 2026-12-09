---
type: trunk
owner: build
model: fable
tags: [trunk]
---
# Schema

Prisma on Postgres (Neon). Build only; never delegated. Part of [[Build]].

- Real Prisma migrations only, additive (new tables, nullable or defaulted columns), tested from scratch on a local Postgres. Never `db push`, `migrate reset` or direct writes on prod. A backfill needs Cam.
- Merging to main runs `migrate deploy` on prod; after it `/api/health` must return `{"ok":true,"db":"up"}`.
- A new model goes in `WIPED_TABLES` or `KEPT_TABLES` (`src/lib/data-reset.ts`).
- A test course never counts in platform numbers: spread `REAL_COURSE` / `ON_REAL_COURSE` (`src/lib/real-courses.ts`).
- Which files write each model: [[Codemap]] (`docs/CODEMAP.md`, "Models").

## Libs and models
<!-- generated -->
| Lib | Lines | Imported by |
|---|---|---|
| `src/lib/data-reset.ts` | 296 | 4 |
| `src/lib/db.ts` | 2 | 0 |
| `src/lib/demo-courses.ts` | 4 | 5 |
| `src/lib/prisma.ts` | 18 | 370 |
| `src/lib/real-courses.ts` | 22 | 20 |
| `src/lib/sample-data.ts` | 503 | 1 |
| `src/lib/seed.ts` | 2 | 0 |

104 models in `prisma/schema.prisma`: `AdminAlert`, `AdminAlertEvent`, `AdminAuditLog`, `AdminGoal`, `AdminMonthGoal`, `AdminUser`, `AgreementAcceptance`, `AgreementVersion`, `Announcement`, `AnnouncementDismissal`, `Blackout`, `Booking`, `BookingEvent`, `BookingShopItem`, `Call`, `ChangeRequest`, `CompanyDocLabel`, `CompanyDocument`, `CompanyDocumentVersion`, `Counter`, `CounterApproval`, `CounterDevice`, `CounterPerson`, `CounterPinMiss`, `Course`, `CourseAssistantNote`, `CourseBrief`, `CourseContact`, `CourseEvent`, `CourseEventListItem`, `CourseEventPayment`, `CourseEventPlayer`, `CourseEventRefund`, `CourseEventTask`, `CourseGoal`, `CourseGroup`, `CourseInquiry`, `CourseMembership`, `CourseMessage`, `CourseMonthGoal`, `CourseNumberCounter`, `CourseOperator`, `CoursePhoto`, `CourseProduct`, `CourseProductTeeSet`, `CourseResident`, `CourseRole`, `CourseSchedulePlan`, `CourseSettingChange`, `CourseSetup`, `CourseStaff`, `CronRunLog`, `DemandPrice`, `Expense`, `ExpenseBudget`, `GolferAccount`, `GolferBlock`, `GolferNote`, `InquiryStatusEvent`, `MemberCharge`, `MemberLoginCode`, `MemberStatement`, `MemberTermsAgreement`, `MembershipTier`, `Message`, `MessageThread`, `MoneyMove`, `MonthlyReview`, `Nine`, `OperatorDevice`, `OutreachTouch`, `OwnerDevice`, `OwnerPasskey`, `OwnerSession`, `PaymentEvent`, `PipelineEmail`, `PipelineNote`, `PromoCode`, `RateLimit`, `ReaderOrder`, `RegisterClose`, `RegisterOpen`, `RoundPack`, `SecurityEvent`, `SentMessage`, `SetupLink`, `SetupReminder`, `ShiftNote`, `ShopItem`, `ShopSale`, `ShopSaleCounter`, `ShopSaleLine`, `ShopSaleRefund`, `ShopStockReceipt`, `ShortLink`, `SmsConsent`, `StaffPermissionChange`, `SupportChat`, `TeamChange`, `TeeSet`, `TeeSetNine`, `TeeTime`, `TeeTimeAlert`, `TeeTimeSchedule`
<!-- /generated -->
