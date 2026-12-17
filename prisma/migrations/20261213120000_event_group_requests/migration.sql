-- #751 (Cam 2026-12-13): groups come from who players sign up with; staff can adjust. Additive only.
ALTER TABLE "CourseEvent" ADD COLUMN "groupSize" INTEGER NOT NULL DEFAULT 4;
ALTER TABLE "CourseEventPlayer" ADD COLUMN "playWith" TEXT NOT NULL DEFAULT '';
ALTER TABLE "CourseEventPlayer" ADD COLUMN "groupManual" BOOLEAN NOT NULL DEFAULT false;
