-- #802: pair and install a device in one flow. Two nullable columns, no backfill: when a counter tablet and when an
-- owner's own browser were first seen running as the installed app.
ALTER TABLE "CounterDevice" ADD COLUMN "installedAt" TIMESTAMP(3);
ALTER TABLE "OperatorDevice" ADD COLUMN "installedAt" TIMESTAMP(3);
