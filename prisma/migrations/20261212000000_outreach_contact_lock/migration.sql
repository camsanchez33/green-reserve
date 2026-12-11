-- OUTREACH-LOCK (Cam 2026-12-02): whether outreach may reach a course. Additive: a new one-row table; no row = off.
CREATE TABLE "OutreachContactLock" (
    "id" TEXT NOT NULL DEFAULT 'outreach',
    "allowed" BOOLEAN NOT NULL DEFAULT false,
    "changedAt" TIMESTAMP(3),
    "changedBy" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "OutreachContactLock_pkey" PRIMARY KEY ("id")
);
