// Code autofill (Cam 2026-12-05: "whenever a page asks for verification for something, can we have it be an
// autofill"). The rules behind <CodeInput> (components/ui/CodeInput.tsx), kept pure so scripts/code-autofill-test.ts
// can check them without a browser. Client-safe: no server imports.
//
//   'digits'   a 6-digit code (emailed or texted sign-in codes, authenticator codes on their own).
//   'app'      an authenticator code OR a recovery code (xxxx-xxxx, letters and digits). Only a full 6-digit
//              authenticator code is sent by itself; a recovery code is sent with the button or Enter.
//
// What is sent by itself: only a value that arrived whole. A paste or fill that had MORE characters than a code
// (cut to fit) or fewer is shown but never sent on its own, and the same value is never sent twice in a row.

export type CodeKind = 'digits' | 'app';

export const CODE_LENGTH = 6;
/** The longest a recovery code is when typed with its dash (xxxx-xxxx). */
const APP_MAX = 9;

export type CleanedCode = { value: string; complete: boolean };

/** What the box keeps of what was typed, pasted or filled, and whether it is a whole code as it came. */
export function cleanCode(raw: string, kind: CodeKind = 'digits', length = CODE_LENGTH): CleanedCode {
  const s = String(raw ?? '');
  if (kind === 'app') {
    const kept = s.replace(/[^0-9a-zA-Z-]/g, '');
    const value = kept.slice(0, APP_MAX);
    // An authenticator code is all digits (spaces from "123 456" are dropped above).
    return { value, complete: kept.length === value.length && new RegExp(`^\\d{${length}}$`).test(value) };
  }
  const digits = s.replace(/\D/g, '');
  const value = digits.slice(0, length);
  return { value, complete: digits.length === length };
}

/**
 * Sends a whole code once. offer() answers true exactly once for each whole code: not while the page is busy
 * (a check already on its way), not for a part code, and not for the same code again until it has been changed.
 */
export function autoSubmitGate() {
  let last: string | null = null;
  return {
    offer(value: string, complete: boolean, busy: boolean): boolean {
      if (!complete) { last = null; return false; }
      if (busy || value === last) return false;
      last = value;
      return true;
    },
  };
}

/** The last line of a text that carries a code, for WebOTP and the phone's own code autofill: "@host #code". */
export function domainBoundLine(code: string, base: string = process.env.NEXT_PUBLIC_URL || 'https://greenreserve.app'): string {
  let host = 'greenreserve.app';
  try { host = new URL(base).hostname || host; } catch { /* a bad setting keeps the live host */ }
  return `@${host} #${code}`;
}
