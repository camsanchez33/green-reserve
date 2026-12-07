-- DIGEST-FOLD (Cam 2026-12-07): when the Get paid step last moved, so the daily admin digest counts a Stripe step as
-- setup progress. Additive: one nullable column, no backfill (null = not known).
ALTER TABLE "CourseSetup" ADD COLUMN "stripeStepAt" TIMESTAMP(3);
