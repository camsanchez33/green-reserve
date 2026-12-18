-- CONTRACT-PLANS, LAUNCH-BONUS and FOOD-1 (Cam 2026-12-17). Additive only: nullable or defaulted columns and a new table.
ALTER TABLE "Course" ADD COLUMN "contractPlan" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Course" ADD COLUMN "contractStartedAt" TIMESTAMP(3);
ALTER TABLE "Course" ADD COLUMN "trialEndsAt" TIMESTAMP(3);
ALTER TABLE "Course" ADD COLUMN "contractEndsAt" TIMESTAMP(3);

ALTER TABLE "ShopItem" ADD COLUMN "section" TEXT NOT NULL DEFAULT 'pro_shop';

CREATE TABLE "LaunchBonusClaim" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedBy" TEXT NOT NULL DEFAULT '',
    "releasedAt" TIMESTAMP(3),
    "releasedBy" TEXT NOT NULL DEFAULT '',
    "releaseNote" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "LaunchBonusClaim_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LaunchBonusClaim_courseId_key" ON "LaunchBonusClaim"("courseId");
CREATE INDEX "LaunchBonusClaim_tier_idx" ON "LaunchBonusClaim"("tier");
-- The cap: one unreleased claim per (tier, slot). lib/contract-plans only ever picks slots 1..cap, so with this a
-- tier can never hold more than its cap even when two courses sign in the same instant.
CREATE UNIQUE INDEX "LaunchBonusClaim_tier_slot_live_key" ON "LaunchBonusClaim"("tier", "slot") WHERE "releasedAt" IS NULL;

-- Cam 2026-12-17: the $10,000 slot is one-time; only one 'first' row can ever exist, released or not.
CREATE UNIQUE INDEX "LaunchBonusClaim_first_once_key" ON "LaunchBonusClaim"("tier") WHERE "tier" = 'first';
-- Slots stay in range whatever writes the row.
ALTER TABLE "LaunchBonusClaim" ADD CONSTRAINT "LaunchBonusClaim_slot_range" CHECK (("tier" = 'first' AND "slot" = 1) OR ("tier" = 'next' AND "slot" BETWEEN 1 AND 9));

ALTER TABLE "LaunchBonusClaim" ADD CONSTRAINT "LaunchBonusClaim_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
