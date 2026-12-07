// AGREEMENT-PDF (2026-12-07): the signed email says the PDF "will follow"; the hourly retry now sends it. Pending
// acceptances (signed before the fix included) get their PDF stored and ONE follow-up email with it attached, to the
// operator with the admin copy; the next run sends nothing; a refused email is retried without a second upload.
// Real database and real renderer, Resend and Blob stubbed. Run: npx tsx scripts/agreement-pdf-followup-db-test.ts
// (needs DATABASE_URL — a local Postgres, never prod)
import { runBundled } from './esm-run';
process.exit(runBundled('scripts/agreement-pdf-followup-run.ts'));
