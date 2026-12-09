// COUNTER-MODE part 4b (Cam 2026-12-08: "Count by bill and coin"): a drawer counted bill by bill and coin by coin.
// Pure, so the open and close-out screens (client) and lib/register-open, lib/register-close (server) total a count the
// same way. The server never trusts a total sent beside a count: the locked amount is what the count adds up to.
// Coins are counted one by one (quarters, dimes, nickels, pennies), as the close-out already counted them (Build's
// choice, not yet seen by Cam: one coin row each, no "coin total" box).

export const CASH_DENOMS: readonly { cents: number; label: string; key: string }[] = [
  { cents: 10000, label: '$100', key: 'd100' },
  { cents: 5000, label: '$50', key: 'd50' },
  { cents: 2000, label: '$20', key: 'd20' },
  { cents: 1000, label: '$10', key: 'd10' },
  { cents: 500, label: '$5', key: 'd5' },
  { cents: 100, label: '$1', key: 'd1' },
  { cents: 25, label: '25¢', key: 'c25' },
  { cents: 10, label: '10¢', key: 'c10' },
  { cents: 5, label: '5¢', key: 'c5' },
  { cents: 1, label: '1¢', key: 'c1' },
];
/** How many of one bill or coin at most (a typo guard). */
export const MAX_PIECES = 9999;

export type CashCounts = Record<string, number>;

/** The count's total in cents. */
export function countTotalCents(counts: CashCounts): number {
  return CASH_DENOMS.reduce((s, d) => s + (counts[d.key] ?? 0) * d.cents, 0);
}

/**
 * A count from a request: every key a known bill or coin, every value a whole number 0..MAX_PIECES. Absent (null or
 * undefined) = no count sent. Returns the cleaned count (every denomination, zeros included) and its total.
 */
export function parseCounts(raw: unknown): { ok: true; counts: CashCounts | null; totalCents: number | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, counts: null, totalCents: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Count each bill and coin.' };
  const known = new Set(CASH_DENOMS.map(d => d.key));
  const counts: CashCounts = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!known.has(k)) return { ok: false, error: 'Count each bill and coin.' };
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > MAX_PIECES) return { ok: false, error: `Count each bill and coin as a whole number up to ${MAX_PIECES}.` };
    counts[k] = n;
  }
  const full: CashCounts = Object.fromEntries(CASH_DENOMS.map(d => [d.key, counts[d.key] ?? 0]));
  return { ok: true, counts: full, totalCents: countTotalCents(full) };
}
