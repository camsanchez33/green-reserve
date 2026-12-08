import { staffCodeText } from './sms-copy';
// Perf (cold start): the Twilio SDK (~3.5 MB bundled) loads on the first text sent, not with every route that
// can send one (operator bookings and others). sendSms() and sendSmsOtp() stay the only senders.
import type twilio from 'twilio';
import { logSent, type SendMeta } from './sent-messages';
import { hasSmsConsent, recordSmsConsent, type SmsScope } from './sms-consent';
import { SMS_NO_CONSENT } from './sms-consent-copy';

/** SMS-1: thrown when a number hasn't agreed to texts. Staff routes turn it into "read them the script". */
export class SmsNoConsentError extends Error {
  readonly needsConsent = true;
  /** DUPLICATE-GUARD (lib/send-caps sendDefinitelyRefused): refused before Twilio was asked — nothing went. */
  readonly notSent = true;
  constructor() { super(SMS_NO_CONSENT); this.name = 'SmsNoConsentError'; }
}

let _client: ReturnType<typeof twilio> | null = null;
async function getClient() {
  if (!_client) {
    const { default: twilio } = await import('twilio');
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    const from = process.env.TWILIO_FROM_NUMBER;
    console.log('[twilio] init — SID:', sid ? sid.slice(0, 6) + '…' + sid.slice(-4) : 'MISSING', '| FROM:', from || 'MISSING');
    _client = twilio(sid, token);
  }
  return _client;
}

export async function sendSmsOtp(to: string, code: string) {
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!isNorthAmericanNumber(to)) throw new Error('Codes are only texted to US and Canadian numbers.');
  const toMasked = to.slice(0, 3) + '…' + to.slice(-4);
  console.log('[twilio] sendSmsOtp — to:', toMasked, '| from:', from || 'MISSING');
  try {
    const msg = await (await getClient()).messages.create({
      to,
      from,
      body: staffCodeText(code),
    });
    console.log('[twilio] message sent — SID:', msg.sid, '| status:', msg.status);
    // BRAIN-1b: the send log keeps that a code went out, never the code.
    await logSent({ kind: 'sign_in_code_text', channel: 'sms', to, status: 'sent', providerId: msg.sid });
  } catch (err: unknown) {
    const e = err as { code?: number; message?: string; status?: number; moreInfo?: string };
    console.error('[twilio] sendSmsOtp FAILED — code:', e?.code, '| status:', e?.status, '| message:', e?.message, '| moreInfo:', e?.moreInfo);
    await logSent({ kind: 'sign_in_code_text', channel: 'sms', to, status: 'failed', error: e?.message ?? String(err) });
    throw err;
  }
}

/** 555-0100 to 555-0199 in any North American area code: reserved for fiction, never a real line. */
export function isFictionalNumber(phone: string): boolean {
  const d = phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 && d.slice(3, 7) === '5550' && d[7] === '1';
}

/**
 * AUDIT-1 (toll fraud): we only ever text US and Canadian numbers. A number
 * typed with another country code — on any public form — is never sent to, so
 * nobody can run up Twilio's bill with premium-rate international numbers.
 * Bare 10-digit numbers are North American; so is 1 + 10 digits; "+" must be +1.
 */
export function isNorthAmericanNumber(phone: string): boolean {
  const d = phone.replace(/\D/g, '');
  if (phone.trim().startsWith('+')) return /^1\d{10}$/.test(d);
  return d.length === 10 || (d.length === 11 && d[0] === '1');
}

/** Whether text messages can be sent at all (Twilio env present). */
export const smsConfigured = () => !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER);

/** PAY-1: one plain text message (the counter's "Text pay link"). Throws on failure. */
/**
 * ALERTS-2: `consentScope` names the consent this text needs. Every text before tee time
 * alerts is a booking text, so it defaults to 'bookings'; only the alert sender passes 'alerts'.
 */
export async function sendSms(to: string, body: string, meta: SendMeta & { consentScope?: SmsScope } = { kind: 'text' }) {
  const { consentScope = 'bookings', ...sendMeta } = meta;
  meta = sendMeta;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN || !from) {
    throw Object.assign(new Error('Text messages are not set up (Twilio)'), { notSent: true });
  }
  // AUDIT-1: never a number outside the US and Canada (toll fraud).
  if (!isNorthAmericanNumber(to)) {
    await logSent({ ...meta, channel: 'sms', to, status: 'skipped', error: 'not a US or Canadian number' });
    throw Object.assign(new Error('Texts only go to US and Canadian numbers — email them instead.'), { notSent: true });
  }
  // Cam 2026-10-28: 555-0100–0199 is the fictional block (sample data) — never texted.
  if (isFictionalNumber(to)) {
    await logSent({ ...meta, channel: 'sms', to, status: 'skipped', error: 'fictional number' });
    throw Object.assign(new Error('That is a sample phone number (555-01xx) — no text was sent.'), { notSent: true });
  }
  // SMS-1 (Twilio A2P 10DLC): only a number that said yes — on a web form or out loud to staff.
  if (!(await hasSmsConsent(to, consentScope))) {
    await logSent({ ...meta, channel: 'sms', to, status: 'skipped', error: 'no text consent' });
    throw new SmsNoConsentError();
  }
  // BRAIN-1b: every text lands in the send log (kind and ids, never the body).
  let msg;
  try {
    msg = await (await getClient()).messages.create({ to, from, body });
  } catch (err) {
    await logSent({ ...meta, channel: 'sms', to, status: 'failed', error: err instanceof Error ? err.message : String(err) });
    // 21610: the number replied STOP (Twilio blocks it) — record the opt-out so we stop asking.
    if ((err as { code?: number })?.code === 21610) {
      await recordSmsConsent(to, 'opt_out', { method: 'carrier' });
      throw Object.assign(new Error('This number replied STOP to our texts — email them instead.'), { notSent: true });
    }
    throw err;
  }
  await logSent({ ...meta, channel: 'sms', to, status: 'sent', providerId: msg.sid });
  console.log('[twilio] sendSms — to:', to.slice(0, 3) + '…' + to.slice(-4), '| SID:', msg.sid);
}
