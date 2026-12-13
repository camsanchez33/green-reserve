#!/usr/bin/env node
// scripts/usage.mjs — what a Claude Code session (and every sub-agent it started) spent, by model and by agent.
// For the AGENT-TREE pilot (Cam 2026-12-09: "really track the usage to see how it compares"); results go in
// docs/PILOT_USAGE.md, one row per job.
//
//   node scripts/usage.mjs                         this session (the newest transcript for this checkout)
//   node scripts/usage.mjs --session <uuid>        a given session's transcript
//   node scripts/usage.mjs --since <ISO> --until <ISO>   only messages in that window (one job inside a long session)
//   node scripts/usage.mjs --json                  machine-readable
//
// Reads ~/.claude/projects/<checkout>/<session>.jsonl and <session>/subagents/agent-*.jsonl (with each one's
// .meta.json for the agent type). One API message is logged as several lines; each message id is counted once.
// Dollars are API list prices (shared/models.md, Dec 2026), i.e. what the same work would cost on the API, so jobs
// can be compared like for like. They are not what the subscription bills.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const JSON_OUT = argv.includes('--json');
const since = opt('--since') ? Date.parse(opt('--since')) : -Infinity;
const until = opt('--until') ? Date.parse(opt('--until')) : Infinity;
if (Number.isNaN(since) || Number.isNaN(until)) { console.error('usage: --since/--until take an ISO time, e.g. 2026-12-09T19:00:00Z'); process.exit(2); }

// $ per million tokens: input, output, cache read, cache write 5 min, cache write 1 h.
const PRICES = [
  [/fable-5-2|mythos-5-2/, { in: 8, out: 40, read: 0.2, w5: 10, w1: 16 }],
  [/fable-5|mythos-5/, { in: 10, out: 50, read: 0.25, w5: 12.5, w1: 20 }],
  [/opus-5-5/, { in: 4, out: 20, read: 0.2, w5: 5, w1: 8 }],
  [/opus-5|opus-4/, { in: 5, out: 25, read: 0.5, w5: 6.25, w1: 10 }],
  [/sonnet-5-5/, { in: 2, out: 10, read: 0.1, w5: 2.5, w1: 4 }],
  [/sonnet/, { in: 3, out: 15, read: 0.3, w5: 3.75, w1: 6 }],
  [/haiku-5-5/, { in: 0.1, out: 0.5, read: 0.01, w5: 0.125, w1: 0.2, bigIn: 0.5, bigOut: 2.5 }],
  [/haiku/, { in: 1, out: 5, read: 0.1, w5: 1.25, w1: 2 }],
];
const priceOf = (model) => (PRICES.find(([re]) => re.test(model ?? '')) ?? [null, null])[1];

const projects = path.join(os.homedir(), '.claude', 'projects');
function findTranscript() {
  const id = opt('--session');
  const dirs = fs.existsSync(projects) ? fs.readdirSync(projects).map((d) => path.join(projects, d)) : [];
  if (id) {
    for (const d of dirs) { const f = path.join(d, `${id}.jsonl`); if (fs.existsSync(f)) return f; }
    console.error(`no transcript for session ${id} under ${projects}`); process.exit(1);
  }
  const here = path.join(projects, process.cwd().replace(/[^A-Za-z0-9]/g, '-'));
  const pool = fs.existsSync(here) ? [here] : dirs;
  const all = pool.flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(d, f)));
  if (!all.length) { console.error('no transcripts found'); process.exit(1); }
  return all.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
}

const main = findTranscript();
const sub = path.join(main.replace(/\.jsonl$/, ''), 'subagents');
const files = [{ file: main, agent: 'main session' }];
if (fs.existsSync(sub)) for (const f of fs.readdirSync(sub).filter((f) => f.endsWith('.jsonl')).sort()) {
  let agent = 'sub-agent';
  try { agent = JSON.parse(fs.readFileSync(path.join(sub, f.replace(/\.jsonl$/, '.meta.json')), 'utf8')).agentType ?? agent; } catch {}
  files.push({ file: path.join(sub, f), agent });
}

const msgs = new Map(); // message id → { model, agent, u }
for (const { file, agent } of files) {
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.includes('"usage"')) continue;
    let d; try { d = JSON.parse(line); } catch { continue; }
    const m = d.message; if (!m || !m.usage || !m.id) continue;
    const t = Date.parse(d.timestamp ?? ''); if (!(t >= since && t <= until)) continue;
    const u = m.usage; const prev = msgs.get(m.id);
    // The last line of a message carries the full output count; keep the largest seen.
    if (!prev || (u.output_tokens ?? 0) >= (prev.u.output_tokens ?? 0)) msgs.set(m.id, { model: m.model, agent, u, t });
  }
}

const rows = new Map(); let first = Infinity; let last = -Infinity;
for (const { model, agent, u, t } of msgs.values()) {
  if (!model || model === '<synthetic>') continue;
  first = Math.min(first, t); last = Math.max(last, t);
  const k = `${agent}\t${model}`;
  const r = rows.get(k) ?? { agent, model, calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0 };
  const w1 = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const w5 = (u.cache_creation?.ephemeral_5m_input_tokens ?? 0) || Math.max(0, (u.cache_creation_input_tokens ?? 0) - w1);
  const inp = u.input_tokens ?? 0; const out = u.output_tokens ?? 0; const rd = u.cache_read_input_tokens ?? 0;
  const p = priceOf(model);
  if (p) {
    const big = p.bigIn && inp + rd + w5 + w1 > 100_000;
    r.usd += ((big ? p.bigIn : p.in) * inp + (big ? p.bigOut : p.out) * out + p.read * rd + p.w5 * w5 + p.w1 * w1) / 1e6;
  } else r.unpriced = true;
  r.calls++; r.input += inp; r.output += out; r.cacheRead += rd; r.cacheWrite += w5 + w1;
  rows.set(k, r);
}

const list = [...rows.values()].sort((a, b) => b.usd - a.usd);
const total = list.reduce((s, r) => ({ calls: s.calls + r.calls, output: s.output + r.output, usd: s.usd + r.usd }), { calls: 0, output: 0, usd: 0 });
const minutes = Number.isFinite(first) ? Math.round((last - first) / 60000) : 0;
if (JSON_OUT) { console.log(JSON.stringify({ transcript: path.basename(main), since: opt('--since') ?? null, until: opt('--until') ?? null, minutes, total, rows: list }, null, 2)); process.exit(0); }

const k = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n));
console.log(`Usage for ${path.basename(main, '.jsonl')}${opt('--since') || opt('--until') ? ` (${opt('--since') ?? 'start'} to ${opt('--until') ?? 'now'})` : ''}: ${minutes} min of activity`);
console.log('| Agent | Model | Calls | Output | Cache read | Cache write | Input | API-price $ |');
console.log('|---|---|---|---|---|---|---|---|');
for (const r of list) console.log(`| ${r.agent} | ${r.model} | ${r.calls} | ${k(r.output)} | ${k(r.cacheRead)} | ${k(r.cacheWrite)} | ${k(r.input)} | ${r.unpriced ? 'no price' : r.usd.toFixed(2)} |`);
console.log(`| **Total** | | ${total.calls} | ${k(total.output)} | | | | **${total.usd.toFixed(2)}** |`);
