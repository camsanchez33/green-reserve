-- Memberships item 4 (Cam 2026-11-16): season passes. Additive: a defaulted column and nullable columns only.
ALTER TABLE "MembershipTier" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'membership';
ALTER TABLE "MembershipTier" ADD COLUMN "passStartsOn" TEXT;
ALTER TABLE "MembershipTier" ADD COLUMN "passEndsOn" TEXT;
ALTER TABLE "CourseMembership" ADD COLUMN "validFrom" TIMESTAMP(3);
ALTER TABLE "CourseMembership" ADD COLUMN "validUntil" TIMESTAMP(3);
