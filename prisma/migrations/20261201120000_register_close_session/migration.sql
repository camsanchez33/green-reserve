-- REGISTER-FIX (2026-12-01): key each close-out to its register session (each open or reopen), one close per session.
-- Additive: two nullable columns and a unique index. Existing rows keep NULL in both (NULLs never collide), no backfill.
ALTER TABLE "RegisterClose" ADD COLUMN "openSeq" INTEGER;
ALTER TABLE "RegisterClose" ADD COLUMN "closeSeq" INTEGER;

CREATE UNIQUE INDEX "RegisterClose_courseId_day_openSeq_closeSeq_key" ON "RegisterClose"("courseId", "day", "openSeq", "closeSeq");
