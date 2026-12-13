-- COUNTER-MODE part 4a (Build 2026-12-08): a manager's PIN approving one action at a counter tablet (a shop return or
-- refund, a void of a paid sale) for a counter session that can't do it itself. One row per approval: bound to the
-- device, the person who asked, the action, the sale and its exact terms; 2 minutes; used once (lib/counter-approval).
-- Only the SHA-256 of the approval's token is stored. Additive: one new table, no backfill. In WIPED_TABLES.
-- CreateTable
CREATE TABLE "CounterApproval" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "counterId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "approvedById" TEXT NOT NULL,
    "approvedBy" TEXT NOT NULL,
    "approverLogin" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "terms" TEXT NOT NULL,
    "amountCents" INTEGER,
    "reason" TEXT NOT NULL DEFAULT '',
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "resultId" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "CounterApproval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CounterApproval_tokenHash_key" ON "CounterApproval"("tokenHash");

-- CreateIndex
CREATE INDEX "CounterApproval_courseId_createdAt_idx" ON "CounterApproval"("courseId", "createdAt");

-- CreateIndex
CREATE INDEX "CounterApproval_targetId_idx" ON "CounterApproval"("targetId");

-- CreateIndex
CREATE INDEX "CounterApproval_deviceId_idx" ON "CounterApproval"("deviceId");

-- AddForeignKey
ALTER TABLE "CounterApproval" ADD CONSTRAINT "CounterApproval_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CounterApproval" ADD CONSTRAINT "CounterApproval_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "CounterDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

