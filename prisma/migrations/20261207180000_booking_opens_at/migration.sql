-- OPENS-LATER (Cam 2026-12-07): a course set live opens its booking page to golfers at a time admin chooses in the
-- Set live review (default 48 hours on). Additive: one nullable column on Course. Null means open as soon as the
-- course is active, so every existing course is unchanged. No backfill.
-- AlterTable
ALTER TABLE "Course" ADD COLUMN "bookingOpensAt" TIMESTAMP(3);
