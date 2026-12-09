// COUNTER-MODE part 4c (Build 2026-12-09): a register checkout rings up ONCE per submit. The register sends a key it
// makes for each checkout (`submitKey`); the shop-sales route claims it before anything is rung up, so a double tap, a
// retried request or the same submit sent twice at once makes one sale, one booking per walk-in and one ledger line,
// and the repeat gets the first sale back instead of a second one.
//
// No new table: the claim is a RateLimit row, taken atomically (one INSERT … ON CONFLICT DO NOTHING … RETURNING, the
// way lib/send-caps claims a pay-link send), and the finished sale is a second row naming it. RateLimit rows are swept
// only after 31 days (lib/security-events), far past any retry.
//   regsubmit:<courseId>:<key>              the claim (taken before anything is rung up)
//   regsubmit-sale:<courseId>:<key>:<saleId> the sale that submit made (written once it is made)
// A submit that changed nothing (refused before any money moved) gives its claim back, so the same key may be sent
// again. One that may have moved money (rounds settled, or the request died half way) keeps it: a repeat of that key
// is told to look at Sales first, and the register then makes a new key.
import { prisma } from './prisma';

// No '_' or '%': the finished-sale lookup is a LIKE prefix (Prisma's startsWith doesn't escape its wildcards), and the
// row found is checked again against the exact prefix in JS.
export const SUBMIT_KEY_RE = /^[A-Za-z0-9-]{16,80}$/;
export const SUBMIT_BUSY = 'This sale is still being rung up — wait a moment.';
export const SUBMIT_UNKNOWN = 'This sale may already have been rung up — check Sales before ringing it up again.';

const claimKey = (courseId: string, key: string) => `regsubmit:${courseId}:${key}`;
const salePrefix = (courseId: string, key: string) => `regsubmit-sale:${courseId}:${key}:`;

/** A submit key from a request body: a well-formed one, or null (none sent: the sale is not de-duplicated, as before). */
export function readSubmitKey(v: unknown): string | null | 'bad' {
  if (v === undefined || v === null || v === '') return null;
  return typeof v === 'string' && SUBMIT_KEY_RE.test(v) ? v : 'bad';
}

export type SubmitClaim =
  | { claimed: true }
  /** The same submit already made this sale: answer with it. */
  | { claimed: false; saleId: string }
  /** The same submit is still running, or stopped half way. */
  | { claimed: false; saleId: null; busy: boolean };

async function finishedSale(courseId: string, key: string): Promise<string | null> {
  const prefix = salePrefix(courseId, key);
  const rows = await prisma.rateLimit.findMany({ where: { key: { startsWith: prefix } }, select: { key: true }, take: 5 });
  const row = rows.find(r => r.key.startsWith(prefix) && !r.key.slice(prefix.length).includes(':'));
  return row ? row.key.slice(prefix.length) : null;
}

/**
 * Claim a submit for this course. The first caller gets { claimed: true }; any other gets the sale the first one made,
 * waiting up to `waitMs` for a submit still running to finish (two copies of one request arriving together).
 */
export async function claimSubmit(courseId: string, key: string, waitMs = 4000): Promise<SubmitClaim> {
  const won = await prisma.$queryRaw<{ key: string }[]>`
    INSERT INTO "RateLimit" ("key", "count", "windowStart") VALUES (${claimKey(courseId, key)}, 1, now())
    ON CONFLICT ("key") DO NOTHING RETURNING "key"`;
  if (won.length) return { claimed: true };
  const until = Date.now() + waitMs;
  for (;;) {
    const saleId = await finishedSale(courseId, key);
    if (saleId) return { claimed: false, saleId };
    const claim = await prisma.rateLimit.findUnique({ where: { key: claimKey(courseId, key) }, select: { windowStart: true, count: true } });
    // count 2 = the claim was kept after a submit that may have moved money but made no sale.
    if (!claim || claim.count > 1 || Date.now() >= until) return { claimed: false, saleId: null, busy: !!claim && claim.count === 1 && Date.now() - claim.windowStart.getTime() < 60_000 };
    await new Promise(r => setTimeout(r, 200));
  }
}

/** The submit made this sale: a repeat of its key now gets it back. */
export async function finishSubmit(courseId: string, key: string, saleId: string): Promise<void> {
  await prisma.rateLimit.create({ data: { key: `${salePrefix(courseId, key)}${saleId}` } }).catch(() => {});
}

/** The submit changed nothing (refused before any money moved): give the key back so it can be sent again. */
export async function releaseSubmit(courseId: string, key: string): Promise<void> {
  await prisma.rateLimit.deleteMany({ where: { key: claimKey(courseId, key), count: 1 } });
}

/** The submit may have moved money but made no sale (rounds settled, items refused): keep the key spent for good. */
export async function spendSubmit(courseId: string, key: string): Promise<void> {
  await prisma.rateLimit.updateMany({ where: { key: claimKey(courseId, key) }, data: { count: 2 } });
}
