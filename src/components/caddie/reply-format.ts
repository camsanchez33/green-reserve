// CADDIE reply formatting (Cam 2026-12-08: "replies shouldnt look like this"). Pure: turns the model's text into a
// small tree the widget renders as React elements (never HTML). Supported: paragraphs, **bold**, *italic*, numbered
// and bullet lists, headings (as bold), `code` (plain text), [Text](/dashboard/x) links and bare dashboard paths.
// Every link decision goes through caddieLinkParts (lib/caddie-links): this file never creates a link it didn't
// return. Anything else, an https address included, stays plain text (our own https://greenreserve.app/dashboard…
// addresses are made relative first: sameSitePaths).
import { caddieLinkParts, isDashboardPath } from '@/lib/caddie-links';
import { DASHBOARD_PAGES } from '@/lib/birdie/knowledge-operator';

export type Run = { text: string; bold?: boolean; italic?: boolean; href?: string };
export type Block =
  | { kind: 'p'; lines: Run[][] }
  | { kind: 'ol' | 'ul'; start?: number; items: Run[][][] }
  | { kind: 'src'; runs: Run[] };

const base = (p: string) => p.split(/[?#]/)[0];
const pageFor = (path: string) => DASHBOARD_PAGES.find(p => p.href === path) ?? DASHBOARD_PAGES.find(p => base(p.href) === base(path));

/** A page's name: DASHBOARD_PAGES label, else a short readable name from the last path segment. */
export function pageName(path: string): string {
  const known = pageFor(path);
  if (known) return known.label;
  const seg = base(path).split('/').filter(Boolean).pop() ?? 'dashboard';
  const s = seg === 'dashboard' ? 'Dashboard' : seg.replace(/[-_]+/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// A bare path: /dashboard, then / ? or # and non-space characters; trailing punctuation is not part of it.
const BARE_RE = /(?<![\](\w/.])(\/dashboard(?:[/?#][^\s\\)\]]*)?)/g;
const trimPath = (raw: string) => { const m = /^(.*?)([.,;:!?]*)$/.exec(raw)!; return [m[1], m[2]] as const; };
// "**Schedule** at /dashboard/schedules": the bold name already is the page; keep the name as the link, drop the path.
const COLLAPSE_RE = /\*\*([^*\n]{1,80})\*\*(\s+(?:at|on)\s+)(\/dashboard(?:[/?#][^\s\\)\]]*)?)/gi;

function linkBarePaths(s: string): string {
  s = s.replace(COLLAPSE_RE, (all, name: string, _sep: string, raw: string) => {
    const [path, tail] = trimPath(raw);
    if (!isDashboardPath(path) || pageName(path).toLowerCase() !== name.trim().toLowerCase()) return all;
    return `[**${name.trim()}**](${path})${tail}`;
  });
  return s.replace(BARE_RE, (all, raw: string) => {
    const [path, tail] = trimPath(raw);
    return isDashboardPath(path) ? `[${pageName(path)}](${path})${tail}` : all;
  });
}

const EMPH_RE = /\*\*([^*\n]+?)\*\*|(?<![\w*])\*([^*\s][^*\n]*?)\*(?![\w*])|`([^`\n]+)`/g;
const clean = (t: string) => t.replace(/\*\*/g, '').replace(/`/g, '');

function emphasis(text: string, href?: string): Run[] {
  const out: Run[] = [];
  let last = 0;
  const push = (r: Run) => { if (r.text) out.push(href ? { ...r, href } : r); };
  for (const m of text.matchAll(EMPH_RE)) {
    const at = m.index ?? 0;
    push({ text: clean(text.slice(last, at)) });
    if (m[1] !== undefined) push({ text: clean(m[1]), bold: true });
    else if (m[2] !== undefined) push({ text: clean(m[2]), italic: true });
    else push({ text: m[3] });
    last = at + m[0].length;
  }
  push({ text: clean(text.slice(last)) });
  return out;
}

// CADDIE-CLEAN (Cam 2026-12-08): "[Tee Sheet](https://greenreserve.app/dashboard)" showed as plain text. Our own site's
// https address of a dashboard page (exactly greenreserve.app or www.greenreserve.app, https only, nothing between the
// host and /dashboard) becomes the relative path first, so caddieLinkParts makes it a page link. Every other address
// (another host, http, a look-alike host) is left exactly as written and stays plain text.
const SAME_SITE_RE = /(?<![\w.+\-/:@])https:\/\/(?:www\.)?greenreserve\.app(\/dashboard[^\s)\]]*)/gi;
export const sameSitePaths = (s: string) => s.replace(SAME_SITE_RE, (all, raw: string) => {
  const [path, tail] = trimPath(raw);
  return isDashboardPath(path) ? path + tail : all;
});

export function parseInline(s: string): Run[] {
  const out: Run[] = [];
  for (const p of caddieLinkParts(linkBarePaths(sameSitePaths(s)))) out.push(...emphasis(p.text, p.kind === 'page' ? p.href : undefined));
  return out;
}

const ITEM_RE = /^(\s*)(?:(\d{1,3})[.)]|([-*•]))\s+(.*)$/;
const SOURCE_RE = /(^|\n)(From \[[^\n]*)$/;

export function parseReply(text: string): Block[] {
  let body = text.replace(/\r\n?/g, '\n').trimEnd();
  const blocks: Block[] = [];
  let src: Block | null = null;
  const sm = SOURCE_RE.exec(body);
  if (sm) { body = body.slice(0, sm.index); src = { kind: 'src', runs: parseInline(sm[2]) }; }
  let para: string[] = [];
  let list: { kind: 'ol' | 'ul'; start?: number; items: string[][] } | null = null;
  const flushPara = () => { if (para.length) blocks.push({ kind: 'p', lines: para.map(parseInline) }); para = []; };
  const flushList = () => {
    if (list) blocks.push({ kind: list.kind, start: list.start, items: list.items.map(it => it.map(parseInline)) });
    list = null;
  };
  for (const raw of body.split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) { flushPara(); continue; } // a list survives a blank line: "1.\n\n2." is one list
    const h = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
    if (h) { flushPara(); flushList(); blocks.push({ kind: 'p', lines: [[{ text: clean(h[1].replace(/#+\s*$/, '')), bold: true }]] }); continue; }
    const m = ITEM_RE.exec(line);
    if (m) {
      flushPara();
      const kind = m[2] ? 'ol' : 'ul';
      if (list && list.kind !== kind) flushList();
      if (!list) list = { kind, start: m[2] ? Number(m[2]) : undefined, items: [] };
      list.items.push([m[4]]);
      continue;
    }
    if (list && /^\s+/.test(line)) { list.items[list.items.length - 1].push(line.trim()); continue; }
    flushList();
    para.push(line.trim());
  }
  flushPara(); flushList();
  if (src) blocks.push(src);
  return blocks;
}
