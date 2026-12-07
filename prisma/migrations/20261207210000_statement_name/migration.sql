-- STATEMENT-NAME (Cam 2026-12-07): the name golfers see on their card statement for a course's charges.
-- Additive: four defaulted text columns on Course. No backfill (existing accounts are filled in by the next
-- account.updated webhook or the owner's next Get paid page load).
-- AlterTable
ALTER TABLE "Course" ADD COLUMN "statementDescriptor" TEXT NOT NULL DEFAULT '',
ADD COLUMN "statementPrefix" TEXT NOT NULL DEFAULT '',
ADD COLUMN "statementSetBy" TEXT NOT NULL DEFAULT '',
ADD COLUMN "statementError" TEXT NOT NULL DEFAULT '';
