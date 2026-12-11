-- CreateTable
CREATE TABLE "SecurityCheckRun" (
    "id" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "slot" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "state" TEXT NOT NULL DEFAULT 'all_clear',
    "summary" TEXT NOT NULL DEFAULT '',
    "aiAvailable" BOOLEAN NOT NULL DEFAULT false,
    "newIncidents" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "SecurityCheckRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecurityIncident" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "courseId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'watching',
    "fixed" TEXT NOT NULL DEFAULT 'open',
    "affected" TEXT NOT NULL DEFAULT '',
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "proposalText" TEXT,
    "proposalButton" TEXT,
    "decision" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,

    CONSTRAINT "SecurityIncident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecurityIncidentStep" (
    "id" TEXT NOT NULL,
    "incidentId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "step" TEXT NOT NULL,
    "text" TEXT NOT NULL,

    CONSTRAINT "SecurityIncidentStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecurityAction" (
    "id" TEXT NOT NULL,
    "incidentId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "until" TIMESTAMP(3),
    "before" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMP(3),
    "undoneById" TEXT,

    CONSTRAINT "SecurityAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SecurityCheckRun_slot_key" ON "SecurityCheckRun"("slot");

-- CreateIndex
CREATE INDEX "SecurityCheckRun_startedAt_idx" ON "SecurityCheckRun"("startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "SecurityIncident_key_key" ON "SecurityIncident"("key");

-- CreateIndex
CREATE INDEX "SecurityIncident_detectedAt_idx" ON "SecurityIncident"("detectedAt");

-- CreateIndex
CREATE INDEX "SecurityIncident_courseId_detectedAt_idx" ON "SecurityIncident"("courseId", "detectedAt");

-- CreateIndex
CREATE INDEX "SecurityIncidentStep_incidentId_at_idx" ON "SecurityIncidentStep"("incidentId", "at");

-- CreateIndex
CREATE INDEX "SecurityAction_type_target_idx" ON "SecurityAction"("type", "target");

-- CreateIndex
CREATE INDEX "SecurityAction_createdAt_idx" ON "SecurityAction"("createdAt");

-- AddForeignKey
ALTER TABLE "SecurityIncidentStep" ADD CONSTRAINT "SecurityIncidentStep_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "SecurityIncident"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecurityAction" ADD CONSTRAINT "SecurityAction_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "SecurityIncident"("id") ON DELETE CASCADE ON UPDATE CASCADE;

