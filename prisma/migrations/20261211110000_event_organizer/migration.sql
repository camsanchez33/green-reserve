-- Event setup, simpler (Cam 2026-12-02): the organizer's link, and the event
-- terms' acceptance recorded with the sign-up or payment. Additive only.
ALTER TABLE "CourseEvent" ADD COLUMN "organizerToken" TEXT NOT NULL DEFAULT '';
ALTER TABLE "CourseEventPlayer" ADD COLUMN "termsAcceptedAt" TIMESTAMP(3);
ALTER TABLE "CourseEventPlayer" ADD COLUMN "termsText" TEXT NOT NULL DEFAULT '';
ALTER TABLE "CourseEventPayment" ADD COLUMN "termsAcceptedAt" TIMESTAMP(3);
ALTER TABLE "CourseEventPayment" ADD COLUMN "termsText" TEXT NOT NULL DEFAULT '';
