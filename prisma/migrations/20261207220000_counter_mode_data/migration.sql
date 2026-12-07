-- COUNTER-MODE part 2 (Cam 2026-12-07): the data for counter mode, nothing that reads it yet. Additive only: four
-- new tables (Counter, CounterPerson, CounterDevice, CounterPinMiss), their indexes and foreign keys. No existing table or column
-- changes, no backfill. Setup's answers stay on CourseSetup; a later PR creates counters from them.
-- A counter person's and a device's counter is tied to the same course by a composite foreign key
-- ("counterId", "courseId") -> Counter("id", "courseId"), so a row can never point at another course's counter.
-- CreateTable
CREATE TABLE "Counter" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'pro_shop',
    "takesCash" BOOLEAN NOT NULL DEFAULT true,
    "overnightCashCents" INTEGER NOT NULL DEFAULT 0,
    "tabs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Counter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CounterPerson" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'person',
    "name" TEXT NOT NULL,
    "counterId" TEXT,
    "staffId" TEXT,
    "operatorId" TEXT,
    "pinHash" TEXT,
    "pinSetAt" TIMESTAMP(3),
    "pinSetBy" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "deactivatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CounterPerson_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CounterDevice" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "counterId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "tokenHash" TEXT NOT NULL,
    "registeredById" TEXT NOT NULL,
    "registeredBy" TEXT NOT NULL,
    "registeredStaff" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedBy" TEXT NOT NULL DEFAULT '',
    "revokedReason" TEXT NOT NULL DEFAULT '',
    "pinWrongTotal" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CounterDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CounterPinMiss" (
    "id" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CounterPinMiss_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Counter_courseId_idx" ON "Counter"("courseId");

-- CreateIndex
CREATE UNIQUE INDEX "Counter_id_courseId_key" ON "Counter"("id", "courseId");

-- CreateIndex
CREATE INDEX "CounterPerson_counterId_idx" ON "CounterPerson"("counterId");

-- CreateIndex
CREATE UNIQUE INDEX "CounterPerson_courseId_pinHash_key" ON "CounterPerson"("courseId", "pinHash");

-- CreateIndex
CREATE UNIQUE INDEX "CounterPerson_courseId_staffId_key" ON "CounterPerson"("courseId", "staffId");

-- CreateIndex
CREATE UNIQUE INDEX "CounterPerson_courseId_operatorId_key" ON "CounterPerson"("courseId", "operatorId");

-- CreateIndex
CREATE UNIQUE INDEX "CounterDevice_tokenHash_key" ON "CounterDevice"("tokenHash");

-- CreateIndex
CREATE INDEX "CounterDevice_courseId_idx" ON "CounterDevice"("courseId");

-- CreateIndex
CREATE INDEX "CounterDevice_counterId_idx" ON "CounterDevice"("counterId");

-- CreateIndex
CREATE INDEX "CounterPinMiss_deviceId_at_idx" ON "CounterPinMiss"("deviceId", "at");

-- AddForeignKey
ALTER TABLE "Counter" ADD CONSTRAINT "Counter_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CounterPerson" ADD CONSTRAINT "CounterPerson_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CounterPerson" ADD CONSTRAINT "CounterPerson_counterId_courseId_fkey" FOREIGN KEY ("counterId", "courseId") REFERENCES "Counter"("id", "courseId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CounterDevice" ADD CONSTRAINT "CounterDevice_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CounterDevice" ADD CONSTRAINT "CounterDevice_counterId_courseId_fkey" FOREIGN KEY ("counterId", "courseId") REFERENCES "Counter"("id", "courseId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CounterPinMiss" ADD CONSTRAINT "CounterPinMiss_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "CounterDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

