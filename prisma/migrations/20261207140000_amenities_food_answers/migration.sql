-- AMENITIES-2 (Cam 2026-12-07): food and drink as three yes/no answers. Additive, nullable, no backfill
-- (null reads from the older restaurantType column).
ALTER TABLE "Course" ADD COLUMN "hasRestaurant" BOOLEAN;
ALTER TABLE "Course" ADD COLUMN "hasBar" BOOLEAN;
ALTER TABLE "Course" ADD COLUMN "hasSnackBar" BOOLEAN;
