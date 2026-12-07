// STATEMENT-NAME (Cam 2026-12-07: a $143 check-in charge showed on his card as "ONLINE PAYMENTS BY STRIPE").
// The name a golfer sees on a card statement for a course's charges. Pure: no Stripe, no database (the account and
// the Course row are lib/statement-name-sync).
//
// Stripe's rules (docs.stripe.com/get-started/account/statement-descriptors and /connect/statement-descriptors,
// read 2026-12-07):
//   the full name (settings.payments.statement_descriptor): 5 to 22 characters, Latin only, at least one letter,
//     none of < > \ ' " *
//   the short name for card charges (settings.card_payments.statement_descriptor_prefix): 2 to 10 characters, the
//     same characters, at least one letter
//   a card charge with no per-charge suffix shows the FULL name. A short name shows only as SHORT NAME + "* " +
//     SUFFIX, and no charge of ours sends a suffix (the review of 2026-12-07: a suffix read at charge time changes
//     the request under a fixed idempotency key once a course gets its name, and Stripe refuses the retry). So every
//     charge on a course's account reads the full name: "MAPLE RUN GOLF CLUB".

export const DESCRIPTOR_MIN = 5;
export const DESCRIPTOR_MAX = 22;
export const PREFIX_MIN = 2;
/**
 * Stripe allows 10. The short name is set with the full one (Stripe resets it whenever the full name changes) but
 * shows only beside a per-charge suffix, which no charge sends; 9 leaves room for an 11-character one if that ever
 * changes.
 */
export const PREFIX_MAX = 9;

export type StatementName = { descriptor: string; prefix: string };

const hasLetter = (s: string) => /[A-Z]/.test(s);
const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, '');

/** At most `max` characters, ending on a whole word when that leaves enough of a name (`min`+ characters with a letter). */
function cut(s: string, max: number, min = DESCRIPTOR_MIN): string {
  if (s.length <= max) return s;
  const hard = tidy(s.slice(0, max));
  if (s[max] === ' ') return hard;
  const at = s.lastIndexOf(' ', max - 1);
  const whole = at > 0 ? tidy(s.slice(0, at)) : '';
  return whole.length >= min && hasLetter(whole) ? whole : hard;
}

/** The short name (2 to PREFIX_MAX characters, with a letter) for a full name that already passes Stripe's rules. */
export function prefixFor(descriptor: string): string {
  const d = tidy(descriptor.toUpperCase());
  const short = cut(d, PREFIX_MAX, 4);
  if (short.length >= PREFIX_MIN && hasLetter(short)) return short;
  // Its first 9 characters hold no letter ("18 19 20 GOLF LINKS"): the first number, then GOLF.
  const lead = (d.split(' ')[0] ?? '').replace(/[^A-Z0-9]/g, '').slice(0, PREFIX_MAX - 5);
  return tidy(`${lead} GOLF`);
}

/**
 * The statement name GreenReserve sets from a course's name, or null when the name holds nothing Stripe accepts
 * (no Latin letters or digits at all). Accents are dropped ("Château" → CHATEAU), apostrophes and Stripe's other
 * banned characters are removed ("St. Andrew's" → ST. ANDREWS), anything else outside A-Z 0-9 . & - becomes a
 * space. A name with no letter, or shorter than 5, gets GOLF after it ("1757" → 1757 GOLF).
 */
export function statementNameFor(courseName: string): StatementName | null {
  let s = String(courseName ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toUpperCase();
  s = s.replace(/['"`*<>\\‘’“”ʼ′]/g, '');
  s = tidy(s.replace(/[^A-Z0-9 .&-]/g, ' '));
  if (!/[A-Z0-9]/.test(s)) return null;
  if (s.length < DESCRIPTOR_MIN || !hasLetter(cut(s, DESCRIPTOR_MAX))) s = `${cut(s, DESCRIPTOR_MAX - 5)} GOLF`;
  const descriptor = cut(s, DESCRIPTOR_MAX);
  return { descriptor, prefix: prefixFor(descriptor) };
}

/**
 * A name the owner typed, held to Stripe's rules exactly (nothing is quietly rewritten except capitals and
 * spacing). The error is a sentence for the owner.
 */
export function checkStatementName(input: unknown): ({ ok: true } & StatementName) | { ok: false; error: string } {
  const s = (typeof input === 'string' ? input : '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!s) return { ok: false, error: 'Type the name golfers should see on their card statement.' };
  if (/[<>\\'"*‘’“”]/.test(s)) return { ok: false, error: 'Card statements can’t show < > \\ \' " or *. Take those out.' };
  if (/[^\x20-\x7E]/.test(s)) return { ok: false, error: 'Use plain English letters, numbers and spaces only.' };
  if (s.length < DESCRIPTOR_MIN || s.length > DESCRIPTOR_MAX) return { ok: false, error: `The name must be ${DESCRIPTOR_MIN} to ${DESCRIPTOR_MAX} characters.` };
  if (!hasLetter(s)) return { ok: false, error: 'The name needs at least one letter.' };
  return { ok: true, descriptor: s, prefix: prefixFor(s) };
}
