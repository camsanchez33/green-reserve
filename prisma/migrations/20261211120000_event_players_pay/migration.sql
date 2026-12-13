-- Event setup, simpler (Cam 2026-12-02): the players' pay link. Additive only.
ALTER TABLE "CourseEvent" ADD COLUMN "playersPayToken" TEXT NOT NULL DEFAULT '';
