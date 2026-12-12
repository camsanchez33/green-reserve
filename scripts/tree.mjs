#!/usr/bin/env node
// Archived 2026-12-12 (WORKFLOW-2): not regenerated. Do not run; kept for history.
// scripts/tree.mjs — rebuilds the generated notes of the Obsidian vault in tree/ from docs/codemap.json.
//
//   node scripts/tree.mjs            regenerate (runs scripts/codemap.mjs first), then check links and content
//   node scripts/tree.mjs --check    regenerate in memory only; fail if any note on disk would change,
//                                    if any [[wikilink]] does not resolve, or if a note looks like it holds a secret
//   --no-codemap                     use docs/codemap.json as it is on disk (skip the ~2 s rebuild)
//
// What it writes (Cam 2026-12-08, "an Obsidian feel"; see tree/GreenReserve.md):
//   - one note per user-facing page group under tree/<Leg>/<Leg> <Page>.md, plus a sub-note per tab or settings
//     area under tree/<Leg>/<Page>/<Leg> <Page> <Tab>.md: routes, source files, the API routes it calls, the shared
//     libs behind them (linked to the Trunk notes), the models those routes write, the DECISIONS IDs found in its
//     code, and which agent does what there;
//   - one note per agent in .claude/agents/*.md under tree/Agents/<name>.md;
//   - the <!-- generated --> … <!-- /generated --> block inside the hand-written hub notes (root, legs, trunk, Agents).
// It never touches text between <!-- hand --> and <!-- /hand --> in a generated note, and never touches a hub note
// outside its generated block. Cam's wants go in the one hand-written tree/Wants.md (Cam 2026-12-10, replacing the
// per-page "Cam wants" boxes of 2026-12-09), which the generator never touches. Output is sorted and has no timestamps, so a second run makes no diff.
// A generated note whose page is gone is deleted, unless its hand or wants block holds something, then it is kept and named.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TREE = path.join(ROOT, 'tree');
const args = new Set(process.argv.slice(2));
const CHECK = args.has('--check');

if (!args.has('--no-codemap')) {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/codemap.mjs')], { cwd: ROOT, stdio: 'ignore' });
}
const CODEMAP = path.join(ROOT, 'docs/codemap.json');
if (!fs.existsSync(CODEMAP)) { console.error('tree: docs/codemap.json is missing; run node scripts/codemap.mjs'); process.exit(1); }
const map = JSON.parse(fs.readFileSync(CODEMAP, 'utf8'));

// ───────────────────────────── configuration ─────────────────────────────
// The four legs (LANES.md "Owns"), and Build for the few pages no page lane owns.
const LEGS = {
  Golfer: { lane: 'golfer', lead: 'golfer-lead', test: /^\/(courses|book|g|checkin|manage|pay|receipt|statement|events|membership)(\/|$)/, base: '' },
  Dashboard: { lane: 'dashboard', lead: 'dashboard-lead', test: /^\/dashboard(\/|$)/, base: '/dashboard' },
  Admin: { lane: 'admin', lead: 'admin-lead', test: /^\/admin(\/|$)/, base: '/admin' },
  Homepage: { lane: 'homepage', lead: 'homepage-lead', test: /^\/($|(teesheet|for-courses|demo|contact|features|pricing)(\/|$))/, base: '' },
  Build: { lane: 'build', lead: null, test: /./, base: '' },
};
const LEG_ORDER = ['Golfer', 'Dashboard', 'Admin', 'Homepage', 'Build'];

// Page groups: [leg, page name, route regex]. A route no rule names gets its first path segment, title-cased.
const GROUPS = [
  ['Golfer', 'Booking page', /^\/courses\/\[slug\](\/info)?$/],
  ['Golfer', 'Book', /^\/book$/],
  ['Golfer', 'Course group page', /^\/g\//],
  ['Golfer', 'Log in', /^\/courses\/\[slug\]\/(login|member|account)/],
  ['Golfer', 'Membership', /^\/membership\//],
  ['Golfer', 'Check-in', /^\/checkin\//],
  ['Golfer', 'Manage booking', /^\/manage\//],
  ['Golfer', 'Pay', /^\/pay\//],
  ['Golfer', 'Receipts', /^\/receipt\//],
  ['Golfer', 'Statement', /^\/statement\//],
  ['Golfer', 'Events', /^\/events\//],
  ['Dashboard', 'Tee sheet', /^\/dashboard$/],
  ['Dashboard', 'Starter sheet', /^\/dashboard\/starter$/],
  ['Dashboard', 'Revenue', /^\/dashboard\/(money|payments|cancellations)$/],
  ['Dashboard', 'Events', /^\/dashboard\/(events|outings|tournaments)$/],
  ['Dashboard', 'Help', /^\/dashboard\/(support|messages)$/],
  ['Dashboard', 'Schedule', /^\/dashboard\/schedules$/],
  ['Dashboard', 'Memberships', /^\/dashboard\/members$/],
  ['Dashboard', 'Pro shop', /^\/dashboard\/shop$/],
  ['Dashboard', 'Golfer record', /^\/dashboard\/golfers\//],
  ['Dashboard', 'Sign-in', /^\/dashboard\/(login|forgot-password|reset-password|2fa|verify)$/],
  ['Dashboard', 'Onboarding', /^\/dashboard\/(onboarding|setup|sign)$/],
  ['Admin', 'Overview', /^\/admin(\/problems|\/activity)?$/],
  ['Admin', 'Pipeline', /^\/admin\/inquiries/],
  ['Admin', 'Golf courses', /^\/admin\/courses/],
  ['Admin', 'Onboarding', /^\/admin\/onboarding/],
  ['Admin', 'Team', /^\/admin\/employees$/],
  ['Admin', 'Sign-in', /^\/admin\/(login|forgot-password|set-password)$/],
  ['Admin', 'Owner door', /^\/admin\/cam(\/|$)/],
  ['Admin', 'Course support', /^\/admin\/(support|messages)$/],
  ['Admin', 'Support agent', /^\/admin\/support-agent$/],
  ['Admin', 'Platform activity', /^\/admin\/system$/],
  ['Admin', 'Business analytics', /^\/admin\/business$/],
  ['Admin', 'Financial analytics', /^\/admin\/finance$/],
  ['Admin', 'Company docs', /^\/admin\/company-documents$/],
  ['Admin', 'My profile', /^\/admin\/profile$/],
  ['Admin', 'Course groups', /^\/admin\/groups$/],
  ['Homepage', 'Home', /^\/$/],
  ['Homepage', 'Tee sheet demo', /^\/teesheet$/],
  ['Homepage', 'For courses', /^\/for-courses/],
  ['Homepage', 'Feature pages', /^\/features\//],
  ['Build', 'Owner door redirect', /^\/cam(\/|$)/],
  ['Build', 'Discovery call', /^\/call\//],
  ['Build', 'Setup link', /^\/setup$/],
  ['Build', 'Course preview', /^\/preview\//],
  ['Build', 'Legal pages', /^\/(privacy|terms|operator-agreement|sms-consent)$/],
];
// Pages where any change is money or sign-in work: the lead does it, final-reviewer reviews it (CLAUDE.md).
const MONEY_PAGES = /^\/(book|checkin|manage|pay|receipt|statement|membership)(\/|$)|^\/dashboard\/(money|payments|counter)$/;
const SIGNIN_PAGES = /^\/(cam|admin\/cam)(\/|$)|\/(login|forgot-password|reset-password|set-password|2fa|verify)$|^\/courses\/\[slug\]\/(login|member|account)/;

// Trunk notes: which shared system a lib belongs to (first match on the path under src/lib wins; else Build).
const TRUNK_OF_LIB = [
  ['Caddie', /^(assistant\/|birdie\/|caddie|support-agent|admin-ask|shop-ai-import)/],
  ['Crons', /^(cron-|reminder-cadence|admin-digest|monthly-review)/],
  ['Sign-in', /^(auth|session|admin-session|admin-password|admin-roles|admin-areas|owner-|member-session|member-login-code|golfer-otp|two-factor|password|login-guard|security-|secret-compare|token-hash|step-up|operator-device|counter-session|counter-pin|counter-device|counter-approval|staff-permissions|team-access|team-route|manage-access|preview-token|sheet-token|inquiry-signin|caddie-login|rate-limit|actor|code-input)/],
  ['Email & SMS', /^(email|sms-|twilio|contact|send-caps|sent-messages|check-in-email|no-show-charged-email|no-show-heads-up|member-welcome|team-welcome|notice-|golfer-messages|inquiry-email-failed|outreach)/],
  ['Money', /^(stripe|platform-stripe|money|ledger-|hold-|cutoff-hold|refund-|staff-refund|counter-pay|counter-register|register|payout|payment-|platform-fees|booking-fee|access-fee|shop-fee|shop-sales|dues-|membership-dues|membership-autorenew|membership-pay-link|no-show-fee|no-show-plan|no-show-def|cancel-|checkin-booking|course-checkin|split-booking|reader-|card-reader|event-payments|event-invoices|event-hold|receipt-|takes-cash|sales-tax|round-shop-tax|tax-categories|dispute-|fees-by-day|revenue-|earned-terms|who-pays|member-statements|statement-name|setup-stripe-step|checkout-extras|promo-codes|no-fee-labels)/],
  ['Booking engine', /^(tee-|booking-|claim-tee-time|schedule-|window-generation|demand-pricing|last-minute|member-rates|tier-|cart-pricing|range-|round-packs|residents|booking-residents|two-groups|course-time|move-booking|change-party|late-add|public-tee-times|day-fill|walking|frost-delay|weather|blackouts|course-closure|pricing-switch|calendar-days|business-days|old-sheet|sheet-vs-live|starter-sheet)/],
  ['Schema', /^(prisma|db|data-reset|real-courses|seed|sample-data|demo-courses)$/],
];
const TRUNK_NOTES = ['Build', 'Money', 'Sign-in', 'Booking engine', 'Schema', 'Crons', 'Email & SMS', 'Caddie', 'Codemap', 'Design system', 'Decisions', 'Reviewers'];

// Which leads call which workers (LANES.md "Cheapest agent that can do it right").
const LEAD_MODEL = 'opus';
const JUNK_IDS = new Set(['SHA-256', 'HMAC-SHA256', 'YYYY-MM-DD', 'YYYY-MM', 'GSM-7', 'UTF-8', 'ISO-8601']);

// ───────────────────────────── codemap helpers ─────────────────────────────
const files = new Map(map.files.map((f) => [f.path, f]));
const apiFiles = map.files.filter((f) => f.kind === 'api' && f.route && f.route.startsWith('/api/'));
const exts = ['', '.ts', '.tsx', '.js', '.mjs', '/index.ts', '/index.tsx'];
function resolveImport(from, spec) {
  let base;
  if (spec.startsWith('@/')) base = 'src/' + spec.slice(2);
  else if (spec.startsWith('.')) base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  else return null;
  for (const e of exts) if (files.has(base + e)) return base + e;
  return null;
}
const isLib = (p) => p.startsWith('src/lib/');
const isLocal = (p) => !isLib(p) && !p.startsWith('src/components/ui/') && !p.startsWith('src/app/api/') && /\.(tsx?|jsx?)$/.test(p);
const read = (p) => { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch { return ''; } };
const trunkOfLib = (p) => { const rel = p.replace(/^src\/lib\//, '').replace(/\.(tsx?|jsx?)$/, ''); for (const [t, re] of TRUNK_OF_LIB) if (re.test(rel)) return t; return 'Build'; };
const sortU = (a) => [...new Set(a)].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));

// The page's own code: the file plus everything it imports that is not shared code (lib, ui, api).
function closure(start, stop = new Set()) {
  const seen = new Set([start]); const q = [start];
  while (q.length) {
    const p = q.shift(); const f = files.get(p); if (!f) continue;
    for (const s of f.imports) {
      const r = resolveImport(p, s);
      if (r && isLocal(r) && !seen.has(r) && !stop.has(r)) { seen.add(r); q.push(r); }
    }
  }
  return [...seen].sort();
}
function libsOf(paths) {
  const out = [];
  for (const p of paths) for (const s of files.get(p)?.imports ?? []) { const r = resolveImport(p, s); if (r && isLib(r)) out.push(r); }
  return sortU(out);
}

// API routes a set of files calls: '/api/…' strings in their source, matched to the codemap's API routes.
const apiPatterns = apiFiles.map((f) => ({ f, segs: f.route.split('/').filter(Boolean) }));
function matchApi(urlPath) {
  const segs = urlPath.split('/').filter(Boolean);
  let best = null; let bestScore = -1;
  for (const { f, segs: rs } of apiPatterns) {
    let score = 0; let ok = true;
    for (let i = 0; i < rs.length; i++) {
      const r = rs[i];
      if (r.startsWith('[...') || r.startsWith('[[...')) { score += 0; i = rs.length; break; }
      const s = segs[i];
      if (s === undefined) { ok = false; break; }
      if (r.startsWith('[')) continue;
      if (s === '*') { ok = false; break; }
      if (r !== s) { ok = false; break; }
      score += 1;
    }
    if (!ok) continue;
    const catchAll = rs.some((r) => r.startsWith('[...') || r.startsWith('[[...'));
    if (!catchAll && rs.length !== segs.length) continue;
    if (score > bestScore || (score === bestScore && best && f.route < best.route)) { best = f; bestScore = score; }
  }
  return best;
}
function apisOf(paths) {
  const out = [];
  for (const p of paths) {
    const src = read(p);
    for (const m of src.matchAll(/['"`](\/api\/[^'"`\s]*)/g)) {
      let u = m[1].replace(/\$\{[^}]*\}/g, '*').split(/[?#]/)[0];
      if (u.endsWith('/')) u += '*';
      const hit = matchApi(u);
      if (hit) out.push(hit.path);
    }
  }
  return sortU(out);
}

// DECISIONS IDs, and the heading each first appears under.
const decText = read('docs/DECISIONS.md');
const decIds = new Map();
const decScore = new Map();
{
  let heading = '';
  const decLines = decText.split('\n');
  for (let ln = 0; ln < decLines.length; ln++) {
    const line = decLines[ln];
    const h = line.match(/^#{1,4}\s+(.*)/);
    if (h) heading = h[1].replace(/\s*\(.*$/, '').replace(/[`*]/g, '').trim();
    for (const m of line.matchAll(/\b[A-Z][A-Z0-9]+(?:-[A-Z0-9]+)+\b/g)) {
      const id = m[0];
      if (JUNK_IDS.has(id) || /^CVE-|^\d/.test(id) || /^[A-Z]+-\d{4}$/.test(id) && /^(PR|ISO)/.test(id)) continue;
      // Prefer where the ID is defined: in a heading, then "(ID, Cam …" / "ID (Cam …" / "**ID", then the first mention.
      const esc = id.replace(/[-]/g, '\\-');
      const score = h && line.includes(id) ? 3 : new RegExp(`\\(${esc}[,)]|${esc}\\s*\\(Cam|\\*\\*${esc}`).test(line) ? 2 : 1;
      if (!decIds.has(id) || score > decScore.get(id)) { decIds.set(id, `${score > 1 ? 'defined' : 'mentioned'} under "${heading}"`); decScore.set(id, score); }
    }
  }
}
function decisionsOf(paths) {
  const out = [];
  for (const p of paths) for (const m of read(p).matchAll(/\b[A-Z][A-Z0-9]+(?:-[A-Z0-9]+)+\b/g)) if (decIds.has(m[0])) out.push(m[0]);
  return sortU(out);
}
const modelsWrittenBy = new Map();
for (const m of map.models) for (const w of m.writers ?? []) { if (!modelsWrittenBy.has(w)) modelsWrittenBy.set(w, []); modelsWrittenBy.get(w).push(m.name); }

// ───────────────────────────── note helpers ─────────────────────────────
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const titleCase = (s) => s.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
const link = (note, label) => (label && label !== note ? `[[${note}|${label}]]` : `[[${note}]]`);
const code = (s) => '`' + s + '`';
const DEFAULT_HAND = '_Hand-written notes for this page go here; the generator keeps them._';
const DEFAULT_WANTS = '_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._';
function wantsBlock(existing) {
  const m = existing && existing.replace(/\r\n?/g, '\n').match(/^<!-- wants -->\n([\s\S]*?)\n<!-- \/wants -->$/m);
  return m ? m[1] : DEFAULT_WANTS;
}
function handBlock(existing) {
  const m = existing && existing.replace(/\r\n?/g, '\n').match(/^<!-- hand -->\n([\s\S]*?)\n<!-- \/hand -->$/m);
  return m ? m[1] : DEFAULT_HAND;
}
function frontMatter(o) {
  const lines = ['---'];
  for (const [k, v] of Object.entries(o)) {
    if (Array.isArray(v)) lines.push(`${k}: [${v.map((x) => JSON.stringify(x)).join(', ')}]`);
    else lines.push(`${k}: ${typeof v === 'string' && /[:#\[\]{}&*!|>'"%@`]/.test(v) ? JSON.stringify(v) : v}`);
  }
  lines.push('---');
  return lines.join('\n');
}
const redirectTarget = (src) => {
  if (!/\bredirect\(/.test(src) || /return\s*\(?\s*</.test(src)) return null;
  const all = src.split('\n').filter((l) => /\bredirect\(/.test(l) && !/^\s*import\b/.test(l))
    .flatMap((l) => [...l.matchAll(/[`'"](\/[^`'"$?#]*)/g)].map((m) => m[1]));
  if (!all.length) return '(computed)';
  return sortU(all).join('`, `');
};

// ───────────────────────────── build the page model ─────────────────────────────
const pages = map.files.filter((f) => f.kind === 'page' && f.route).sort((a, b) => (a.route < b.route ? -1 : 1));
const groups = new Map(); // key leg|name → { leg, name, routes: [file] }
for (const f of pages) {
  const leg = LEG_ORDER.find((l) => LEGS[l].test.test(f.route));
  let name = GROUPS.find(([l, , re]) => l === leg && re.test(f.route))?.[1];
  if (!name) {
    const rest = f.route.slice(LEGS[leg].base.length).split('/').filter(Boolean);
    name = rest.length ? titleCase(rest[0].replace(/^\[|\]$/g, '')) : leg;
  }
  const key = `${leg}|${name}`;
  if (!groups.has(key)) groups.set(key, { leg, name, files: [] });
  groups.get(key).files.push(f);
}
// Layouts. The app shells (root, /dashboard, /admin) get their own notes, and everything they load (plus the admin
// sidebar every admin page draws) is "chrome": left out of each page's own files so each page shows its own calls.
const SHELLS = { 'src/app/layout.tsx': ['Build', 'Root layout'], 'src/app/dashboard/layout.tsx': ['Dashboard', 'Shell'], 'src/app/admin/layout.tsx': ['Admin', 'Shell'] };
const SHELL_EXTRA = { Admin: ['src/components/admin/AdminSidebar.tsx'] };
const layouts = map.files.filter((f) => /^src\/app\/(.*\/)?layout\.tsx$/.test(f.path)).sort((a, b) => (a.path < b.path ? -1 : 1));
const CHROME = new Set();
for (const f of layouts) {
  const dirRoute = '/' + f.path.replace(/^src\/app\/?/, '').replace(/\/?layout\.tsx$/, '');
  const entry = { ...f, route: `${dirRoute === '/' ? '' : dirRoute}/* (layout)`.replace(/^\/\*/, '/*'), layout: true };
  if (SHELLS[f.path]) {
    const [leg, name] = SHELLS[f.path];
    groups.set(`${leg}|${name}`, { leg, name, files: [entry], shell: true, extra: SHELL_EXTRA[leg] ?? [] });
    for (const p of [f.path, ...(SHELL_EXTRA[leg] ?? [])]) for (const c of closure(p)) CHROME.add(c);
  } else {
    const g = [...groups.values()].find((x) => x.files.some((pf) => !pf.layout && (pf.route === dirRoute || pf.route.startsWith(dirRoute + '/'))));
    if (g) g.files.push(entry);
  }
}

const out = new Map(); // relative path → content
const existing = (rel) => { try { return fs.readFileSync(path.join(TREE, rel), 'utf8').replace(/\r\n?/g, '\n'); } catch { return null; } };

const SUB_RE = /\/([A-Z][A-Za-z]*?)(Tab|Area)$/; // a tab or a settings area becomes its own sub-note

// Paths builder.md names as off-limits to it (its "named, because they match the rule today" list).
const builderNamed = (() => { const t = read('.claude/agents/builder.md'); const a = t.indexOf('named, because'); const b = t.indexOf('\n- `legal', a); return a < 0 ? '' : t.slice(a, b < 0 ? undefined : b); })();
const BUILDER_EXCLUDED = [...builderNamed.matchAll(/`(src\/app\/[^`]+)`/g)].map((m) => m[1].replace(/\/\*\*$/, '/'));
const builderExcluded = (paths) => BUILDER_EXCLUDED.filter((x) => paths.some((p) => (x.endsWith('/') ? p.startsWith(x) : p === x))).map((x) => (x.endsWith('/') ? x + '**' : x));

function agentLines(g, ownFiles) {
  const routes = g.files.map((f) => f.route);
  const money = routes.some((r) => MONEY_PAGES.test(r));
  const signin = routes.some((r) => SIGNIN_PAGES.test(r));
  const excluded = builderExcluded(ownFiles);
  const lead = LEGS[g.leg].lead;
  const L = [];
  if (lead) L.push(`- **Plans and splits the work:** ${link(lead)} (Opus), from ${code(`lanes/${LEGS[g.leg].lane}.md`)}. Shared code below goes to ${link('Build')}.`);
  else L.push(`- **Owned by:** ${link('Build')} (no page lane owns this path); Build plans it on the root session ${link('GreenReserve')}.`);
  L.push(`- **Lookups:** ${link('scout')} (Haiku). **Checks before review:** ${link('check-runner')} (Haiku).`);
  if (money || signin) {
    L.push(`- **Edits:** ${lead ? 'the lead' : 'Build'} itself, never a cheaper model (${money ? 'money' : 'sign-in'} page; ${link('builder')} never touches ${money ? 'payment' : 'sign-in'} pages).`);
    L.push(`- **Review before push:** ${link('final-reviewer')} (Fable, high), every change.`);
    L.push(`- **Audits:** ${link('security-auditor')} (Opus) after a change to its routes; ${link('design-auditor')} for the look.`);
  } else {
    if (excluded.length) L.push(`- **Edits:** ${lead ? 'the lead' : 'Build'} itself for ${excluded.map(code).join(', ')} (on ${link('builder')}'s excluded list); ${link('builder')} (Sonnet) for the other files from an exact plan.`);
    else L.push(`- **Mechanical UI edits from an exact plan:** ${link('builder')} (Sonnet), on files that send no write (POST/PATCH/PUT/DELETE) to an API route unless the plan clears it.`);
    L.push(`- **Review before push:** ${link('light-reviewer')} (Sonnet) for UI, copy or tests; ${link('final-reviewer')} (Fable) if the diff touches any API route or lib listed here.`);
    L.push(`- **Audits:** ${link('design-auditor')}${g.leg === 'Admin' || g.leg === 'Dashboard' ? `, ${link('admin-ux-auditor')} (no silent failures)` : ''}; ${link('spec-conformance')} against the approved mockup.`);
  }
  L.push(`- **Rules:** ${link('Reviewers')} · ${link('Design system')}${g.leg === 'Dashboard' ? ' (both looks, LIGHT-PARITY)' : ''}.`);
  return L.join('\n');
}

function pageBody({ title, leg, parentNote, routesTable, ownFiles, subs, apis, libs, decisions, mockup, agents, hand, wants }) {
  const L = [];
  L.push(`# ${title}`, '');
  const crumbs = [`Leg: ${link(leg)}`];
  if (parentNote) crumbs.push(`Part of: ${link(parentNote.note, parentNote.label)}`);
  if (LEGS[leg].lead) crumbs.push(`Lead: ${link(LEGS[leg].lead)}`);
  crumbs.push(`Rules: ${code(`lanes/${LEGS[leg].lane}.md`)}`);
  if (mockup) crumbs.push(`Mockup: ${code(mockup)}`);
  L.push(crumbs.join(' · '), '');
  if (routesTable) L.push('## Routes', '', '| Route | Source | Who can open it | Note |', '|---|---|---|---|', ...routesTable, '');
  if (subs.length) L.push('## Tabs and areas', '', ...subs.map((s) => `- ${link(s.note, s.label)}`), '');
  L.push('## Source files', '');
  L.push(...(ownFiles.length ? ownFiles.map((p) => `- ${code(p)}`) : ['- none of its own']), '');
  L.push('## API routes it calls', '');
  if (apis.length) {
    L.push('| Route | Methods | Who | Source | Shared systems behind it |', '|---|---|---|---|---|');
    for (const a of apis) {
      const f = files.get(a);
      const trunks = sortU(libsOf([a]).map(trunkOfLib)).map((t) => link(t)).join(' ');
      L.push(`| ${code(f.route)} | ${f.methods.join(', ') || '—'} | ${f.auth ?? '—'} · ${f.guard ?? '—'} | ${code(a)} | ${trunks || '—'} |`);
    }
  } else L.push('- none found in its code');
  L.push('');
  L.push('## Shared code behind it', '', '_Libs the page and its API routes import, by trunk note. Changing any of them is Build\'s work._', '');
  const byTrunk = new Map();
  for (const p of libs) { const t = trunkOfLib(p); if (!byTrunk.has(t)) byTrunk.set(t, []); byTrunk.get(t).push(p); }
  const trunks = [...byTrunk.keys()].sort((a, b) => TRUNK_NOTES.indexOf(a) - TRUNK_NOTES.indexOf(b));
  if (trunks.length) for (const t of trunks) L.push(`- ${link(t)}: ${byTrunk.get(t).map((p) => code(p.replace(/^src\/lib\//, ''))).join(', ')}`);
  else L.push('- none');
  const written = sortU(apis.flatMap((a) => modelsWrittenBy.get(a) ?? []));
  L.push('', '## Data its API routes write', '', written.length ? `${link('Schema')}: ${written.map(code).join(', ')}` : '- nothing (read-only)', '');
  L.push('## Decisions that govern it', '', `_IDs found in its code that are recorded in ${code('docs/DECISIONS.md')} (grep the ID there). See ${link('Decisions')}._`, '');
  L.push(...(decisions.length ? decisions.map((id) => `- ${code(id)} — ${decIds.get(id) || 'see DECISIONS'}`) : ['- none named in its code']), '');
  L.push('## Who does the work', '', agents, '');
  L.push('## Notes', '', '<!-- hand -->', hand, '<!-- /hand -->', '');
  return L.join('\n');
}

const legPages = new Map(LEG_ORDER.map((l) => [l, []]));
const mockups = new Map();
for (const lane of ['golfer', 'dashboard', 'admin', 'homepage', 'build']) {
  const dir = path.join(ROOT, 'lanes', lane);
  mockups.set(lane, fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('-mockup.html')).sort() : []);
}
function findMockup(leg, name, routes) {
  const cands = mockups.get(LEGS[leg].lane) ?? [];
  const keys = [slug(name), ...routes.map((r) => r.slice(LEGS[leg].base.length).split('/').filter(Boolean)[0] || 'home')];
  for (const k of keys) { const hit = cands.find((c) => c === `${k}-mockup.html`); if (hit) return `lanes/${LEGS[leg].lane}/${hit}`; }
  return null;
}

for (const g of [...groups.values()].sort((a, b) => LEG_ORDER.indexOf(a.leg) - LEG_ORDER.indexOf(b.leg) || (a.name < b.name ? -1 : 1))) {
  const note = `${g.leg} ${g.name}`;
  const dir = g.leg;
  const routesTable = [];
  const entryFiles = [];
  for (const f of g.files) {
    const src = read(f.path);
    const tgt = !f.layout ? redirectTarget(src) : null;
    routesTable.push(`| ${code(f.route)} | ${code(f.path)} | ${f.auth ?? '—'}${f.guard && f.guard !== f.auth ? ` (${f.guard})` : ''} | ${f.layout ? 'layout: wraps every page under it' : tgt ? `redirects to ${code(tgt)}` : ''} |`);
    entryFiles.push(f.path);
  }
  // Sub-notes: components named *Tab or *Area the page imports directly.
  const subFiles = sortU(entryFiles.flatMap((p) => (files.get(p)?.imports ?? []).map((s) => resolveImport(p, s)).filter((r) => r && isLocal(r) && SUB_RE.test(r.replace(/\.(tsx?|jsx?)$/, '')))));
  const subs = [];
  for (const sf of subFiles) {
    const m = sf.replace(/\.(tsx?|jsx?)$/, '').match(SUB_RE);
    const label = m[1].replace(/([a-z])([A-Z])/g, '$1 $2');
    const sNote = `${note} ${label}`;
    if (subs.some((s) => s.note === sNote)) continue;
    const own = closure(sf, CHROME);
    subs.push({ note: sNote, label, file: sf, own });
  }
  // A file two or more tabs share (a data hook, shared UI) belongs to the parent page, not to each tab.
  const useCount = new Map();
  for (const s of subs) for (const p of s.own) useCount.set(p, (useCount.get(p) ?? 0) + 1);
  for (const s of subs) s.own = s.own.filter((p) => useCount.get(p) === 1);
  const subOwned = new Set(subs.flatMap((s) => s.own));
  const all = sortU([...entryFiles, ...(g.extra ?? [])].flatMap((p) => closure(p, g.shell ? new Set() : CHROME)));
  const ownFiles = all.filter((p) => !subOwned.has(p) || entryFiles.includes(p));
  const apis = apisOf(ownFiles);
  const libs = sortU([...libsOf(ownFiles), ...apis.flatMap((a) => libsOf([a]))]);
  const routes = g.files.map((f) => f.route);
  const mockup = findMockup(g.leg, g.name, routes);
  const rel = `${dir}/${note}.md`;
  const agents = agentLines(g, all);
  const tags = ['page', `leg/${slug(g.leg)}`];
  if (routes.some((r) => MONEY_PAGES.test(r))) tags.push('money');
  if (routes.some((r) => SIGNIN_PAGES.test(r))) tags.push('sign-in');
  const fm = frontMatter({ type: 'page', leg: g.leg, lane: LEGS[g.leg].lane, owner: LEGS[g.leg].lead ?? 'build', model: LEGS[g.leg].lead ? LEAD_MODEL : 'fable', routes, tags, generated: true });
  out.set(rel, fm + '\n' + pageBody({ title: g.name, leg: g.leg, routesTable, ownFiles, subs, apis, libs, decisions: decisionsOf(ownFiles), mockup, agents, hand: handBlock(existing(rel)), wants: wantsBlock(existing(rel)) }));
  for (const s of subs) {
    const srel = `${dir}/${g.name}/${s.note}.md`;
    const sApis = apisOf(s.own);
    const sLibs = sortU([...libsOf(s.own), ...sApis.flatMap((a) => libsOf([a]))]);
    const sfm = frontMatter({ type: 'tab', leg: g.leg, lane: LEGS[g.leg].lane, owner: LEGS[g.leg].lead ?? 'build', model: LEGS[g.leg].lead ? LEAD_MODEL : 'fable', parent: note, tags: [...tags.filter((t) => t !== 'page'), 'tab'], generated: true });
    out.set(srel, sfm + '\n' + pageBody({ title: `${g.name} — ${s.label}`, leg: g.leg, parentNote: { note, label: g.name }, routesTable: null, ownFiles: s.own, subs: [], apis: sApis, libs: sLibs, decisions: decisionsOf(s.own), mockup: null, agents: agentLines(g, s.own), hand: handBlock(existing(srel)), wants: wantsBlock(existing(srel)) }));
  }
  legPages.get(g.leg).push({ note, name: g.name, routes, subs, money: tags.includes('money'), signin: tags.includes('sign-in') });
}

// ───────────────────────────── agent notes ─────────────────────────────
const agentDir = path.join(ROOT, '.claude/agents');
const agents = fs.readdirSync(agentDir).filter((x) => x.endsWith('.md')).sort().map((x) => {
  const src = fs.readFileSync(path.join(agentDir, x), 'utf8');
  const fmText = src.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
  const get = (k) => fmText.match(new RegExp(`^${k}:\\s*(.*)$`, 'm'))?.[1]?.trim() ?? '';
  return { file: `.claude/agents/${x}`, name: get('name') || x.replace(/\.md$/, ''), model: get('model') || 'inherit', effort: get('effort') || '—', description: get('description'), tools: get('tools') };
});
const ROLE = {
  'golfer-lead': 'Leg lead', 'dashboard-lead': 'Leg lead', 'admin-lead': 'Leg lead', 'homepage-lead': 'Leg lead',
  scout: 'Worker · lookups', 'check-runner': 'Worker · checks', builder: 'Worker · edits', 'reskin-worker': 'Worker · edits (/gr-batch only)',
  'light-reviewer': 'Reviewer', 'final-reviewer': 'Reviewer', 'security-auditor': 'Auditor', 'design-auditor': 'Auditor',
  'admin-ux-auditor': 'Auditor', 'spec-conformance': 'Auditor',
};
for (const a of agents) {
  const rel = `Agents/${a.name}.md`;
  const lead = /-lead$/.test(a.name);
  const leg = lead ? LEG_ORDER.find((l) => LEGS[l].lead === a.name) : null;
  const fm = frontMatter({ type: 'agent', role: ROLE[a.name] ?? 'Worker', model: a.model, effort: a.effort, tags: ['agent', lead ? 'agent/lead' : 'agent/worker'], generated: true });
  const L = [`# ${a.name}`, '', `${ROLE[a.name] ?? 'Worker'} · model ${code(a.model)} · effort ${code(a.effort)} · defined in ${code(a.file)}`, '',
    `Reports to: ${lead ? link('GreenReserve', 'the root orchestrator') : 'whoever dispatched it (a leg lead or Build)'} · Roster: ${link('Agents')}`, ''];
  if (leg) L.push(`Runs the leg ${link(leg)}.`, '');
  L.push('## What it does', '', a.description.replace(/^["']|["']$/g, ''), '');
  if (a.tools) L.push(`Tools: ${a.tools}`, '');
  L.push('## Notes', '', '<!-- hand -->', handBlock(existing(rel)), '<!-- /hand -->', '');
  out.set(rel, fm + '\n' + L.join('\n'));
}

// ───────────────────────────── generated blocks in hub notes ─────────────────────────────
const hubBlocks = new Map(); // relative path → generated block content
for (const leg of LEG_ORDER) {
  const L = [];
  for (const p of legPages.get(leg)) {
    const flags = [p.money ? 'money' : '', p.signin ? 'sign-in' : ''].filter(Boolean);
    L.push(`- ${link(p.note, p.name)} — ${p.routes.map(code).join(', ')}${flags.length ? ` · **${flags.join(', ')}**` : ''}`);
    for (const s of p.subs) L.push(`  - ${link(s.note, s.label)}`);
  }
  const n = legPages.get(leg).length; const t = legPages.get(leg).reduce((k, p) => k + p.subs.length, 0);
  L.push('', `_${n} page notes, ${t} tab notes, generated by ${code('scripts/tree.mjs')}._`);
  hubBlocks.set(leg === 'Build' ? 'Trunk/Build.md' : `${leg}.md`, L.join('\n'));
}
// Trunk: the libs in each system, with how many files import each.
const libFiles = map.files.filter((f) => isLib(f.path)).sort((a, b) => (a.path < b.path ? -1 : 1));
for (const t of ['Money', 'Sign-in', 'Booking engine', 'Schema', 'Crons', 'Email & SMS', 'Caddie']) {
  const L = [];
  for (const f of libFiles) if (trunkOfLib(f.path) === t) L.push(`- ${code(f.path)}`);
  if (t === 'Crons') {
    L.push('', '**Cron routes**', '');
    for (const f of apiFiles.filter((x) => x.auth === 'cron').sort((a, b) => (a.route < b.route ? -1 : 1))) L.push(`- ${code(f.route)} — ${code(f.path)}`);
  }
  if (t === 'Schema') {
    L.push('', `${map.models.length} models in ${code('prisma/schema.prisma')}: ${map.models.map((m) => m.name).sort().map(code).join(', ')}`);
  }
  hubBlocks.set(`Trunk/${t}.md`, L.join('\n'));
}
{
  const L = [];
  for (const f of libFiles) if (trunkOfLib(f.path) === 'Build') L.push(`- ${code(f.path)}`);
  hubBlocks.set('Trunk/Build.md', hubBlocks.get('Trunk/Build.md') + '\n\n### Shared libs not in a named system\n\n' + L.join('\n'));
}
{
  const L = ['| Agent | Role | Model | Effort |', '|---|---|---|---|'];
  for (const a of agents) L.push(`| ${link(a.name)} | ${ROLE[a.name] ?? 'Worker'} | ${a.model} | ${a.effort} |`);
  hubBlocks.set('Agents.md', L.join('\n'));
}
{
  const c = (leg) => legPages.get(leg).length + legPages.get(leg).reduce((k, p) => k + p.subs.length, 0);
  const L = LEG_ORDER.map((l) => `- ${link(l === 'Build' ? 'Build' : l)}: ${c(l)} page and tab notes`);
  L.push(`- ${link('Agents')}: ${agents.length} agent notes`);
  hubBlocks.set('GreenReserve.md', L.join('\n'));
}

// ───────────────────────────── write or check ─────────────────────────────
const problems = [];
const changed = [];
function put(rel, content) {
  let prev; try { prev = fs.readFileSync(path.join(TREE, rel), 'utf8'); } catch { prev = null; }
  if (prev === content) return;
  changed.push(rel);
  if (!CHECK) { fs.mkdirSync(path.dirname(path.join(TREE, rel)), { recursive: true }); fs.writeFileSync(path.join(TREE, rel), content); }
}
for (const [rel, content] of [...out.entries()].sort()) put(rel, content);
for (const [rel, block] of [...hubBlocks.entries()].sort()) {
  const prev = existing(rel);
  if (prev === null) { problems.push(`hub note ${rel} is missing (hand-written; create it with a <!-- generated --> block)`); continue; }
  if (!/^<!-- generated -->$[\s\S]*?^<!-- \/generated -->$/m.test(prev)) { problems.push(`hub note ${rel} has no <!-- generated --> block`); continue; }
  put(rel, prev.replace(/^<!-- generated -->$[\s\S]*?^<!-- \/generated -->$/m, () => `<!-- generated -->\n${block}\n<!-- /generated -->`));
}
// Stale generated notes: delete, unless someone wrote in their hand or wants block.
function walk(dir) { return fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.md') ? [path.join(dir, e.name)] : [])) : []; }
for (const abs of walk(TREE).sort()) {
  const rel = path.relative(TREE, abs).split(path.sep).join('/');
  if (out.has(rel)) continue;
  const txt = fs.readFileSync(abs, 'utf8').replace(/\r\n?/g, '\n');
  if (!/^---\n[\s\S]*?\ngenerated: true\n[\s\S]*?---/.test(txt)) continue;
  if (handBlock(txt) !== DEFAULT_HAND || wantsBlock(txt) !== DEFAULT_WANTS) { problems.push(`${rel}: its page is gone but its hand or wants block has notes; move them, then delete the note`); continue; }
  changed.push(`${rel} (deleted)`);
  if (!CHECK) fs.unlinkSync(abs);
}

// Check every note: links resolve, front matter present, nothing that looks like a secret or customer data.
const notes = new Map();
for (const abs of walk(TREE)) {
  const rel = path.relative(TREE, abs).split(path.sep).join('/');
  notes.set(rel, CHECK && out.has(rel) ? out.get(rel) : fs.readFileSync(abs, 'utf8').replace(/\r\n?/g, '\n'));
}
if (CHECK) for (const [rel, c] of out) if (!notes.has(rel)) notes.set(rel, c);
const names = new Map();
for (const rel of notes.keys()) { const b = path.posix.basename(rel, '.md'); if (names.has(b)) problems.push(`two notes are named "${b}": ${names.get(b)} and ${rel}`); names.set(b, rel); }
const SECRET = [
  [/\b(sk|rk|pk)_(live|test)_[A-Za-z0-9]{8,}/, 'a Stripe key'], [/\bwhsec_[A-Za-z0-9]{8,}/, 'a Stripe webhook secret'],
  [/\bre_[A-Za-z0-9]{16,}/, 'a Resend key'], [/\bAC[a-f0-9]{32}\b/, 'a Twilio SID'], [/\bpostgres(ql)?:\/\/[^\s`]*@/, 'a database URL with credentials'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'], [/\b(ghp|gho|github_pat)_[A-Za-z0-9_]{16,}/, 'a GitHub token'],
  [/\bsk-ant-[A-Za-z0-9-]{10,}/, 'an Anthropic key'], [/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, 'a JWT'],
  [/\b[A-Za-z0-9._%+-]+@(?!greenreserve\.app\b|example\.(com|org)\b|anthropic\.com\b)[A-Za-z0-9.-]+\.[a-z]{2,}\b/, 'an email address'],
  [/(?<![\w/.-])\+?1?[ (.-]*\d{3}[ ).-]+\d{3}[ .-]\d{4}\b/, 'a phone number'],
];
for (const [rel, txt] of [...notes.entries()].sort()) {
  if (!txt.startsWith('---\n')) problems.push(`${rel}: no YAML front matter`);
  for (const m of txt.replace(/`[^`\n]*`/g, '').matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)) {
    const target = m[1].trim();
    if (!names.has(target) && !notes.has(target + '.md')) problems.push(`${rel}: [[${target}]] does not resolve to a note`);
  }
  for (const [re, what] of SECRET) if (re.test(txt)) problems.push(`${rel}: looks like it holds ${what} (${txt.match(re)[0].slice(0, 12)}…)`);
}

const total = out.size;
if (CHECK) {
  if (changed.length) problems.push(`${changed.length} note(s) would change on regeneration: ${changed.slice(0, 8).join(', ')}${changed.length > 8 ? ', …' : ''}`);
  console.log(`tree --check: ${notes.size} notes, ${total} generated; ${problems.length ? problems.length + ' problem(s)' : 'clean'}`);
} else {
  console.log(`tree: ${total} generated notes (${changed.length} changed), ${notes.size} notes in the vault; ${problems.length ? problems.length + ' problem(s)' : 'links resolve, no secrets'}`);
}
for (const p of problems) console.log('  - ' + p);
process.exit(problems.length ? 1 : 0);
