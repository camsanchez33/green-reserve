// SETUP-LINK-CODE (Cam 2026-12-07): a setup link sets a password only after its emailed code was typed back in the
// same browser (lib/setup-link-code). Tests written before that step, which are about what comes after it, use
// this to put a link in the "code verified, in this browser" state directly: codeVerifiedAt now, the proof's hash
// on the link, and the cookie a request must carry. The real send → type → verify path through the routes is
// tested in scripts/setup-link-code-db-test.ts. Not a test itself (the CI loop runs scripts/*-test.ts).
import { prisma } from '../src/lib/prisma';
import { hashToken } from '../src/lib/token-hash';
import { newSetupProof, SETUP_CODE_COOKIE } from '../src/lib/setup-link-code';

/** Marks the link verified and returns the Cookie header for the request that uses it. */
export async function codeVerifiedCookie(token: string, now = new Date()): Promise<string> {
  const proof = newSetupProof();
  await prisma.setupLink.updateMany({ where: { tokenHash: hashToken(token) }, data: { codeVerifiedAt: now, codeProofHash: hashToken(proof) } });
  return `${SETUP_CODE_COOKIE}=${proof}`;
}
