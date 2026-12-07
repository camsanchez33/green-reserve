-- DEVICE-NAMES (Cam 2026-12-07): each computer or tablet that signs in to a course's dashboard is named once, and the
-- ribbon shows the name. Additive: one new table, nothing existing changes. No backfill (devices are added as they
-- next sign in). Only the SHA-256 of the device cookie is stored.
-- CreateTable
CREATE TABLE "OperatorDevice" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "namedAt" TIMESTAMP(3),
    "browser" TEXT NOT NULL DEFAULT '',
    "operatorId" TEXT,
    "staffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedBy" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "OperatorDevice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OperatorDevice_tokenHash_key" ON "OperatorDevice"("tokenHash");

-- CreateIndex
CREATE INDEX "OperatorDevice_courseId_revokedAt_idx" ON "OperatorDevice"("courseId", "revokedAt");

-- AddForeignKey
ALTER TABLE "OperatorDevice" ADD CONSTRAINT "OperatorDevice_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
