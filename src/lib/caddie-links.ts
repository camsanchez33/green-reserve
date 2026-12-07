// CADDIE: which parts of an answer become links. Pure (client and tests). Dashboard pages only, as the old assistant
// (BirdieWidget) did: [Open Schedule](/dashboard/schedules) becomes an in-app link. Nothing else is ever clickable:
// an https address, javascript:, another path or anything a golfer or the course typed stays plain text.

export type LinkPart = { kind: 'text'; text: string } | { kind: 'page'; text: string; href: string };

/** A dashboard path: /dashboard alone or followed by / ? or #, no backslash, no second slash at the start. */
export const isDashboardPath = (p: string) => /^\/dashboard(?:[/?#][^\s\\]*)?$/.test(p) && !p.startsWith('//');

const LINK_RE = /\[([^\]\n]{1,200})\]\((\/dashboard[^\s)]*)\)/g;

export function caddieLinkParts(text: string): LinkPart[] {
  const out: LinkPart[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK_RE)) {
    if (!isDashboardPath(m[2])) continue;
    const at = m.index ?? 0;
    if (at > last) out.push({ kind: 'text', text: text.slice(last, at) });
    out.push({ kind: 'page', text: m[1], href: m[2] });
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
  return out;
}
