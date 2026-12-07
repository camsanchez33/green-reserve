// CADDIE: which parts of an answer become links. Pure (client and tests). Two kinds only:
//   - a dashboard page, written [Open Schedule](/dashboard/schedules): an in-app link, as the assistant always had;
//   - an https address, bare or [label](https://…): opened in a new tab with no referrer, and a labelled one always
//     shows its real host beside the label (as the support agent does), so a planted [Revenue](https://evil.example)
//     can't pass as a GreenReserve page.
// Anything else (javascript:, http:, data:, another path, an address with a user name) stays plain text.

export type LinkPart = { kind: 'text'; text: string } | { kind: 'page'; text: string; href: string } | { kind: 'web'; text: string; href: string; host: string | null };

/** An https URL with no user name or password, or null. */
export function safeHttps(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null;
  } catch { return null; }
}

/** A dashboard path: /dashboard alone or followed by / ? or #, no backslash, no second slash at the start. */
export const isDashboardPath = (p: string) => /^\/dashboard(?:[/?#][^\s\\]*)?$/.test(p) && !p.startsWith('//');

const LINK_RE = /\[([^\]\n]{1,200})\]\((\/dashboard[^\s)]*|https:\/\/[^\s)]+)\)|(https:\/\/[^\s<>()"'\]]+)/g;

export function caddieLinkParts(text: string): LinkPart[] {
  const out: LinkPart[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK_RE)) {
    const at = m.index ?? 0;
    let part: LinkPart | null = null;
    let len = m[0].length;
    if (m[1] !== undefined && m[2].startsWith('/')) {
      if (isDashboardPath(m[2])) part = { kind: 'page', text: m[1], href: m[2] };
    } else {
      const rawUrl = (m[2] ?? m[3]).replace(/[.,;:!?]+$/, '');
      const href = safeHttps(rawUrl);
      if (href) part = { kind: 'web', text: m[1] ?? rawUrl, href, host: m[1] !== undefined ? new URL(href).host : null };
      if (m[1] === undefined) len = rawUrl.length;
    }
    if (!part) continue;
    if (at > last) out.push({ kind: 'text', text: text.slice(last, at) });
    out.push(part);
    last = at + len;
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
  return out;
}
