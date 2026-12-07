-- SETUP-COUNTERS-FORMS (Cam 2026-12-07): the owner's answers on setup steps 4-6 (Your counters, Managers and counter
-- PINs, Set up your devices), kept until counter mode is built. Additive: three nullable columns, no backfill.
ALTER TABLE "CourseSetup" ADD COLUMN "countersAnswers" JSONB,
ADD COLUMN "pinsJustMe" BOOLEAN,
ADD COLUMN "devicesList" JSONB;
