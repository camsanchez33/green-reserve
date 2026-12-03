-- Onboarding v2: the owner asks to go live; admin approves (Cam 2026-12-03). Additive, nullable.
ALTER TABLE "CourseSetup" ADD COLUMN "readyAt" TIMESTAMP(3);
