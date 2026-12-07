// SETUP-LINK-CODE (Cam 2026-12-07: "the first page they open when starting their setup is create password; don't you
// think it should have some verification?"): a setup link no longer sets a password on its own. The link sits in an
// email that can be forwarded, read in a shared inbox or leaked, so at the moment of use a fresh 6-digit code goes to
// the link's own address; only someone who can read that inbox NOW gets to choose the password.
//
// The rules, in one place (the doors that use them are in lib/setup-link: sendSetupLinkCode, verifySetupLinkCode,
// useSetupLink):
//   - A code is asked for with a button, never on page load: link scanners and prefetchers open links.
//   - It goes to SetupLink.email, which a working link has already been checked to be the recipient's current
//     address. No address is ever taken from a request.
//   - It works for 10 minutes, once, and dies after 5 wrong tries. One live code per link: a new one replaces it.
//   - Only an HMAC under the server secret is stored (as the member log-in code, lib/member-login-code), bound to the
//     link's id, so a copy of the table can't be turned back into codes and a code for one link is nothing on another.
//   - A right code leaves a proof in an httpOnly cookie (only its SHA-256 is stored on the link). Set-password needs
//     that cookie AND a codeVerifiedAt inside SETUP_CODE_VERIFIED_MS, so someone else holding the same link can't
//     ride on the owner's verification from another browser.
//   - Sends are capped per link and per address, wrong tries per address; all three fail CLOSED (lib/rate-limit).
//   - Over its whole life a link sends at most 20 codes (fails closed too), and 20 wrong codes in total revoke it
//     (GreenReserve sends a new one), so the hourly caps can't be waited out for a week of guessing.
// This file is the pure part plus the hashing: no database, no request.
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';

export const SETUP_CODE_TTL_MS = 10 * 60 * 1000;
export const SETUP_CODE_MAX_TRIES = 5;
/** How long after a right code the password can still be set. */
export const SETUP_CODE_VERIFIED_MS = 30 * 60 * 1000;
export const SETUP_CODES_PER_LINK_HOUR = 5;
export const SETUP_CODES_PER_IP_HOUR = 10;
/** Over a link's whole life (7 days): codes sent, and wrong codes typed. At the second the link is revoked and
 *  GreenReserve sends a new one. */
export const SETUP_CODES_PER_LINK_LIFE = 20;
export const SETUP_CODE_WRONG_PER_LINK_LIFE = 20;
export const SETUP_CODE_LIFE_WINDOW_S = 7 * 24 * 60 * 60;
export const SETUP_CODE_TRIES_PER_IP = 30;
export const SETUP_CODE_TRIES_WINDOW_S = 15 * 60;
/** The proof of a right code, kept by the browser that typed it. Sent only to /api/setup. */
export const SETUP_CODE_COOKIE = 'gr_setup_code';
export const SETUP_CODE_COOKIE_PATH = '/api/setup';

/** The one answer to every code that isn't right: wrong, expired, used, replaced or out of tries. */
export const SETUP_CODE_WRONG = 'That code didn’t work. Check it, or send a new one.';
export const SETUP_CODE_NEEDED = 'Enter the code we emailed you, then choose your password.';
export const SETUP_CODE_TOO_MANY = 'Too many codes for now. Try again in a little while.';
export const SETUP_CODE_SEND_FAILED = 'We couldn’t send the code. Try again in a moment.';

const rawSecret = process.env.JWT_SECRET || (process.env.NODE_ENV !== 'production' ? 'dev-secret-change-me' : undefined);
if (!rawSecret) throw new Error('JWT_SECRET is not set — refusing to issue setup-link codes in production');
const KEY = `setup-link-code:${rawSecret}`;

/** Six digits, leading zeros kept. */
export function newSetupCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

/** What is stored for a code: an HMAC of the link's id and the code. */
export function hashSetupCode(linkId: string, code: string): string {
  return createHmac('sha256', KEY).update(`${linkId}\n${code}`).digest('hex');
}

/** Is `code` the one whose HMAC is stored on this link? Constant time. */
export function setupCodeMatches(linkId: string, code: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !/^\d{6}$/.test(code)) return false;
  const want = Buffer.from(storedHash, 'hex');
  const got = Buffer.from(hashSetupCode(linkId, code), 'hex');
  return want.length === got.length && timingSafeEqual(want, got);
}

/** The cookie's value after a right code: 32 random bytes, base64url. Only its SHA-256 is stored. */
export function newSetupProof(): string {
  return randomBytes(32).toString('base64url');
}

/** The proof cookie from a request, or '' (a route's NextRequest and a plain Request both carry the header). */
export function readSetupProof(req: Request): string {
  const header = req.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === SETUP_CODE_COOKIE) {
      const v = part.slice(i + 1).trim();
      return /^[A-Za-z0-9_-]{43}$/.test(v) ? v : '';
    }
  }
  return '';
}

/** "j•••@course.com": the first character and the domain, so the page can say where the code goes without printing
 *  the address. Anything that isn't an address is shown as nothing. */
export function maskEmail(email: string): string {
  const e = String(email ?? '').trim();
  const at = e.lastIndexOf('@');
  if (at < 1 || at === e.length - 1) return '';
  return `${Array.from(e)[0]}•••${e.slice(at)}`;
}
