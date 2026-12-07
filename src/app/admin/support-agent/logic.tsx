// SUPPORT-AGENT: the page's pure parts. The answer is plain text; the only links made are https (a bare URL or a
// Markdown [label](https://…)), opened in a new tab with no referrer. Anything else (javascript:, http:, data:,
// relative paths) stays as text.
import type { ReactNode } from 'react';

export type Status = { ready: boolean; setUp: boolean; problem?: string; note: string };
export type Line = { kind: 'you' | 'agent' | 'tool' | 'error'; id: string; text: string };

const LABELS: Record<string, string> = { stripe: 'Stripe', resend: 'Resend', twilio: 'Twilio', notion: 'Notion', github: 'GitHub', slack: 'Slack', cal: 'Cal.com', calcom: 'Cal.com', sandbox: 'Sandbox' };
export const connectorName = (server: string) => LABELS[server.toLowerCase().split(/[^a-z0-9]+/)[0] ?? ''] ?? server;

/** The words for how a turn ended, or '' when it simply finished. */
export function endedWords(state: string): string {
  if (state === 'budget') return 'This conversation reached its $5 limit. Start a new one.';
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

export function linkParts(text: string): ({ text: string } | { text: string; href: string })[] {
  const out: ({ text: string } | { text: string; href: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK_RE)) {
    const at = m.index ?? 0;
    const rawUrl = (m[2] ?? m[3]).replace(/[.,;:!?]+$/, '');
    const href = safeHttps(rawUrl);
    if (!href) continue;
    if (at > last) out.push({ text: text.slice(last, at) });
    out.push({ text: m[1] ?? rawUrl, href });
    last = at + (m[1] ? m[0].length : rawUrl.length);
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export function renderAnswer(text: string): ReactNode[] {
  return linkParts(text).map((p, i) => 'href' in p
    ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer nofollow">{p.text}</a>
    : <span key={i}>{p.text}</span>);
}
