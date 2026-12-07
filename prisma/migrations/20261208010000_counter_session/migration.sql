-- COUNTER-MODE part 3 (Build 2026-12-07): the counter session. A right PIN on a paired counter device starts ONE session
-- on that device; only the SHA-256 of the session's random nonce is kept here, so Lock, the idle lock, a new PIN or
-- removing the device ends it at once on the server (lib/counter-session). Additive: one nullable column, no backfill.
-- AlterTable
ALTER TABLE "CounterDevice" ADD COLUMN "sessionHash" TEXT;
