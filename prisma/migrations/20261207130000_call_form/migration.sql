-- The structured call form (Cam 2026-12-07): what was captured under each agenda topic on a call, and how it went.
-- Additive: one nullable column, no backfill. A call logged before it has NULL and reads as it always did.
ALTER TABLE "Call" ADD COLUMN     "formJson" JSONB;
