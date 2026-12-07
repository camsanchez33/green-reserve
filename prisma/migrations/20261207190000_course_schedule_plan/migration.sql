-- TIME-PRICE-ROUNDS (Cam 2026-12-07): the Schedule page's plan as the course last saved it, kept beside the
-- TeeTimeSchedule rows it compiled to, so "same as before" and "not sold then" read back exactly as set.
-- Additive: one new table, nothing existing changes, no backfill (a course without a row reads its plan from
-- its rows, as before).
-- CreateTable
CREATE TABLE "CourseSchedulePlan" (
    "courseId" TEXT NOT NULL,
    "plan" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseSchedulePlan_pkey" PRIMARY KEY ("courseId")
);

-- AddForeignKey
ALTER TABLE "CourseSchedulePlan" ADD CONSTRAINT "CourseSchedulePlan_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
