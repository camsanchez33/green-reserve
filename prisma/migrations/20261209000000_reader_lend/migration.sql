-- READER-LEND (Cam 2026-12-08): GreenReserve lends every course its card reader free, so a ReaderOrder is now a
-- request (no payment). Additive: one nullable column, when the course sent the reader back after leaving
-- GreenReserve. No backfill; the sale's columns (priceCents, amountCents, taxCents, checkoutSessionId,
-- paymentIntentId, paidAt) stay and are no longer written.
-- AlterTable
ALTER TABLE "ReaderOrder" ADD COLUMN "returnedAt" TIMESTAMP(3);
