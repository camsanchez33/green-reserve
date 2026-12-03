-- Onboarding v2 (Build 2026-12-03, behind SETUP_V2_ON): CourseSetup (one row per course, a doneAt per setup page) and
-- SetupLink (the SHA-256 of the link's token, never the token). Additive only: two new tables, their indexes and
-- foreign keys to Course (cascade, as the other per-course tables). No existing row changes; no backfill.
-- CreateTable
CREATE TABLE "CourseSetup" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "basicsDoneAt" TIMESTAMP(3),
    "ratesDoneAt" TIMESTAMP(3),
    "cancelDoneAt" TIMESTAMP(3),
    "lookDoneAt" TIMESTAMP(3),
    "extrasDoneAt" TIMESTAMP(3),
    "countersDoneAt" TIMESTAMP(3),
    "tabsDoneAt" TIMESTAMP(3),
    "pinsDoneAt" TIMESTAMP(3),
    "devicesDoneAt" TIMESTAMP(3),
    "hasMemberships" BOOLEAN,
    "runsEvents" BOOLEAN,
    "lastReminderAt" TIMESTAMP(3),
    "reminderCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseSetup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SetupLink" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "operatorId" TEXT,
    "staffId" TEXT,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentBy" TEXT,
    "openedAt" TIMESTAMP(3),
    "usedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SetupLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CourseSetup_courseId_key" ON "CourseSetup"("courseId");

-- CreateIndex
CREATE UNIQUE INDEX "SetupLink_tokenHash_key" ON "SetupLink"("tokenHash");

-- CreateIndex
CREATE INDEX "SetupLink_courseId_idx" ON "SetupLink"("courseId");

-- AddForeignKey
ALTER TABLE "CourseSetup" ADD CONSTRAINT "CourseSetup_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SetupLink" ADD CONSTRAINT "SetupLink_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

