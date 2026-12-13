-- COUNTER-MODE part 4b (Cam 2026-12-08): "One drawer per counter", "Front desk can void", "Count by bill and coin".
-- Additive: new columns with defaults ('' = the course's own register, as every existing row is) and nullable JSON.
-- The two register uniques gain the drawer: the new index is made before the old one is dropped. Every existing row has
-- drawer '', so the new unique holds exactly what the old one did for them. No backfill.

-- AlterTable
ALTER TABLE "MoneyMove" ADD COLUMN     "drawer" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "RegisterClose" ADD COLUMN     "counts" JSONB,
ADD COLUMN     "drawer" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "RegisterOpen" ADD COLUMN     "counts" JSONB,
ADD COLUMN     "drawer" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "ShopSale" ADD COLUMN     "drawer" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "voidReason" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "voidedBy" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "ShopSaleRefund" ADD COLUMN     "drawer" TEXT NOT NULL DEFAULT '';

-- CreateIndex
CREATE UNIQUE INDEX "RegisterClose_courseId_drawer_day_openSeq_closeSeq_key" ON "RegisterClose"("courseId", "drawer", "day", "openSeq", "closeSeq");

-- CreateIndex
CREATE UNIQUE INDEX "RegisterOpen_courseId_drawer_day_seq_key" ON "RegisterOpen"("courseId", "drawer", "day", "seq");

-- DropIndex
DROP INDEX "RegisterClose_courseId_day_openSeq_closeSeq_key";

-- DropIndex
DROP INDEX "RegisterOpen_courseId_day_seq_key";
