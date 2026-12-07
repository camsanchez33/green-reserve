// SUPPORT-AGENT: the page's pure parts. The answer is plain text; the only links made are https (a bare URL or a
// Markdown [label](https://…)), opened in a new tab with no referrer. Anything else (javascript:, http:, data:,
// relative paths) stays as text. A labelled link always shows its real host beside the label: the agent reads inbound
// email and texts, so a planted [Stripe dashboard](https://evil.example) must not pass as Stripe.
import type { ReactNode } from 'react';

export type Status = { ready: boolean; setUp: boolean; problem?: string; note: string };
export type Line = { kind: 'you' | 'agent' | 'tool' | 'error'; id: string; text: string };

const LABELS: Record<string, string> = { stripe: 'Stripe', resend: 'Resend', twilio: 'Twilio', notion: 'Notion', github: 'GitHub', slack: 'Slack', cal: 'Cal.com', calcom: 'Cal.com', sandbox: 'Sandbox' };
export const connectorName = (server: string) => LABELS[server.toLowerCase().split(/[^a-z0-9]+/)[0] ?? ''] ?? server;

/** The words for how a turn ended, or '' when it simply finished. */
export function endedWords(state: string): string {
  if (state === 'budget') return 'This conversation reached its $3 limit. Start a new one.';
  if (state === 'failed') return 'The agent gave up after retries. Try again.';
  if (state === 'ended') return 'This conversation has ended. Start a new one.';
  return '';
}

/** An https URL, or null. */
export function safeHttps(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null;
  } catch { return null; }
}

const LINK_RE = /\[([^\]\n]{1,200})\]\((https:\/\/[^\s)]+)\)|(https:\/\/[^\s<>()"']+)/g;

type Part = { text: string } | { text: string; href: string; host: string | null };
export function linkParts(text: string): Part[] {
  const out: Part[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK_RE)) {
    const at = m.index ?? 0;
    const rawUrl = (m[2] ?? m[3]).replace(/[.,;:!?]+$/, '');
    const href = safeHttps(rawUrl);
    if (!href) continue;
    if (at > last) out.push({ text: text.slice(last, at) });
    // The host is shown for a labelled link (a bare URL already shows it).
    out.push({ text: m[1] ?? rawUrl, href, host: m[1] ? new URL(href).host : null });
    last = at + (m[1] ? m[0].length : rawUrl.length);
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export function renderAnswer(text: string): ReactNode[] {
  return linkParts(text).map((p, i) => 'href' in p
    ? <span key={i}><a href={p.href} target="_blank" rel="noopener noreferrer nofollow">{p.text}</a>{p.host ? ` (${p.host})` : ''}</span>
    : <span key={i}>{p.text}</span>);
}
