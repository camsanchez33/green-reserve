-- AGREEMENT-PDF (2026-12-07): the signed email says a PDF "will follow"; the hourly retry now sends that follow-up once.
-- Additive: nullable columns on AgreementAcceptance for the follow-up (owed, claimed, sent) and the retry's bookkeeping
-- (attempts defaulted to 0, next attempt, given up). No backfill: a row whose PDF never rendered has pdfUrl NULL and is
-- picked up by the retry, which sets the follow-up columns itself.
ALTER TABLE "AgreementAcceptance" ADD COLUMN "pdfFollowupDueAt" TIMESTAMP(3);
ALTER TABLE "AgreementAcceptance" ADD COLUMN "pdfFollowupClaimedAt" TIMESTAMP(3);
ALTER TABLE "AgreementAcceptance" ADD COLUMN "pdfFollowupSentAt" TIMESTAMP(3);
ALTER TABLE "AgreementAcceptance" ADD COLUMN "pdfAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AgreementAcceptance" ADD COLUMN "pdfNextAttemptAt" TIMESTAMP(3);
ALTER TABLE "AgreementAcceptance" ADD COLUMN "pdfGaveUpAt" TIMESTAMP(3);
