-- REMINDER-HISTORY (Cam 2026-12-05): every setup reminder that went, with the words sent (link redacted).
-- Additive only: one new table, its index and its foreign key.

-- CreateTable
CREATE TABLE "SetupReminder" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentBy" TEXT,
    "sentByName" TEXT,
    "stepKey" TEXT NOT NULL,
    "stepLabel" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "newLink" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SetupReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SetupReminder_courseId_sentAt_idx" ON "SetupReminder"("courseId", "sentAt");

-- AddForeignKey
ALTER TABLE "SetupReminder" ADD CONSTRAINT "SetupReminder_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
