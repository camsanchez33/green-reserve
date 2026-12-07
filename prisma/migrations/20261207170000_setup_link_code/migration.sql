-- SETUP-LINK-CODE (Cam 2026-12-07): a setup link asks for a 6-digit code, emailed to the link's own address at the
-- moment of use, before a password can be set. The code's state lives on the link. Additive: nullable or defaulted
-- columns, no backfill. A link already sent has none of these set and simply asks for its first code.
ALTER TABLE "SetupLink" ADD COLUMN "codeHash" TEXT;
ALTER TABLE "SetupLink" ADD COLUMN "codeExpiresAt" TIMESTAMP(3);
ALTER TABLE "SetupLink" ADD COLUMN "codeAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "SetupLink" ADD COLUMN "codeSentAt" TIMESTAMP(3);
ALTER TABLE "SetupLink" ADD COLUMN "codeVerifiedAt" TIMESTAMP(3);
ALTER TABLE "SetupLink" ADD COLUMN "codeProofHash" TEXT;
