-- HOLD-AFTER-NOSHOW (Cam 2026-12-08): the part of a cutoff hold a booking keeps when less than the fee agreed. Additive, nullable.
ALTER TABLE "Booking" ADD COLUMN "holdKeptCents" INTEGER;
