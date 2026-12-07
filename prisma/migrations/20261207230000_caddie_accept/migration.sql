-- CADDIE-ACCEPT (Cam 2026-12-07): the course owner accepts Caddie's notice once; who (CourseOperator id) and when.
-- Additive: two nullable columns on Course. No backfill (null = not accepted, so Caddie stays off until the owner accepts).
-- AlterTable
ALTER TABLE "Course" ADD COLUMN "caddieAcceptedAt" TIMESTAMP(3),
ADD COLUMN "caddieAcceptedBy" TEXT;
