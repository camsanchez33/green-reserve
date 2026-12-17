-- #750 (Cam 2026-12-13, "Tighten it"): the emailed code a player types on an event's players' pay link before
-- their own pay link is shown (lib/event-pay-code.ts). Additive only: one new table.
-- CreateTable
CREATE TABLE "EventPayCode" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventPayCode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EventPayCode_eventId_email_idx" ON "EventPayCode"("eventId", "email");

-- CreateIndex
CREATE INDEX "EventPayCode_createdAt_idx" ON "EventPayCode"("createdAt");

-- AddForeignKey
ALTER TABLE "EventPayCode" ADD CONSTRAINT "EventPayCode_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CourseEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

