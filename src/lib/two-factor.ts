import { prisma } from '@/lib/prisma';
import { sendTwoFactorCodeEmail } from '@/lib/email';
import { sendSmsOtp } from '@/lib/twilio';
import bcrypt from 'bcryptjs';
import { randomInt } from 'crypto';
import type { CourseOperator } from '@prisma/client';
import { mayIssueSecondFactor } from '@/lib/login-guard';

/** Audit 2026-11-24 M8: an account had as many new codes (each with 5 tries) as it asked for. */
export class TooManyCodesError extends Error {
  constructor() { super('Too many sign-in codes for this account in the last hour'); this.name = 'TooManyCodesError'; }
}
export const TOO_MANY_CODES_MESSAGE = 'Too many sign-in codes were sent to this account in the last hour. Try again later.';

/**
 * Race review 2026-12-05 (PR 635): the account's sign-in email changed between the caller's read of the row and the
 * code's write (lib/owner-email-change). No code is stored and nothing is sent: the address the caller read is no
 * longer the account's, and a right code from it would have confirmed the new one. Callers answer as for a sign-in
 * that must start again.
 */
export class AccountChangedError extends Error {
  constructor() { super('The account changed while its sign-in code was being issued'); this.name = 'AccountChangedError'; }
}

// The stored code carries the channel it actually went out on ('email:<hash>' /
// 'sms:<hash>'), so the verify step knows whether a right code also proves the
// inbox (Cam 2026-10-27: an owner who signs in with an emailed code is not sent
// back to "confirm your email"). A stored value with neither prefix is unknown.
export type CodeChannel = 'email' | 'sms' | null;
export function readStoredCode(stored: string): { channel: CodeChannel; hash: string } {
  if (stored.startsWith('email:')) return { channel: 'email', hash: stored.slice(6) };
  if (stored.startsWith('sms:')) return { channel: 'sms', hash: stored.slice(4) };
  return { channel: null, hash: stored };
}

// Generates a fresh 6-digit code, stores its hash on the operator, and sends it
// via the requested channel — falling back to email if SMS was requested but no
// phone number is on file. Shared by login (initial send) and the resend endpoint.
export async function issueTwoFactorCode(operator: CourseOperator, methodOverride?: string) {
  const requested = methodOverride || operator.twoFactorMethod;
  const method = requested === 'sms' && operator.phone ? 'sms' : 'email';
  console.log('[2fa] issueTwoFactorCode — operatorId:', operator.id, '| requested:', requested, '| resolved:', method, '| hasPhone:', !!operator.phone);

  if (!(await mayIssueSecondFactor('operator', operator.id))) throw new TooManyCodesError();

  const code = randomInt(100000, 1000000).toString();
  const hashedCode = await bcrypt.hash(code, 10);
  // Race review 2026-12-05: written only while the row still carries the email read by the caller, and sent only when
  // the write landed. An email change (which clears any code) that commits after this write leaves the sent code dead.
  const stored = await prisma.courseOperator.updateMany({
    where: { id: operator.id, email: operator.email },
    data: { twoFactorCode: `${method}:${hashedCode}`, twoFactorCodeExpiry: new Date(Date.now() + 10 * 60 * 1000) },
  });
  if (stored.count !== 1) throw new AccountChangedError();

  let actualMethod = method;

  if (method === 'sms') {
    console.log('[2fa] sending via SMS');
    try {
      await sendSmsOtp(operator.phone, code);
    } catch (smsErr) {
      console.error('[2fa] SMS failed, falling back to email:', smsErr);
      actualMethod = 'email';
      // A fresh code for the email: the SMS may have landed despite the error, and a
      // code that also sits on the phone must not count as proof of the inbox.
      const emailCode = randomInt(100000, 1000000).toString();
      const swapped = await prisma.courseOperator.updateMany({ where: { id: operator.id, email: operator.email }, data: { twoFactorCode: `email:${await bcrypt.hash(emailCode, 10)}` } });
      if (swapped.count !== 1) throw new AccountChangedError();
      await sendTwoFactorCodeEmail({ operatorName: operator.name, operatorEmail: operator.email, code: emailCode });
    }
  } else {
    console.log('[2fa] sending via email — operatorId:', operator.id); // L13: the row id, never the address
    await sendTwoFactorCodeEmail({ operatorName: operator.name, operatorEmail: operator.email, code });
  }

  return { method: actualMethod, phoneLast4: operator.phone ? operator.phone.slice(-4) : null };
}
