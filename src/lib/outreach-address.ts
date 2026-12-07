// Server only. GreenReserve's postal address, printed in the footer of every outreach email as CAN-SPAM
// requires. While it is empty, sendOutreachEmail() refuses to send — an outreach email without it would break
// the law. Read from the OUTREACH_POSTAL_ADDRESS environment variable (set in Vercel), not written in code,
// because this repository is public (Cam 2026-12-07, OUTREACH-ADDRESS). Kept out of lib/contact.ts, which
// client components import, so a server-only setting never sits in a client module.
export function postalAddressFrom(raw: string | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
}
export const OUTREACH_POSTAL_ADDRESS = postalAddressFrom(process.env.OUTREACH_POSTAL_ADDRESS);
