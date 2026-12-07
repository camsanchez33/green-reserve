-- READER-1 (Cam 2026-12-07): a card reader the course buys from GreenReserve in setup. Additive: one nullable
-- column on Course (when Stripe last reported a registered reader online) and one new table. No backfill.
-- AlterTable
ALTER TABLE "Course" ADD COLUMN "readerOnlineAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ReaderOrder" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "openKey" TEXT,
    "model" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "priceCents" INTEGER NOT NULL,
    "amountCents" INTEGER NOT NULL DEFAULT 0,
    "taxCents" INTEGER NOT NULL DEFAULT 0,
    "shipName" TEXT NOT NULL,
    "shipLine1" TEXT NOT NULL,
    "shipLine2" TEXT NOT NULL DEFAULT '',
    "shipCity" TEXT NOT NULL,
    "shipState" TEXT NOT NULL,
    "shipZip" TEXT NOT NULL,
    "checkoutSessionId" TEXT,
    "paymentIntentId" TEXT,
    "orderedById" TEXT NOT NULL DEFAULT '',
    "stripeOrderNumber" TEXT NOT NULL DEFAULT '',
    "readerId" TEXT NOT NULL DEFAULT '',
    "readersAtShip" JSONB,
    "paidAt" TIMESTAMP(3),
    "orderedAt" TIMESTAMP(3),
    "shippedAt" TIMESTAMP(3),
    "registeredAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReaderOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReaderOrder_openKey_key" ON "ReaderOrder"("openKey");

-- CreateIndex
CREATE UNIQUE INDEX "ReaderOrder_checkoutSessionId_key" ON "ReaderOrder"("checkoutSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "ReaderOrder_paymentIntentId_key" ON "ReaderOrder"("paymentIntentId");

-- CreateIndex
CREATE INDEX "ReaderOrder_courseId_createdAt_idx" ON "ReaderOrder"("courseId", "createdAt");

-- CreateIndex
CREATE INDEX "ReaderOrder_status_paidAt_idx" ON "ReaderOrder"("status", "paidAt");

-- AddForeignKey
ALTER TABLE "ReaderOrder" ADD CONSTRAINT "ReaderOrder_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

