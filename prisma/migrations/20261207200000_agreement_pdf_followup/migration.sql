-- AGREEMENT-PDF (2026-12-07): the signed email says a PDF "will follow"; the hourly retry now sends that follow-up once.
-- Additive: two nullable columns on AgreementAcceptance (follow-up owed, follow-up sent). No backfill: a row whose PDF
-- never rendered has pdfUrl NULL and is picked up by the retry, which sets the first column itself.
ALTER TABLE "AgreementAcceptance" ADD COLUMN "pdfFollowupDueAt" TIMESTAMP(3);
ALTER TABLE "AgreementAcceptance" ADD COLUMN "pdfFollowupSentAt" TIMESTAMP(3);
