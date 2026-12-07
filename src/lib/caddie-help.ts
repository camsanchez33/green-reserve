// CADDIE help answers (Cam 2026-12-07): the optional eighth custom tool, get_help(topic). It answers how-to questions
// from the dashboard guide the old assistant has always read (lib/birdie/knowledge-operator: OPERATOR_KNOWLEDGE and
// DASHBOARD_PAGES), never from course data. Pure: no database, no env, no login; the same text for every course.
// Simple keyword scoring picks the sections that match the topic best; the result is plain text, capped.
import { OPERATOR_KNOWLEDGE, DASHBOARD_PAGES } from './birdie/knowledge-operator';

/** The longest help answer Caddie is sent. */
export const HELP_MAX_CHARS = 6_000;
/** At most this many sections per answer. */
export const HELP_MAX_SECTIONS = 3;

export type HelpSection = { title: string; body: string };

/** The guide split at its "## " headings, plus the page list as its own section. */
export function helpSections(): HelpSection[] {
  const out: HelpSection[] = [];
  for (const part of OPERATOR_KNOWLEDGE.split(/\n(?=## )/)) {
    const m = part.match(/^## (.+)\n([\s\S]*)$/);
    if (m) out.push({ title: m[1].trim(), body: m[2].trim() });
  }
  out.push({
    title: 'Where things are in the dashboard',
    body: DASHBOARD_PAGES.map(p => `- ${p.label} (${p.href}): ${p.does}`).join('\n'),
  });
  return out;
}

const STOP = new Set(('a an and are as at be by can do does for from get go how i if in into is it its me my of on or our so '
  + 'that the them then there these they this to up us use we what when where which who why will with you your add put make '
  + 'set change see find bunch lot lots many some all any new help please want need dashboard').split(' '));

/** Lower-case word stems: a trailing s, es, ing or ed is dropped so "items" meets "item" and "adding" meets "add". */
function stem(w: string): string {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith('es') && !w.endsWith('ses')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}
const words = (t: string) => (t.toLowerCase().match(/[a-z0-9]+/g) ?? []);
export const topicTerms = (topic: string) => [...new Set(words(topic).filter(w => w.length > 1 && !STOP.has(w)).map(stem))];

/** A section's score: each topic term found in the title counts 4, in the body 1 per line it appears on (at most 3). */
function score(s: HelpSection, terms: string[]): number {
  const title = new Set(words(s.title).map(stem));
  const lines = s.body.split('\n').map(l => new Set(words(l).map(stem)));
  let n = 0;
  for (const t of terms) {
    if (title.has(t)) n += 4;
    n += Math.min(3, lines.filter(l => l.has(t)).length);
  }
  return n;
}

/** The help answer for a topic: the best-matching sections, plain text, at most HELP_MAX_CHARS. */
export function caddieHelp(topic: string): string {
  const terms = topicTerms(topic);
  const ranked = helpSections()
    .map((s, i) => ({ s, i, n: score(s, terms) }))
    .filter(x => x.n > 0)
    .sort((a, b) => b.n - a.n || a.i - b.i);
  if (!ranked.length) {
    return 'The dashboard guide has nothing on that topic. Say so plainly and suggest asking GreenReserve on the Help page (/dashboard/support).';
  }
  // Keep sections that score at least a third of the best, so a stray word doesn't drag in an unrelated section.
  const best = ranked[0].n;
  const picked = ranked.filter(x => x.n * 3 >= best).slice(0, HELP_MAX_SECTIONS);
  const head = 'From the GreenReserve dashboard guide. Answer only from this; if it does not cover the question, say so and suggest the Help page (/dashboard/support).\n\n';
  let text = head + picked.map(x => `${x.s.title}\n${x.s.body}`).join('\n\n');
  if (text.length > HELP_MAX_CHARS) text = `${text.slice(0, HELP_MAX_CHARS - 40).trimEnd()}\n[The guide goes on; ask a narrower question.]`;
  return text;
}
