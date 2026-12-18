-- LAUNCH-BONUS (Cam 2026-12-18): the last day a trial or month-to-month course may choose one year and still qualify
-- for a bonus place, and the day it chose one year. Additive only: two nullable columns, no backfill.
ALTER TABLE "Course" ADD COLUMN "bonusChoiceUntil" TIMESTAMP(3);
ALTER TABLE "Course" ADD COLUMN "oneYearChosenAt" TIMESTAMP(3);
