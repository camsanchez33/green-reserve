-- Event setup, simpler (Cam 2026-12-02): payments on or off, tournament format,
-- weekly league repeats, and the course's terms as answered. Additive only.
ALTER TABLE "CourseEvent" ADD COLUMN "paymentsOn" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "CourseEvent" ADD COLUMN "playFormat" TEXT NOT NULL DEFAULT '';
ALTER TABLE "CourseEvent" ADD COLUMN "repeatWeekly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CourseEvent" ADD COLUMN "repeatUntil" TEXT;
ALTER TABLE "CourseEvent" ADD COLUMN "refunds" BOOLEAN;
ALTER TABLE "CourseEvent" ADD COLUMN "refundDaysBefore" INTEGER;
ALTER TABLE "CourseEvent" ADD COLUMN "weatherPlan" TEXT NOT NULL DEFAULT '';
ALTER TABLE "CourseEvent" ADD COLUMN "rainDate" TEXT;
ALTER TABLE "CourseEvent" ADD COLUMN "weatherRefunds" BOOLEAN;
ALTER TABLE "CourseEvent" ADD COLUMN "termsNote" TEXT NOT NULL DEFAULT '';
